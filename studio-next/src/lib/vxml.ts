// A small XML tree for Vision windows (windows/*.xml): parse, edit, write back. Keeps comments and blank lines; attribute values stay as written (entities are only decoded for display).
export interface VNode {
  id: number;
  tag: string; // '#comment' for comments
  attrs: [string, string][];
  children: VNode[];
  text?: string; // comment text
  blankBefore?: boolean;
}

let nextId = 1;
export const newNode = (tag: string, attrs: [string, string][] = [], children: VNode[] = []): VNode => ({ id: nextId++, tag, attrs, children });

export class XmlError extends Error {}

export function parseXml(src: string): { prolog: string; root: VNode } {
  let i = 0;
  let prolog = '';
  const err = (m: string) => { const line = src.slice(0, i).split('\n').length; return new XmlError(`${m} (line ${line})`); };
  const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
  const name = () => { const m = /^[A-Za-z_][\w.:-]*/.exec(src.slice(i)); if (!m) throw err('a name was expected'); i += m[0].length; return m[0]; };
  const attrs = (): [string, string][] => {
    const out: [string, string][] = [];
    for (;;) {
      ws();
      if (src[i] === '/' || src[i] === '>' || i >= src.length) return out;
      const n = name();
      ws();
      if (src[i] !== '=') throw err(`'=' expected after ${n}`);
      i++; ws();
      const q = src[i];
      if (q !== '"' && q !== "'") throw err('a quoted value was expected');
      const end = src.indexOf(q, i + 1);
      if (end < 0) throw err('unterminated attribute value');
      out.push([n, src.slice(i + 1, end)]);
      i = end + 1;
    }
  };
  const element = (): VNode => {
    i++; // <
    const node = newNode(name());
    node.attrs = attrs();
    if (src.startsWith('/>', i)) { i += 2; return node; }
    if (src[i] !== '>') throw err('> expected');
    i++;
    children(node);
    return node;
  };
  const children = (parent: VNode) => {
    let blank = false;
    for (;;) {
      const startWs = i;
      ws();
      const lines = src.slice(startWs, i).split('\n').length - 1;
      blank = lines >= 2;
      if (i >= src.length) throw err(`<${parent.tag}> is not closed`);
      if (src.startsWith('<!--', i)) {
        const end = src.indexOf('-->', i + 4);
        if (end < 0) throw err('unterminated comment');
        const c = newNode('#comment');
        c.text = src.slice(i + 4, end);
        c.blankBefore = blank;
        parent.children.push(c);
        i = end + 3;
      } else if (src.startsWith('</', i)) {
        i += 2;
        const n = name();
        if (n !== parent.tag) throw err(`</${n}> does not match <${parent.tag}>`);
        ws();
        if (src[i] !== '>') throw err('> expected');
        i++;
        return;
      } else if (src[i] === '<') {
        const el = element();
        el.blankBefore = blank;
        parent.children.push(el);
      } else {
        const end = src.indexOf('<', i);
        if (src.slice(i, end < 0 ? src.length : end).trim()) throw err('text between elements is not used in Vision windows');
        i = end < 0 ? src.length : end;
      }
    }
  };
  ws();
  if (src.startsWith('<?', i)) { const e = src.indexOf('?>', i); if (e < 0) throw err('unterminated <?xml'); prolog = src.slice(i, e + 2); i = e + 2; ws(); }
  while (src.startsWith('<!--', i)) { const e = src.indexOf('-->', i); if (e < 0) throw err('unterminated comment'); prolog += (prolog ? '\n' : '') + src.slice(i, e + 3); i = e + 3; ws(); }
  if (src[i] !== '<') throw err('the file has no root element');
  const root = element();
  return { prolog, root };
}

