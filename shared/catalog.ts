import rows from './families.json';
import type { BundledEntry } from './bundled.ts';

export type Entry = BundledEntry & { italic?: boolean };
type Row = [string, string, string[], number[], [string, number, number, number][], string[], string | null, boolean];

const adobeRepos = new Map([
  ['Source Sans 3', 'source-sans'],
  ['Source Serif 4', 'source-serif'],
  ['Source Code Pro', 'source-code-pro'],
]);
const licenses = new Map([
  ['ofl', 'SIL Open Font License 1.1'],
  ['apache', 'Apache License 2.0'],
  ['ufl', 'Ubuntu Font Licence 1.0'],
]);

export const google: Entry[] = (rows as Row[]).map(([name, category, subsets, weights, axes, designers, code, italic]) => {
  const repo = adobeRepos.get(name);
  const specimen = 'https://fonts.google.com/specimen/' + encodeURIComponent(name).replaceAll('%20', '+');
  return {
    id: name, name, subsets, weights, designers, categories: [category], italic,
    axes: axes.map(([tag, min, max, value]) => ({ tag, min, max, default: value })),
    license: licenses.get(code ?? '') ?? 'See family licence',
    licenseUrl: specimen + '/license',
    adobe: Boolean(repo),
    url: repo ? 'https://github.com/adobe-fonts/' + repo : specimen,
  };
});
