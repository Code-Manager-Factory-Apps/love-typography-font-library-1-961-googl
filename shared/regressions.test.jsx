import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import FontPicker from '../features/library/FontPicker.jsx';
import { google } from './catalog';
import { SPECIMENS } from '../features/gallery/data';
import Learn from '../features/learn/Learn.jsx';
import { lessons } from '../features/learn/lessons.ts';
import Profile from '../features/profile/Profile.jsx';
import Studio from '../features/studio/Studio.jsx';
import { paint } from '../features/studio/render.ts';
import { loadFont } from './fonts';
import * as entitlements from './entitlements';
import { chooseLevel } from './levels';
import { exportJSON, isComplete, reset, saveBoard } from './storage';

vi.mock('./fonts', async (original) => ({ ...await original(), loadFont: vi.fn() }));

const design = { text: 'Type', font: 'Inter', size: 40, weight: 700, tracking: 0,
  leading: 1.2, casing: 'none', align: 'left', guides: false };
let root, ctx;
const find = (selector) => document.querySelector(selector);
const render = (view) => act(async () => { root.render(view); });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('localStorage', { setItem: vi.fn(), getItem: vi.fn() });
  reset();
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(find('#root'));
  loadFont.mockResolvedValue({ family: 'typolab-test' });
  ctx = { measureText: text => ({ width: text.length }), fillText: vi.fn() };
  for (const name of ['save','restore','beginPath','rect','clip','setTransform','fillRect']) ctx[name] = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
});
afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('keeps drill feedback out of the quiz and links to the correct level', async () => {
  await render(<Learn id="hierarchy" />);
  expect(document.querySelectorAll('.drill-pair > span')).toHaveLength(6);
  expect(find('.lesson-back').hash).toBe('#learn/intermediate');
  const drill = lessons.find(item => item.id === 'hierarchy').drill;
  act(() => document.querySelectorAll('.drill-option')[drill.answer].click());
  act(() => find('.lesson-card .btn').click());
  expect(find('#quiz-title')).toBeTruthy();
  expect(find('.lesson-feedback')).toBeNull();
  await render(<Learn id="intermediate" />);
  expect(find('a[href="#learn/hierarchy"]')).toBeTruthy();
});

it('gates expert selection and direct routes', async () => {
  vi.spyOn(entitlements, 'checkEntitlement').mockReturnValue(false);
  expect(chooseLevel('Expert', vi.fn())).toBe(false);
  await render(<Learn id="grids" />);
  expect(find('#drill-title')).toBeNull();
});

it('requires both scores for completion', () => {
  expect([{ drill: 0, quiz: 100 }, { drill: 50, quiz: 0 }, { drill: 50, quiz: 50 }].filter(isComplete)).toHaveLength(1);
});

it('uses the loaded family in saved previews and glyphs and caps insertion', async () => {
  const id = saveBoard({ ...design, text: 'x'.repeat(10000) });
  await render(<Profile />);
  expect(find('.profile-board-sample').style.fontFamily).toBe('typolab-test');
  await render(<Studio boardId={id} />);
  act(() => find('.studio-control-tabs button:last-child').click());
  expect(find('.studio-glyph-grid').style.fontFamily).toBe('typolab-test');
  act(() => find('.studio-glyph-grid button').click());
  expect(find('#studio-text').value.length).toBe(10000);
  expect(find('.studio-feedback').textContent).toContain('10,000');
});

it('keeps the file picker available on the glyph tab', async () => {
  const id = saveBoard({ ...design, font: 'local-missing' });
  await render(<Studio boardId={id} />);
  act(() => find('.studio-control-tabs button:last-child').click());
  const click = vi.spyOn(find('.studio-upload input'), 'click');
  act(() => find('.studio-missing-font button').click());
  expect(click).toHaveBeenCalled();
});

it('keeps edited text when switching sides and exposes Arabic glyphs', async () => {
  const onSideChange = vi.fn();
  await render(<Studio side="en" onSideChange={onSideChange} />);
  const input = find('#studio-text');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'My specimen');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => find('.studio-side-switch button:last-child').click());
  expect(find('#studio-text').value).toBe('My specimen');
  expect(find('#studio-text').getAttribute('dir')).toBe('rtl');
  expect(onSideChange).toHaveBeenCalledWith('ar');
  act(() => find('.studio-control-tabs button:last-child').click());
  expect(find('.studio-glyph-grid').getAttribute('lang')).toBe('ar');
  expect(find('.studio-glyph-grid button[aria-label*="Arabic letter"]')).toBeTruthy();
});

