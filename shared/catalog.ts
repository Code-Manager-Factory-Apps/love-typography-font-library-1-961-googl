import snapshot from './catalog.json';

export type Entry = {
  id: string;
  name: string;
  subsets: string[];
  categories: string[];
  weights: number[];
  axes: { tag: string; min: number; max: number; default: number }[];
  designers: string[];
  license: string;
  licenseUrl: string;
  url: string;
  adobe?: boolean;
  fileName?: string;
  bytes?: number;
  style?: 'normal' | 'italic';
};

type Snapshot = {
  dictionaries: {
    subsets: string[];
    categories: string[];
    designers: string[];
    licenses: string[];
    directories: string[];
    axes: [string, number, number, number][];
  };
  rows: [string, number[], number[], number[], number[], number[], number, number, string, 0 | 1][];
};

const data = snapshot as Snapshot;
const adobeRepositories: Record<string, string> = {
  'Source Sans 3': 'https://github.com/adobe-fonts/source-sans',
  'Source Serif 4': 'https://github.com/adobe-fonts/source-serif',
  'Source Code Pro': 'https://github.com/adobe-fonts/source-code-pro',
};

function specimenUrl(name: string): string {
  return `https://fonts.google.com/specimen/${encodeURIComponent(name).replaceAll('%20', '+')}`;
}

function licenseUrl(directory: string, file: string, license: string): string {
  if (license === 'Apache 2.0') return 'https://www.apache.org/licenses/LICENSE-2.0';
  if (license === 'UFL') return 'https://openfontlicense.org/';
  if (file) return `https://raw.githubusercontent.com/google/fonts/main/${directory}/${file}`;
  return `https://raw.githubusercontent.com/google/fonts/main/${directory}/METADATA.pb`;
}

/** Synchronously decoded from the pinned, compact catalogue snapshot. */
export const google: Entry[] = data.rows.map((row) => {
  const [name, subsetIds, categoryIds, weights, axisIds, designerIds, licenseId, directoryId, licenseFile, adobeFlag] = row;
  const nameRepo = adobeRepositories[name];
  const license = data.dictionaries.licenses[licenseId];
  return {
    id: name,
    name,
    subsets: subsetIds.map((id) => data.dictionaries.subsets[id]),
    categories: categoryIds.map((id) => data.dictionaries.categories[id]),
    weights,
    axes: axisIds.map((id) => {
      const [tag, min, max, defaultValue] = data.dictionaries.axes[id];
      return { tag, min, max, default: defaultValue };
    }),
    designers: designerIds.map((id) => data.dictionaries.designers[id]),
    license,
    licenseUrl: licenseUrl(data.dictionaries.directories[directoryId], licenseFile, license),
    url: nameRepo ?? specimenUrl(name),
    ...(adobeFlag ? { adobe: true } : {}),
  };
});