export function serializeXml(doc: { prolog: string; root: VNode }, indent = '    '): string {
  const out: string[] = [];
  if (doc.prolog) out.push(doc.prolog);
  const w = (n: VNode, depth: number) => {
    const pad = indent.repeat(depth);
    if (n.blankBefore && out.length) out.push('');
    if (n.tag === '#comment') { out.push(`${pad}<!--${n.text ?? ''}-->`); return; }
    const a = n.attrs.map(([k, v]) => ` ${k}="${v}"`).join('');
    if (!n.children.length) { out.push(`${pad}<${n.tag}${a} />`); return; }
    out.push(`${pad}<${n.tag}${a}>`);
    for (const c of n.children) w(c, depth + 1);
    out.push(`${pad}</${n.tag}>`);
  };
  w(doc.root, 0);
  return out.join('\n') + '\n';
}

export const decodeEntities = (s: string) =>
  s.replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
export const encodeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const getAttr = (n: VNode, k: string): string | undefined => n.attrs.find(([a]) => a === k)?.[1];
export function setAttr(n: VNode, k: string, rawValue: string | null) {
  const i = n.attrs.findIndex(([a]) => a === k);
  if (rawValue === null || rawValue === '') { if (i >= 0) n.attrs.splice(i, 1); return; }
  if (i >= 0) n.attrs[i][1] = rawValue; else n.attrs.push([k, rawValue]);
}

export function findNode(root: VNode, id: number): VNode | null {
  if (root.id === id) return root;
  for (const c of root.children) { const f = findNode(c, id); if (f) return f; }
  return null;
}
export function findParent(root: VNode, id: number): VNode | null {
  for (const c of root.children) { if (c.id === id) return root; const f = findParent(c, id); if (f) return f; }
  return null;
}
export const isContainer = (n: VNode) => n.tag === 'StackPanel' || n.tag === 'Card' || n.tag === 'Window';

export function removeNode(root: VNode, id: number): boolean {
  const p = findParent(root, id);
  if (!p) return false;
  p.children = p.children.filter((c) => c.id !== id);
  return true;
}

/** Moves a node to `index` of `parentId` (index counts the target's children after removal). */
export function moveNode(root: VNode, id: number, parentId: number, index: number): boolean {
  const node = findNode(root, id);
  const target = findNode(root, parentId);
  if (!node || !target || node === root || !isContainer(target)) return false;
  if (findNode(node, parentId)) return false; // cannot move a node into itself
  removeNode(root, id);
  target.children.splice(Math.max(0, Math.min(index, target.children.length)), 0, node);
  return true;
}

export function nudge(root: VNode, id: number, delta: -1 | 1): boolean {
  const p = findParent(root, id);
  if (!p) return false;
  const i = p.children.findIndex((c) => c.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= p.children.length) return false;
  [p.children[i], p.children[j]] = [p.children[j], p.children[i]];
  return true;
}

export function cloneNode(n: VNode): VNode {
  return { ...n, id: nextId++, attrs: n.attrs.map(([a, b]) => [a, b] as [string, string]), children: n.children.map(cloneNode), blankBefore: false };
}

