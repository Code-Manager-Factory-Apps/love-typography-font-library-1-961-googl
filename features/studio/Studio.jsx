import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { checkEntitlement, requestUpgrade } from '../../shared/entitlements.ts';
import { getFonts, loadFont, ready, removeFont, subscribe, uploadFont } from '../../shared/fonts.ts';
import { saveBoard, useProgress } from '../../shared/storage.ts';
import { bundled } from '../../shared/bundled.ts';
import FontPicker from '../library/FontPicker.jsx';
import { download, paint } from './render.ts';
import { glyphs, glyphName, arabicGlyphs, arabicGlyphName } from './glyphs.ts';
import './studio.css';

const initialDesign = (side = 'en') => ({ text: side === 'ar' ? 'العربية فنٌّ له روح' : 'Typography is the craft\nof giving language a body.', font: side === 'ar' ? 'Amiri' : 'Source Sans 3', weight: side === 'ar' ? 400 : 700, size: 72, tracking: 0, leading: 1.15, align: side === 'ar' ? 'right' : 'left', casing: 'none', guides: false, side, style: 'normal', angle: 0, dx: 0, dy: 0 });
const stops = [0, 45, 90, 135, 180, 225, 270, 315];

export default function Studio({ boardId, side = 'en', onSideChange = () => {} }) {
  const progress = useProgress();
  const savedBoard = boardId ? progress.boards.find((board) => board.id === boardId) : null;
  const [design, setDesign] = useState(() => savedBoard?.design ?? initialDesign(side));
  const [tab, setTab] = useState('type');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [overflow, setOverflow] = useState(false);
  const [activeGlyph, setActiveGlyph] = useState('A');
  const entries = useSyncExternalStore(subscribe, getFonts, getFonts);
  const [catalogReady, setCatalogReady] = useState(false);
  const [loaded, setLoaded] = useState(null);
  const [fontError, setFontError] = useState('');
  const canvasRef = useRef(null);
  const sheetRef = useRef(null);
  const textareaRef = useRef(null);
  const fileRef = useRef(null);
  const loadedKey = useRef(null);
  const sequenceRef = useRef(0);
  const rangeRef = useRef({ start: initialDesign(side).text.length, end: initialDesign(side).text.length });
  const dragRef = useRef(null);

  const font = useMemo(() => entries.find((entry) => entry.id === design.font), [entries, design.font]);
  const weights = font?.weights?.length ? font.weights : [400];
  const missingLocal = catalogReady && /^(?:local-|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$)/i.test(design.font) && !font;
  const glyphList = design.side === 'ar' ? arabicGlyphs : glyphs;
  const currentGlyphName = design.side === 'ar' ? arabicGlyphName(activeGlyph) : glyphName(activeGlyph);

  useEffect(() => { let active = true; ready.then(() => { if (active) setCatalogReady(true); }); return () => { active = false; }; }, []);
  useEffect(() => {
    if (!savedBoard) return;
    setDesign(savedBoard.design);
    rangeRef.current = { start: savedBoard.design.text.length, end: savedBoard.design.text.length };
    onSideChange(savedBoard.design.side || 'en');
    setNotice(missingLocal ? 'This board used a local font. Reselect that font to continue.' : 'Board reopened.');
  }, [boardId]);
  useEffect(() => {
    if (savedBoard) return;
    setDesign((previous) => previous.side === side ? previous : { ...previous, side });
  }, [side, boardId]);

  // Local and bundled files already contain their complete character set.
  const subsetText = font?.fileName || bundled[design.font] ? 'Aa' : design.text;
  const loadSelected = useCallback(async () => {
    if (!catalogReady || missingLocal) { loadedKey.current = null; setLoaded(null); setBusy(''); setFontError(''); return; }
    const token = ++sequenceRef.current;
    const key = JSON.stringify([design.font, design.weight, design.style, design.axes]);
    setFontError('');
    if (loadedKey.current !== key) {
      loadedKey.current = null;
      setLoaded(null);
      setBusy('Loading font…');
    }
    try {
      const result = await loadFont(design.font, design.weight, design.style || 'normal', subsetText, design.axes);
      if (token !== sequenceRef.current) return;
      loadedKey.current = key;
      setLoaded(previous => previous?.family === result.family && previous.weight === result.weight && previous.css === result.css ? previous : result);
      setBusy(current => current === 'Loading font…' ? '' : current);
    } catch (error) {
      if (token !== sequenceRef.current) return;
      setBusy(''); setFontError(error?.message || 'Font could not be loaded.');
    }
  }, [catalogReady, design.font, design.weight, design.style, subsetText, design.axes, missingLocal]);
  useEffect(() => { loadSelected(); return () => { sequenceRef.current += 1; }; }, [loadSelected]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || missingLocal || !loaded) return;
    let live = true;
    paint(canvas, design, undefined, loaded).then(() => { if (live) setOverflow(false); }).catch((error) => {
      if (!live) return;
      setOverflow(error instanceof RangeError);
      if (!(error instanceof RangeError)) setNotice(error?.message || 'Could not render this font.');
    });
    return () => { live = false; };
  }, [design, missingLocal, loaded]);

  const update = useCallback((key, value) => setDesign((previous) => ({ ...previous, [key]: value })), []);
  const rememberSelection = () => {
    const input = textareaRef.current;
    if (input) {
      rangeRef.current = { start: input.selectionStart, end: input.selectionEnd };
      const selected = design.text.slice(input.selectionStart, input.selectionEnd);
      if (Array.from(selected).length === 1) setActiveGlyph(selected);
    }
  };
  const insertGlyph = (glyph) => {
    const input = textareaRef.current;
    const start = Math.min(rangeRef.current.start, design.text.length);
    const end = Math.min(rangeRef.current.end, design.text.length);
    const nextText = design.text.slice(0, start) + glyph + design.text.slice(end);
    if (nextText.length > 10000) { setNotice('Select text to replace or delete characters before inserting more. The limit is 10,000.'); return; }
    const caret = start + glyph.length;
    update('text', nextText); rangeRef.current = { start: caret, end: caret }; setActiveGlyph(glyph);
    requestAnimationFrame(() => { input?.focus(); input?.setSelectionRange(caret, caret); });
  };
  const gated = (key, action) => { if (!checkEntitlement(key)) { requestUpgrade(); return; } action(); };
  const exportAs = (format) => gated('studio.export', async () => {
    setBusy(`Preparing ${format.toUpperCase()}…`); setNotice('');
    try { await download(design, format); setNotice(`${format.toUpperCase()} downloaded.`); }
    catch (error) { setNotice(error?.message || 'Export failed.'); }
    finally { setBusy(''); }
  });
  const chooseFont = async (file) => {
    if (!file) return;
    gated('studio.uploadFont', async () => {
      setBusy('Loading local font…'); setNotice('');
      try {
        const id = await uploadFont(file);
        const local = getFonts().find(entry => entry.id === id);
        selectFont({ font: id, weight: local.weights[0], style: local.style });
        setNotice(`${file.name} loaded on this device.`);
      }
      catch (error) { setNotice(error?.message || 'Font could not be loaded.'); }
      finally { setBusy(''); if (fileRef.current) fileRef.current.value = ''; }
    });
  };
  const removeLocal = async (id) => {
    await removeFont(id);
    if (design.font === id) {
      const fallback = entries.find((entry) => entry.id === (design.side === 'ar' ? 'Amiri' : 'Source Sans 3')) || entries.find((entry) => !entry.fileName);
      if (fallback) setDesign((previous) => ({ ...previous, font: fallback.id, weight: 400, style: 'normal', axes: {} }));
    }
    setNotice('Local font removed from this browser.');
  };
  const selectFont = ({ font: id, weight, style, axes = {} }) => { setDesign((previous) => ({ ...previous, font: id, weight, style, axes })); setNotice(''); };
  const changeSide = (nextSide) => {
    if (nextSide === design.side) return;
    update('side', nextSide); setActiveGlyph(nextSide === 'ar' ? 'ا' : 'A'); onSideChange(nextSide); setNotice(nextSide === 'ar' ? 'Arabic direction selected.' : 'English direction selected.');
  };
  const save = () => { try { saveBoard(design); setNotice('Saved to your board.'); } catch (error) { setNotice(error?.message || 'Could not save this board.'); } };
  const directionPoint = (event) => {
    const rect = sheetRef.current?.getBoundingClientRect();
    if (!rect || !dragRef.current) return;
    const scaleX = 800 / rect.width; const scaleY = 500 / rect.height;
    update('dx', Math.max(-800, Math.min(800, dragRef.current.dx + (event.clientX - dragRef.current.x) * scaleX)));
    update('dy', Math.max(-500, Math.min(500, dragRef.current.dy + (event.clientY - dragRef.current.y) * scaleY)));
  };
  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, dx: design.dx || 0, dy: design.dy || 0 };
  };
  const onPointerMove = (event) => { if (dragRef.current) directionPoint(event); };
  const onPointerUp = (event) => { if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); dragRef.current = null; };
  const nudge = (axis, amount) => update(axis, Math.max(axis === 'dx' ? -800 : -500, Math.min(axis === 'dx' ? 800 : 500, (design[axis] || 0) + amount)));

  return (
    <section id="studio" aria-labelledby="studio-title">
      <header className="studio-heading"><div><p className="kicker">Practice / 01</p><h1 id="studio-title">The type studio<span>.</span></h1></div><button type="button" className="btn studio-save" onClick={save}>Save to my board <span aria-hidden="true">↗</span></button></header>
      <div className="studio-layout"><div className="studio-workspace">
        <div className="studio-preview">
        <div className="studio-sheet-wrap"><div className="studio-sheet" ref={sheetRef} aria-label="Live typography sheet">
          <canvas ref={canvasRef} className="studio-canvas" aria-label="Rendered typography specimen" />
          {missingLocal && <div className="studio-missing-font"><b>Local font unavailable</b><span>Reselect the font file to restore this board’s appearance.</span><button type="button" onClick={() => fileRef.current?.click()}>Reselect font</button></div>}
          {fontError && !missingLocal && <div className="studio-font-error" role="alert"><b>Font could not be loaded</b><span>{fontError}</span><button type="button" onClick={loadSelected}>Retry font load</button></div>}
          {busy === 'Loading font…' && <div className="studio-loading" role="status">Loading {font?.name || design.font}…</div>}
          {overflow && <span className="studio-clipped">Clipped to sheet · reduce size or text</span>}
          <button type="button" className="studio-drag-handle" aria-label="Drag specimen to reposition" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={(event) => { const moves = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }; const move = moves[event.key]; if (move) { event.preventDefault(); nudge('dx', move[0]); nudge('dy', move[1]); } }}>Move ↕</button>
        </div><div className="studio-sheet-caption"><span>SPECIMEN / 800 × 500</span><span>{font?.name || design.font} · {design.weight}</span></div></div>
        <div className="studio-mobile-tabs" role="tablist" aria-label="Studio controls"><button type="button" role="tab" aria-selected={tab === 'type'} onClick={() => setTab('type')}>Type settings</button><button type="button" role="tab" aria-selected={tab === 'glyphs'} onClick={() => setTab('glyphs')}>Glyph drawer</button></div>
        </div>
        <div className="studio-editor">
          <label htmlFor="studio-text" className="studio-label"><span>Your text</span><span>{design.text.length.toLocaleString()} / 10,000</span></label>
          <textarea id="studio-text" ref={textareaRef} value={design.text} maxLength={10000} lang={design.side === 'ar' ? 'ar' : 'en'} dir={design.side === 'ar' ? 'rtl' : 'ltr'} style={{ fontFamily: loaded?.family || undefined, fontWeight: design.weight, fontStyle: design.style || 'normal' }} onChange={(event) => { update('text', event.target.value); rangeRef.current = { start: event.target.selectionStart, end: event.target.selectionEnd }; }} onSelect={rememberSelection} onKeyUp={rememberSelection} onMouseUp={rememberSelection} spellCheck="false" />
          <div className="studio-control-tabs" role="tablist" aria-label="Edit specimen"><button type="button" role="tab" aria-selected={tab === 'type'} onClick={() => setTab('type')}>Settings</button><button type="button" role="tab" aria-selected={tab === 'glyphs'} onClick={() => setTab('glyphs')}>Glyphs</button></div>
          <div hidden={tab !== 'type'} className="studio-settings" role="tabpanel">
            <div className="studio-side-switch" role="group" aria-label="Specimen language"><button type="button" aria-pressed={design.side === 'en'} onClick={() => changeSide('en')}>English</button><button type="button" aria-pressed={design.side === 'ar'} onClick={() => changeSide('ar')}>العربية</button></div>
            <FontPicker entries={entries} value={design} side={design.side || 'en'} onChange={selectFont} onAdd={() => gated('studio.uploadFont', () => fileRef.current?.click())} onRemove={removeLocal} />
            {font?.axes.map(axis => {
              const isWeight = axis.tag === 'wght';
              const value = isWeight ? design.weight : design.axes?.[axis.tag] ?? axis.default;
              return <label className="studio-field" key={axis.tag}>
                <span>{isWeight ? 'Weight (wght)' : axis.tag} <b>{value}</b></span>
                <input type="range" min={axis.min} max={axis.max} step={isWeight ? 1 : 0.01} value={value}
                  onChange={event => {
                    const next = Number(event.target.value);
                    setDesign(previous => ({ ...previous, weight: isWeight ? next : previous.weight,
                      axes: { ...previous.axes, [axis.tag]: next } }));
                  }} />
              </label>;
            })}
            {!font?.axes.some(axis => axis.tag === 'wght') && <label className="studio-field"><span>Weight</span><select value={weights.includes(design.weight) ? design.weight : weights[0]} onChange={(event) => update('weight', Number(event.target.value))}>{weights.map((weight) => <option key={weight} value={weight}>{weight}</option>)}</select></label>}
            <label className="studio-field"><span>Style</span><select value={design.style || 'normal'} onChange={(event) => update('style', event.target.value)}><option value="normal">Upright</option><option value="italic">Italic</option></select></label>
            <label className="studio-field"><span>Size <b>{design.size}px</b></span><input type="range" min="12" max="180" step="1" value={design.size} onChange={(event) => update('size', Number(event.target.value))} /></label>
            <label className="studio-field"><span>Tracking <b>{design.tracking}px</b></span><input type="range" min="-4" max="24" step="0.5" value={design.tracking} onChange={(event) => update('tracking', Number(event.target.value))} /></label>
            <label className="studio-field"><span>Leading <b>{design.leading.toFixed(2)}</b></span><input type="range" min="0.8" max="2" step="0.05" value={design.leading} onChange={(event) => update('leading', Number(event.target.value))} /></label>
            <label className="studio-field"><span>Alignment</span><select value={design.align} onChange={(event) => update('align', event.target.value)}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
            <label className="studio-field"><span>Case</span><select value={design.casing} onChange={(event) => update('casing', event.target.value)}><option value="none">As typed</option><option value="uppercase">Uppercase</option><option value="lowercase">Lowercase</option></select></label>
            <label className="studio-toggle"><input type="checkbox" checked={design.guides} onChange={(event) => update('guides', event.target.checked)} /><span>Show baseline & x-height guides</span></label>
            <DirectionDial angle={design.angle || 0} onChange={(angle) => update('angle', angle)} onNudge={nudge} onCenter={() => { update('dx', 0); update('dy', 0); }} />
            <div className="studio-upload"><div><b>Use a local font</b><small>TTF, OTF, WOFF, or WOFF2 · stays on this device</small></div><button type="button" className="studio-quiet-button" onClick={() => gated('studio.uploadFont', () => fileRef.current?.click())}>Add a font</button><input ref={fileRef} type="file" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" hidden onChange={(event) => chooseFont(event.target.files?.[0])} /></div>
            <p className="studio-personal-note">Font files stay in this browser. You are responsible for the licence of files you add.</p>
          </div>
          {tab === 'glyphs' && <div className="studio-glyph-panel" role="tabpanel"><div className="studio-glyph-heading"><div><p className="kicker">Character / Unicode</p><h2>{currentGlyphName}</h2></div><code>U+{activeGlyph.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}</code></div><div className="studio-glyph-grid" lang={design.side === 'ar' ? 'ar' : undefined} dir={design.side === 'ar' ? 'rtl' : 'ltr'} style={{ fontFamily: loaded?.family || undefined, fontWeight: design.weight }}>{glyphList.map((glyph) => <button type="button" key={glyph} aria-label={`Insert ${design.side === 'ar' ? arabicGlyphName(glyph) : glyphName(glyph)}, U+${glyph.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`} onMouseEnter={() => setActiveGlyph(glyph)} onFocus={() => setActiveGlyph(glyph)} onClick={() => insertGlyph(glyph)}>{glyph === ' ' ? '␠' : glyph}</button>)}</div><p className="studio-glyph-hint">Select text in the editor, then choose a character to replace it.</p>{missingLocal && <button type="button" className="studio-quiet-button" onClick={() => fileRef.current?.click()}>Reselect missing font</button>}</div>}
          <div className="studio-export"><span className="studio-export-label">Export sheet / 2×</span><button type="button" onClick={() => exportAs('svg')}>SVG <span aria-hidden="true">↗</span></button><button type="button" onClick={() => exportAs('png')}>PNG <span aria-hidden="true">↗</span></button></div>
          <div className="studio-feedback" aria-live="polite">{busy || fontError || notice || (overflow ? 'Preview clipped at the sheet edge. Exports need to fit.' : '')}</div>
        </div>
      </div></div>
    </section>
  );
}

function DirectionDial({ angle, onChange, onNudge, onCenter }) {
  return <div className="studio-direction"><div className="studio-direction-heading"><span>Direction · {angle}°</span><button type="button" onClick={() => onChange(0)}>Reset</button></div><div id="direction-dial" className="studio-direction-dial" role="group" aria-label="Text direction" style={{ '--needle-angle': `${angle}deg` }}>
    {stops.map((stop) => <button type="button" key={stop} aria-label={`Rotate ${stop} degrees`} aria-pressed={angle === stop} style={{ '--dial-angle': `${stop}deg` }} onClick={() => onChange(stop)}>{stop === 0 ? '↑' : '•'}</button>)}
  </div><div className="studio-nudges"><button type="button" aria-label="Move up" onClick={() => onNudge('dy', -10)}>↑</button><button type="button" aria-label="Move left" onClick={() => onNudge('dx', -10)}>←</button><button type="button" aria-label="Move down" onClick={() => onNudge('dy', 10)}>↓</button><button type="button" aria-label="Move right" onClick={() => onNudge('dx', 10)}>→</button></div><div className="studio-offset-nudges"><button type="button" onClick={onCenter}>Center specimen</button></div></div>;
}
