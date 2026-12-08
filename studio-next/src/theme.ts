// Theme engine: UI colors become CSS variables on <html>, the same data builds the Monaco theme "coyote-live".
import type { Settings } from './types';

export interface Theme {
  id: string;
  name: string;
  base: 'dark' | 'light';
  ui: Record<string, string>;
  syntax: Record<string, string>;
}

const SYNTAX_GROUPS: [string, string[]][] = [
  ['comment', ['comment']],
  ['keyword', ['keyword.declaration', 'keyword.modifier', 'keyword', 'constant.language']],
  ['control', ['keyword.control']],
  ['type', ['type', 'type.identifier', 'class', 'class.defaultLibrary', 'interface', 'enum', 'namespace']],
  ['function', ['entity.name.function', 'function', 'method']],
  ['variable', ['variable', 'variable.name', 'parameter']],
  ['property', ['variable.property', 'property']],
  ['string', ['string', 'string.char', 'string.lib']],
  ['escape', ['string.escape']],
  ['number', ['number', 'number.float']],
  ['operator', ['operator', 'delimiter']],
  ['invalid', ['invalid']],
];
export const SYNTAX_LABELS: Record<string, string> = {
  comment: 'Comments', keyword: 'Keywords', control: 'Control flow', type: 'Types and classes', function: 'Methods', variable: 'Variables', property: 'Properties',
  string: 'Strings', escape: 'String escapes', number: 'Numbers', operator: 'Operators', invalid: 'Invalid text',
};

