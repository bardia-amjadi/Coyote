import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Table2, ListTree, PanelsTopLeft, LayoutGrid, PanelBottom, StretchHorizontal, WrapText, Heading1, Tag, Copy, Trash2, ArrowUp, ArrowDown, Code2, Type, MousePointerClick, TextCursorInput, CheckSquare, Rows3, Plus, X, SlidersHorizontal, ChevronDown, List, CircleDot, Minus, Loader, PanelTop, Lock, AlignLeft, ToggleRight, Hash, CalendarDays, Link2, SquareDashed, Search, Puzzle } from 'lucide-react';
import { useStore, type Doc } from '../store';
import { api } from '../api';
import * as S from '../store';
import { modelOf, replaceAll } from '../lib/models';
import { keyOf } from '../lib/paths';
import {
  parseXml, serializeXml, findNode, findParent, isContainer, removeNode, moveNode, nudge, cloneNode, newNode,
  getAttr, setAttr, decodeEntities, encodeAttr, buildTool, contextAttrs, TOOLBOX, ATTRS_BY_TAG, DESIGNS, DESIGN_LOOK, designOf, STYLE_PACKS, PACK_STYLES, XmlError, type AttrSpec, type VNode,
} from '../lib/vxml';

type Tree = { prolog: string; root: VNode };
type Drop = { id: number; pos: 'before' | 'after' | 'into' } | null;

const NAMED: Record<string, string> = { accent: '#2563eb', white: '#ffffff', black: '#111111', muted: '#6b7280', red: '#dc2626', green: '#16a34a', blue: '#2563eb', yellow: '#eab308', gray: '#9ca3af', grey: '#9ca3af', success: '#16a34a', danger: '#dc2626', warning: '#f59e0b', info: '#0ea5e9' };
const color = (v?: string) => (v ? NAMED[v.toLowerCase()] ?? v : undefined);
const TOOL_ICON: Record<string, JSX.Element> = {
  Label: <Type size={15} />, Button: <MousePointerClick size={15} />, TextBox: <TextCursorInput size={15} />, CheckBox: <CheckSquare size={15} />, StackPanel: <Rows3 size={15} />,
  RadioButton: <CircleDot size={15} />, ComboBox: <ChevronDown size={15} />, ListBox: <List size={15} />, Slider: <SlidersHorizontal size={15} />, ProgressBar: <Loader size={15} />, Separator: <Minus size={15} />, ToggleButton: <ToggleRight size={15} />, NumberBox: <Hash size={15} />, DatePicker: <CalendarDays size={15} />, Link: <Link2 size={15} />, GroupBox: <SquareDashed size={15} />, Card: <PanelTop size={15} />,
  Table: <Table2 size={15} />, Tree: <ListTree size={15} />, Tabs: <PanelsTopLeft size={15} />, Grid: <LayoutGrid size={15} />, DockPanel: <PanelBottom size={15} />, WrapPanel: <WrapText size={15} />, Toolbar: <StretchHorizontal size={15} />, StatusBar: <PanelBottom size={15} />, Panel: <Rows3 size={15} />, Spacer: <Minus size={15} />, Heading: <Heading1 size={15} />, Badge: <Tag size={15} />, TextArea: <AlignLeft size={15} />,
};
const iconFor = (label: string, tag: string) => (label.startsWith('Password') ? <Lock size={15} /> : label.startsWith('Memo') ? <AlignLeft size={15} /> : TOOL_ICON[tag] ?? <Code2 size={15} />);
const isStack = (n: VNode | null) => ['StackPanel', 'Card', 'GroupBox', 'Panel', 'Toolbar', 'StatusBar', 'Tab'].includes(n?.tag ?? '');
/** "8" / "8,4" / "l,t,r,b" (Vision) as CSS (top right bottom left). */
const sides = (v?: string) => {
  if (!v) return undefined;
  const p = v.split(',').map((x) => Number(x.trim()));
  if (p.some((x) => Number.isNaN(x))) return undefined;
  if (p.length === 1) return `${p[0]}px`;
  if (p.length === 2) return `${p[1]}px ${p[0]}px`;
  if (p.length === 4) return `${p[1]}px ${p[2]}px ${p[3]}px ${p[0]}px`;
  return undefined;
};
const trackOf = (spec: string) => spec.split(',').map((x) => { const t = x.trim().toLowerCase(); return t === 'auto' || t === '' ? 'auto' : t.endsWith('*') ? `${t === '*' ? 1 : parseFloat(t)}fr` : `${parseFloat(t)}px`; }).join(' ');
const WINDOW_EVENTS = ['onLoad', 'onShown', 'onResize', 'onClosing', 'onTimer'];
const itemsOf = (n: VNode): string[] => {
  const fromAttr = (getAttr(n, 'items') ?? '').split(',').map((s) => decodeEntities(s.trim())).filter(Boolean);
  const kids = n.children.filter((c) => c.tag === 'Item').map((c) => decodeEntities(getAttr(c, 'text') ?? c.text ?? ''));
  return [...fromAttr, ...kids];
};
const numAttr = (v: string | undefined, d: number) => (v && /^-?\d+$/.test(v) ? Number(v) : d);
const justify = (a?: string) => (a === 'center' ? 'center' : a === 'right' ? 'flex-end' : 'flex-start');
const alignV = (a?: string) => (a === 'middle' || a === 'center' ? 'center' : a === 'bottom' ? 'flex-end' : 'flex-start');
const px = (v?: string) => (v && /^\d+(\.\d+)?$/.test(v) ? `${v}px` : v);