it('sets all eight direction stops and supports keyboard sheet nudging', async () => {
  await render(<Studio />);
  for (const degrees of [0, 45, 90, 135, 180, 225, 270, 315]) {
    await act(async () => find(`#direction-dial button[aria-label="Rotate ${degrees} degrees"]`).click());
    expect(find(`#direction-dial button[aria-label="Rotate ${degrees} degrees"]`).getAttribute('aria-pressed')).toBe('true');
  }
  const handle = find('.studio-drag-handle');
  await act(async () => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
  act(() => find('.studio-save').click());
  expect(find('.studio-feedback').textContent).toContain('Saved');
  expect(find('#direction-dial')).toBeTruthy();
});

it('draws text even if the font request fails', async () => {
  loadFont.mockRejectedValueOnce(new Error('offline'));
  await paint(document.createElement('canvas'), design);
  expect(ctx.fillText).toHaveBeenCalled();
  expect(ctx.font).toContain('Arial');
});

it('keeps the backup URL live during the attached download click', () => {
  vi.useFakeTimers();
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:test', revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    expect(this.isConnected).toBe(true);
  });
  exportJSON();
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test');
});

it('keeps 1,961 unique families, 59 Arabic families and all gallery credits', () => {
  expect(new Set(google.map(entry => entry.id)).size).toBe(1961);
  expect(google.filter(entry => entry.subsets.includes('arabic'))).toHaveLength(59);
  expect(google.filter(entry => entry.adobe).map(entry => entry.url).sort()).toEqual(
    ['source-code-pro', 'source-sans', 'source-serif'].map(repo => 'https://github.com/adobe-fonts/' + repo));
  expect(SPECIMENS).toHaveLength(12);
  expect(SPECIMENS.every(item => item.creditUrl.startsWith('https://'))).toBe(true);
});

it('updates personal rows independently of script and catalogue counts', async () => {
  const local = { ...google[0], id: 'my-file', fileName: 'Private.ttf' };
  await render(<FontPicker entries={google} side="ar" />);
  expect(find('.picker-catalogue .picker-group-heading').textContent).toContain('59 families');
  await render(<FontPicker entries={[local, ...google]} side="en" />);
  expect(find('.picker-personal [data-id="my-file"]')).toBeTruthy();
  expect(find('.picker-catalogue [data-id="my-file"]')).toBeNull();
  expect(find('.picker-catalogue .picker-group-heading').textContent).toContain('1,961 families');
  await render(<FontPicker entries={google} />);
  expect(find('.picker-personal article')).toBeNull();
});

it('passes continuous weight and optical size through the picker', async () => {
  const onChange = vi.fn();
  await render(<FontPicker entries={google.filter(entry => entry.name === 'Source Serif 4')} onChange={onChange} />);
  for (const [tag, value] of [['wght', 537], ['opsz', 22]]) {
    const slider = find(`[aria-label="Source Serif 4 ${tag} axis"]`);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, value);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  act(() => find('.font-row-main').click());
  expect(onChange).toHaveBeenCalledWith({ font: 'Source Serif 4', style: 'normal', weight: 537, axes: { wght: 537, opsz: 22 } });
});

it('recovers deleted UUID fonts and protects Arabic joining in mixed samples', async () => {
  const id = saveBoard({ ...design, font: 'a037904f-d4f9-41b6-bf13-d308693328c6', text: 'Type سلام', tracking: 3 });
  await render(<Studio boardId={id} />);
  expect(find('.studio-missing-font')).toBeTruthy();
  await render(<Profile />);
  expect(find('.profile-board-sample').style.letterSpacing).toBe('normal');
});

it('retains the active face while additional characters load', async () => {
  const id = saveBoard(design);
  await render(<Studio boardId={id} />);
  loadFont.mockImplementationOnce(() => new Promise(() => {}));
  const input = find('#studio-text');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'Type Ω');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(input.style.fontFamily).toBe('typolab-test');
  expect(find('.studio-loading')).toBeNull();
});
