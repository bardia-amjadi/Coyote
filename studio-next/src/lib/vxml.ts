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
export const isContainer = (n: VNode) => n.tag === 'StackPanel' || n.tag === 'Window';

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
export const TOOLBOX: { tag: string; label: string; attrs: [string, string][] }[] = [
  { tag: 'Label', label: 'Label', attrs: [['text', 'Label']] },
  { tag: 'Button', label: 'Button', attrs: [['text', 'Button'], ['onClick', 'OnClick']] },
  { tag: 'TextBox', label: 'TextBox', attrs: [['text', '$Model.Text']] },
  { tag: 'CheckBox', label: 'CheckBox', attrs: [['text', 'Check me'], ['checked', '$Model.Checked']] },
  { tag: 'StackPanel', label: 'StackPanel', attrs: [['orientation', 'vertical'], ['spacing', '8']] },
];
