import { useEffect, useMemo, useRef, useState } from 'react';
import { bundled } from '../../shared/bundled.ts';
import { listLocal } from '../../shared/local.ts';
import './picker.css';

const PAGE_SIZE = 30;
const CATEGORIES = [
  ['serif', 'Serif'], ['sans-serif', 'Sans'], ['display', 'Display'],
  ['handwriting', 'Handwriting'], ['monospace', 'Monospace'],
];
const SCRIPT_OPTIONS = [['all', 'All'], ['arabic', 'Arabic'], ['latin', 'Latin'], ['other', 'Other']];
const formatBytes = (bytes = 0) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
const familyOf = (entry) => entry?.name || entry?.id || '';
const keyOf = (entry) => entry?.id || familyOf(entry);
const supports = (entry, script) => (entry.subsets || []).some((subset) => subset.toLowerCase() === script);
const detailsSource = (entry) => entry.adobe ? 'Adobe open source' : entry.fileName ? 'Local file' : 'Google Fonts';

function FontRow({ entry, selected, onSelect, onRemove }) {
  const [weight, setWeight] = useState(entry.weights?.[0] || 400);
  const [style, setStyle] = useState(entry.style || 'normal');
  const [axisValues, setAxisValues] = useState(() => Object.fromEntries((entry.axes || []).map((axis) => [axis.tag, axis.default])));
  const name = familyOf(entry);
  const id = keyOf(entry);
  const isBundled = Boolean(bundled[name]);
  const isLocal = Boolean(entry.fileName);
  const weights = entry.weights?.length ? entry.weights : [400];
  const faceStyles = entry.style ? [entry.style] : ['normal', 'italic'];
  const select = () => onSelect({ font: id, weight: Number(weight), style });
  return <article className={`font-row${selected ? ' is-selected' : ''}`} data-id={id}>
    <button className="font-row-main" type="button" onClick={select} aria-pressed={selected}>
      <span className="font-row-title"><strong>{name}</strong>{(entry.adobe || (isBundled && name.startsWith('Source '))) && <span className="font-badge">Adobe · open source</span>}{entry.axes?.length > 0 && <span className="font-badge">Variable · {entry.axes.map((axis) => axis.tag).join(', ')}</span>}{isLocal && <span className="font-badge personal">Personal</span>}</span>
      <span className="font-row-specimen" lang={(entry.subsets || []).includes('arabic') ? 'ar' : undefined} dir={(entry.subsets || []).includes('arabic') ? 'rtl' : 'auto'}>{(entry.subsets || []).includes('arabic') ? 'العربية Typography' : 'Aa Bb Gg 0123'}</span>
      <span className="font-row-meta">{entry.designers?.length ? entry.designers.join(', ') : 'Designer not listed'} · {entry.license || 'SIL Open Font License 1.1'} · {detailsSource(entry)}</span>
    </button>
    <div className="font-row-links">{entry.url && <a href={entry.url} target="_blank" rel="noreferrer">Source ↗</a>}{entry.licenseUrl && <a href={entry.licenseUrl} target="_blank" rel="noreferrer">Licence ↗</a>}</div>
    <div className="font-row-controls">
      <label><span>Weight</span><select value={weight} onChange={(event) => setWeight(Number(event.target.value))} aria-label={`Weight for ${name}`}>{weights.map((value) => <option value={value} key={value}>{value}</option>)}</select></label>
      <label><span>Style</span><select value={style} onChange={(event) => setStyle(event.target.value)} aria-label={`Style for ${name}`}>{faceStyles.map((value) => <option key={value} value={value}>{value === 'italic' ? 'Italic' : 'Upright'}</option>)}</select></label>
      {(entry.axes || []).map((axis) => <label className="font-axis" key={axis.tag}><span>{axis.tag} <small>{axis.min}–{axis.max} · default {axis.default}</small></span><input type="range" min={axis.min} max={axis.max} step="any" value={axisValues[axis.tag] ?? axis.default} aria-label={`${name} ${axis.tag} axis`} onChange={(event) => setAxisValues((previous) => ({ ...previous, [axis.tag]: Number(event.target.value) }))} /></label>)}
      {isLocal && <span className="font-file-name" title={entry.fileName}>{entry.fileName} · {formatBytes(entry.bytes)}</span>}
      {isLocal && <button className="font-remove" type="button" onClick={() => onRemove(id)} aria-label={`Remove ${name}, ${entry.fileName}`}>Remove</button>}
    </div>
  </article>;
}

