import React, { useMemo, useState } from 'react';
import { google } from '../../shared/catalog.ts';
import { credits, extras, licenses } from '../../shared/bundled.ts';
import './licences.css';

const PAGE_SIZE = 24;

const EXTERNAL_SOURCES = [
  {
    name: 'Google Fonts',
    url: 'https://fonts.google.com/',
    status: 'Verified open-source catalog',
    note: 'Open-source families (SIL OFL / Apache 2.0 / Ubuntu Font Licence) loaded on demand by Love Typography.',
    verified: true,
  },
  {
    name: 'Adobe Fonts',
    url: 'https://fonts.adobe.com/',
    status: 'Verified Creative Cloud library',
    note: 'Per-user commercial Creative Cloud subscription. Cannot be redistributed in a public app; lawfully exported files can be added via Local Font Import.',
    verified: true,
  },
  {
    name: 'arbfonts.com',
    url: 'https://arbfonts.com/',
    status: 'External Arabic directory',
    note: 'Many downloads are commercial or proprietary; check each family’s individual licence before importing for personal use.',
    verified: true,
  },
  {
    name: 'Boutros Fonts (GE SS)',
    url: 'https://www.boutrosfonts.com/',
    status: 'Verified official foundry',
    note: 'Official foundry for commercial GE SS Arabic families. Requires an appropriate licence.',
    verified: true,
  },
  {
    name: 'General Electric (GE)',
    url: 'https://www.ge.com/',
    status: 'Unverifiable public font download',
    note: 'Official corporate site. GE’s proprietary brand font portal is private and unverifiable for public distribution — avoid unverified third-party mirrors.',
    verified: false,
  },
];

