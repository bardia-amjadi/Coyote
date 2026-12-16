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
/** Elements that hold other controls (a Tabs holds <Tab> pages, which hold the controls). */
export const CONTAINERS = ['StackPanel', 'Card', 'Panel', 'Toolbar', 'StatusBar', 'GroupBox', 'Grid', 'DockPanel', 'WrapPanel', 'Tab', 'Window', 'SplitPanel', 'Menu', 'MenuItem', 'ContextMenu'];
export const isContainer = (n: VNode) => CONTAINERS.includes(n.tag);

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
export interface ToolSpec { tag: string; label: string; group: string; attrs: [string, string][]; kids?: { tag: string; attrs: [string, string][]; kids?: ToolSpec['kids'] }[] }
/** Makes the node (with its ready-made children) for a toolbox entry. */
export function buildTool(t: { tag: string; attrs: [string, string][]; kids?: ToolSpec['kids'] }): VNode {
  return newNode(t.tag, t.attrs.map(([a, b]) => [a, b] as [string, string]), (t.kids ?? []).map(buildTool));
}
export const TOOLBOX: ToolSpec[] = [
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
  { tag: 'ToggleButton', label: 'ToggleButton', group: 'Input', attrs: [['text', 'Toggle'], ['checked', '$Model.On'], ['onChange', 'OnChange']] },
  { tag: 'NumberBox', label: 'NumberBox', group: 'Input', attrs: [['text', '0'], ['onChange', 'OnChange']] },
  { tag: 'DatePicker', label: 'DatePicker', group: 'Input', attrs: [['text', '2026-01-01'], ['onChange', 'OnChange']] },
  { tag: 'TimePicker', label: 'TimePicker', group: 'Input', attrs: [['text', '09:30'], ['onChange', 'OnChange']] },
  { tag: 'Image', label: 'Image', group: 'Display', attrs: [['src', '~/images/logo.png'], ['width', '96'], ['height', '96']] },
  { tag: 'Chart', label: 'Chart', group: 'Display', attrs: [['type', 'bar'], ['data', '3,5,2,8,6'], ['width', '320'], ['height', '160']] },
  { tag: 'Link', label: 'Link', group: 'Text', attrs: [['text', 'Learn more'], ['onClick', 'OnClick']] },
  { tag: 'Heading', label: 'Heading', group: 'Text', attrs: [['text', 'Heading'], ['level', '1']] },
  { tag: 'Badge', label: 'Badge', group: 'Text', attrs: [['text', 'New']] },
  { tag: 'TextArea', label: 'TextArea', group: 'Input', attrs: [['text', ''], ['rows', '5']] },
  { tag: 'Table', label: 'Table', group: 'Data', attrs: [['id', 'table1'], ['height', '160'], ['onSelect', 'OnSelect']], kids: [
    { tag: 'Column', attrs: [['title', 'Name'], ['width', '140']] }, { tag: 'Column', attrs: [['title', 'Value'], ['width', '80']] },
    { tag: 'Row', attrs: [['cells', 'First,1']] }, { tag: 'Row', attrs: [['cells', 'Second,2']] }] },
  { tag: 'Tree', label: 'Tree', group: 'Data', attrs: [['id', 'tree1'], ['height', '160'], ['onSelect', 'OnSelect']], kids: [
    { tag: 'Node', attrs: [['text', 'Root']], kids: [{ tag: 'Node', attrs: [['text', 'Child']] }] }] },
  { tag: 'SplitPanel', label: 'SplitPanel', group: 'Layout', attrs: [['orientation', 'horizontal'], ['split', '30%'], ['height', '200']], kids: [
    { tag: 'Panel', attrs: [['orientation', 'vertical']] }, { tag: 'Panel', attrs: [['orientation', 'vertical']] }] },
  { tag: 'Menu', label: 'Menu bar', group: 'Window', attrs: [], kids: [
    { tag: 'MenuItem', attrs: [['text', '&File']], kids: [{ tag: 'MenuItem', attrs: [['id', 'open'], ['text', 'Open...'], ['shortcut', 'Ctrl+O'], ['onClick', 'OnOpen']] }, { tag: 'Separator', attrs: [] }, { tag: 'MenuItem', attrs: [['id', 'exit'], ['text', 'Exit'], ['onClick', 'OnExit']] }] }] },
  { tag: 'ContextMenu', label: 'Context menu', group: 'Window', attrs: [['name', 'menu1']], kids: [{ tag: 'MenuItem', attrs: [['id', 'copy'], ['text', 'Copy'], ['onClick', 'OnCopy']] }] },
  { tag: 'GroupBox', label: 'GroupBox', group: 'Layout', attrs: [['text', 'Group'], ['height', '80']] },
  { tag: 'Tabs', label: 'Tabs', group: 'Layout', attrs: [['height', '200']], kids: [{ tag: 'Tab', attrs: [['title', 'First']] }, { tag: 'Tab', attrs: [['title', 'Second']] }] },
  { tag: 'Grid', label: 'Grid', group: 'Layout', attrs: [['columns', '100,*'], ['rows', 'auto,auto'], ['gap', '8']], kids: [
    { tag: 'Label', attrs: [['text', 'Name'], ['row', '0'], ['col', '0']] }, { tag: 'TextBox', attrs: [['text', ''], ['row', '0'], ['col', '1']] },
    { tag: 'Label', attrs: [['text', 'Email'], ['row', '1'], ['col', '0']] }, { tag: 'TextBox', attrs: [['text', ''], ['row', '1'], ['col', '1']] }] },
  { tag: 'DockPanel', label: 'DockPanel', group: 'Layout', attrs: [['height', '240'], ['gap', '6']], kids: [
    { tag: 'Toolbar', attrs: [['dock', 'top']], kids: [{ tag: 'Button', attrs: [['text', 'Action'], ['width', '90']] }] },
    { tag: 'StatusBar', attrs: [['dock', 'bottom']], kids: [{ tag: 'Label', attrs: [['text', 'Ready']] }] },
    { tag: 'Panel', attrs: [['dock', 'fill']] }] },
  { tag: 'WrapPanel', label: 'WrapPanel', group: 'Layout', attrs: [['gap', '6']], kids: [{ tag: 'Badge', attrs: [['text', 'one']] }, { tag: 'Badge', attrs: [['text', 'two']] }, { tag: 'Badge', attrs: [['text', 'three']] }] },
  { tag: 'Toolbar', label: 'Toolbar', group: 'Layout', attrs: [['gap', '6']], kids: [{ tag: 'Button', attrs: [['text', 'New'], ['width', '80']] }, { tag: 'Spacer', attrs: [] }, { tag: 'Button', attrs: [['text', 'Save'], ['width', '80']] }] },
  { tag: 'StatusBar', label: 'StatusBar', group: 'Layout', attrs: [], kids: [{ tag: 'Label', attrs: [['text', 'Ready']] }] },
  { tag: 'Panel', label: 'Panel', group: 'Layout', attrs: [['orientation', 'vertical'], ['gap', '8']] },
  { tag: 'Spacer', label: 'Spacer', group: 'Layout', attrs: [] },
  { tag: 'StackPanel', label: 'StackPanel', group: 'Layout', attrs: [['orientation', 'vertical'], ['spacing', '8']] },
  { tag: 'Card', label: 'Card', group: 'Layout', attrs: [['orientation', 'vertical'], ['spacing', '8']] },
];

