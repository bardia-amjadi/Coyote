import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Copy, Trash2, ArrowUp, ArrowDown, Code2, Type, MousePointerClick, TextCursorInput, CheckSquare, Rows3, Plus, X } from 'lucide-react';
import { useStore, type Doc } from '../store';
import * as S from '../store';
import { modelOf, replaceAll } from '../lib/models';
import { keyOf } from '../lib/paths';
import {
  parseXml, serializeXml, findNode, findParent, isContainer, removeNode, moveNode, nudge, cloneNode, newNode,
  getAttr, setAttr, decodeEntities, encodeAttr, TOOLBOX, XmlError, type VNode,
} from '../lib/vxml';

type Tree = { prolog: string; root: VNode };
type Drop = { id: number; pos: 'before' | 'after' | 'into' } | null;

const NAMED: Record<string, string> = { accent: '#2563eb', white: '#ffffff', black: '#111111', muted: '#6b7280', red: '#dc2626', green: '#16a34a', blue: '#2563eb', yellow: '#eab308', gray: '#9ca3af', grey: '#9ca3af' };
const color = (v?: string) => (v ? NAMED[v.toLowerCase()] ?? v : undefined);
const TOOL_ICON: Record<string, JSX.Element> = { Label: <Type size={15} />, Button: <MousePointerClick size={15} />, TextBox: <TextCursorInput size={15} />, CheckBox: <CheckSquare size={15} />, StackPanel: <Rows3 size={15} /> };
const KNOWN_ATTRS = ['text', 'width', 'height', 'margin', 'align', 'valign', 'color', 'background', 'fontSize', 'bold', 'style', 'onClick', 'orientation', 'spacing', 'checked', 'name'];
const justify = (a?: string) => (a === 'center' ? 'center' : a === 'right' ? 'flex-end' : 'flex-start');
const alignV = (a?: string) => (a === 'middle' || a === 'center' ? 'center' : a === 'bottom' ? 'flex-end' : 'flex-start');
const px = (v?: string) => (v && /^\d+(\.\d+)?$/.test(v) ? `${v}px` : v);

function styleOf(n: VNode, parent: VNode | null): CSSProperties {
  const a = (k: string) => getAttr(n, k);
  const horizParent = parent?.tag === 'StackPanel' && getAttr(parent, 'orientation') === 'horizontal';
  const st: CSSProperties = { width: px(a('width')), height: px(a('height')), margin: px(a('margin')), color: color(a('color')), background: color(a('background')), fontSize: a('fontSize') ? Number(a('fontSize')) : undefined, fontWeight: a('bold') === 'true' ? 700 : undefined };
  for (const k of Object.keys(st) as (keyof CSSProperties)[]) if (st[k] === undefined) delete st[k];
  if (!horizParent) st.alignSelf = a('width') ? (a('align') === 'center' ? 'center' : a('align') === 'right' ? 'flex-end' : 'flex-start') : 'stretch';
  return st;
}