function styleOf(n: VNode, parent: VNode | null): CSSProperties {
  const a = (k: string) => getAttr(n, k);
  const horizParent = isStack(parent) && getAttr(parent!, 'orientation') === 'horizontal';
  const st: CSSProperties = { width: px(a('width')), height: px(a('height')), margin: sides(a('margin')), minWidth: px(a('minWidth')), maxWidth: px(a('maxWidth')), minHeight: px(a('minHeight')), maxHeight: px(a('maxHeight')), flexGrow: a('weight') ? Number(a('weight')) : undefined, color: color(a('color')), background: color(a('background')), fontSize: a('fontSize') ? Number(a('fontSize')) : undefined, fontWeight: a('bold') === 'true' ? 700 : undefined };
  for (const k of Object.keys(st) as (keyof CSSProperties)[]) if (st[k] === undefined) delete st[k];
  if (!horizParent) st.alignSelf = a('width') ? (a('align') === 'center' ? 'center' : a('align') === 'right' ? 'flex-end' : 'flex-start') : 'stretch';
  return st;
}

type Look = (typeof DESIGN_LOOK)[string];
interface CompInfo { ns: string; name: string; title: string; src: string }
interface Ctx { comps: CompInfo[]; dz: Look; sel: number | null; drop: Drop; select: (id: number) => void; setDrop: (d: Drop) => void; onDropOn: (e: React.DragEvent, n: VNode, parent: VNode | null) => void }