export type AttrKind = 'text' | 'int' | 'bool' | 'color' | 'enum' | 'handler';
export interface AttrSpec { name: string; kind: AttrKind; options?: string[]; hint?: string }
const COMMON: AttrSpec[] = [
  { name: 'id', kind: 'text', hint: 'name used from code: window.Find("id")' }, { name: 'width', kind: 'text', hint: 'pixels or stretch' }, { name: 'height', kind: 'int' }, { name: 'margin', kind: 'text', hint: '8 (all), 8,4 (horizontal,vertical) or left,top,right,bottom' },
  { name: 'minWidth', kind: 'int' }, { name: 'maxWidth', kind: 'int' }, { name: 'minHeight', kind: 'int' }, { name: 'maxHeight', kind: 'int' },
  { name: 'valign', kind: 'enum', options: ['top', 'center', 'bottom', 'stretch'] },
  { name: 'align', kind: 'enum', options: ['left', 'center', 'right', 'stretch'] }, { name: 'color', kind: 'color' }, { name: 'background', kind: 'color' },
  { name: 'fontSize', kind: 'int' }, { name: 'bold', kind: 'bool' }, { name: 'visible', kind: 'text', hint: 'true, false or $Model.Name' }, { name: 'enabled', kind: 'text', hint: 'true, false or $Model.Name' },
  { name: 'contextMenu', kind: 'text', hint: 'name of a <ContextMenu> shown on right click' }, { name: 'onContext', kind: 'handler', hint: 'the control was right-clicked' },
  { name: 'tooltip', kind: 'text', hint: 'shown when the mouse rests on the control' }, { name: 'attach', kind: 'text', hint: 'ids of controls handed to the handler' }, { name: 'tabIndex', kind: 'int', hint: 'keyboard order for Tab (1, 2, 3 ...)' },
];
const FOCUS: AttrSpec[] = [{ name: 'onFocus', kind: 'handler' }, { name: 'onBlur', kind: 'handler' }];
const KEYS: AttrSpec[] = [{ name: 'onEnter', kind: 'handler', hint: 'the Enter key was pressed in the control' }, { name: 'onEscape', kind: 'handler' }];
const VALIDATE: AttrSpec[] = [
  { name: 'required', kind: 'bool', hint: 'must not be empty' }, { name: 'minLength', kind: 'int' }, { name: 'maxLength', kind: 'int' },
  { name: 'pattern', kind: 'enum', options: ['email', 'digits', 'number', 'integer', 'letters', 'alnum'] },
  { name: 'error', kind: 'text', hint: 'message shown when a rule fails' }, { name: 'errorTarget', kind: 'text', hint: 'id of a Label that shows the message' },
];
const BOUND: AttrSpec[] = [
  { name: 'filter', kind: 'text', hint: 'text or $Model.Name: only rows that contain it' }, { name: 'filterColumn', kind: 'int', hint: 'column the filter looks at (default: all)' },
];
const CHECKS: AttrSpec[] = [{ name: 'onCheck', kind: 'handler', hint: 'became checked' }, { name: 'onUncheck', kind: 'handler', hint: 'became unchecked' }];
export const ATTRS_BY_TAG: Record<string, AttrSpec[]> = {
  Label: [{ name: 'text', kind: 'text' }, { name: 'onClick', kind: 'handler' }, { name: 'onDoubleClick', kind: 'handler' }, ...COMMON],
  Button: [{ name: 'text', kind: 'text' }, { name: 'style', kind: 'enum', options: ['primary', 'secondary'] }, { name: 'dialogResult', kind: 'int', hint: 'closes a ShowDialog window with this result' }, { name: 'default', kind: 'bool', hint: 'Enter in the window clicks this button' }, { name: 'cancel', kind: 'bool', hint: 'Escape in the window clicks this button' }, { name: 'onClick', kind: 'handler' }, ...FOCUS, ...COMMON],
  TextBox: [{ name: 'text', kind: 'text' }, { name: 'multiline', kind: 'bool' }, { name: 'password', kind: 'bool' }, { name: 'readonly', kind: 'bool' }, { name: 'onChange', kind: 'handler' }, { name: 'onKeyDown', kind: 'handler' }, ...VALIDATE, ...KEYS, ...FOCUS, ...COMMON],
  CheckBox: [{ name: 'text', kind: 'text' }, { name: 'checked', kind: 'text', hint: 'true, false or $Model.Name' }, { name: 'onChange', kind: 'handler' }, { name: 'onClick', kind: 'handler' }, ...CHECKS, ...FOCUS, ...COMMON],
  RadioButton: [{ name: 'text', kind: 'text' }, { name: 'group', kind: 'text', hint: 'radio buttons with the same group exclude each other' }, { name: 'checked', kind: 'text' }, { name: 'onChange', kind: 'handler' }, ...CHECKS, ...FOCUS, ...COMMON],
  ComboBox: [{ name: 'items', kind: 'text', hint: 'comma separated, <Item> children, or $Model.List (a BindingList)' }, ...BOUND, { name: 'selected', kind: 'text', hint: 'index or $Model.Name' }, { name: 'onSelect', kind: 'handler' }, ...KEYS, ...FOCUS, ...COMMON],
  ListBox: [{ name: 'items', kind: 'text', hint: 'comma separated, <Item> children, or $Model.List (a BindingList)' }, ...BOUND, { name: 'selected', kind: 'text' }, { name: 'onSelect', kind: 'handler' }, { name: 'onDoubleClick', kind: 'handler' }, ...FOCUS, ...COMMON],
  Slider: [{ name: 'min', kind: 'int' }, { name: 'max', kind: 'int' }, { name: 'value', kind: 'text', hint: 'number or $Model.Name' }, { name: 'onChange', kind: 'handler' }, ...FOCUS, ...COMMON],
  ProgressBar: [{ name: 'min', kind: 'int' }, { name: 'max', kind: 'int' }, { name: 'value', kind: 'text', hint: 'number or $Model.Name' }, ...COMMON],
  ToggleButton: [{ name: 'text', kind: 'text' }, { name: 'checked', kind: 'text', hint: 'true, false or $Model.Name' }, { name: 'onChange', kind: 'handler' }, ...CHECKS, ...FOCUS, ...COMMON],
  NumberBox: [{ name: 'text', kind: 'text' }, { name: 'min', kind: 'int' }, { name: 'max', kind: 'int' }, ...VALIDATE, { name: 'readonly', kind: 'bool' }, { name: 'onChange', kind: 'handler' }, ...KEYS, ...FOCUS, ...COMMON],
  DatePicker: [{ name: 'text', kind: 'text', hint: 'yyyy-MM-dd' }, { name: 'onChange', kind: 'handler' }, ...KEYS, ...FOCUS, ...COMMON],
  TimePicker: [{ name: 'text', kind: 'text', hint: 'HH:mm' }, { name: 'onChange', kind: 'handler' }, ...FOCUS, ...COMMON],
  SplitPanel: [{ name: 'orientation', kind: 'enum', options: ['horizontal', 'vertical'] }, { name: 'split', kind: 'text', hint: '30% (first pane) or pixels' }, { name: 'bar', kind: 'int', hint: 'width of the bar' }, { name: 'barColor', kind: 'color' }, ...COMMON],
  Menu: [],
  ContextMenu: [{ name: 'name', kind: 'text', hint: 'used by contextMenu="..." on a control' }],
  MenuItem: [{ name: 'id', kind: 'text' }, { name: 'text', kind: 'text', hint: '&File: & marks the access key' }, { name: 'shortcut', kind: 'text', hint: 'Ctrl+S, Ctrl+Shift+N, F5, Delete ...' }, { name: 'onClick', kind: 'handler' }, { name: 'check', kind: 'bool', hint: 'a click flips the check mark' }, { name: 'checked', kind: 'bool' }, { name: 'enabled', kind: 'bool' }],
  Image: [{ name: 'src', kind: 'text', hint: 'file; ~/ is the folder of appsettings.json' }, { name: 'fit', kind: 'enum', options: ['contain', 'stretch'] }, ...COMMON],
  Chart: [{ name: 'type', kind: 'enum', options: ['bar', 'line', 'area'] }, { name: 'data', kind: 'text', hint: 'whole numbers: 3,5,2,8 or $Model.Name' }, ...COMMON],
  Link: [{ name: 'text', kind: 'text' }, { name: 'onClick', kind: 'handler' }, ...COMMON],
  GroupBox: [{ name: 'text', kind: 'text' }, ...COMMON],
  Separator: [...COMMON],
  Heading: [{ name: 'text', kind: 'text' }, { name: 'level', kind: 'enum', options: ['1', '2', '3'] }, ...COMMON],
  Badge: [{ name: 'text', kind: 'text' }, ...COMMON],
  TextArea: [{ name: 'text', kind: 'text' }, { name: 'rows', kind: 'int', hint: 'visible lines' }, { name: 'readonly', kind: 'bool' }, { name: 'onChange', kind: 'handler' }, { name: 'onKeyDown', kind: 'handler' }, ...VALIDATE, ...KEYS, ...FOCUS, ...COMMON],
  Table: [{ name: 'items', kind: 'text', hint: '$Model.List: a BindingList (rows come from code)' }, ...BOUND, { name: 'selected', kind: 'text' }, { name: 'onSelect', kind: 'handler' }, { name: 'onDoubleClick', kind: 'handler' }, ...COMMON],
  Column: [{ name: 'title', kind: 'text' }, { name: 'width', kind: 'int' }],
  Row: [{ name: 'cells', kind: 'text', hint: 'comma separated, one per column' }],
  Tree: [{ name: 'checkboxes', kind: 'bool', hint: 'a check box on every node' }, ...CHECKS, { name: 'selected', kind: 'text' }, { name: 'onSelect', kind: 'handler' }, { name: 'onDoubleClick', kind: 'handler' }, ...COMMON],
  Node: [{ name: 'text', kind: 'text' }],
  Tabs: [{ name: 'selected', kind: 'text', hint: 'index of the open tab' }, { name: 'onSelect', kind: 'handler' }, ...COMMON],
  Tab: [{ name: 'title', kind: 'text' }],
  Grid: [{ name: 'columns', kind: 'text', hint: 'for example 100,*,2* or auto,*' }, { name: 'rows', kind: 'text', hint: 'for example auto,*' }, { name: 'gap', kind: 'int' }, { name: 'padding', kind: 'text' }, ...COMMON],
  DockPanel: [{ name: 'gap', kind: 'int' }, { name: 'padding', kind: 'text' }, ...COMMON],
  WrapPanel: [{ name: 'gap', kind: 'int' }, { name: 'padding', kind: 'text' }, ...COMMON],
  Toolbar: [{ name: 'gap', kind: 'int' }, { name: 'padding', kind: 'text' }, ...COMMON],
  StatusBar: [{ name: 'gap', kind: 'int' }, { name: 'padding', kind: 'text' }, ...COMMON],
  Panel: [{ name: 'orientation', kind: 'enum', options: ['vertical', 'horizontal'] }, { name: 'gap', kind: 'int' }, { name: 'padding', kind: 'text' }, ...COMMON],
  Spacer: [{ name: 'weight', kind: 'int' }, { name: 'width', kind: 'int' }, { name: 'height', kind: 'int' }],
  StackPanel: [{ name: 'orientation', kind: 'enum', options: ['vertical', 'horizontal'] }, { name: 'spacing', kind: 'int' }, { name: 'padding', kind: 'text', hint: '12 (all), 12,6 or left,top,right,bottom' }, ...COMMON],
  Card: [{ name: 'orientation', kind: 'enum', options: ['vertical', 'horizontal'] }, { name: 'spacing', kind: 'int' }, { name: 'padding', kind: 'text', hint: '12 (all), 12,6 or left,top,right,bottom' }, ...COMMON],
};
/** Properties that depend on where a control sits: grid cell, dock side, stretch weight. */
export function contextAttrs(parentTag: string | undefined): AttrSpec[] {
  if (parentTag === 'Grid') return [{ name: 'row', kind: 'int' }, { name: 'col', kind: 'int' }, { name: 'rowSpan', kind: 'int' }, { name: 'colSpan', kind: 'int' }];
  if (parentTag === 'DockPanel') return [{ name: 'dock', kind: 'enum', options: ['top', 'bottom', 'left', 'right', 'fill'] }];
  if (parentTag && ['StackPanel', 'Card', 'Panel', 'Toolbar', 'StatusBar', 'GroupBox', 'Tab'].includes(parentTag)) return [{ name: 'weight', kind: 'int', hint: 'share of the free space (0 = natural size)' }];
  return [];
}