/** The default look of each control a person can add from the toolbox. */
export const TOOLBOX: { tag: string; label: string; group: string; attrs: [string, string][] }[] = [
  { tag: 'Label', label: 'Label', group: 'Text', attrs: [['text', 'Label']] },
  { tag: 'Button', label: 'Button', group: 'Text', attrs: [['text', 'Button'], ['onClick', 'OnClick']] },
  { tag: 'TextBox', label: 'TextBox', group: 'Input', attrs: [['text', '$Model.Text']] },
  { tag: 'TextBox', label: 'Password box', group: 'Input', attrs: [['password', 'true'], ['text', '']] },
  { tag: 'TextBox', label: 'Memo (multi-line)', group: 'Input', attrs: [['multiline', 'true'], ['text', ''], ['height', '100']] },
  { tag: 'CheckBox', label: 'CheckBox', group: 'Input', attrs: [['text', 'Check me'], ['checked', '$Model.Checked']] },
  { tag: 'RadioButton', label: 'RadioButton', group: 'Input', attrs: [['text', 'Option'], ['group', 'group1']] },
  { tag: 'ComboBox', label: 'ComboBox', group: 'Input', attrs: [['items', 'One, Two, Three'], ['selected', '0'], ['onSelect', 'OnSelect']] },
  { tag: 'ListBox', label: 'ListBox', group: 'Input', attrs: [['items', 'One, Two, Three'], ['height', '90'], ['onSelect', 'OnSelect']] },
  { tag: 'Slider', label: 'Slider', group: 'Input', attrs: [['min', '0'], ['max', '100'], ['value', '$Model.Value'], ['onChange', 'OnChange']] },
  { tag: 'ProgressBar', label: 'ProgressBar', group: 'Display', attrs: [['min', '0'], ['max', '100'], ['value', '$Model.Progress']] },
  { tag: 'Separator', label: 'Separator', group: 'Display', attrs: [] },
  { tag: 'StackPanel', label: 'StackPanel', group: 'Layout', attrs: [['orientation', 'vertical'], ['spacing', '8']] },
  { tag: 'Card', label: 'Card', group: 'Layout', attrs: [['orientation', 'vertical'], ['spacing', '8']] },
];

export type AttrKind = 'text' | 'int' | 'bool' | 'color' | 'enum' | 'handler';
export interface AttrSpec { name: string; kind: AttrKind; options?: string[]; hint?: string }
const COMMON: AttrSpec[] = [
  { name: 'id', kind: 'text', hint: 'name used from code: window.Find("id")' }, { name: 'width', kind: 'text', hint: 'pixels or stretch' }, { name: 'height', kind: 'int' }, { name: 'margin', kind: 'int' },
  { name: 'align', kind: 'enum', options: ['left', 'center', 'right', 'stretch'] }, { name: 'color', kind: 'color' }, { name: 'background', kind: 'color' },
  { name: 'fontSize', kind: 'int' }, { name: 'bold', kind: 'bool' }, { name: 'visible', kind: 'text', hint: 'true, false or $Model.Name' }, { name: 'enabled', kind: 'text', hint: 'true, false or $Model.Name' },
  { name: 'attach', kind: 'text', hint: 'ids of controls handed to the handler' },
];
const FOCUS: AttrSpec[] = [{ name: 'onFocus', kind: 'handler' }, { name: 'onBlur', kind: 'handler' }];
export const ATTRS_BY_TAG: Record<string, AttrSpec[]> = {
  Label: [{ name: 'text', kind: 'text' }, { name: 'valign', kind: 'enum', options: ['top', 'middle'] }, { name: 'onClick', kind: 'handler' }, { name: 'onDoubleClick', kind: 'handler' }, ...COMMON],
  Button: [{ name: 'text', kind: 'text' }, { name: 'style', kind: 'enum', options: ['primary', 'secondary'] }, { name: 'onClick', kind: 'handler' }, ...FOCUS, ...COMMON],
  TextBox: [{ name: 'text', kind: 'text' }, { name: 'multiline', kind: 'bool' }, { name: 'password', kind: 'bool' }, { name: 'readonly', kind: 'bool' }, { name: 'onChange', kind: 'handler' }, { name: 'onKeyDown', kind: 'handler' }, ...FOCUS, ...COMMON],
  CheckBox: [{ name: 'text', kind: 'text' }, { name: 'checked', kind: 'text', hint: 'true, false or $Model.Name' }, { name: 'onChange', kind: 'handler' }, { name: 'onClick', kind: 'handler' }, ...FOCUS, ...COMMON],
  RadioButton: [{ name: 'text', kind: 'text' }, { name: 'group', kind: 'text', hint: 'radio buttons with the same group exclude each other' }, { name: 'checked', kind: 'text' }, { name: 'onChange', kind: 'handler' }, ...FOCUS, ...COMMON],
  ComboBox: [{ name: 'items', kind: 'text', hint: 'comma separated, or <Item> children' }, { name: 'selected', kind: 'text', hint: 'index or $Model.Name' }, { name: 'onSelect', kind: 'handler' }, ...FOCUS, ...COMMON],
  ListBox: [{ name: 'items', kind: 'text', hint: 'comma separated, or <Item> children' }, { name: 'selected', kind: 'text' }, { name: 'onSelect', kind: 'handler' }, { name: 'onDoubleClick', kind: 'handler' }, ...FOCUS, ...COMMON],
  Slider: [{ name: 'min', kind: 'int' }, { name: 'max', kind: 'int' }, { name: 'value', kind: 'text', hint: 'number or $Model.Name' }, { name: 'onChange', kind: 'handler' }, ...FOCUS, ...COMMON],
  ProgressBar: [{ name: 'min', kind: 'int' }, { name: 'max', kind: 'int' }, { name: 'value', kind: 'text', hint: 'number or $Model.Name' }, ...COMMON],
  Separator: [...COMMON],
  StackPanel: [{ name: 'orientation', kind: 'enum', options: ['vertical', 'horizontal'] }, { name: 'spacing', kind: 'int' }, { name: 'padding', kind: 'int' }, ...COMMON],
  Card: [{ name: 'orientation', kind: 'enum', options: ['vertical', 'horizontal'] }, { name: 'spacing', kind: 'int' }, { name: 'padding', kind: 'int' }, ...COMMON],
};

