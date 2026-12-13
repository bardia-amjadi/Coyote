import { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutTemplate, Bug, Rocket, Check, CaseSensitive, ChevronDown, ChevronRight, Regex, WholeWord, Plus, Minus, Undo2, GitCommitHorizontal, GitBranch, Package, Play, Pause, StepForward, ArrowDownToLine, ArrowUpFromLine, Square, RefreshCw, Circle, Boxes, Hammer, Eraser, Archive, Download, FolderTree, Braces, Box, FileCode2, Layers, Star, Trash2, FolderPlus, FileArchive, Upload, ListChecks } from 'lucide-react';
import { api, errText } from '../api';
import * as S from '../store';
import { useStore } from '../store';
import { base, isCodeBehind, keyOf, rel } from '../lib/paths';
import { controlRows } from '../lib/outline';
import { FileIcon } from './Explorer';
import { indexOf, libCount, libMap, libModelUri, onIndexChange } from '../lang/workspace';
import { monaco } from '../lib/monaco';
import type { GitChange, GitLog, Hit } from '../types';

// ====================================================== search
export function SearchView() {
  const root = useStore((s) => s.root);
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState({ caseSensitive: false, regex: false, wholeWord: false });
  const [include, setInclude] = useState('');
  const [res, setRes] = useState<{ hits: Hit[]; truncated: boolean; error: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const tick = useRef(0);
  useEffect(() => {
    if (!root || !q) { setRes(null); return; }
    const my = ++tick.current;
    const t = setTimeout(async () => {
      setBusy(true);
      try { const r = await api.search(root, q, { ...opts, include }); if (my === tick.current) setRes({ hits: r.results, truncated: r.truncated, error: r.error }); } catch (e) { if (my === tick.current) setRes({ hits: [], truncated: false, error: errText(e) }); }
      if (my === tick.current) setBusy(false);
    }, 250);
    return () => clearTimeout(t);
  }, [q, opts, include, root]);
  const grouped = useMemo(() => { const m = new Map<string, Hit[]>(); for (const h of res?.hits ?? []) { if (!m.has(h.file)) m.set(h.file, []); m.get(h.file)!.push(h); } return [...m.entries()]; }, [res]);
  const T = ({ k, icon, title }: { k: keyof typeof opts; icon: React.ReactNode; title: string }) => <button className={`iconbtn${opts[k] ? ' on' : ''}`} title={title} onClick={() => setOpts({ ...opts, [k]: !opts[k] })}>{icon}</button>;
  if (!root) return <div className="empty">Open a folder to search in its files.</div>;
  return (
    <div>
      <div className="sv-input"><input autoFocus placeholder="Find in files" value={q} onChange={(e) => setQ(e.target.value)} />
        <T k="caseSensitive" icon={<CaseSensitive size={15} />} title="Match case" /><T k="wholeWord" icon={<WholeWord size={15} />} title="Whole word" /><T k="regex" icon={<Regex size={15} />} title="Regular expression" /></div>
      <div className="sv-input"><input placeholder="Only these file types (coy, json)" value={include} onChange={(e) => setInclude(e.target.value)} /></div>
      {res?.error && <div className="sv-pad" style={{ color: 'var(--err)' }}>{res.error}</div>}
      {res && !res.error && <div className="sv-pad" style={{ color: 'var(--faint)', padding: '0 12px 6px' }}>{res.hits.length}{res.truncated ? '+' : ''} result(s) in {grouped.length} file(s){busy ? ' …' : ''}</div>}
      {grouped.map(([file, hits]) => (
        <div key={file}>
          <div className="hit-file" onClick={() => setCollapsed({ ...collapsed, [file]: !collapsed[file] })}>
            {collapsed[file] ? <ChevronRight size={14} /> : <ChevronDown size={14} />}<FileIcon name={base(file)} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{base(file)}</span><span className="pcount" style={{ marginLeft: 'auto' }}>{hits.length}</span>
          </div>
          {!collapsed[file] && hits.map((h, i) => {
            const t = h.text.trimStart(); const cut = h.text.length - t.length; const a = Math.max(0, h.column - 1 - cut);
            return <div key={i} className="hit" title={`${rel(root, file)}:${h.line}`} onClick={() => void S.openFile(file, h.line, h.column)}>{t.slice(0, a)}<mark>{t.slice(a, a + h.length)}</mark>{t.slice(a + h.length)}</div>;
          })}
        </div>
      ))}
    </div>
  );
}

// ====================================================== git
const letter = (c: GitChange, staged: boolean) => (staged ? c.staged : c.unstaged === '?' ? 'U' : c.unstaged);
export function GitView() {
  const git = useStore((s) => s.git);
  const [msg, setMsg] = useState('');
  const [log, setLog] = useState<GitLog[]>([]);
  const [branches, setBranches] = useState<string[]>([]);
  const root = S.gitRoot();
  useEffect(() => { if (git?.repo && root) { api.gitLog(root, 15).then(setLog).catch(() => setLog([])); api.gitBranches(root).then(setBranches).catch(() => setBranches([])); } }, [git?.branch, git?.changes.length, root, git?.repo]);
  if (!root) return <div className="empty">Open a folder to use source control.</div>;
  if (!git || !git.repo) {
    return <div className="empty"><b style={{ color: 'var(--fg)' }}>No git repository</b><br />{git?.error?.includes('not found') ? 'Git is not installed or not on PATH.' : 'This folder is not under version control yet.'}
      {!git?.error?.includes('not found') && <div><button className="btn primary" onClick={() => void S.gitAction(() => api.gitInit(root), 'Repository created')}><GitBranch size={14} />Initialize repository</button></div>}</div>;
  }
  const staged = git.changes.filter((c) => c.staged !== ' ' && c.staged !== '?');
  const unstaged = git.changes.filter((c) => c.unstaged !== ' ');
  const abs = (p: string) => `${root}/${p}`;
  const Row = ({ c, isStaged }: { c: GitChange; isStaged: boolean }) => (
    <div className="tree-row" style={{ paddingLeft: 12 }} onClick={() => void S.openDiff(abs(c.path))} title={c.path}>
      <FileIcon name={base(c.path)} /><span className="name">{base(c.path)} <span style={{ color: 'var(--faint)', fontSize: 11 }}>{c.path.includes('/') ? c.path.replace(/\/[^/]+$/, '') : ''}</span></span>
      {isStaged ? <button className="iconbtn" title="Unstage" onClick={(e) => { e.stopPropagation(); void S.gitAction(() => api.gitUnstage(root, [c.path])); }}><Minus size={14} /></button> : <>
        <button className="iconbtn" title="Discard changes" onClick={async (e) => { e.stopPropagation(); if ((await S.askConfirm('Discard changes?', `${c.path} will go back to its last committed state.`, 'Discard', { danger: true })) === 'yes') void S.gitAction(() => api.gitDiscard(root, c.path, c.unstaged === '?')); }}><Undo2 size={14} /></button>
        <button className="iconbtn" title="Stage" onClick={(e) => { e.stopPropagation(); void S.gitAction(() => api.gitStage(root, [c.path])); }}><Plus size={14} /></button></>}
      <span className={`gitmark git-${letter(c, isStaged)}`}>{letter(c, isStaged)}</span>
    </div>
  );
  return (
    <div>
      <div className="sv-pad" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 12px 8px' }}>
        <GitBranch size={14} className="ficon dir" />
        <select className="input" style={{ height: 26 }} value={git.branch} onChange={(e) => void S.gitAction(() => api.gitCheckout(root, e.target.value, false), `Switched to ${e.target.value}`)}>
          {[...new Set([git.branch, ...branches])].map((b) => <option key={b}>{b}</option>)}</select>
        <button className="iconbtn" title="New branch" onClick={async () => { const n = await S.askText('New branch', '', 'Branch name', 'Create'); if (n) void S.gitAction(() => api.gitCheckout(root, n, true), `On branch ${n}`); }}><Plus size={14} /></button>
        <button className="iconbtn" title="Refresh" onClick={() => void S.refreshGit()}><RefreshCw size={13} /></button>
      </div>
      <div className="commit-box">
        <textarea placeholder="Message (Ctrl+Enter to commit)" value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { void S.gitAction(async () => { await api.gitCommit(root, msg); setMsg(''); }, 'Committed'); } }} />
        <button className="btn primary" disabled={!staged.length || !msg.trim()} onClick={() => void S.gitAction(async () => { await api.gitCommit(root, msg); setMsg(''); }, 'Committed')}><Check size={14} />Commit{staged.length ? ` (${staged.length})` : ''}</button>
        {git.ahead > 0 && <span className="chip">{git.ahead} commit(s) ahead of upstream</span>}
      </div>
      {staged.length > 0 && <><div className="section-title">Staged changes <span className="pcount">{staged.length}</span></div>{staged.map((c) => <Row key={`s${c.path}`} c={c} isStaged />)}</>}
      <div className="section-title">Changes <span className="pcount">{unstaged.length}</span>
        {unstaged.length > 0 && <button className="iconbtn" style={{ marginLeft: 'auto' }} title="Stage all" onClick={(e) => { e.stopPropagation(); void S.gitAction(() => api.gitStage(root, unstaged.map((c) => c.path))); }}><Plus size={14} /></button>}</div>
      {!unstaged.length && <div style={{ padding: '2px 16px', color: 'var(--faint)' }}>Working tree clean</div>}
      {unstaged.map((c) => <Row key={`u${c.path}`} c={c} isStaged={false} />)}
      {log.length > 0 && <><div className="section-title"><GitCommitHorizontal size={13} />History</div>{log.map((l) => <div key={l.hash} className="tree-row" style={{ paddingLeft: 16 }} title={`${l.author}, ${l.date}`}><span style={{ font: '11px var(--mono)', color: 'var(--accent2)' }}>{l.hash}</span><span className="name">{l.subject}</span></div>)}</>}
    </div>
  );
}