interface Ctx { sel: number | null; drop: Drop; select: (id: number) => void; setDrop: (d: Drop) => void; onDropOn: (e: React.DragEvent, n: VNode, parent: VNode | null) => void }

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
  switch (n.tag) {
    case 'Label':
      return <div className={`${cls} vtext`} style={{ ...base, justifyContent: justify(a('align')), alignItems: alignV(a('valign')) }} {...dnd}>{shown || ' '}</div>;
    case 'Button': {
      const sec = a('style') === 'secondary';
      return <div className={`${cls} vbtn`} style={{ background: sec ? '#e5e7eb' : '#2563eb', color: sec ? '#222' : '#fff', minHeight: 32, ...base, ...(sec && !a('color') ? { color: '#222' } : null), ...(a('background') ? { background: color(a('background')) } : null) }} {...dnd}>{shown}</div>;
    }
    case 'TextBox':
      return <div className={`${cls} vbox`} style={base} {...dnd}>{shown || ' '}</div>;
    case 'CheckBox':
      return <div className={`${cls} vtext`} style={{ ...base, gap: 8 }} {...dnd}><span style={{ width: 16, height: 16, border: '1.5px solid #888', borderRadius: 3, display: 'inline-block', background: a('checked') === 'true' ? '#2563eb' : '#fff' }} />{shown}</div>;
    case 'StackPanel': {
      const horiz = a('orientation') === 'horizontal';
      return (
        <div className={`${cls} vstack`} style={{ ...base, flexDirection: horiz ? 'row' : 'column', gap: Number(a('spacing') ?? 0), justifyContent: horiz ? justify(a('align')) : undefined, alignItems: horiz ? 'center' : undefined, minHeight: n.children.length ? undefined : 36, outline: n.children.length ? undefined : '1px dashed #bbb' }} {...dnd}>
          {n.children.map((c) => <Ctl key={c.id} n={c} parent={n} cx={cx} />)}
        </div>
      );
    }
    default:
      return <div className={`${cls} vtext`} style={{ ...base, background: '#fee', color: '#a00' }} {...dnd}>&lt;{n.tag}&gt;</div>;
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

  const addTo = (tag: string, targetId?: number | null, pos: 'before' | 'after' | 'into' = 'into') => {
    const tb = TOOLBOX.find((t) => t.tag === tag);
    if (!tb || !tree) return;
    const node = newNode(tb.tag, tb.attrs.map(([a, b]) => [a, b] as [string, string]));
    commit((t) => {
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

  const cx: Ctx = { sel, drop, select: setSel, setDrop, onDropOn };
  const body = tree.root.children.filter((c) => c.tag !== 'Meta');
  const attrsShown = selected ? selected.attrs.map(([k]) => k) : [];
  const addable = KNOWN_ATTRS.filter((k) => !attrsShown.includes(k));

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
        {TOOLBOX.map((t) => (
          <div key={t.tag} className="tb-item" draggable onDragStart={(e) => e.dataTransfer.setData('text/vtool', t.tag)} onDoubleClick={() => addTo(t.tag, sel)} onClick={() => addTo(t.tag, sel)} title="Click to add, or drag onto the window">
            {TOOL_ICON[t.tag]}<span>{t.label}</span><Plus size={13} style={{ marginLeft: 'auto', color: 'var(--faint)' }} />
          </div>
        ))}
        <div className="d-title" style={{ marginTop: 10 }}>Outline</div>
        <Outline n={tree.root} depth={0} sel={sel} select={setSel} />
      </div>

      <div className="d-canvas" onClick={() => setSel(null)} onDragOver={(e) => e.preventDefault()}>
        <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top center', width: w, height: h + 32 }}>
          <div className="win" style={{ width: w, height: h + 32 }}>
            <div className="win-title">{title || 'Window'}<i>– □ ×</i></div>
            <div className={`win-body${sel === tree.root.id ? ' vc sel' : ''}`} style={{ height: h, fontFamily: 'Segoe UI, system-ui, sans-serif' }}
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
            {(['title', 'width', 'height'] as const).map((k) => (
              <div className="prop" key={k}><label>{k}</label>
                <input className="input" key={`${meta.id}${k}${getAttr(meta, k)}`} defaultValue={decodeEntities(getAttr(meta, k) ?? '')} onBlur={(e) => { if (e.target.value !== decodeEntities(getAttr(meta, k) ?? '')) commit((t) => { const m = findNode(t.root, meta.id)!; setAttr(m, k, encodeAttr(e.target.value)); }); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
              </div>
            ))}
          </div>
        )}
        {selected && selected !== tree.root && (
          <div className="prop-group">
            {selected.attrs.map(([k, v]) => (
              <div className="prop" key={`${selected.id}:${k}`}>
                <label title={k}>{k}</label>
                <div style={{ display: 'flex', gap: 4 }}>
                  <input className="input" defaultValue={decodeEntities(v)} onBlur={(e) => { if (e.target.value !== decodeEntities(v)) commit((t) => { setAttr(findNode(t.root, selected.id)!, k, encodeAttr(e.target.value)); }); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                  <button className="iconbtn" title="Remove" onClick={() => commit((t) => { setAttr(findNode(t.root, selected.id)!, k, null); })}><X size={13} /></button>
                </div>
              </div>
            ))}
            {addable.length > 0 && (
              <div className="prop"><label>add…</label>
                <select className="input" value="" onChange={(e) => { const k = e.target.value; if (k) commit((t) => { setAttr(findNode(t.root, selected.id)!, k, k === 'bold' || k === 'checked' ? 'true' : '0'); }); }}>
                  <option value="">attribute</option>{addable.map((k) => <option key={k}>{k}</option>)}
                </select>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