export const THEMES: Theme[] = [
  {
    id: 'midnight', name: 'Midnight', base: 'dark',
    ui: { bg: '#13111c', rail: '#0f0d17', panel: '#181523', panel2: '#1e1b2c', raise: '#262237', hover: '#221f33', sel: '#2d2748', fg: '#e6e3f1', muted: '#9a95b3', faint: '#6a6585', border: '#2a2640',
      accent: '#8b6cff', accent2: '#c084fc', onAccent: '#ffffff', err: '#ff6b81', warn: '#f5b94b', ok: '#4ade80', info: '#60a5fa', editor: '#151220', status: '#1b1730', statusFg: '#cfc9ea', debug: '#c2410c' },
    syntax: { comment: '6c6a85', keyword: 'a78bfa', control: 'f472b6', type: '5eead4', function: 'fcd34d', variable: 'e6e3f1', property: '93c5fd', string: 'fdba74', escape: 'f9a8d4', number: '86efac', operator: '9a95b3', invalid: 'ff6b81' },
  },
  {
    id: 'light', name: 'Daylight', base: 'light',
    ui: { bg: '#f6f5fb', rail: '#ebe9f5', panel: '#fbfaff', panel2: '#f0eef9', raise: '#e4e1f3', hover: '#ebe8f8', sel: '#ddd6fb', fg: '#25223a', muted: '#625e80', faint: '#8c88a6', border: '#dcd8ee',
      accent: '#6d4aff', accent2: '#a855f7', onAccent: '#ffffff', err: '#d92d4b', warn: '#b7791f', ok: '#15803d', info: '#2563eb', editor: '#ffffff', status: '#6d4aff', statusFg: '#ffffff', debug: '#c2410c' },
    syntax: { comment: '8b88a3', keyword: '6d28d9', control: 'be185d', type: '0f766e', function: 'a16207', variable: '25223a', property: '1d4ed8', string: 'c2410c', escape: 'be185d', number: '15803d', operator: '625e80', invalid: 'd92d4b' },
  },
  {
    id: 'graphite', name: 'Graphite', base: 'dark',
    ui: { bg: '#1c1c1e', rail: '#161618', panel: '#212123', panel2: '#28282b', raise: '#323236', hover: '#2a2a2e', sel: '#3a3a40', fg: '#e4e4e7', muted: '#9a9aa3', faint: '#6b6b74', border: '#343438',
      accent: '#f0a04b', accent2: '#fbbf24', onAccent: '#1c1c1e', err: '#f87171', warn: '#fbbf24', ok: '#86efac', info: '#7dd3fc', editor: '#1a1a1c', status: '#2a2a2e', statusFg: '#d4d4d8', debug: '#b45309' },
    syntax: { comment: '7a7a85', keyword: 'f0a04b', control: 'f28b82', type: '8fd3c0', function: 'e8d890', variable: 'e4e4e7', property: 'a9c8e6', string: 'b5d48b', escape: 'f0a04b', number: 'd9a8d0', operator: '9a9aa3', invalid: 'f87171' },
  },
  {
    id: 'ocean', name: 'Ocean', base: 'dark',
    ui: { bg: '#0b1620', rail: '#08111a', panel: '#0f1d2a', panel2: '#14263a', raise: '#1b324a', hover: '#16293d', sel: '#1f3d5c', fg: '#d6e4f0', muted: '#86a0b8', faint: '#566f86', border: '#1b3047',
      accent: '#38bdf8', accent2: '#2dd4bf', onAccent: '#04111a', err: '#fb7185', warn: '#fbbf24', ok: '#4ade80', info: '#60a5fa', editor: '#0a1620', status: '#0e2236', statusFg: '#b8d0e4', debug: '#c2410c' },
    syntax: { comment: '5f7b94', keyword: '7dd3fc', control: 'f0abfc', type: '5eead4', function: 'fde68a', variable: 'd6e4f0', property: 'a5b4fc', string: 'fdba74', escape: 'f9a8d4', number: 'a7f3d0', operator: '86a0b8', invalid: 'fb7185' },
  },
  {
    id: 'solarized', name: 'Solarized Dark', base: 'dark',
    ui: { bg: '#002b36', rail: '#00212b', panel: '#073642', panel2: '#0a3c49', raise: '#12495a', hover: '#0d4152', sel: '#14566b', fg: '#93a1a1', muted: '#7b9094', faint: '#586e75', border: '#0f4b5a',
      accent: '#268bd2', accent2: '#2aa198', onAccent: '#ffffff', err: '#dc322f', warn: '#b58900', ok: '#859900', info: '#268bd2', editor: '#002b36', status: '#073642', statusFg: '#93a1a1', debug: '#cb4b16' },
    syntax: { comment: '586e75', keyword: '859900', control: 'cb4b16', type: 'b58900', function: '268bd2', variable: '93a1a1', property: '2aa198', string: '2aa198', escape: 'cb4b16', number: 'd33682', operator: '93a1a1', invalid: 'dc322f' },
  },
  {
    id: 'contrast', name: 'High contrast', base: 'dark',
    ui: { bg: '#000000', rail: '#000000', panel: '#050505', panel2: '#0d0d0d', raise: '#1a1a1a', hover: '#161616', sel: '#2b2b2b', fg: '#ffffff', muted: '#d0d0d0', faint: '#a0a0a0', border: '#6fc3df',
      accent: '#ffd400', accent2: '#ffd400', onAccent: '#000000', err: '#ff5c5c', warn: '#ffd400', ok: '#5cff8a', info: '#6fc3df', editor: '#000000', status: '#000000', statusFg: '#ffffff', debug: '#ff7a00' },
    syntax: { comment: '7ca668', keyword: '569cd6', control: 'c586c0', type: '4ec9b0', function: 'dcdcaa', variable: '9cdcfe', property: '9cdcfe', string: 'ce9178', escape: 'd7ba7d', number: 'b5cea8', operator: 'ffffff', invalid: 'ff5c5c' },
  },
  {
    id: 'nord', name: 'Nord', base: 'dark',
    ui: { bg: '#2e3440', rail: '#272c36', panel: '#2b303b', panel2: '#323946', raise: '#3b4252', hover: '#353c4a', sel: '#434c5e', fg: '#e5e9f0', muted: '#a3adbf', faint: '#7b869a', border: '#3b4252',
      accent: '#88c0d0', accent2: '#81a1c1', onAccent: '#2e3440', err: '#bf616a', warn: '#ebcb8b', ok: '#a3be8c', info: '#81a1c1', editor: '#2b303b', status: '#3b4252', statusFg: '#d8dee9', debug: '#d08770' },
    syntax: { comment: '616e88', keyword: '81a1c1', control: 'b48ead', type: '8fbcbb', function: '88c0d0', variable: 'e5e9f0', property: 'd8dee9', string: 'a3be8c', escape: 'ebcb8b', number: 'b48ead', operator: '81a1c1', invalid: 'bf616a' },
  },
  {
    id: 'forest', name: 'Forest', base: 'dark',
    ui: { bg: '#121a15', rail: '#0d140f', panel: '#16201a', panel2: '#1b2820', raise: '#243428', hover: '#1e2c23', sel: '#2b4535', fg: '#dfeae2', muted: '#90a698', faint: '#5f7567', border: '#243428',
      accent: '#4ade80', accent2: '#a3e635', onAccent: '#08140c', err: '#fb7185', warn: '#fbbf24', ok: '#4ade80', info: '#67e8f9', editor: '#101812', status: '#17261c', statusFg: '#bcd4c2', debug: '#c2410c' },
    syntax: { comment: '5f7a68', keyword: '86efac', control: 'f9a8d4', type: '67e8f9', function: 'fde68a', variable: 'dfeae2', property: 'a7f3d0', string: 'fdba74', escape: 'f0abfc', number: 'bef264', operator: '90a698', invalid: 'fb7185' },
  },
  {
    id: 'rose', name: 'Rosé', base: 'light',
    ui: { bg: '#fdf6f6', rail: '#f6e9ea', panel: '#fffafa', panel2: '#f8ecee', raise: '#f0dcdf', hover: '#f6e6e8', sel: '#f3cfd6', fg: '#3b2530', muted: '#7d5a66', faint: '#a88793', border: '#ecd5d9',
      accent: '#d6336c', accent2: '#e8590c', onAccent: '#ffffff', err: '#c92a2a', warn: '#b7791f', ok: '#2f9e44', info: '#1c7ed6', editor: '#ffffff', status: '#d6336c', statusFg: '#ffffff', debug: '#c2410c' },
    syntax: { comment: 'a88793', keyword: 'c2255c', control: '9c36b5', type: '0b7285', function: 'a16207', variable: '3b2530', property: '1864ab', string: 'd9480f', escape: '9c36b5', number: '2b8a3e', operator: '7d5a66', invalid: 'c92a2a' },
  },
];

