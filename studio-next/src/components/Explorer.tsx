import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, File, FileCode2, FileJson, FileText, Folder, FolderOpen, FilePlus, FolderPlus, RefreshCw, LayoutTemplate, Copy, Trash2, Pencil, ExternalLink, Settings2 } from 'lucide-react';
import { api } from '../api';
import * as S from '../store';
import { useStore } from '../store';
import { base, dirOf, ext, isCodeBehind, keyOf, norm, rel } from '../lib/paths';
import { chooseFolder, newFileIn } from '../commands';
import { showMenu } from './ui';
import type { Entry } from '../types';

export function FileIcon({ name, dir, open }: { name: string; dir?: boolean; open?: boolean }) {
  if (dir) return open ? <FolderOpen size={16} className="ficon dir" /> : <Folder size={16} className="ficon dir" />;
  const e = ext(name);
  if (isCodeBehind(name)) return <FileCode2 size={16} className="ficon coy" />;
  if (e === 'coy') return <FileCode2 size={16} className="ficon coy" />;
  if (e === 'xml') return <LayoutTemplate size={16} className="ficon xml" />;
  if (e === 'json' || e === 'cyproj') return <FileJson size={16} className="ficon json" />;
  if (e === 'md' || e === 'txt') return <FileText size={16} className="ficon md" />;
  return <File size={16} className="ficon" />;
}

const GIT_LETTER = (c: { staged: string; unstaged: string }) => (c.unstaged === '?' ? 'U' : c.unstaged !== ' ' ? c.unstaged : c.staged);

function useDir(path: string, version: number) {
  const [items, setItems] = useState<Entry[] | null>(null);
  useEffect(() => {
    let live = true;
    api.list(path).then((r) => live && setItems(r)).catch(() => live && setItems([]));
    return () => { live = false; };
  }, [path, version]);
  return items;
}

function Row({ entry, depth, child }: { entry: Entry; depth: number; child?: Entry | null }) {
  const expanded = useStore((s) => !!s.expanded[norm(entry.path)]);
  const selected = useStore((s) => s.selected);
  const active = useStore((s) => { const d = S.activeDoc(s); return d?.path ?? ''; });
  const git = useStore((s) => s.git);
  const root = useStore((s) => s.projectRoot ?? s.root ?? '');
  const isDir = entry.dir;
  const nested = !!child;
  const open = isDir || nested ? expanded : false;
  const gitChange = git?.changes.find((c) => keyOf(`${root}/${c.path}`) === keyOf(entry.path));
  const mark = gitChange ? GIT_LETTER(gitChange) : '';

  const menu = (e: React.MouseEvent) => {
    e.preventDefault();
    S.useStore.setState({ selected: entry.path });
    const parent = isDir ? entry.path : entry.path.replace(/[\\/][^\\/]+$/, '');
    const xml = /\.xml$/i.test(entry.name);
    showMenu(e.clientX, e.clientY, [
      ...(isDir ? [{ label: 'New File…', icon: <FilePlus size={14} />, run: () => void newFileIn(entry.path) }, { label: 'New Folder…', icon: <FolderPlus size={14} />, run: async () => { const n = await S.askText('New folder', '', 'Name', 'Create'); if (n) await S.createFolder(entry.path, n); } }, { sep: true } as const] : [{ label: 'Open', icon: <File size={14} />, run: () => void S.openFile(entry.path) }, { label: 'New File in This Folder…', icon: <FilePlus size={14} />, run: () => void newFileIn(dirOf(entry.path)) }, { sep: true } as const]),
      ...(xml || isCodeBehind(entry.name) ? [{ label: 'Open in Vision Designer', icon: <LayoutTemplate size={14} />, run: () => void S.openDesigner(entry.path) }] : []),
      ...(!isDir && /\.coy$/i.test(entry.name) ? [{ label: 'Run This File', icon: <ExternalLink size={14} />, run: () => void S.runFile(entry.path) }] : []),
      { label: 'Rename…', icon: <Pencil size={14} />, keys: 'F2', run: async () => { const n = await S.askText('Rename', entry.name, 'New name', 'Rename'); if (n && n !== entry.name) await S.renamePath(entry.path, n); } },
      { label: 'Copy Path', icon: <Copy size={14} />, run: () => void navigator.clipboard?.writeText(entry.path) },
      { label: 'Reveal in File Manager', icon: <FolderOpen size={14} />, run: () => void api.reveal(entry.path) },
      { sep: true },
      { label: 'Delete', icon: <Trash2 size={14} />, danger: true, keys: 'Del', run: () => void S.deletePath(entry.path, isDir) },
      ...(parent ? [] : []),
    ]);
  };

  return (
    <>
      <div className={`tree-row${keyOf(selected) === keyOf(entry.path) || (!isDir && keyOf(active) === keyOf(entry.path) && !selected) ? ' sel' : ''}`} style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => { S.useStore.setState({ selected: entry.path }); if (isDir || nested) S.toggleExpanded(entry.path); if (!isDir) void S.openFile(entry.path); }}
        onDoubleClick={() => { if (!isDir && /\.xml$/i.test(entry.name)) void S.openDesigner(entry.path); }}
        onContextMenu={menu} title={entry.path}>
        <span className="twist">{isDir || nested ? (open ? <ChevronDown size={14} /> : <ChevronRight size={14} />) : null}</span>
        <FileIcon name={entry.name} dir={isDir} open={open} />
        <span className="name">{entry.name}</span>
        {mark && <span className={`gitmark git-${mark}`}>{mark}</span>}
      </div>
      {isDir && open && <Dir path={entry.path} depth={depth + 1} />}
      {nested && open && child && <Row entry={child} depth={depth + 1} />}
    </>
  );
}