function Ctl({ n, parent, cx }: { n: VNode; parent: VNode | null; cx: Ctx }) {
  if (n.tag === '#comment' || n.tag === 'Meta') return null;
  const a = (k: string) => getAttr(n, k);
  const cls = `vc${cx.sel === n.id ? ' sel' : ''}${cx.drop?.id === n.id ? ` drop-${cx.drop.pos}` : ''}`;
  const base = styleOf(n, parent);
  const text = decodeEntities(a('text') ?? '');
  const shown = text.startsWith('$') ? `{${text.slice(1).replace(/^Model\./, '')}}` : text;
  const dnd = {
    draggable: true,
    onDragStart: (e: React.DragEvent) => { e.stopPropagation(); e.dataTransfer.setData('text/vnode', String(n.id)); },
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault(); e.stopPropagation();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const t = (e.clientY - r.top) / r.height;
      const pos: 'before' | 'after' | 'into' = isContainer(n) && t > 0.25 && t < 0.75 ? 'into' : t < 0.5 ? 'before' : 'after';
      if (cx.drop?.id !== n.id || cx.drop.pos !== pos) cx.setDrop({ id: n.id, pos });
    },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); cx.onDropOn(e, n, parent); },
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); cx.select(n.id); },
  };
  const dz = cx.dz;
  const border = dz.fg + '55';
  const field: CSSProperties = { border: `1px solid ${border}`, background: dz.surface, color: dz.fg };
  switch (n.tag) {
    case 'Label':
      return <div className={`${cls} vtext`} style={{ color: dz.fg, ...base, justifyContent: justify(a('align')), alignItems: alignV(a('valign')) }} {...dnd}>{shown || ' '}</div>;
    case 'Button': {
      const sec = a('style') === 'secondary';
      return <div className={`${cls} vbtn`} style={{ background: sec ? dz.secondary : dz.accent, color: sec ? dz.secondaryText : '#fff', minHeight: 32, borderRadius: 8, ...base, ...(a('background') ? { background: color(a('background')) } : null) }} {...dnd}>{shown}</div>;
    }
    case 'TextBox': {
      const multi = a('multiline') === 'true';
      const pass = a('password') === 'true';
      return <div className={`${cls} vbox`} style={{ ...field, minHeight: multi ? 80 : 28, alignItems: multi ? 'flex-start' : 'center', paddingTop: multi ? 6 : 0, ...base }} {...dnd}>{pass ? '••••••••' : shown || ' '}</div>;
    }
    case 'CheckBox':
      return <div className={`${cls} vtext`} style={{ color: dz.fg, ...base, gap: 8 }} {...dnd}><span style={{ width: 16, height: 16, border: `1.5px solid ${dz.muted}`, borderRadius: 4, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 11, lineHeight: 1, background: a('checked') === 'true' ? dz.accent : dz.surface }}>{a('checked') === 'true' ? '✓' : ''}</span>{shown}</div>;
    case 'RadioButton':
      return <div className={`${cls} vtext`} style={{ color: dz.fg, ...base, gap: 8 }} {...dnd}><span style={{ width: 16, height: 16, border: `1.5px solid ${dz.muted}`, borderRadius: '50%', display: 'inline-block', background: a('checked') === 'true' ? `radial-gradient(${dz.accent} 45%, ${dz.surface} 50%)` : dz.surface }} />{shown}</div>;
    case 'ProgressBar': {
      const mn = numAttr(a('min'), 0), mx = numAttr(a('max'), 100), v = numAttr(a('value'), (mn + mx) / 2);
      const pct = mx > mn ? Math.max(0, Math.min(100, ((v - mn) / (mx - mn)) * 100)) : 0;
      return <div className={`${cls}`} style={{ alignItems: 'center', minHeight: 18, ...base }} {...dnd}><div style={{ flex: 1, height: 10, borderRadius: 6, background: dz.secondary, overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', background: dz.accent }} /></div></div>;
    }
    case 'Slider': {
      const mn = numAttr(a('min'), 0), mx = numAttr(a('max'), 100), v = numAttr(a('value'), (mn + mx) / 2);
      const pct = mx > mn ? Math.max(0, Math.min(100, ((v - mn) / (mx - mn)) * 100)) : 0;
      return <div className={`${cls}`} style={{ alignItems: 'center', minHeight: 30, ...base }} {...dnd}><div style={{ position: 'relative', flex: 1, height: 4, borderRadius: 3, background: dz.secondary }}><div style={{ width: `${pct}%`, height: '100%', background: dz.accent, borderRadius: 3 }} /><div style={{ position: 'absolute', left: `calc(${pct}% - 8px)`, top: -6, width: 16, height: 16, borderRadius: '50%', background: dz.accent, border: `2px solid ${dz.surface}` }} /></div></div>;
    }
    case 'ComboBox': {
      const items = itemsOf(n);
      const idx = numAttr(a('selected'), -1);
      return <div className={`${cls} vbox`} style={{ ...field, minHeight: 30, justifyContent: 'space-between', ...base }} {...dnd}><span>{items[idx] ?? (items[0] ?? ' ')}</span><ChevronDown size={14} /></div>;
    }
    case 'ListBox': {
      const items = itemsOf(n);
      return <div className={`${cls}`} style={{ ...field, flexDirection: 'column', minHeight: 90, overflow: 'hidden', borderRadius: 4, ...base }} {...dnd}>{items.map((s, i) => <div key={i} style={{ padding: '3px 8px', background: numAttr(a('selected'), -1) === i ? dz.accent : undefined, color: numAttr(a('selected'), -1) === i ? '#fff' : dz.fg }}>{s}</div>)}</div>;
    }
    case 'ToggleButton': {
      const on = a('checked') === 'true';
      return <div className={`${cls} vbox`} style={{ justifyContent: 'center', minHeight: 30, background: on ? dz.accent : dz.secondary, color: on ? '#fff' : dz.secondaryText, borderRadius: 6, padding: '0 12px', ...base }} {...dnd}>{shown}</div>;
    }
    case 'NumberBox':
      return <div className={`${cls} vbox`} style={{ ...field, minHeight: 28, justifyContent: 'space-between', ...base }} {...dnd}><span>{shown || '0'}</span><span style={{ color: dz.muted, fontSize: 10 }}>▲▼</span></div>;
    case 'DatePicker':
      return <div className={`${cls} vbox`} style={{ ...field, minHeight: 28, justifyContent: 'space-between', ...base }} {...dnd}><span>{shown || 'yyyy-MM-dd'}</span><CalendarDays size={14} /></div>;
    case 'TimePicker':
      return <div className={`${cls} vbox`} style={{ ...field, minHeight: 28, justifyContent: 'space-between', ...base }} {...dnd}><span>{shown || 'HH:mm'}</span><span style={{ color: dz.muted, fontSize: 10 }}>▲▼</span></div>;
    case 'Menu':
      return (
        <div className={`${cls}`} style={{ display: 'flex', gap: 14, padding: '4px 10px', background: dz.surface, borderBottom: `1px solid ${border}`, color: dz.fg, fontSize: 13, alignSelf: 'stretch' }} {...dnd}>
          {n.children.filter((c) => c.tag === 'MenuItem').map((c) => <span key={c.id} onClick={(e) => { e.stopPropagation(); cx.select(c.id); }} style={{ outline: cx.sel === c.id ? `2px solid ${dz.accent}` : undefined }}>{decodeEntities(getAttr(c, 'text') ?? '').replace('&', '')}</span>)}
        </div>
      );
    case 'ContextMenu':
      return <div className={`${cls}`} style={{ padding: '2px 8px', fontSize: 11, color: dz.muted, border: `1px dashed ${border}`, alignSelf: 'flex-start' }} title="Not part of the window layout" {...dnd}>context menu: {getAttr(n, 'name') ?? ''} ({n.children.length} items)</div>;
    case 'SplitPanel': {
      const horiz = (a('orientation') ?? 'horizontal') !== 'vertical';
      const sp = a('split') ?? '50%';
      const first = sp.endsWith('%') ? `${sp.slice(0, -1)}fr` : `${numAttr(sp, 200)}px`;
      const second = sp.endsWith('%') ? `${100 - numAttr(sp.slice(0, -1), 50)}fr` : '1fr';
      const bar = `${numAttr(a('bar'), 6)}px`;
      const tracks = `${first} ${bar} ${second}`;
      return (
        <div className={`${cls}`} style={{ display: 'grid', gridTemplateColumns: horiz ? tracks : undefined, gridTemplateRows: horiz ? undefined : tracks, minHeight: 80, outline: `1px dashed ${border}`, ...base }} {...dnd}>
          {n.children[0] && <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }} className="gridfill"><Ctl n={n.children[0]} parent={n} cx={cx} /></div>}
          <div style={{ background: color(a('barColor')) ?? '#c8c8c8' }} />
          {n.children[1] && <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }} className="gridfill"><Ctl n={n.children[1]} parent={n} cx={cx} /></div>}
        </div>
      );
    }
    case 'Image':
      return <div className={`${cls} vbox`} style={{ ...field, width: numAttr(a('width'), 96), height: numAttr(a('height'), 96), justifyContent: 'center', color: dz.muted, fontSize: 11, ...base }} title={a('src') ?? ''} {...dnd}>image</div>;
    case 'Chart': {
      const vals = (a('data') ?? '').split(/[ ,]+/).map((x) => Number(x)).filter((x) => Number.isFinite(x));
      const w = numAttr(a('width'), 320), h = numAttr(a('height'), 160);
      const lo = Math.min(0, ...vals), hi = Math.max(1, ...vals), span = hi - lo || 1;
      const yOf = (v: number) => 8 + (h - 16) * (1 - (v - lo) / span);
      const kind = a('type') ?? 'bar';
      const stroke = color(a('color')) ?? dz.accent;
      const pts = vals.map((v, i) => [vals.length < 2 ? w / 2 : 8 + (i * (w - 16)) / (vals.length - 1), yOf(v)]);
      return (
        <div className={`${cls}`} style={{ ...base }} {...dnd}>
          <svg width={w} height={h} style={{ background: dz.bg, border: `1px solid ${border}` }}>
            {kind === 'bar' && vals.map((v, i) => { const sl = (w - 16) / vals.length; return <rect key={i} x={8 + i * sl + sl * 0.15} y={Math.min(yOf(v), yOf(0))} width={sl * 0.7} height={Math.abs(yOf(v) - yOf(0))} fill={stroke} />; })}
            {kind === 'area' && pts.length > 1 && <polygon points={[...pts.map((p) => p.join(',')), `${pts[pts.length - 1][0]},${yOf(0)}`, `${pts[0][0]},${yOf(0)}`].join(' ')} fill={stroke} opacity={0.3} />}
            {kind !== 'bar' && pts.length > 1 && <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={stroke} strokeWidth={2} />}
          </svg>
        </div>
      );
    }
    case 'Link':
      return <div className={`${cls} vtext`} style={{ color: color(a('color')) ?? dz.accent, textDecoration: 'underline', ...base }} {...dnd}>{shown}</div>;
    case 'GroupBox':
      return <div className={`${cls}`} style={{ position: 'relative', minHeight: 60, border: `1px solid ${border}`, borderRadius: 6, padding: '14px 8px 8px', color: dz.fg, flexDirection: 'column', gap: 6, ...base }} {...dnd}><span style={{ position: 'absolute', top: -9, left: 10, padding: '0 6px', background: dz.bg, fontSize: 12 }}>{shown}</span>{n.children.map((c) => <Ctl key={c.id} n={c} parent={n} cx={cx} />)}</div>;
    case 'Heading': {
      const lv = a('level') ?? '1';
      return <div className={`${cls} vtext`} style={{ color: dz.fg, fontWeight: 700, fontSize: lv === '1' ? 22 : lv === '2' ? 16 : 13, ...base }} {...dnd}>{shown || ' '}</div>;
    }
    case 'Badge':
      return <div className={`${cls} vbtn`} style={{ background: dz.accent, color: '#fff', fontWeight: 700, minHeight: 24, borderRadius: 12, padding: '0 10px', alignSelf: 'flex-start', ...base }} {...dnd}>{shown}</div>;
    case 'TextArea':
      return <div className={`${cls} vbox`} style={{ ...field, minHeight: numAttr(a('rows'), 5) * 18 + 12, alignItems: 'flex-start', paddingTop: 6, ...base }} {...dnd}>{shown || ' '}</div>;
    case 'Spacer':
      return <div className={`${cls}`} style={{ flexGrow: numAttr(a('weight'), 1), minHeight: 12, minWidth: 12, ...base }} title="Spacer" {...dnd} />;
    case 'Table': {
      const cols = n.children.filter((c) => c.tag === 'Column');
      const rows = n.children.filter((c) => c.tag === 'Row').map((r) => (getAttr(r, 'cells') ?? '').split(',').map((x) => decodeEntities(x)));
      return (
        <div className={`${cls}`} style={{ ...field, display: 'block', minHeight: 90, overflow: 'hidden', ...base }} {...dnd}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr>{cols.map((c) => <th key={c.id} style={{ textAlign: 'left', padding: '4px 8px', width: px(getAttr(c, 'width')), background: dz.secondary, color: dz.secondaryText, borderBottom: `1px solid ${border}` }}>{decodeEntities(getAttr(c, 'title') ?? '')}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((_, j) => <td key={j} style={{ padding: '3px 8px', borderBottom: `1px solid ${border}` }}>{r[j] ?? ''}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    }
    case 'Tree': {
      const rows: { t: string; d: number }[] = [];
      const walk = (x: VNode, d: number) => { for (const c of x.children) if (c.tag === 'Node') { rows.push({ t: decodeEntities(getAttr(c, 'text') ?? ''), d }); walk(c, d + 1); } };
      walk(n, 0);
      return <div className={`${cls}`} style={{ ...field, display: 'block', minHeight: 90, padding: 6, fontSize: 13, ...base }} {...dnd}>{rows.map((r, i) => <div key={i} style={{ paddingLeft: r.d * 16 }}>{r.d === 0 ? '▾ ' : '• '}{r.t}</div>)}</div>;
    }
    case 'Tabs': {
      const tabs = n.children.filter((c) => c.tag === 'Tab');
      const holds = (x: VNode): boolean => x.id === cx.sel || x.children.some(holds);
      let open = tabs.findIndex(holds);
      if (open < 0) open = Math.min(Math.max(numAttr(a('selected'), 0), 0), Math.max(tabs.length - 1, 0));
      return (
        <div className={`${cls}`} style={{ ...field, display: 'flex', flexDirection: 'column', minHeight: 120, ...base }} {...dnd}>
          <div style={{ display: 'flex', gap: 2, borderBottom: `1px solid ${border}`, background: dz.secondary }}>
            {tabs.map((t, i) => <div key={t.id} onClick={(e) => { e.stopPropagation(); cx.select(t.id); }} style={{ padding: '6px 14px', fontSize: 12, background: i === open ? dz.surface : 'transparent', color: i === open ? dz.accent : dz.fg, fontWeight: i === open ? 600 : 400, cursor: 'pointer' }}>{decodeEntities(getAttr(t, 'title') ?? 'Tab')}</div>)}
          </div>
          {tabs[open] && <Ctl key={tabs[open].id} n={tabs[open]} parent={n} cx={cx} />}
        </div>
      );
    }
    case 'Tab':
      return <div className={`${cls} vstack`} style={{ flex: 1, padding: 8, gap: 8, flexDirection: 'column', minHeight: 60 }} {...dnd}>{n.children.map((c) => <Ctl key={c.id} n={c} parent={n} cx={cx} />)}</div>;
    case 'Grid': {
      const gap = numAttr(a('gap'), 8);
      return (
        <div className={`${cls}`} style={{ display: 'grid', gridTemplateColumns: trackOf(a('columns') ?? '*'), gridTemplateRows: a('rows') ? trackOf(a('rows')!) : undefined, gap, padding: sides(a('padding')), minHeight: 40, outline: `1px dashed ${border}`, ...base }} {...dnd}>
          {n.children.map((c) => {
            const r = numAttr(getAttr(c, 'row'), 0) + 1, col = numAttr(getAttr(c, 'col') ?? getAttr(c, 'column'), 0) + 1;
            return <div key={c.id} style={{ gridRow: `${r} / span ${numAttr(getAttr(c, 'rowSpan'), 1)}`, gridColumn: `${col} / span ${numAttr(getAttr(c, 'colSpan') ?? getAttr(c, 'columnSpan'), 1)}`, display: 'flex', flexDirection: 'column', minWidth: 0 }} className={['Table', 'ListBox', 'Tree', 'TextArea', 'Tabs', 'GroupBox', 'Grid', 'DockPanel', 'Panel', 'Card', 'StackPanel'].includes(c.tag) ? 'gridfill' : undefined}><Ctl n={c} parent={n} cx={cx} /></div>;
          })}
        </div>
      );
    }
    case 'DockPanel': {
      const gap = numAttr(a('gap'), 8);
      const side = (c: VNode) => getAttr(c, 'dock') ?? 'top';
      const kids = n.children.filter((c) => c.tag !== '#comment');
      const sel = (...d: string[]) => kids.filter((c) => d.includes(side(c)));
      return (
        <div className={`${cls}`} style={{ display: 'flex', flexDirection: 'column', gap, flexGrow: parent?.tag === 'Window' ? 1 : undefined, padding: sides(a('padding')), minHeight: 80, outline: `1px dashed ${border}`, ...base }} {...dnd}>
          {sel('top').map((c) => <Ctl key={c.id} n={c} parent={n} cx={cx} />)}
          <div style={{ display: 'flex', gap, flex: 1, minHeight: 0 }}>
            {sel('left').map((c) => <Ctl key={c.id} n={c} parent={n} cx={cx} />)}
            <div className="dockfill" style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>{sel('fill').map((c) => <Ctl key={c.id} n={c} parent={n} cx={cx} />)}</div>
            {sel('right').map((c) => <Ctl key={c.id} n={c} parent={n} cx={cx} />)}
          </div>
          {sel('bottom').map((c) => <Ctl key={c.id} n={c} parent={n} cx={cx} />)}
        </div>
      );
    }
    case 'WrapPanel':
      return <div className={`${cls}`} style={{ display: 'flex', flexWrap: 'wrap', gap: numAttr(a('gap'), 8), padding: sides(a('padding')), minHeight: 36, outline: `1px dashed ${border}`, ...base }} {...dnd}>{n.children.map((c) => <Ctl key={c.id} n={c} parent={n} cx={cx} />)}</div>;
    case 'Toolbar':
    case 'StatusBar':
    case 'Panel': {
      const bar = n.tag !== 'Panel';
      const horiz = bar ? a('orientation') !== 'vertical' : a('orientation') === 'horizontal';
      return (
        <div className={`${cls} vstack`} style={{ ...base, background: a('background') ? color(a('background')) : bar ? dz.surface : undefined, padding: sides(a('padding')) ?? (bar ? 6 : undefined), flexDirection: horiz ? 'row' : 'column', gap: numAttr(a('gap') ?? a('spacing'), 8), alignItems: horiz ? 'center' : undefined, borderTop: n.tag === 'StatusBar' ? `1px solid ${border}` : undefined, minHeight: n.children.length ? undefined : 32, outline: n.children.length ? undefined : '1px dashed #bbb' }} {...dnd}>
          {n.children.map((c) => <Ctl key={c.id} n={c} parent={n} cx={cx} />)}
        </div>
      );
    }
    case 'Separator':
      return <div className={`${cls}`} style={{ height: 2, minHeight: 2, background: border, ...base }} {...dnd} />;
    case 'StackPanel':
    case 'Card': {
      const horiz = a('orientation') === 'horizontal';
      const card = n.tag === 'Card';
      const bg = a('background') ? color(a('background')) : card ? dz.surface : undefined;
      return (
        <div className={`${cls} vstack`} style={{ ...base, background: bg, padding: sides(a('padding')) ?? (card ? 12 : undefined), borderRadius: card ? 10 : undefined, border: card ? `1px solid ${border}` : undefined, flexDirection: horiz ? 'row' : 'column', gap: Number(a('spacing') ?? a('gap') ?? 0), justifyContent: horiz ? justify(a('align')) : undefined, alignItems: horiz ? 'center' : undefined, minHeight: n.children.length ? undefined : 36, outline: n.children.length ? undefined : '1px dashed #bbb' }} {...dnd}>
          {n.children.map((c) => <Ctl key={c.id} n={c} parent={n} cx={cx} />)}
        </div>
      );
    }
    default: {
      const comp = cx.comps.find((c) => c.name === n.tag || c.src === n.tag);
      if (comp) return <div className={`${cls} vbox`} style={{ ...base, minHeight: 30, justifyContent: 'center', gap: 6, border: `1.5px dashed ${dz.accent}`, borderRadius: 6, color: dz.fg, padding: '0 10px' }} title={`component ${comp.src}`} {...dnd}><Puzzle size={13} style={{ color: dz.accent }} />{shown || comp.title}</div>;
      return <div className={`${cls} vtext`} style={{ ...base, background: '#fee', color: '#a00' }} {...dnd}>&lt;{n.tag}&gt;</div>;
    }
  }
}

function Outline({ n, depth, sel, select }: { n: VNode; depth: number; sel: number | null; select: (id: number) => void }) {
  if (n.tag === '#comment') return null;
  const label = getAttr(n, 'text') ? ` “${decodeEntities(getAttr(n, 'text')!).slice(0, 18)}”` : '';
  return (
    <>
      <div className={`otree-row${sel === n.id ? ' sel' : ''}`} style={{ paddingLeft: 8 + depth * 14 }} onClick={() => select(n.id)}>
        {TOOL_ICON[n.tag] ?? <Code2 size={15} />}<span>{n.tag}</span><span style={{ color: 'var(--faint)' }}>{label}</span>
      </div>
      {n.children.map((c) => <Outline key={c.id} n={c} depth={depth + 1} sel={sel} select={select} />)}
    </>
  );
}

export function Designer({ doc }: { doc: Doc }) {
  const key = keyOf(doc.path);
  const [tree, setTree] = useState<Tree | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [drop, setDrop] = useState<Drop>(null);
  const [zoom, setZoom] = useState(1);
  const [filter, setFilter] = useState('');
  const [comps, setComps] = useState<CompInfo[]>([]);
  const [packs, setPacks] = useState<{ name: string; installed: boolean; inProject: boolean }[]>([]);
  const projectRoot = useStore((s) => s.projectRoot);
  useEffect(() => {
    if (!projectRoot) return;
    void api.visionComponents(projectRoot).then(setComps).catch(() => setComps([]));
    void api.visionPacks(projectRoot).then(setPacks).catch(() => setPacks([]));
  }, [projectRoot, doc.path]);
  const own = useRef(false);
  const settings = useStore((s) => s.settings);
  void settings;

  const load = useCallback(() => {
    const m = modelOf(key);
    if (!m) { setError('The XML file is not open.'); return; }
    try { setTree(parseXml(m.getValue())); setError(null); } catch (e) { setError(e instanceof XmlError || e instanceof Error ? e.message : String(e)); }
  }, [key]);

  useEffect(() => {
    load();
    const m = modelOf(key);
    const d = m?.onDidChangeContent(() => { if (own.current) return; load(); });
    return () => d?.dispose();
  }, [key, load]);

  const commit = (mutate: (t: Tree) => void, select?: number | null) => {
    if (!tree) return;
    mutate(tree);
    own.current = true;
    try { replaceAll(key, serializeXml(tree)); } finally { own.current = false; }
    setTree({ ...tree });
    if (select !== undefined) setSel(select);
  };

  const selected = tree && sel != null ? findNode(tree.root, sel) : null;
  const meta = useMemo(() => tree?.root.children.find((c) => c.tag === 'Meta')?.children.find((c) => c.tag === 'Basic') ?? null, [tree]);
  const w = Number(meta ? getAttr(meta, 'width') : 420) || 420;
  const h = Number(meta ? getAttr(meta, 'height') : 480) || 480;
  const title = meta ? decodeEntities(getAttr(meta, 'title') ?? '') : '';

  const addTo = (tool: string, targetId?: number | null, pos: 'before' | 'after' | 'into' = 'into') => {
    const ci = comps.find((c) => 'c:' + c.src === tool);
    const tb = ci ? { tag: ci.name, attrs: [] as [string, string][] } : TOOLBOX.find((t) => t.label === tool);
    if (!tb || !tree) return;
    const node = buildTool(tb);
    commit((t) => {
      if (ci) {   // a component must be imported in <Meta> before it can be used
        const metaN = t.root.children.find((c) => c.tag === 'Meta');
        if (metaN && !metaN.children.some((c) => c.tag === 'Import' && getAttr(c, 'src') === ci.src)) metaN.children.push(newNode('Import', [['src', ci.src], ['type', 'Component']]));
      }
      let target = targetId != null ? findNode(t.root, targetId) : null;
      let where = pos;
      if (!target) { target = t.root; where = 'into'; }
      if (where === 'into' && !isContainer(target)) where = 'after';
      if (where === 'into') target.children.push(node);
      else { const p = findParent(t.root, target.id) ?? t.root; const i = p.children.findIndex((c) => c.id === target!.id); p.children.splice(where === 'before' ? i : i + 1, 0, node); }
    }, node.id);
  };

  const onDropOn = (e: React.DragEvent, n: VNode, _parent: VNode | null) => {
    const pos = drop?.id === n.id ? drop.pos : 'after';
    setDrop(null);
    const tool = e.dataTransfer.getData('text/vtool');
    if (tool) { addTo(tool, n.id, pos); return; }
    const mv = Number(e.dataTransfer.getData('text/vnode'));
    if (!mv || mv === n.id) return;
    commit((t) => {
      if (pos === 'into') { moveNode(t.root, mv, n.id, n.children.length); return; }
      const p = findParent(t.root, n.id);
      if (!p) return;
      const moving = findNode(t.root, mv);
      if (!moving || findNode(moving, n.id)) return;
      const before = p.children.filter((c) => c.id !== mv);
      const i = before.findIndex((c) => c.id === n.id);
      moveNode(t.root, mv, p.id, pos === 'before' ? i : i + 1);
    }, mv);
  };

  const remove = () => { if (selected && tree && selected !== tree.root) commit((t) => { removeNode(t.root, selected.id); }, null); };
  const duplicate = () => {
    if (!selected || !tree || selected === tree.root) return;
    const copy = cloneNode(selected);
    commit((t) => { const p = findParent(t.root, selected.id)!; p.children.splice(p.children.indexOf(findNode(t.root, selected.id)!) + 1, 0, copy); }, copy.id);
  };
  const move = (d: -1 | 1) => { if (selected && tree) commit((t) => { nudge(t.root, selected.id, d); }); };

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
    else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); move(1); }
  };

  if (error) return <div className="err-box"><b>The window XML can’t be shown.</b><div style={{ marginTop: 6 }}>{error}</div><div style={{ marginTop: 10 }}><button className="btn" onClick={() => void S.openFile(doc.path)}><Code2 size={14} />Edit the XML</button> <button className="btn" onClick={load}>Retry</button></div></div>;
  if (!tree) return <div className="splash">Loading…</div>;

  const body = tree.root.children.filter((c) => c.tag !== 'Meta');
  const attrsShown = selected ? selected.attrs.map(([k]) => k) : [];
  const selParent = selected && tree ? findParent(tree.root, selected.id) : null;
  const specs: AttrSpec[] = selected ? [...(ATTRS_BY_TAG[selected.tag] ?? []), ...contextAttrs(selParent?.tag)] : [];
  const dzName = designOf(getAttr(tree.root.children.find((c) => c.tag === 'Meta')?.children.find((c) => c.tag === 'Import') ?? tree.root, 'src'));
  const look = DESIGN_LOOK[dzName];
  const setDesign = (name: string) => {
    const pk = packs.find((p) => p.name === name);
    if (pk && pk.installed && !pk.inProject && projectRoot) {
      void api.visionPackAdd(projectRoot, name).then(() => { S.toast(`${name} was added to the project's styles folder.`, 'info'); return api.visionPacks(projectRoot).then(setPacks); }).catch((e) => S.toast(String(e), 'err'));
    } else if (STYLE_PACKS.includes(name) && !pk?.inProject && !pk?.installed) {
      S.toast(`${name} is not installed. Its colors work, but its styles need the pack: tick it in the Coyote setup.`, 'info');
    }
    applyDesign(name);
  };
  const applyDesign = (name: string) => commit((t) => {
    const metaN = t.root.children.find((c) => c.tag === 'Meta');
    if (!metaN) return;
    let imp = metaN.children.find((c) => c.tag === 'Import');
    if (!imp) { imp = newNode('Import', []); metaN.children.push(imp); }
    setAttr(imp, 'src', `VisionUI.Designs.${name}`);
    setAttr(imp, 'type', 'Style');
  });
  const packStyles = STYLE_PACKS.includes(dzName) && selected ? (PACK_STYLES[selected.tag] ?? []).map((s) => `${dzName}.${s}`) : [];
  const styleSpec: AttrSpec = { name: 'style', kind: 'enum', options: ['', ...(selected?.tag === 'Button' ? ['primary', 'secondary'] : []), ...packStyles], hint: 'a style of the imported design pack' };
  const hasStyle = !!selected && selected !== tree.root && (selected.tag === 'Button' || packStyles.length > 0);
  // every attribute the control understands is a row of the grid (set or not); attributes the file has that are not known stay visible too
  const gridSpecs: AttrSpec[] = [...specs.filter((s) => s.name !== 'style'), ...(hasStyle ? [styleSpec] : []), ...attrsShown.filter((k) => !specs.some((s) => s.name === k) && k !== 'style').map((k): AttrSpec => ({ name: k, kind: 'text' }))];
  const specOf = (k: string): AttrSpec | undefined => {
    const s = specs.find((x) => x.name === k);
    if (k === 'style') return styleSpec;
    return s;
  };
  const setAttrNow = (k: string, v: string | null) => commit((t) => { setAttr(findNode(t.root, selected!.id)!, k, v === null ? null : encodeAttr(v)); });
  const valueInput = (k: string, v: string) => {
    const sp = specOf(k);
    const cur = decodeEntities(v);
    const pick = (val: string) => setAttrNow(k, val === '' ? null : val);
    if (sp?.kind === 'bool') return <select className="input" value={cur} onChange={(e) => pick(e.target.value)}><option value="">(default)</option><option>true</option><option>false</option></select>;
    if (sp?.kind === 'enum') return <select className="input" value={cur} onChange={(e) => pick(e.target.value)}><option value="">(default)</option>{sp.options!.filter((o) => o !== '').map((o) => <option key={o}>{o}</option>)}{cur !== '' && !sp.options!.includes(cur) && <option>{cur}</option>}</select>;
    return (
      <>
        {sp?.kind === 'color' && /^#[0-9a-f]{6}$/i.test(cur) && <input type="color" value={cur} onChange={(e) => setAttrNow(k, e.target.value)} style={{ width: 28, height: 26, border: 0, background: 'none', padding: 0 }} />}
        <input className="input" title={sp?.hint} placeholder={sp?.hint} defaultValue={cur} onBlur={(e) => { if (e.target.value !== cur) setAttrNow(k, e.target.value === '' ? null : e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      </>
    );
  };

  const cx: Ctx = { comps, dz: look, sel, drop, select: setSel, setDrop, onDropOn };
  return (
    <div className="designer" tabIndex={0} onKeyDown={onKey} style={{ gridTemplateRows: 'auto 1fr' }} onDragEnd={() => setDrop(null)}>
      <div className="d-bar">
        <b style={{ fontSize: 13 }}>{getAttr(tree.root, 'name') ?? 'Window'}</b>
        <span className="chip">{w} × {h}</span>
        <div style={{ flex: 1 }} />
        <button className="btn sm" disabled={!selected} onClick={() => move(-1)} title="Move up (Alt+↑)"><ArrowUp size={13} /></button>
        <button className="btn sm" disabled={!selected} onClick={() => move(1)} title="Move down (Alt+↓)"><ArrowDown size={13} /></button>
        <button className="btn sm" disabled={!selected} onClick={duplicate} title="Duplicate (Ctrl+D)"><Copy size={13} /></button>
        <button className="btn sm danger" disabled={!selected || selected === tree.root} onClick={remove} title="Delete"><Trash2 size={13} /></button>
        <span style={{ width: 8 }} />
        <button className="btn sm" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))}>−</button>
        <span style={{ fontSize: 12, width: 38, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span>
        <button className="btn sm" onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)))}>+</button>
        <button className="btn sm" onClick={() => void S.openFile(doc.path)}><Code2 size={13} />XML</button>
      </div>

      <div className="d-side">
        <div className="d-title">Toolbox</div>
        {[...new Set(TOOLBOX.map((x) => x.group))].map((g) => (
          <div key={g}>
            <div className="d-sub">{g}</div>
            {TOOLBOX.filter((x) => x.group === g).map((t) => (
              <div key={t.label} className="tb-item" draggable onDragStart={(e) => e.dataTransfer.setData('text/vtool', t.label)} onClick={() => addTo(t.label, sel)} title="Click to add, or drag onto the window">
                {iconFor(t.label, t.tag)}<span>{t.label}</span><Plus size={13} style={{ marginLeft: 'auto', color: 'var(--faint)' }} />
              </div>
            ))}
          </div>
        ))}
        {comps.length > 0 && <div>
          <div className="d-sub">Components</div>
          {comps.map((c) => (
            <div key={c.src} className="tb-item" draggable onDragStart={(e) => e.dataTransfer.setData('text/vtool', 'c:' + c.src)} onClick={() => addTo('c:' + c.src, sel)} title={`${c.src} (models folder). Click to add, or drag onto the window.`}>
              <Puzzle size={15} /><span>{c.title}</span><Plus size={13} style={{ marginLeft: 'auto', color: 'var(--faint)' }} />
            </div>
          ))}
        </div>}
        <div className="d-title" style={{ marginTop: 10 }}>Outline</div>
        <Outline n={tree.root} depth={0} sel={sel} select={setSel} />
      </div>

      <div className="d-canvas" onClick={() => setSel(null)} onDragOver={(e) => e.preventDefault()}>
        <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top left', width: w, height: h + 32, margin: '0 auto', flex: 'none' }}>
          <div className="win" style={{ width: w, height: h + 32, background: look.bg }}>
            <div className="win-title">{title || 'Window'}<i>– □ ×</i></div>
            <div className={`win-body${sel === tree.root.id ? ' vc sel' : ''}`} style={{ height: h, fontFamily: look.font, background: look.bg, color: look.fg, padding: 12, gap: 8, boxSizing: 'border-box' }}
              onClick={(e) => { e.stopPropagation(); setSel(tree.root.id); }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); setDrop(null); const tool = e.dataTransfer.getData('text/vtool'); if (tool) addTo(tool, tree.root.id, 'into'); else { const mv = Number(e.dataTransfer.getData('text/vnode')); if (mv) commit((t) => { moveNode(t.root, mv, t.root.id, t.root.children.length); }, mv); } }}>
              {body.map((c) => <Ctl key={c.id} n={c} parent={tree.root} cx={cx} />)}
            </div>
          </div>
        </div>
      </div>

      <div className="d-side d-props">
        <div className="d-title">{selected ? selected.tag : 'Properties'}{selected && <span style={{ color: 'var(--faint)', fontWeight: 400 }}>{selected === tree.root ? 'window' : ''}</span>}</div>
        {!selected && <div style={{ padding: '4px 14px', color: 'var(--faint)' }}>Select a control on the canvas, or click the window to edit its title and size.</div>}
        {selected === tree.root && meta && (
          <div className="prop-group">
            <div className="prop"><label>design</label>
              <select className="input" value={dzName} onChange={(e) => setDesign(e.target.value)}>{DESIGNS.map((d) => <option key={d}>{d}</option>)}</select>
            </div>
            {WINDOW_EVENTS.map((k) => (
              <div className="prop" key={k}><label>{k}</label>
                <input className="input" key={`${k}${getAttr(tree.root, k)}`} placeholder="handler name" defaultValue={getAttr(tree.root, k) ?? ''} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (getAttr(tree.root, k) ?? '')) commit((t) => { setAttr(t.root, k, v ? encodeAttr(v) : null); }); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
              </div>
            ))}
            <div className="prop"><label title="onTimer runs about every this many milliseconds (0 or empty = no timer)">timer</label>
              <input className="input" key={`timer${getAttr(tree.root, 'timer')}`} placeholder="milliseconds" defaultValue={getAttr(tree.root, 'timer') ?? ''} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (getAttr(tree.root, 'timer') ?? '')) commit((t) => { setAttr(t.root, 'timer', v ? encodeAttr(v) : null); }); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
            </div>
            {(['title', 'width', 'height'] as const).map((k) => (
              <div className="prop" key={k}><label>{k}</label>
                <input className="input" key={`${meta.id}${k}${getAttr(meta, k)}`} defaultValue={decodeEntities(getAttr(meta, k) ?? '')} onBlur={(e) => { if (e.target.value !== decodeEntities(getAttr(meta, k) ?? '')) commit((t) => { const m = findNode(t.root, meta.id)!; setAttr(m, k, encodeAttr(e.target.value)); }); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
              </div>
            ))}
          </div>
        )}
        {selected && selected !== tree.root && (
          <div className="prop-group">
            <div className="prop-search"><Search size={13} /><input className="input" placeholder="Search properties" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
            {(['Properties', 'Events'] as const).map((sec) => {
              const rows = gridSpecs.filter((sp) => (sp.kind === 'handler' ? 'Events' : 'Properties') === sec && sp.name.toLowerCase().includes(filter.toLowerCase()));
              if (!rows.length) return null;
              const setCount = rows.filter((sp) => getAttr(selected, sp.name) !== undefined).length;
              return <div key={sec}><div className="prop-sec">{sec}<span>{setCount}/{rows.length}</span></div>{rows.map((sp) => {
                const v = getAttr(selected, sp.name);
                return (
                  <div className={`prop${v === undefined ? ' unset' : ''}`} key={`${selected.id}:${sp.name}:${v ?? ''}`} data-prop={sp.name}>
                    <label title={sp.hint ?? sp.name} style={{ fontWeight: v === undefined ? 400 : 700 }}>{sp.name}</label>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {valueInput(sp.name, v ?? '')}
                      {v !== undefined && <button className="iconbtn" title="Reset to the default (removes the attribute)" onClick={() => setAttrNow(sp.name, null)}><X size={13} /></button>}
                    </div>
                  </div>
                );
              })}</div>;
            })}
          </div>
        )}
      </div>
    </div>
  );
}
