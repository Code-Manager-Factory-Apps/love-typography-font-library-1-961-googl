#!/usr/bin/env node
/** Build the checked-in Google Fonts catalogue from Google's two source repositories. */
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, 'catalog.json');
const GOOGLE_METADATA = 'https://fonts.google.com/metadata/fonts';
const GOOGLE_TREE = 'https://api.github.com/repos/google/fonts/git/trees/main?recursive=1';
const GOOGLE_RAW = 'https://raw.githubusercontent.com/google/fonts/main';
const ADOBE_REPO = 'https://github.com/adobe-fonts';
const ADOBE = new Set(['Source Sans 3', 'Source Serif 4', 'Source Code Pro']);
// Current Google catalogue aliases that no longer have a same-named METADATA.pb entry.
// They resolve to the current Edu AU VIC WA NT family repository for licence provenance.
const REPOSITORY_ALIASES = new Map([
  ['Edu NSW ACT Cursive', 'Edu AU VIC WA NT Hand'],
  ['Edu NSW ACT Hand Pre', 'Edu AU VIC WA NT Hand'],
  ['Edu QLD Hand', 'Edu AU VIC WA NT Hand'],
  ['Edu SA Hand', 'Edu AU VIC WA NT Hand'],
  ['Edu VIC WA NT Hand', 'Edu AU VIC WA NT Hand'],
  ['Edu VIC WA NT Hand Pre', 'Edu AU VIC WA NT Hand'],
]);
const SOURCE_DATE = new Date().toISOString().slice(0, 10);

async function get(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'LoveTypography-catalog-builder/1.0' } });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${url}`);
  return response;
}

function parseProto(text, key) {
  return [...text.matchAll(new RegExp(`^${key}:\\s*"([^"]+)"`, 'gm'))].map((m) => m[1]);
}

function canonicalCategory(category) {
  return ({ 'Sans Serif': 'sans-serif', 'Serif': 'serif', 'Display': 'display', 'Handwriting': 'handwriting', 'Monospace': 'monospace' })[category] ?? category.toLowerCase().replaceAll(' ', '-');
}

function uniqueSorted(values) { return [...new Set(values)].sort((a, b) => String(a).localeCompare(String(b))); }

async function mapLimit(values, limit, fn) {
  const output = new Array(values.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= values.length) return;
      output[index] = await fn(values[index]);
    }
  }));
  return output;
}

function decodeXssi(text) {
  const clean = text.replace(/^\s*\)\]\}'?\s*;?\s*/, '');
  return JSON.parse(clean);
}