export const DESIGNS = ['Default', 'Material', 'Bootstrap', 'Fluent', 'Nord', 'Solarized', 'Dracula', 'Sunset', 'Midnight', 'Dark', 'Light', 'Ocean', 'Forest', 'Rose'] as const;
/** Design packs with ready-made styles (vision/styles/*.xml): style="<Pack>.Heading" ... Material and Bootstrap are copied into every new Vision project; the others are added from the installer's packs. */
export const STYLE_PACKS: string[] = ['Material', 'Bootstrap', 'Fluent', 'Nord', 'Solarized', 'Dracula', 'Sunset', 'Midnight'];
export const PACK_STYLES: Record<string, string[]> = {
  Label: ['Heading', 'Subheading', 'Muted', 'Caption', 'Success', 'Danger', 'Warning', 'Info', 'Banner'],
  Button: ['Primary', 'Secondary', 'SuccessButton', 'DangerButton', 'WarningButton', 'InfoButton', 'Wide'],
  Card: ['Card'], StackPanel: ['Toolbar'], Link: ['Link'], TextBox: ['Input'], GroupBox: ['Group'],
};
/** How the designer paints each design (mirrors vision/VisionUI/src/design.coy). */
export const DESIGN_LOOK: Record<string, { bg: string; fg: string; accent: string; surface: string; muted: string; secondary: string; secondaryText: string; font: string }> = {
  Default: { bg: '#f0f0f0', fg: '#1a1a1a', accent: '#0f6cbd', surface: '#ffffff', muted: '#666666', secondary: '#e1e1e1', secondaryText: '#1a1a1a', font: 'Segoe UI, system-ui, sans-serif' },
  Material: { bg: '#fafafa', fg: '#212121', accent: '#6200ee', surface: '#ffffff', muted: '#757575', secondary: '#ede7f6', secondaryText: '#4b00b5', font: 'Segoe UI, system-ui, sans-serif' },
  Bootstrap: { bg: '#ffffff', fg: '#212529', accent: '#0d6efd', surface: '#f8f9fa', muted: '#6c757d', secondary: '#e9ecef', secondaryText: '#212529', font: 'Segoe UI, system-ui, sans-serif' },
  Fluent: { bg: '#f3f3f3', fg: '#1b1b1b', accent: '#0f6cbd', surface: '#ffffff', muted: '#616161', secondary: '#e5e5e5', secondaryText: '#1b1b1b', font: 'Segoe UI, system-ui, sans-serif' },
  Nord: { bg: '#2e3440', fg: '#eceff4', accent: '#88c0d0', surface: '#3b4252', muted: '#9aa5b8', secondary: '#434c5e', secondaryText: '#eceff4', font: 'Segoe UI, system-ui, sans-serif' },
  Solarized: { bg: '#fdf6e3', fg: '#586e75', accent: '#268bd2', surface: '#eee8d5', muted: '#93a1a1', secondary: '#e4ddc8', secondaryText: '#586e75', font: 'Segoe UI, system-ui, sans-serif' },
  Dracula: { bg: '#282a36', fg: '#f8f8f2', accent: '#bd93f9', surface: '#343746', muted: '#8f94b8', secondary: '#44475a', secondaryText: '#f8f8f2', font: 'Segoe UI, system-ui, sans-serif' },
  Sunset: { bg: '#fff7f0', fg: '#3d2314', accent: '#f4511e', surface: '#ffffff', muted: '#8d6e63', secondary: '#ffe0d1', secondaryText: '#9a2f0a', font: 'Segoe UI, system-ui, sans-serif' },
  Midnight: { bg: '#0b1220', fg: '#e5e9f0', accent: '#6366f1', surface: '#131c31', muted: '#94a3b8', secondary: '#1e293b', secondaryText: '#e5e9f0', font: 'Segoe UI, system-ui, sans-serif' },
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
