/// <reference types="vite/client" />

import amiriUrl from './faces/Amiri.woff2?url';
import notoNaskhArabicUrl from './faces/NotoNaskhArabic.woff2?url';
import sourceSans3Url from './faces/SourceSans3.woff2?url';
import sourceSans3ItalicUrl from './faces/SourceSans3-Italic.woff2?url';
import sourceSerif4Url from './faces/SourceSerif4.woff2?url';
import sourceSerif4ItalicUrl from './faces/SourceSerif4-Italic.woff2?url';
import sourceCodeProUrl from './faces/SourceCodePro.woff2?url';
import sourceCodeProItalicUrl from './faces/SourceCodePro-Italic.woff2?url';
import licensesText from './faces/licenses.txt?raw';

export interface BundledFace {
  weight: number;
  style: 'normal' | 'italic';
  url: string;
}

export interface BundledCredit {
  name: string;
  url: string;
  license: string;
  text: string;
}

export interface BundledEntry {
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
}

/**
 * Self-hosted OFL-1.1 font faces keyed by family name.
 * Weight 0 denotes a true variable-weight axis (fvar wght); static faces use their OS/2 weight.
 */
export const bundled: Record<string, BundledFace[]> = {
  Amiri: [
    { weight: 400, style: 'normal', url: amiriUrl },
  ],
  'Noto Naskh Arabic': [
    { weight: 0, style: 'normal', url: notoNaskhArabicUrl },
  ],
  'Source Sans 3': [
    { weight: 0, style: 'normal', url: sourceSans3Url },
    { weight: 0, style: 'italic', url: sourceSans3ItalicUrl },
  ],
  'Source Serif 4': [
    { weight: 0, style: 'normal', url: sourceSerif4Url },
    { weight: 0, style: 'italic', url: sourceSerif4ItalicUrl },
  ],
  'Source Code Pro': [
    { weight: 0, style: 'normal', url: sourceCodeProUrl },
    { weight: 0, style: 'italic', url: sourceCodeProItalicUrl },
  ],
};

/** Full OFL-1.1 licence and provenance document bundled from shared/faces/licenses.txt. */
export const licenses: string = licensesText;

/** Per-family copyright, licence, provenance, and upstream repository credits. */
export const credits: BundledCredit[] = [
  {
    name: 'Amiri',
    url: 'https://github.com/aliftype/amiri',
    license: 'SIL Open Font License 1.1',
    text: 'Copyright 2010-2022 The Amiri Project Authors (https://github.com/aliftype/amiri). Licensed under SIL Open Font License 1.1 (OFL-1.1). Provenance: Amiri-1.003 (Amiri-Regular.ttf packaged to WOFF2 with full Arabic GSUB/GPOS shaping and harakat marks).',
  },
  {
    name: 'Noto Naskh Arabic',
    url: 'https://github.com/notofonts/arabic',
    license: 'SIL Open Font License 1.1',
    text: 'Copyright 2022 The Noto Project Authors (https://github.com/notofonts/arabic). Licensed under SIL Open Font License 1.1 (OFL-1.1). Provenance: NotoNaskhArabic-v2.021 (full/variable-ttf/NotoNaskhArabic[wght].ttf, wght 400..700, packaged to WOFF2 with full Arabic GSUB/GPOS shaping and harakat marks).',
  },
  {
    name: 'Source Sans 3',
    url: 'https://github.com/adobe-fonts/source-sans',
    license: 'SIL Open Font License 1.1',
    text: "Copyright 2010-2024 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'. Licensed under SIL Open Font License 1.1 (OFL-1.1). Provenance: WOFF2-source-sans-3.052R variable upright & italic (wght 200..900, covering 400 and 700).",
  },
  {
    name: 'Source Serif 4',
    url: 'https://github.com/adobe-fonts/source-serif',
    license: 'SIL Open Font License 1.1',
    text: "Copyright 2014-2023 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'. Licensed under SIL Open Font License 1.1 (OFL-1.1). Provenance: source-serif-4.005_WOFF2 variable Roman & Italic (wght 200..900, opsz 8..60, covering 400 and 700).",
  },
  {
    name: 'Source Code Pro',
    url: 'https://github.com/adobe-fonts/source-code-pro',
    license: 'SIL Open Font License 1.1',
    text: "Copyright 2023 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'. Licensed under SIL Open Font License 1.1 (OFL-1.1). Provenance: WOFF2-source-code-pro-2.042R-u_1.062R-i_1.026Rvf variable upright & italic (wght 200..900, covering 400 and 700).",
  },
];

/**
 * Optional verified KFGQPC Uthmanic Script HAFS entries.
 * Omitted because KFGQPC distributes HAFS under a proprietary non-OFL license
 * (https://qurancomplex.gov.sa/fonts) that prohibits modifying or repackaging
 * the font files (including WOFF2 conversion) without written permission.
 */
export const extras: BundledEntry[] = [];
