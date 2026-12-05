import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Columns2, LayoutTemplate, X, Lock, Settings, Rocket, Home, GitCompare } from 'lucide-react';
import * as S from '../store';
import { useStore, type Doc, type Group } from '../store';
import { editorOptions, monaco } from '../lib/monaco';
import { modelOf, ensureModel } from '../lib/models';
import { base, dirOf, keyOf, norm, rel, languageOf } from '../lib/paths';
import { api } from '../api';
import { FileIcon } from './Explorer';
import { showMenu } from './ui';
import { Designer } from './Designer';
import { ProjectPage, SettingsPage, WelcomePage } from './Pages';

// Cross-file navigation (go to definition, peek): open the target in a tab instead of Monaco's own widget.
let openerInstalled = false;
function installOpener() {
  if (openerInstalled) return;
  openerInstalled = true;
  monaco.editor.registerEditorOpener({
    openCodeEditor(_src, resource, sel) {
      const line = sel && ('startLineNumber' in sel ? sel.startLineNumber : (sel as { lineNumber: number }).lineNumber);
      if (resource.scheme === 'coyote-lib') { S.openVirtual(resource, line); return true; }
      if (resource.scheme === 'file') { void S.openFile(resource.fsPath, line); return true; }
      return false;
    },
  });
}