function Dir({ path, depth }: { path: string; depth: number }) {
  const version = useStore((s) => s.treeVersion);
  const items = useDir(path, version);
  if (!items) return null;
  const names = new Set(items.map((i) => i.name));
  // Vision: X.xml.coy is the code behind X.xml and shows nested under it
  const behind = (i: Entry) => !i.dir && isCodeBehind(i.name) && names.has(i.name.slice(0, -4));
  return (
    <>
      {items.filter((i) => !behind(i)).map((i) => (
        <Row key={i.path} entry={i} depth={depth} child={!i.dir && /\.xml$/i.test(i.name) ? items.find((c) => c.name === i.name + '.coy') ?? null : null} />
      ))}
    </>
  );
}

export function Explorer() {
  const root = useStore((s) => s.root);
  const manifest = useStore((s) => s.manifest);
  const version = useStore((s) => s.treeVersion);
  const recent = useStore((s) => s.settings.recent) ?? [];
  const selected = useStore((s) => s.selected);
  const onKey = useCallback((e: React.KeyboardEvent) => {
    if (!selected || selected === root) return;
    if (e.key === 'F2') { void (async () => { const n = await S.askText('Rename', selected.split(/[\\/]/).pop() ?? '', 'New name', 'Rename'); if (n) await S.renamePath(selected, n); })(); }
    if (e.key === 'Delete') void S.deletePath(selected, false);
  }, [selected, root]);

  if (!root) {
    return (
      <div className="empty">
        <b style={{ color: 'var(--fg)' }}>No folder opened</b><br />Open a project folder to see its files here.
        <div><button className="btn primary" onClick={() => void chooseFolder()}>Open Folder</button></div>
        {recent.length > 0 && <><div style={{ marginTop: 18, fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.08em' }}>Recent</div>
          {recent.slice(0, 6).map((r) => <div key={r} className="link-row" style={{ padding: '4px 0' }} onClick={() => void S.openFolder(r)}>{base(r)}</div>)}</>}
      </div>
    );
  }
  const projectName = (manifest?.manifest?.name as string) ?? base(root);
  return (
    <div onKeyDown={onKey} tabIndex={0} style={{ outline: 'none', minHeight: '100%' }}>
      <div className="tree-row" style={{ fontWeight: 700, paddingLeft: 8 }} onClick={() => S.toggleExpanded(root)} onContextMenu={(e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, [{ label: 'New File…', icon: <FilePlus size={14} />, run: () => void newFileIn(root) }, { label: 'New Folder…', icon: <FolderPlus size={14} />, run: async () => { const n = await S.askText('New folder', '', 'Name', 'Create'); if (n) await S.createFolder(root, n); } }, { label: 'Reveal in File Manager', run: () => void api.reveal(root) }]); }}>
        <span className="twist">{S.useStore.getState().expanded[norm(root)] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
        <Settings2 size={15} className="ficon dir" /><span className="name" title={root}>{projectName}</span>
        {manifest?.manifest?.projectType === 'windows-app-vui' && <span className="tag">VUI</span>}
        <span className="chip" style={{ display: 'none' }}>{rel(root, root)}</span>
      </div>
      <TreeRoot root={root} version={version} />
    </div>
  );
}

function TreeRoot({ root, version }: { root: string; version: number }) {
  const open = useStore((s) => !!s.expanded[norm(root)]);
  void version;
  return open ? <Dir path={root} depth={1} /> : null;
}

export function ExplorerActions() {
  const root = useStore((s) => s.root);
  return (
    <div className="side-actions">
      <button className="iconbtn" title="New File" disabled={!root} onClick={() => void newFileIn()}><FilePlus size={15} /></button>
      <button className="iconbtn" title="New Folder" disabled={!root} onClick={async () => { const n = await S.askText('New folder', '', 'Name', 'Create'); if (n && root) await S.createFolder(root, n); }}><FolderPlus size={15} /></button>
      <button className="iconbtn" title="Refresh" onClick={() => void S.refreshTree()}><RefreshCw size={14} /></button>
    </div>
  );
}