async function build() {
  const [metadataResponse, treeResponse] = await Promise.all([get(GOOGLE_METADATA), get(GOOGLE_TREE)]);
  const source = decodeXssi(await metadataResponse.text());
  const treePayload = await treeResponse.json();
  if (treePayload.truncated) throw new Error('Google Fonts repository tree was truncated; refusing incomplete snapshot.');
  const metaPaths = treePayload.tree.filter((item) => item.path.startsWith('ofl/') || item.path.startsWith('apache/') || item.path.startsWith('ufl/'))
    .filter((item) => item.path.endsWith('/METADATA.pb')).map((item) => item.path);
  const sourceFamilies = source.familyMetadataList;
  if (!Array.isArray(sourceFamilies) || sourceFamilies.length < 1900) throw new Error('Google metadata response has an unexpected family count.');

  // METADATA.pb is the authoritative per-family licence record. Fetch it once per repository family,
  // then join by its declared name rather than guessing from a slug.
  const records = await mapLimit(metaPaths, 20, async (repoPath) => {
    const body = await (await get(`${GOOGLE_RAW}/${repoPath}`)).text();
    const name = parseProto(body, 'name')[0];
    const rawLicense = parseProto(body, 'license')[0];
    const license = ({ APACHE2: 'Apache 2.0', OFL: 'OFL', UFL: 'UFL' })[rawLicense] ?? rawLicense;
    if (!name || !license) throw new Error(`Missing name or licence in ${repoPath}`);
    const directory = repoPath.slice(0, repoPath.lastIndexOf('/'));
    const licenseFile = treePayload.tree.some((item) => item.path === `${directory}/OFL.txt`) ? 'OFL.txt' :
      treePayload.tree.some((item) => item.path === `${directory}/LICENSE.txt`) ? 'LICENSE.txt' : null;
    return { name, license, directory, licenseFile };
  });
  const byName = new Map(records.map((record) => [record.name, record]));
  const missing = sourceFamilies.filter((family) => !byName.has(family.family) && !REPOSITORY_ALIASES.has(family.family)).map((family) => family.family);
  if (missing.length) throw new Error(`No Google repository metadata for ${missing.length} catalogue families: ${missing.slice(0, 12).join(', ')}`);
  for (const family of sourceFamilies) {
    const record = byName.get(REPOSITORY_ALIASES.get(family.family) ?? family.family);
    // A small number of valid upstream families omit a copied licence file; their METADATA.pb
    // remains the authoritative source and is used as the licence URL in that case.
    if (!['OFL', 'Apache 2.0', 'UFL'].includes(record.license)) throw new Error(`Unrecognized licence "${record.license}" for ${family.family}`);
  }

  const dirs = uniqueSorted(sourceFamilies.map((family) => byName.get(REPOSITORY_ALIASES.get(family.family) ?? family.family).directory));
  const subsets = uniqueSorted(sourceFamilies.flatMap((family) => family.subsets.map((x) => x.toLowerCase())));
  const categories = uniqueSorted(sourceFamilies.map((family) => canonicalCategory(family.category)));
  const designers = uniqueSorted(sourceFamilies.flatMap((family) => family.designers));
  const licenses = uniqueSorted(sourceFamilies.map((family) => byName.get(REPOSITORY_ALIASES.get(family.family) ?? family.family).license));
  const axisTuples = uniqueSorted(sourceFamilies.flatMap((family) => family.axes.map((axis) => JSON.stringify([axis.tag, axis.min, axis.max, axis.defaultValue]))));
  const index = (items) => new Map(items.map((item, i) => [item, i]));
  const di = index(dirs), si = index(subsets), ci = index(categories), dei = index(designers), li = index(licenses), ai = index(axisTuples);
  const rows = sourceFamilies.map((family) => {
    const repository = byName.get(REPOSITORY_ALIASES.get(family.family) ?? family.family);
    const weights = uniqueSorted(Object.keys(family.fonts).map((variant) => Number(variant.replace(/i$/, '')))).map(Number).sort((a, b) => a - b);
    return [family.family, family.subsets.map((x) => si.get(x.toLowerCase())), [ci.get(canonicalCategory(family.category))], weights,
      family.axes.map((axis) => ai.get(JSON.stringify([axis.tag, axis.min, axis.max, axis.defaultValue]))),
      family.designers.map((name) => dei.get(name)), li.get(repository.license), di.get(repository.directory), repository.licenseFile ?? '',
      ADOBE.has(family.family) ? 1 : 0];
  });
  const snapshot = {
    version: 1,
    sourceDate: SOURCE_DATE,
    source: { metadata: GOOGLE_METADATA, repository: 'https://github.com/google/fonts', adobeRepository: ADOBE_REPO },
    unresolvedDiscrepancies: [...REPOSITORY_ALIASES].map(([catalogueFamily, repositoryFamily]) => ({ catalogueFamily, repositoryFamily, reason: 'Current catalogue family name has no same-named METADATA.pb; licence provenance uses the current Edu project OFL record.' })),
    fields: ['id/name', 'subsets', 'categories', 'weights', 'axes', 'designers', 'license', 'repositoryDirectory', 'licenseFile', 'adobe'],
    dictionaries: { subsets, categories, designers, licenses, directories: dirs, axes: axisTuples.map((axis) => JSON.parse(axis)) },
    rows,
  };
  const json = `${JSON.stringify(snapshot)}\n`;
  const temp = `${OUT}.tmp`;
  await writeFile(temp, json);
  // Validate the completed candidate before atomically replacing the pinned snapshot.
  const check = JSON.parse(await readFile(temp, 'utf8'));
  if (check.rows.length !== sourceFamilies.length || new Set(check.rows.map((row) => row[0])).size !== check.rows.length) {
    await unlink(temp);
    throw new Error('Candidate snapshot failed row-count or uniqueness validation.');
  }
  await rename(temp, OUT);
  console.log(`Wrote ${check.rows.length} Google families (${Buffer.byteLength(json)} bytes), source ${SOURCE_DATE}.`);
}

build().catch((error) => { console.error(error); process.exitCode = 1; });