function MonacoPane({ group, show }: { group: Group; show: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const bpDecor = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const dbgDecor = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const views = useRef(new Map<string, monaco.editor.ICodeEditorViewState | null>());
  const lastKey = useRef<string | null>(null);
  const settings = useStore((s) => s.settings);
  const doc = useStore((s) => (group.active ? s.docs[group.active] : null));
  const breakpoints = useStore((s) => s.breakpoints);
  const debug = useStore((s) => s.debug);
  const focusLine = useStore((s) => s.focusLine);
  const activeGroup = useStore((s) => s.activeGroup);
  const isEditorDoc = !!doc && (doc.kind === 'file' || doc.kind === 'virtual');

  useEffect(() => {
    installOpener();
    const ed = monaco.editor.create(host.current!, { ...editorOptions(useStore.getState().settings), model: null });
    editorRef.current = ed;
    bpDecor.current = ed.createDecorationsCollection();
    dbgDecor.current = ed.createDecorationsCollection();
    ed.onDidChangeCursorPosition((e) => S.setCursor(e.position.lineNumber, e.position.column));
    ed.onDidFocusEditorText(() => S.setActiveGroup(group.id));
    ed.onMouseDown((e) => {
      if (e.target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN || !e.target.position) return;
      const d = S.activeDoc(useStore.getState());
      const g = useStore.getState().groups.find((x) => x.id === group.id);
      const cur = g?.active ? useStore.getState().docs[g.active] : d;
      if (cur?.kind === 'file') void S.toggleBreakpoint(cur.path, e.target.position.lineNumber);
    });
    return () => { ed.dispose(); editorRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { editorRef.current?.updateOptions(editorOptions(settings)); }, [settings]);

  // show the model of the active document
  useEffect(() => {
    const ed = editorRef.current;
    if (!ed) return;
    if (lastKey.current && lastKey.current !== doc?.key) views.current.set(lastKey.current, ed.saveViewState());
    if (isEditorDoc && doc) {
      const m = modelOf(doc.key) ?? (doc.kind === 'virtual' ? monaco.editor.getModel(monaco.Uri.parse(doc.key)) ?? undefined : undefined);
      if (m && ed.getModel() !== m) { ed.setModel(m); const vs = views.current.get(doc.key); if (vs) ed.restoreViewState(vs); }
      ed.updateOptions({ readOnly: doc.readOnly });
      if (activeGroup === group.id) ed.focus();
      lastKey.current = doc.key;
    } else if (!isEditorDoc) lastKey.current = doc?.key ?? null;
  }, [doc?.key, isEditorDoc, activeGroup, group.id, doc?.readOnly, doc?.kind]);

  useEffect(() => { if (show) editorRef.current?.layout(); }, [show]);

  useEffect(() => {
    if (!focusLine || !doc || focusLine.key !== doc.key) return;
    const ed = editorRef.current;
    if (!ed || !isEditorDoc) return;
    const t = setTimeout(() => { ed.revealLineInCenter(focusLine.line); ed.setPosition({ lineNumber: focusLine.line, column: focusLine.col }); if (activeGroup === group.id) ed.focus(); }, 30);
    return () => clearTimeout(t);
  }, [focusLine, doc?.key, isEditorDoc, activeGroup, group.id, doc]);

  // breakpoints and the current debug line
  useEffect(() => {
    if (!doc || doc.kind !== 'file') { bpDecor.current?.clear(); return; }
    bpDecor.current?.set((breakpoints[doc.key] ?? []).map((l) => ({ range: new monaco.Range(l, 1, l, 1), options: { glyphMarginClassName: 'bp-glyph', isWholeLine: true, className: 'bp-line', glyphMarginHoverMessage: { value: 'Breakpoint' } } })));
  }, [breakpoints, doc]);
  useEffect(() => {
    if (!doc || doc.kind !== 'file' || debug.phase !== 'paused' || keyOf(debug.file) !== doc.key) { dbgDecor.current?.clear(); return; }
    dbgDecor.current?.set([{ range: new monaco.Range(debug.line, 1, debug.line, 1), options: { isWholeLine: true, className: 'dbg-line', glyphMarginClassName: 'dbg-glyph' } }]);
  }, [debug, doc]);

  return <div ref={host} className="editor-host" style={{ display: show && isEditorDoc ? 'block' : 'none' }} />;
}

function Breadcrumbs({ doc }: { doc: Doc }) {
  const root = useStore((s) => s.root);
  const on = useStore((s) => s.settings.breadcrumbs);
  if (!on || doc.kind !== 'file') return null;
  const parts = (root ? rel(root, doc.path) : norm(doc.path)).split('/');
  const isXml = /\.xml(\.coy)?$/i.test(doc.path);
  return (
    <div className="crumbs">
      {parts.map((p, i) => <span key={i} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>{i > 0 && <ChevronRight size={12} />}<span className={i === parts.length - 1 ? 'last' : ''}>{p}</span></span>)}
      {isXml && <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => void S.openDesigner(doc.path)}><LayoutTemplate size={13} />Designer</button>}
    </div>
  );
}

function DiffPage({ doc }: { doc: Doc }) {
  const host = useRef<HTMLDivElement>(null);
  const settings = useStore((s) => s.settings);
  useEffect(() => {
    let disposed = false;
    const root = S.gitRoot();
    let ed: monaco.editor.IStandaloneDiffEditor | null = null;
    (async () => {
      const [head, cur] = await Promise.all([api.gitShowHead(root, doc.path).catch(() => ''), api.read(doc.path).catch(() => '')]);
      if (disposed || !host.current) return;
      ed = monaco.editor.createDiffEditor(host.current, { automaticLayout: true, readOnly: true, renderSideBySide: true, fontSize: settings.fontSize, originalEditable: false, padding: { top: 10 } });
      const lang = languageOf(doc.path);
      ed.setModel({ original: monaco.editor.createModel(head, lang), modified: monaco.editor.createModel(cur, lang) });
    })();
    return () => { disposed = true; const m = ed?.getModel(); ed?.dispose(); m?.original.dispose(); m?.modified.dispose(); };
  }, [doc.path, settings.fontSize]);
  return <div ref={host} style={{ flex: 1, minHeight: 0 }} />;
}

function tabIcon(d: Doc) {
  switch (d.kind) {
    case 'settings': return <Settings size={15} className="ficon" />;
    case 'project': return <Rocket size={15} className="ficon coy" />;
    case 'welcome': return <Home size={15} className="ficon coy" />;
    case 'designer': return <LayoutTemplate size={15} className="ficon xml" />;
    case 'diff': return <GitCompare size={15} className="ficon json" />;
    case 'virtual': return <Lock size={14} className="ficon" />;
    default: return <FileIcon name={d.title} />;
  }
}

function Tabs({ group, focused }: { group: Group; focused: boolean }) {
  const docs = useStore((s) => s.docs);
  const groups = useStore((s) => s.groups);
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="tabs" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const k = e.dataTransfer.getData('text/tab'); if (k) S.moveTab(k, group.id); }}>
      {group.tabs.map((k) => {
        const d = docs[k];
        if (!d) return null;
        return (
          <div key={k} className={`tab${group.active === k ? ' active' : ''}${d.dirty ? ' dirty' : ''}${d.readOnly && d.kind !== 'settings' ? ' readonly' : ''}`} title={d.path || d.title}
            style={over === k ? { background: 'var(--accent-soft)' } : undefined} draggable onDragStart={(e) => e.dataTransfer.setData('text/tab', k)} onDragEnter={() => setOver(k)} onDragLeave={() => setOver(null)} onDrop={() => setOver(null)}
            onClick={() => S.activateTab(k, group.id)} onAuxClick={(e) => { if (e.button === 1) void S.closeTab(k, group.id); }}
            onContextMenu={(e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, [
              { label: 'Close', run: () => void S.closeTab(k, group.id) }, { label: 'Close Others', run: () => void S.closeOthers(k) }, { label: 'Close All', run: () => void S.closeAllTabs() }, { sep: true },
              { label: groups.length > 1 ? 'Merge Editors' : 'Split Right', run: () => { S.activateTab(k, group.id); S.splitEditor(); } },
              ...(d.path && d.kind === 'file' ? [{ label: 'Copy Path', run: () => void navigator.clipboard?.writeText(d.path) }, { label: 'Reveal in File Manager', run: () => void api.reveal(d.path) }] : []),
              ...(d.kind === 'file' && /\.xml(\.coy)?$/i.test(d.path) ? [{ label: 'Open in Vision Designer', run: () => void S.openDesigner(d.path) }] : []),
            ]); }}>
            {tabIcon(d)}<span className="tname">{d.title}</span><span className="dot" />
            <span className="x" onClick={(e) => { e.stopPropagation(); void S.closeTab(k, group.id); }}><X size={13} /></span>
          </div>
        );
      })}
      <div style={{ flex: 1 }} />
      {focused && <button className="iconbtn" style={{ alignSelf: 'center', marginRight: 4 }} title="Split editor (Ctrl+\)" onClick={S.splitEditor}><Columns2 size={15} /></button>}
    </div>
  );
}

function GroupView({ group }: { group: Group }) {
  const activeGroup = useStore((s) => s.activeGroup);
  const doc = useStore((s) => (group.active ? s.docs[group.active] : null));
  const focused = activeGroup === group.id;
  return (
    <div className={`group${focused ? ' focused' : ''}`} onMouseDown={() => S.setActiveGroup(group.id)}>
      <Tabs group={group} focused={focused} />
      {doc && <Breadcrumbs doc={doc} />}
      <MonacoPane group={group} show />
      {doc?.kind === 'welcome' && <WelcomePage />}
      {doc?.kind === 'settings' && <SettingsPage />}
      {doc?.kind === 'project' && <ProjectPage />}
      {doc?.kind === 'designer' && <Designer doc={doc} />}
      {doc?.kind === 'diff' && <DiffPage doc={doc} />}
      {!doc && <WelcomePage compact />}
    </div>
  );
}

export function EditorArea() {
  const groups = useStore((s) => s.groups);
  return <div className="editor-area">{groups.map((g) => <GroupView key={g.id} group={g} />)}</div>;
}

export { ensureModel, dirOf, base };