export default function Licences() {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const arabicGoogle = useMemo(
    () =>
      google
        .filter((entry) => Array.isArray(entry.subsets) && entry.subsets.includes('arabic'))
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name)),
    []
  );

  const filteredGoogle = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return google;
    return google.filter((entry) => {
      const nameMatch = entry.name.toLowerCase().includes(q);
      const designerMatch = entry.designers?.some((d) => d.toLowerCase().includes(q));
      const catMatch = entry.categories?.some((c) => c.toLowerCase().includes(q));
      const subMatch = entry.subsets?.some((s) => s.toLowerCase().includes(q));
      return nameMatch || designerMatch || catMatch || subMatch;
    });
  }, [query]);

  const totalPages = Math.max(1, Math.ceil(filteredGoogle.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const pageItems = filteredGoogle.slice(startIndex, startIndex + PAGE_SIZE);
  const bundledCount = credits.length + extras.length;

  function handleSearchChange(event) {
    setQuery(event.target.value);
    setPage(1);
  }

  return (
    <section id="licences" className="licences-page" aria-labelledby="licences-title">
      <header className="licences-masthead">
        <p className="kicker">FONTS &amp; LICENCES / PROVENANCE &amp; CREDITS</p>
        <h1 id="licences-title">
          Open faces, clear licences,
          <br />
          honest local import.
        </h1>
        <p className="licences-deck">
          Every typeface in Love Typography comes either from an open-source catalogue loaded on demand,
          from our self-hosted OFL bundle, or from a file you choose to keep privately in your own browser.
        </p>
      </header>

      <div className="licences-stats" aria-label="Font library totals">
        <div className="licences-stat">
          <span className="licences-stat-num">{google.length.toLocaleString()}</span>
          <span className="licences-stat-label">Google Fonts families on demand</span>
        </div>
        <div className="licences-stat">
          <span className="licences-stat-num">{arabicGoogle.length.toLocaleString()}</span>
          <span className="licences-stat-label">Arabic-subset Google families</span>
        </div>
        <div className="licences-stat">
          <span className="licences-stat-num">{bundledCount}</span>
          <span className="licences-stat-label">Self-hosted OFL faces (offline-ready)</span>
        </div>
        <div className="licences-stat">
          <span className="licences-stat-num">Local</span>
          <span className="licences-stat-label">Private IndexedDB import in this browser</span>
        </div>
      </div>

      <section className="licences-section" aria-labelledby="licences-bundled-title">
        <div className="licences-section-head">
          <div>
            <p className="kicker">SELF-HOSTED BUNDLE / OFL 1.1</p>
            <h2 id="licences-bundled-title">Bundled open-source &amp; Adobe OFL faces</h2>
          </div>
        </div>

        <div className="licences-notice">
          <p>
            <strong>Adobe Fonts notice:</strong> Adobe’s commercial Creative Cloud font library
            (thousands of families) is licensed per-user through Creative Cloud and cannot be embedded or
            redistributed in a public web app. Adobe’s own open-source families (<strong>Source Sans 3</strong>,{' '}
            <strong>Source Serif 4</strong>, and <strong>Source Code Pro</strong>) are licensed under SIL OFL 1.1
            and are bundled locally here. Any Creative Cloud font you lawfully export or hold a desktop licence for
            can be added privately via Local Font Import.
          </p>
        </div>

        <ul className="licences-credit-list">
          {credits.map((credit) => (
            <li key={credit.name} className="licences-credit-card">
              <div className="licences-credit-head">
                <h3>{credit.name}</h3>
                <span className="licences-tag">{credit.license}</span>
              </div>
              <p className="licences-credit-text">{credit.text}</p>
              <a
                className="licences-ext-link"
                href={credit.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Upstream repository <span aria-hidden="true">↗</span>
              </a>
            </li>
          ))}
          {extras.map((extra) => (
            <li key={extra.id} className="licences-credit-card">
              <div className="licences-credit-head">
                <h3>{extra.name}</h3>
                <span className="licences-tag">{extra.license}</span>
              </div>
              <p className="licences-credit-text">
                {extra.designers?.join(', ') || 'Verified bundled extra'}
              </p>
              {extra.url && (
                <a
                  className="licences-ext-link"
                  href={extra.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Source <span aria-hidden="true">↗</span>
                </a>
              )}
            </li>
          ))}
        </ul>

        <details className="licences-full-text">
          <summary>Read full SIL Open Font License 1.1 &amp; bundled provenance text</summary>
          <pre className="licences-pre">{licenses}</pre>
        </details>
      </section>

      <section className="licences-section" aria-labelledby="licences-arabic-title">
        <div className="licences-section-head">
          <div>
            <p className="kicker">ARABIC SCRIPT / {arabicGoogle.length} GOOGLE FAMILIES</p>
            <h2 id="licences-arabic-title">All Arabic-subset families</h2>
          </div>
          <p className="licences-section-note">
            Plus bundled offline faces: <strong>Amiri</strong> and <strong>Noto Naskh Arabic</strong>.
          </p>
        </div>

        <ul className="licences-arabic-grid">
          {arabicGoogle.map((entry) => (
            <li key={entry.id} className="licences-arabic-item">
              <a href={entry.url} target="_blank" rel="noopener noreferrer">
                {entry.name}
              </a>
              <span className="licences-arabic-meta">
                {entry.designers?.length ? entry.designers[0] : entry.license}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="licences-section" aria-labelledby="licences-local-title">
        <div className="licences-section-head">
          <div>
            <p className="kicker">LOCAL FONT IMPORT / PRIVACY &amp; LICENSING</p>
            <h2 id="licences-local-title">Private device import &amp; where to get fonts</h2>
          </div>
        </div>

        <div className="licences-two-col">
          <div className="licences-notice">
            <h3>Your files never leave this browser</h3>
            <p>
              <strong>GE fonts</strong> (GE SS, GE Dinar, GE Flow, GE Mikasa) and most downloads on{' '}
              <strong>arbfonts.com</strong> are proprietary or commercial typefaces without redistribution
              rights — bundling them into a public app would infringe copyright.
            </p>
            <p>
              When you use <strong>Add a font</strong> in Practise, your <code>.ttf</code>, <code>.otf</code>,{' '}
              <code>.woff</code>, or <code>.woff2</code> file is stored only in your browser’s IndexedDB and
              is <strong>never uploaded</strong> anywhere. You are responsible for the licence of any file you
              add; import <strong>only lawfully exported or licensed files</strong> for your personal use.
            </p>
          </div>

          <ul className="licences-sources-list" aria-label="Where to get fonts">
            {EXTERNAL_SOURCES.map((source) => (
              <li key={source.name} className="licences-source-item">
                <div className="licences-source-head">
                  <a href={source.url} target="_blank" rel="noopener noreferrer">
                    {source.name} <span aria-hidden="true">↗</span>
                  </a>
                  <span
                    className={`licences-status-pill ${
                      source.verified ? 'is-verified' : 'is-flagged'
                    }`}
                  >
                    {source.status}
                  </span>
                </div>
                <p>{source.note}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="licences-section" aria-labelledby="licences-google-title">
        <div className="licences-section-head">
          <div>
            <p className="kicker">GOOGLE FONTS CATALOGUE / {google.length.toLocaleString()} FAMILIES</p>
            <h2 id="licences-google-title">Searchable Google Fonts credits</h2>
          </div>
          <div className="licences-search-wrap">
            <label htmlFor="licences-google-search" className="licences-sr-only">
              Search Google Fonts credits
            </label>
            <input
              id="licences-google-search"
              type="search"
              className="licences-search-input"
              value={query}
              onChange={handleSearchChange}
              placeholder="Search family, designer, script, or category…"
            />
          </div>
        </div>

        <div className="licences-pager-bar">
          <p className="licences-count" aria-live="polite">
            {filteredGoogle.length === 0
              ? 'No matching families.'
              : `Showing ${startIndex + 1}–${Math.min(startIndex + PAGE_SIZE, filteredGoogle.length)} of ${filteredGoogle.length.toLocaleString()} families`}
          </p>
          <div className="licences-pager-actions">
            <button
              type="button"
              className="chip"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <span className="licences-page-num">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              className="chip"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </button>
          </div>
        </div>

        {pageItems.length > 0 && (
          <ul className="licences-google-list">
            {pageItems.map((entry) => (
              <li key={entry.id} className="licences-google-row">
                <div className="licences-google-main">
                  <a
                    className="licences-google-name"
                    href={entry.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {entry.name} <span aria-hidden="true">↗</span>
                  </a>
                  <span className="licences-google-designer">
                    {entry.designers?.length ? entry.designers.join(', ') : 'Google Fonts contributor'}
                  </span>
                </div>
                <div className="licences-google-meta">
                  <span>{entry.categories?.join(', ') || 'sans-serif'}</span>
                  <a
                    className="licences-google-license"
                    href={entry.licenseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {entry.license}
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