export const DESIGNS = ['Default', 'Material', 'Dark', 'Light', 'Ocean', 'Forest', 'Rose'] as const;
/** How the designer paints each design (mirrors vision/VisionUI/src/design.coy). */
export const DESIGN_LOOK: Record<string, { bg: string; fg: string; accent: string; surface: string; muted: string; secondary: string; secondaryText: string; font: string }> = {
  Default: { bg: '#f0f0f0', fg: '#1a1a1a', accent: '#0f6cbd', surface: '#ffffff', muted: '#666666', secondary: '#e1e1e1', secondaryText: '#1a1a1a', font: 'Segoe UI, system-ui, sans-serif' },
  Material: { bg: '#fafafa', fg: '#212121', accent: '#6200ee', surface: '#ffffff', muted: '#757575', secondary: '#ede7f6', secondaryText: '#4b00b5', font: 'Segoe UI, system-ui, sans-serif' },
  Dark: { bg: '#1e1e1e', fg: '#f0f0f0', accent: '#0e639c', surface: '#2d2d2d', muted: '#a0a0a0', secondary: '#3a3a3a', secondaryText: '#f0f0f0', font: 'Segoe UI, system-ui, sans-serif' },
  Light: { bg: '#f5f7fa', fg: '#1f2933', accent: '#2563eb', surface: '#ffffff', muted: '#6b7280', secondary: '#e0e7ff', secondaryText: '#1e40af', font: 'Segoe UI, system-ui, sans-serif' },
  Ocean: { bg: '#0f2a3f', fg: '#e6f1f8', accent: '#14b8a6', surface: '#16384f', muted: '#8fb3c9', secondary: '#1f4a66', secondaryText: '#e6f1f8', font: 'Segoe UI, system-ui, sans-serif' },
  Forest: { bg: '#f1f7f2', fg: '#1b2e21', accent: '#2e7d32', surface: '#ffffff', muted: '#5f7a66', secondary: '#dcefdd', secondaryText: '#1b5e20', font: 'Segoe UI, system-ui, sans-serif' },
  Rose: { bg: '#fff5f7', fg: '#3b2530', accent: '#d6336c', surface: '#ffffff', muted: '#8a6572', secondary: '#fce4ec', secondaryText: '#9d174d', font: 'Segoe UI, system-ui, sans-serif' },
};
export const designOf = (importSrc: string | undefined) => {
  const m = /Designs\.(\w+)\s*$/.exec(importSrc ?? '');
  return m && DESIGN_LOOK[m[1]] ? m[1] : 'Default';
};