// ====================================================== run and debug
export function DebugView() {
  const d = useStore((s) => s.debug);
  const bps = useStore((s) => s.breakpoints);
  const running = useStore((s) => s.running);
  const manifest = useStore((s) => s.manifest);
  const all = Object.entries(bps).flatMap(([k, ls]) => ls.map((l) => ({ k, l })));
  const paused = d.phase === 'paused';
  return (
    <div>
      <div className="dbg-bar">
        {d.phase === 'idle' ? <>
          <button className="btn primary sm" disabled={running} onClick={() => void S.runEntry()}><Play size={13} />Run</button>
          <button className="btn sm" disabled={running} onClick={() => void S.startDebug()}><Bug size={13} />Debug</button></> : <>
          <button className="iconbtn" disabled={!paused} title="Continue (F8)" onClick={() => void S.debugStep('continue')}><Play size={15} className="tool-run" /></button>
          <button className="iconbtn" disabled={!paused} title="Step over (F10)" onClick={() => void S.debugStep('over')}><StepForward size={15} /></button>
          <button className="iconbtn" disabled={!paused} title="Step into (F11)" onClick={() => void S.debugStep('into')}><ArrowDownToLine size={15} /></button>
          <button className="iconbtn" disabled={!paused} title="Step out (Shift+F11)" onClick={() => void S.debugStep('out')}><ArrowUpFromLine size={15} /></button>
          <button className="iconbtn" title="Stop" onClick={() => void S.stopRun()}><Square size={14} className="tool-stop" /></button></>}
        <span style={{ marginLeft: 'auto', alignSelf: 'center', color: 'var(--faint)', fontSize: 12 }}>{d.phase === 'paused' ? 'Paused' : d.phase === 'idle' ? '' : 'Running…'}</span>
      </div>
      {manifest?.ok && manifest.workflows.length > 0 && d.phase === 'idle' && <><div className="section-title">Workflows</div>{manifest.workflows.map((w) => <div key={w} className="tree-row" style={{ paddingLeft: 14 }} onClick={() => void S.runWorkflowByName(w)}><Play size={13} className="tool-run" /><span className="name">cpx {w}</span></div>)}</>}
      <div className="section-title"><Pause size={12} />Call stack</div>
      {!d.stack.length && <div style={{ padding: '0 16px', color: 'var(--faint)' }}>{paused ? '(empty)' : 'Not paused'}</div>}
      {d.stack.map((f, i) => <div key={i} className={`frame-row${i === d.frame ? ' on' : ''}`} onClick={() => void S.selectFrame(i)}><b>{f.function ?? '?'}</b><span style={{ color: 'var(--faint)' }}>{f.file ? `${base(f.file)}:${f.line ?? ''}` : ''}</span></div>)}
      <div className="section-title"><Braces size={12} />Variables</div>
      {!d.vars.length && <div style={{ padding: '0 16px', color: 'var(--faint)' }}>{paused ? 'No local variables' : '—'}</div>}
      {d.vars.map((v, i) => <div key={i} className="var-row selectable"><span className="n">{v.name}</span><span>{v.value}</span>{v.type && <span className="t">{v.type}</span>}</div>)}
      {d.globals.length > 0 && <><div className="section-title">Globals</div>{d.globals.map((v, i) => <div key={i} className="var-row selectable"><span className="n">{v.name}</span><span>{v.value}</span></div>)}</>}
      <div className="section-title"><Circle size={11} fill="var(--err)" color="var(--err)" />Breakpoints <span className="pcount">{all.length}</span></div>
      {!all.length && <div style={{ padding: '0 16px', color: 'var(--faint)' }}>Click the gutter next to a line number (or press F9) to add one.</div>}
      {all.map(({ k, l }) => <div key={`${k}:${l}`} className="tree-row" style={{ paddingLeft: 14 }} onClick={() => { const doc = S.useStore.getState().docs[k]; if (doc) void S.openFile(doc.path, l); }}><Circle size={9} fill="var(--err)" color="var(--err)" /><span className="name">{base(k)}:{l}</span><button className="iconbtn" onClick={(e) => { e.stopPropagation(); const doc = S.useStore.getState().docs[k]; if (doc) void S.toggleBreakpoint(doc.path, l); }}><Minus size={13} /></button></div>)}
    </div>
  );
}