export const themeById = (id: string): Theme => THEMES.find((t) => t.id === id) ?? THEMES[0];

const hex = (s: string) => s.replace('#', '');
function mix(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
export const alpha = (c: string, a: number) => `rgba(${[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(',')},${a})`;

/** Monaco only understands #rrggbbaa, not rgba(). */
const hexA = (c: string, a: number) => c + Math.round(a * 255).toString(16).padStart(2, '0');

export function resolveTheme(s: Partial<Settings>): Theme {
  const t = themeById(String(s.theme ?? 'midnight'));
  const accent = typeof s.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.accentColor) ? s.accentColor : t.ui.accent;
  return { ...t, ui: { ...t.ui, accent, accent2: accent === t.ui.accent ? t.ui.accent2 : mix(accent, t.base === 'dark' ? '#ffffff' : '#000000', 0.25) } };
}

export function applyTheme(s: Partial<Settings>) {
  const t = resolveTheme(s);
  const r = document.documentElement;
  for (const [k, v] of Object.entries(t.ui)) r.style.setProperty(`--${k}`, v);
  r.style.setProperty('--accent-soft', alpha(t.ui.accent, t.base === 'dark' ? 0.18 : 0.14));
  r.style.setProperty('--accent-line', alpha(t.ui.accent, 0.55));
  r.style.setProperty('--shadow', t.base === 'dark' ? '0 10px 34px rgba(0,0,0,.45)' : '0 10px 30px rgba(60,50,120,.18)');
  r.style.setProperty('--scrim', t.base === 'dark' ? 'rgba(6,5,12,.6)' : 'rgba(40,35,70,.28)');
  r.dataset.theme = t.id;
  r.style.colorScheme = t.base;
  r.style.setProperty('--ui-size', `${s.uiFontSize ?? 13}px`);
  return t;
}

export function monacoTheme(t: Theme) {
  const rules: { token: string; foreground: string; fontStyle?: string }[] = [];
  for (const [group, toks] of SYNTAX_GROUPS) for (const tok of toks) rules.push({ token: tok, foreground: hex(t.syntax[group] ?? t.ui.fg), fontStyle: group === 'comment' ? 'italic' : undefined });
  const u = t.ui;
  return {
    base: (t.base === 'dark' ? 'vs-dark' : 'vs') as 'vs-dark' | 'vs',
    inherit: true,
    rules,
    colors: {
      'editor.background': u.editor, 'editor.foreground': u.fg, 'editorLineNumber.foreground': u.faint, 'editorLineNumber.activeForeground': u.muted,
      'editor.lineHighlightBackground': hexA(u.accent, 0.07), 'editor.lineHighlightBorder': '#00000000', 'editor.selectionBackground': hexA(u.accent, 0.3),
      'editor.inactiveSelectionBackground': hexA(u.accent, 0.16), 'editorCursor.foreground': u.accent2, 'editorIndentGuide.background1': hexA(u.fg, 0.07),
      'editorIndentGuide.activeBackground1': hexA(u.fg, 0.2), 'editorWidget.background': u.panel2, 'editorWidget.border': u.border, 'editorSuggestWidget.background': u.panel2,
      'editorSuggestWidget.border': u.border, 'editorSuggestWidget.selectedBackground': u.sel, 'editorHoverWidget.background': u.panel2, 'editorHoverWidget.border': u.border,
      'editorGutter.background': u.editor, 'scrollbarSlider.background': hexA(u.fg, 0.12), 'scrollbarSlider.hoverBackground': hexA(u.fg, 0.22), 'scrollbarSlider.activeBackground': hexA(u.accent, 0.45),
      'minimap.background': u.editor, 'editorBracketMatch.background': hexA(u.accent, 0.2), 'editorBracketMatch.border': hexA(u.accent, 0.6),
      'diffEditor.insertedTextBackground': hexA(u.ok, 0.16), 'diffEditor.removedTextBackground': hexA(u.err, 0.16), 'peekViewEditor.background': u.panel2, 'peekViewResult.background': u.panel,
      'editorStickyScroll.background': u.panel2, 'input.background': u.raise, 'focusBorder': u.accent,
    },
  };
}