export default function FontPicker({ entries = [], value, side = 'en', onChange = () => {}, onAdd = () => {}, onRemove = async () => {} }) {
  const dialogRef = useRef(null);
  const searchRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [script, setScript] = useState(side === 'ar' ? 'arabic' : 'all');
  const [category, setCategory] = useState('all');
  const [page, setPage] = useState(0);
  const [localEntries, setLocalEntries] = useState([]);
  const [localError, setLocalError] = useState('');
  const [busy, setBusy] = useState(false);
  const selectedEntry = entries.find((entry) => keyOf(entry) === value?.font) || localEntries.find((entry) => keyOf(entry) === value?.font);

  useEffect(() => {
    let active = true;
    listLocal().then((items) => { if (active) setLocalEntries(items); }).catch(() => { if (active) setLocalError('Your local font collection could not be read in this browser.'); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  useEffect(() => {
    if (open) requestAnimationFrame(() => searchRef.current?.focus());
  }, [open]);
  useEffect(() => { if (side === 'ar') setScript('arabic'); }, [side]);
  useEffect(() => { setPage(0); }, [query, script, category]);

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filtered = useMemo(() => entries.filter((entry) => {
    const matchesText = !normalizedQuery || `${familyOf(entry)} ${(entry.designers || []).join(' ')} ${entry.license || ''}`.toLocaleLowerCase().includes(normalizedQuery);
    const matchesScript = script === 'all' || supports(entry, script) || (script === 'other' && !supports(entry, 'arabic') && !supports(entry, 'latin'));
    const matchesCategory = category === 'all' || (entry.categories || []).includes(category);
    return matchesText && matchesScript && matchesCategory;
  }), [entries, normalizedQuery, script, category]);
  const arabicCount = useMemo(() => entries.filter((entry) => supports(entry, 'arabic')).length, [entries]);
  const pageItems = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const choose = (selection) => { onChange(selection); setOpen(false); };
  const remove = async (id) => {
    setBusy(true); setLocalError('');
    try { await onRemove(id); setLocalEntries((items) => items.filter((entry) => entry.id !== id)); }
    catch (error) { setLocalError(error?.message || 'Could not remove this font.'); }
    finally { setBusy(false); }
  };
  const add = () => { setOpen(false); onAdd(); };
  const onDialogClose = () => setOpen(false);

  return <div className="font-picker">
    <button className="font-picker-trigger" type="button" aria-haspopup="dialog" aria-controls="font-picker" onClick={() => setOpen(true)}>
      <span><small>Family</small><strong>{selectedEntry ? familyOf(selectedEntry) : 'Choose a font'}</strong></span><span aria-hidden="true">⌄</span>
    </button>
    <dialog id="font-picker" className="font-picker-dialog" ref={dialogRef} onClose={onDialogClose} aria-labelledby="font-picker-title">
      <header className="picker-header"><div><p className="kicker">Type library · {side === 'ar' ? 'Arabic' : 'English'} side</p><h2 id="font-picker-title">Choose a family</h2></div><button type="button" className="picker-close" onClick={() => setOpen(false)} aria-label="Close font picker">×</button></header>
      <div className="picker-tools">
        <label className="picker-search"><span>Search all {entries.length.toLocaleString()} families</span><input id="font-search" ref={searchRef} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search fonts or designers" autoComplete="off" /></label>
        <div className="picker-filter-line"><fieldset className="picker-filter"><legend>Script</legend>{SCRIPT_OPTIONS.map(([key, title]) => <button key={key} type="button" aria-pressed={script === key} onClick={() => setScript(key)}>{title}{key === 'arabic' && <span className="filter-count">{arabicCount}</span>}</button>)}</fieldset>
          <label className="picker-category"><span>Category</span><select value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">All categories</option>{CATEGORIES.map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label>
        </div>
        {side === 'ar' && <p className="picker-hint">Arabic families are shown when you choose the Arabic script filter.</p>}
      </div>
      <div className="picker-results" aria-live="polite">
        <section className="picker-personal" aria-labelledby="picker-personal-title"><div className="picker-group-heading"><h3 id="picker-personal-title">My fonts <span className="font-badge personal">Local</span></h3><span>{localEntries.length}</span></div>
          {localError && <p className="picker-error" role="status">{localError}</p>}
          {localEntries.length ? localEntries.map((entry) => <FontRow key={entry.id} entry={entry} selected={value?.font === entry.id} onSelect={choose} onRemove={remove} />) : <p className="picker-empty-personal">Your imported fonts stay in this browser. Add a font you have permission to use.</p>}
          <button type="button" className="picker-add" onClick={add} disabled={busy}>＋ Add a font</button>
          <p className="picker-privacy">Font files stay in this browser and are never uploaded. You are responsible for the licence of each file you add.</p>
        </section>
        <section className="picker-catalogue" aria-labelledby="picker-catalogue-title"><div className="picker-group-heading"><h3 id="picker-catalogue-title">Font catalogue</h3><span>{filtered.length.toLocaleString()} families</span></div>
          {pageItems.length ? pageItems.map((entry) => <FontRow key={keyOf(entry)} entry={entry} selected={value?.font === keyOf(entry)} onSelect={choose} onRemove={remove} />) : <p className="picker-no-results">No families match these filters.</p>}
          {filtered.length > PAGE_SIZE && <nav className="picker-pages" aria-label="Font result pages"><button type="button" disabled={page === 0} onClick={() => setPage((current) => Math.max(0, current - 1))}>Previous</button><span>Page {page + 1} of {totalPages}</span><button type="button" disabled={page + 1 >= totalPages} onClick={() => setPage((current) => Math.min(totalPages - 1, current + 1))}>Next</button></nav>}
          <p className="picker-source-note">Open fonts from Google Fonts and Adobe. Each row links to its source and licence.</p>
        </section>
      </div>
    </dialog>
  </div>;
}