// ====================================================== project
function SolutionBlock() {
  const sln = useStore((s) => s.solution);
  const active = useStore((s) => s.projectRoot);
  const running = useStore((s) => s.running);
  if (!sln) return null;
  const sameDir = (a: string, b: string | null) => !!b && a.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === b.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return (
    <>
      <div className="section-title"><Layers size={12} />Solution · {sln.name}</div>
      {sln.error && <div style={{ padding: '0 16px 6px', color: 'var(--err)' }}>{sln.error}</div>}
      <div style={{ padding: '2px 14px 8px', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button className="btn sm" disabled={running || !!sln.error} onClick={() => void S.runSolutionCommand('build')}><Hammer size={13} />Build solution</button>
        <button className="btn sm" disabled={running || !!sln.error} onClick={() => void S.runSolutionCommand('start')}><Play size={13} className="tool-run" />Run startup</button>
        <button className="btn sm" disabled={running || !!sln.error} onClick={() => void S.runSolutionCommand('check')}><ListChecks size={13} />Check</button>
      </div>
      {sln.projects.map((p) => (
        <div key={p.path} className="tree-row" style={{ paddingLeft: 14 }} title={p.dir} onClick={() => void S.setActiveProject(p.dir)}>
          {p.name === sln.startup ? <Star size={14} className="tool-run" /> : p.type === 'library' ? <Package size={14} className="ficon" /> : <Rocket size={14} className="ficon" />}
          <span className="name" style={{ fontWeight: sameDir(p.dir, active) ? 700 : 400 }}>{p.name}</span>
          <span style={{ color: 'var(--faint)', fontSize: 11 }}>{p.type === 'library' ? 'library' : p.projectType || 'app'}</span>
          {p.name === sln.startup && <span className="tag startup">startup</span>}
          {p.type !== 'library' && p.name !== sln.startup && <button className="iconbtn" title="Set as startup project" onClick={(e) => { e.stopPropagation(); void S.setStartupProject(p.name); }}><Star size={13} /></button>}
          <button className="iconbtn" title="Remove from the solution (files stay)" onClick={(e) => { e.stopPropagation(); void S.removeFromSolution(p.name); }}><Trash2 size={13} /></button>
        </div>
      ))}
      {!sln.projects.length && !sln.error && <div style={{ padding: '0 16px', color: 'var(--faint)' }}>No projects yet.</div>}
      <div className="tree-row" style={{ paddingLeft: 14 }} onClick={() => S.setNewProjectOpen(true)}><FolderPlus size={14} /><span className="name">New project in solution…</span></div>
      <div className="tree-row" style={{ paddingLeft: 14 }} onClick={() => void S.addExistingProject()}><Plus size={14} /><span className="name">Add existing project…</span></div>
    </>
  );
}

export function ProjectSide() {
  const m = useStore((s) => s.manifest);
  const root = useStore((s) => s.projectRoot);
  const running = useStore((s) => s.running);
  const projects = useStore((s) => s.projects);
  const sln = useStore((s) => s.solution);
  if (!root || !m?.ok) return <div>{sln ? <SolutionBlock /> : <div className="empty">This folder has no project file.<br />A project is a folder with a <code>.cyproj</code> file.</div>}<div className="empty"><button className="btn" onClick={() => S.setNewProjectOpen(true)}>New Project…</button> <button className="btn" onClick={() => void S.newSolution()}>New Solution…</button></div></div>;
  const p = m.manifest ?? {};
  return (
    <div style={{ padding: '4px 0' }}>
      <div style={{ padding: '4px 14px 10px' }}>
        <div style={{ fontSize: 16, fontWeight: 700 }}>{String(p.name ?? base(root))}</div>
        <div style={{ color: 'var(--muted)' }}>{String(p.projectType ?? p.type ?? 'app')} · v{String(p.version ?? '1.0.0')}</div>
        <button className="btn sm" style={{ marginTop: 10 }} onClick={S.openProjectPage}>Properties…</button>
      </div>
      <SolutionBlock />
      {!sln && projects.length > 1 && <>
        <div className="section-title">Solution · {projects.length} projects</div>
        {projects.map((d) => <div key={d} className="tree-row" style={{ paddingLeft: 14 }} onClick={() => void S.setActiveProject(d)} title={d}><Rocket size={14} className={d === root ? 'tool-run' : 'ficon'} /><span className="name" style={{ fontWeight: d === root ? 700 : 400 }}>{base(d)}</span>{d === root && <span className="tag">active</span>}</div>)}
      </>}
      <div className="section-title">Build</div>
      {[['Run project', <Play size={14} className="tool-run" key="a" />, () => S.runEntry()], ['Build', <Hammer size={14} key="b" />, () => S.runWorkflowByName('build')], ['Restore packages', <Download size={14} key="c" />, () => S.runCpmCommand(['install'])], ['Clean', <Eraser size={14} key="d" />, () => S.cleanProject()]].map(([t, ic, fn]) => (
        <div key={String(t)} className="tree-row" style={{ paddingLeft: 14, opacity: running ? 0.5 : 1 }} onClick={() => (fn as () => void)()}>{ic as React.ReactNode}<span className="name">{String(t)}</span></div>))}
      {p.type === 'library' && <div className="tree-row" style={{ paddingLeft: 14 }} onClick={async () => { const x = await api.libPack(root, true); S.showPanel('run'); S.out(`${x.output}\n`, x.ok ? 'info' : 'err'); await S.loadLibs(root); }}><Archive size={14} /><span className="name">Pack and install library</span></div>}
      <div className="section-title">Templates</div>
      <div className="tree-row" style={{ paddingLeft: 14 }} onClick={() => void S.saveAsTemplate()}><FileArchive size={14} /><span className="name">Save project as template…</span></div>
      <div className="tree-row" style={{ paddingLeft: 14 }} onClick={() => void S.exportProjectAsTemplate()}><Upload size={14} /><span className="name">Export as template file…</span></div>
      <div className="tree-row" style={{ paddingLeft: 14 }} onClick={() => void S.importTemplate()}><Download size={14} /><span className="name">Import template file…</span></div>
      {!sln && <div className="tree-row" style={{ paddingLeft: 14 }} onClick={() => void S.newSolution()}><Layers size={14} /><span className="name">New solution…</span></div>}
      <div className="section-title">Requires</div>
      {(Array.isArray(p.requires) ? p.requires : []).map((r: string) => <div key={r} className="tree-row" style={{ paddingLeft: 14 }}><Package size={14} className="ficon" /><span className="name">{r}</span></div>)}
      {!(Array.isArray(p.requires) && p.requires.length) && <div style={{ padding: '0 16px', color: 'var(--faint)' }}>No libraries required.</div>}
      <div className="section-title">Workflows</div>
      {m.workflows.map((w) => <div key={w} className="tree-row" style={{ paddingLeft: 14 }} onClick={() => void S.runWorkflowByName(w)}><Play size={13} className="tool-run" /><span className="name">{w}</span></div>)}
    </div>
  );
}

// ====================================================== libraries
export function LibsView() {
  const [, force] = useState(0);
  useEffect(() => { const off = onIndexChange(() => force((n) => n + 1)); return () => { off(); }; }, []);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const libs = [...libMap().values()].sort((a, b) => a.name.localeCompare(b.name));
  const sln = useStore((s) => s.solution);
  const proot = useStore((s) => s.projectRoot);
  const need: string[] = useStore((s) => (Array.isArray(s.manifest?.manifest?.requires) ? s.manifest!.manifest!.requires : []));
  const slnLibs = (sln?.projects ?? []).filter((p) => p.type === 'library' && p.dir !== proot && !need.includes(p.name));
  return (
    <div>
      <div className="sv-pad" style={{ padding: '2px 12px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button className="btn sm" disabled={!proot} onClick={() => void S.addLibraryFromFile()}><FileArchive size={13} />Add library from file…</button>
        {slnLibs.length > 0 && <>
          <div style={{ color: 'var(--faint)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em' }}>Libraries in this solution</div>
          {slnLibs.map((p) => <button key={p.dir} className="btn sm" onClick={() => void S.addLibraryFromSolution(p.name)}><Plus size={13} />{p.name}</button>)}
        </>}
      </div>
      {need.length > 0 && <div className="sv-pad" style={{ padding: '0 12px 8px', color: 'var(--muted)', fontSize: 12 }}>Required by this project: {need.join(', ')}</div>}
      <div className="sv-pad" style={{ padding: '2px 12px 8px', color: 'var(--faint)' }}>{libCount()} libraries found <button className="iconbtn" style={{ float: 'right' }} title="Reload" onClick={() => void S.loadLibs(useStore.getState().projectRoot ?? useStore.getState().root ?? '')}><RefreshCw size={13} /></button></div>
      {!libs.length && <div className="empty">No libraries found. Install Coyote or set the toolchain folder in Settings.</div>}
      {libs.map((l) => (
        <div key={l.name}>
          <div className="tree-row" style={{ paddingLeft: 10 }} onClick={() => setOpen({ ...open, [l.name]: !open[l.name] })} title={l.path}>
            <span className="twist">{open[l.name] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span><Boxes size={15} className="ficon dir" /><span className="name">{l.name}</span><span style={{ color: 'var(--faint)', fontSize: 11 }}>{l.version}</span></div>
          {open[l.name] && l.files.map((f: string) => <div key={f} className="tree-row" style={{ paddingLeft: 36 }} onClick={() => { const u = libModelUri(l.name, f); if (u) S.openVirtual(u); }}><FileCode2 size={14} className="ficon coy" /><span className="name">{f}</span></div>)}
        </div>
      ))}
    </div>
  );
}

// ====================================================== outline
interface Sym { name: string; kind: string; line: number; children?: Sym[]; detail?: string }

function WindowControls({ xmlPath }: { xmlPath: string }) {
  const [text, setText] = useState<string | null>(null);
  const open = useStore((s) => s.docs[keyOf(xmlPath)]);
  useEffect(() => {
    let live = true;
    const fromModel = S.docText(open?.key ?? '');
    if (fromModel) { setText(fromModel); return; }
    api.read(xmlPath).then((t) => { if (live) setText(t); }).catch(() => { if (live) setText(''); });
    return () => { live = false; };
  }, [xmlPath, open?.dirty, open?.key]);
  if (text === null) return null;
  const rows = controlRows(text);
  if (!rows.length) return null;
  return (
    <div data-testid="outline-controls">
      <div className="section-title" style={{ marginTop: 10 }}>Window controls · {base(xmlPath)}</div>
      {rows.map((r) => (
        <div key={r.id} className="tree-row" data-control={r.tag} style={{ paddingLeft: 12 + r.depth * 14 }} onClick={() => void S.openDesigner(xmlPath)} title="Open in the designer">
          <LayoutTemplate size={13} className="ficon xml" /><span className="name">{r.tag}{r.label && <span style={{ color: 'var(--accent)' }}> {r.label}</span>}{r.handlers.length > 0 && <span style={{ color: 'var(--faint)' }}> {r.handlers.join(' ')}</span>}</span>
        </div>
      ))}
    </div>
  );
}

export function OutlineView() {
  const doc = useStore((s) => S.activeDoc(s));
  const [, force] = useState(0);
  useEffect(() => { const off = onIndexChange(() => force((n) => n + 1)); return () => { off(); }; }, []);
  const path = doc && doc.kind !== 'diff' ? doc.path : '';
  const isXml = /\.xml$/i.test(path);
  const isCoy = /\.coy$/i.test(path);
  if (!doc || !(isCoy || isXml)) return <div className="empty">Open a .coy or window .xml file to see its structure.</div>;
  // a window's code (Name.xml.coy) shows its controls too: the controls are what the code works with
  const xmlPath = isXml ? path : isCodeBehind(path) ? path.slice(0, -4) : null;
  if (isXml) return <div>{xmlPath && <WindowControls xmlPath={xmlPath} />}</div>;
  const ix = indexOf(doc.path);
  if (!ix) return <div className="empty">Indexing…</div>;
  const syms: Sym[] = [
    ...ix.classes.map((c: any): Sym => ({ name: c.name, kind: c.kind, line: c.line, children: c.members.map((m: any): Sym => ({ name: m.name, kind: m.kind, line: m.line, detail: m.kind === 'method' || m.kind === 'ctor' ? `(${(m.params ?? []).map((p: any) => p.name).join(', ')})` : m.type })) })),
    ...ix.methods.map((m: any): Sym => ({ name: m.name, kind: 'method', line: m.line, detail: `(${(m.params ?? []).map((p: any) => p.name).join(', ')})` })),
  ].sort((a, b) => a.line - b.line);
  const go = (line: number) => S.goTo(line);
  const icon = (k: string) => (k === 'class' || k === 'enum' || k === 'interface' ? <Box size={14} className="ficon dir" /> : k === 'field' || k === 'property' ? <Braces size={14} className="ficon xml" /> : <FolderTree size={14} className="ficon coy" />);
  return (
    <div>
      {ix.namespace && <div className="section-title">namespace {ix.namespace}</div>}
      {!syms.length && <div className="empty">No classes or methods yet.</div>}
      {syms.map((s) => (
        <div key={`${s.name}${s.line}`}>
          <div className="tree-row" style={{ paddingLeft: 12 }} onClick={() => go(s.line)}>{icon(s.kind)}<span className="name">{s.name}<span style={{ color: 'var(--faint)' }}> {s.detail ?? ''}</span></span><span style={{ color: 'var(--faint)', fontSize: 11 }}>{s.line}</span></div>
          {s.children?.map((c) => <div key={`${c.name}${c.line}`} className="tree-row" style={{ paddingLeft: 32 }} onClick={() => go(c.line)}>{icon(c.kind)}<span className="name">{c.name}<span style={{ color: 'var(--faint)' }}> {c.detail ?? ''}</span></span><span style={{ color: 'var(--faint)', fontSize: 11 }}>{c.line}</span></div>)}
        </div>
      ))}
      {xmlPath && <WindowControls xmlPath={xmlPath} />}
    </div>
  );
}

export { monaco, keyOf };
