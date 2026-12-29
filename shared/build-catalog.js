// Download https://fonts.google.com/metadata/fonts and
// https://api.github.com/repos/google/fonts/git/trees/main?recursive=1
// then run node shared/build-catalog.js metadata.json tree.json
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const families = read(process.argv[2]).familyMetadataList;
const tree = read(process.argv[3]);
assert(!tree.truncated);
const licenses = new Map();
for (const {path} of tree.tree) {
  const match = /^(apache|ofl|ufl)\/([^/]+)\/METADATA.pb$/.exec(path);
  if (match) licenses.set(match[2], match[1]);
}
const rows = families.map(({family, category, subsets, fonts, axes, designers}) => {
  const license = licenses.get(family.toLowerCase().replace(/[^a-z0-9]/g, ''));
  // Six Edu display names have no matching repository directory.
  assert(license || family.startsWith('Edu '), family);
  return [family, category.toLowerCase().replaceAll(' ', '-'), subsets.filter(s => s !== 'menu'),
    [...new Set(Object.keys(fonts).map(w => parseInt(w, 10)))].sort((a,b) => a-b),
    axes.map(a => [a.tag, a.min, a.max, a.defaultValue]), designers, license ?? null,
    Object.keys(fonts).some(w => w.endsWith('i'))];
});
assert.equal(new Set(rows.map(r => r[0])).size, 1961);
assert.equal(rows.length, 1961);
assert.equal(rows.filter(r => r[2].includes('arabic')).length, 59);
writeFileSync(new URL('./families.json', import.meta.url), JSON.stringify(rows));
