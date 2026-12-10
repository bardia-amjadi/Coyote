import { useEffect, useRef, useState } from 'react';
import { Files, Search, GitBranch, Bug, Rocket, Library, ListTree, Settings, Play, Square, Hammer, Command, AlertCircle, AlertTriangle, LoaderCircle, Sparkles, FilePlus, FolderOpen, Save, SaveAll, Bug as BugIcon, StepForward, ArrowDownToLine, ArrowUpFromLine, PanelBottom, PanelLeft, Columns2, Wand2, Brush, Trash2, Package } from 'lucide-react';
import * as S from './store';
import { useStore, type SideView } from './store';
import { runKey, COMMANDS } from './commands';
import { base } from './lib/paths';
import { applyTheme } from './theme';
import { ContextMenu, useDrag } from './components/ui';
import { Explorer, ExplorerActions } from './components/Explorer';
import { SearchView, GitView, DebugView, ProjectSide, LibsView, OutlineView } from './components/SideViews';
import { EditorArea } from './components/EditorArea';
import { Panel } from './components/Panel';
import { Palette } from './components/Palette';
import { Dialogs, Toasts } from './components/Dialogs';
import { Splash, StartScreen } from './components/Start';

const VIEWS: { id: SideView; title: string; icon: JSX.Element }[] = [
  { id: 'explorer', title: 'Explorer', icon: <Files size={20} /> },
  { id: 'search', title: 'Search', icon: <Search size={20} /> },
  { id: 'git', title: 'Source Control', icon: <GitBranch size={20} /> },
  { id: 'debug', title: 'Run and Debug', icon: <Bug size={20} /> },
  { id: 'project', title: 'Project', icon: <Rocket size={20} /> },
  { id: 'libs', title: 'Libraries', icon: <Library size={20} /> },
  { id: 'outline', title: 'Outline', icon: <ListTree size={20} /> },
];

function TopBar() {
  const root = useStore((s) => s.root);
  const running = useStore((s) => s.running);
  const debug = useStore((s) => s.debug);
  const m = useStore((s) => s.manifest);
  const busy = running || debug.phase !== 'idle';
  return (
    <div className="topbar">
      <div className="brand" onClick={S.showStartPage} title="Start page" style={{ cursor: 'pointer' }}><div className="brand-logo"><Sparkles size={13} /></div>Coyote Studio</div>
      <div className="top-project" onClick={() => S.openPalette('commands', 'Open ')} title="Open a folder or project"><span>{root ? String(m?.manifest?.name ?? base(root)) : 'No folder open'}</span></div>
      <div className="top-spacer" />
      <div className="search-pill" onClick={() => S.openPalette('files')}><Search size={14} />Search files, or press Ctrl+Shift+P<kbd>Ctrl+P</kbd></div>
      <div className="top-spacer" />
      <div className="run-group">
        {busy
          ? <button className="btn danger" onClick={() => (running ? S.stopRun() : S.togglePanel())} title="Stop (Shift+F5)"><Square size={13} />Stop</button>
          : <button className="btn primary" onClick={() => void S.runEntry()} title="Run (F5)"><Play size={13} />Run</button>}
        <button className="btn" onClick={() => void S.startDebug()} disabled={busy} title="Debug (F6)"><Bug size={14} />Debug</button>
        <button className="btn icon ghost" onClick={() => void S.runWorkflowByName('build')} disabled={busy || !m?.ok} title="Build (Ctrl+Shift+B)"><Hammer size={15} /></button>
        <button className="btn icon ghost" onClick={() => S.openPalette('commands')} title="Command palette (Ctrl+Shift+P)"><Command size={15} /></button>
        <button className="btn icon ghost" onClick={S.openSettings} title="Settings (Ctrl+,)"><Settings size={15} /></button>
      </div>
    </div>
  );
}

type TbItem = { id: string; icon: JSX.Element; title: string; cmd?: string; run?: () => void; disabled?: boolean; sep?: boolean };
function Toolbar() {
  const running = useStore((s) => s.running);
  const debug = useStore((s) => s.debug);
  const m = useStore((s) => s.manifest);
  const doc = useStore((s) => S.activeDoc(s));
  const dirty = useStore((s) => Object.values(s.docs).some((d) => d.dirty));
  const busy = running || debug.phase !== 'idle';
  const paused = debug.phase === 'paused';
  const hasProject = !!m?.ok;
  const isXml = !!doc && doc.kind === 'file' && /\.xml(\.coy)?$/i.test(doc.path);
  const key = (cmd: string) => COMMANDS.find((c) => c.id === cmd);
  const items: TbItem[] = [
    { id: 'new', icon: <FilePlus size={15} />, title: 'New file (Ctrl+N)', cmd: 'file.newFile' },
    { id: 'open', icon: <FolderOpen size={15} />, title: 'Open folder', cmd: 'file.openFolder' },
    { id: 'save', icon: <Save size={15} />, title: 'Save (Ctrl+S)', cmd: 'file.save', disabled: !doc || doc.readOnly },
    { id: 'saveall', icon: <SaveAll size={15} />, title: 'Save all (Ctrl+Alt+S)', cmd: 'file.saveAll', disabled: !dirty },
    { id: 's1', icon: <span />, title: '', sep: true },
    { id: 'build', icon: <Hammer size={15} />, title: 'Build (Ctrl+Shift+B)', cmd: 'build.build', disabled: busy || !hasProject },
    { id: 'pack', icon: <Package size={15} />, title: 'Restore packages', cmd: 'build.restore', disabled: busy || !hasProject },
    { id: 'clean', icon: <Trash2 size={15} />, title: 'Clean project', cmd: 'build.clean', disabled: busy || !hasProject },
    { id: 's2', icon: <span />, title: '', sep: true },
    { id: 'run', icon: <Play size={15} />, title: 'Run (F5)', cmd: 'run.run', disabled: busy },
    { id: 'debug', icon: <BugIcon size={15} />, title: 'Start debugging (F6)', cmd: 'run.debug', disabled: busy },
    { id: 'stop', icon: <Square size={15} />, title: 'Stop (Shift+F5)', cmd: 'run.stop', disabled: !running },
    { id: 'cont', icon: <StepForward size={15} />, title: 'Continue (F8)', cmd: 'run.continue', disabled: !paused },
    { id: 'over', icon: <ArrowDownToLine size={15} />, title: 'Step over (F10)', cmd: 'run.over', disabled: !paused },
    { id: 'into', icon: <ArrowDownToLine size={15} style={{ transform: 'rotate(-90deg)' }} />, title: 'Step into (F11)', cmd: 'run.into', disabled: !paused },
    { id: 'out', icon: <ArrowUpFromLine size={15} />, title: 'Step out (Shift+F11)', cmd: 'run.out', disabled: !paused },
    { id: 's3', icon: <span />, title: '', sep: true },
    { id: 'format', icon: <Wand2 size={15} />, title: 'Format document (Shift+Alt+F)', cmd: 'code.format', disabled: !doc || doc.kind !== 'file' },
    { id: 'designer', icon: <Brush size={15} />, title: 'Open in Vision Designer (Ctrl+Shift+V)', cmd: 'view.designer', disabled: !isXml },
    { id: 's4', icon: <span />, title: '', sep: true },
    { id: 'side', icon: <PanelLeft size={15} />, title: 'Toggle side bar (Ctrl+B)', cmd: 'view.sidebar' },
    { id: 'panel', icon: <PanelBottom size={15} />, title: 'Toggle panel (Ctrl+J)', cmd: 'view.panel' },
    { id: 'split', icon: <Columns2 size={15} />, title: 'Split editor (Ctrl+\\)', cmd: 'view.split' },
  ];
  return (
    <div className="toolbar" role="toolbar" aria-label="Main toolbar">
      {items.map((it) => it.sep
        ? <div key={it.id} className="tb-sep" />
        : <button key={it.id} className={`tb-btn tb-${it.id}`} title={it.title} disabled={it.disabled} onClick={() => { const c = key(it.cmd!); if (c) void c.run(); }}>{it.icon}</button>)}
    </div>
  );
}

function ActivityBar() {
  const view = useStore((s) => s.sideView);
  const open = useStore((s) => s.sideOpen);
  const git = useStore((s) => s.git);
  const changes = git?.repo ? git.changes.length : 0;
  return (
    <div className="activity">
      {VIEWS.map((v) => (
        <button key={v.id} className={`act${open && view === v.id ? ' on' : ''}`} title={v.title} onClick={() => S.setSideView(v.id)}>
          {v.icon}{v.id === 'git' && changes > 0 && <span className="badge">{changes > 99 ? '99+' : changes}</span>}
        </button>
      ))}
      <div className="grow" />
      <button className="act" title="Settings (Ctrl+,)" onClick={S.openSettings}><Settings size={20} /></button>
    </div>
  );
}

function SideBar() {
  const view = useStore((s) => s.sideView);
  const width = useStore((s) => s.sideWidth);
  const start = useRef(width);
  const { drag, start: begin } = useDrag((dx) => S.setSideWidth(start.current + dx));
  const v = VIEWS.find((x) => x.id === view)!;
  return (
    <div className="sidebar" style={{ width }}>
      <div className="side-head"><span>{v.title}</span>{view === 'explorer' && <ExplorerActions />}</div>
      <div className="side-body">
        {view === 'explorer' && <Explorer />}
        {view === 'search' && <SearchView />}
        {view === 'git' && <GitView />}
        {view === 'debug' && <DebugView />}
        {view === 'project' && <ProjectSide />}
        {view === 'libs' && <LibsView />}
        {view === 'outline' && <OutlineView />}
      </div>
      <div className={`resizer-v${drag ? ' drag' : ''}`} onMouseDown={(e) => { start.current = width; begin(e); }} />
    </div>
  );
}

function StatusBar() {
  const git = useStore((s) => s.git);
  const problems = useStore((s) => s.problems);
  const cursor = useStore((s) => s.cursor);
  const running = useStore((s) => s.running);
  const debug = useStore((s) => s.debug);
  const info = useStore((s) => s.info);
  const tester = useStore((s) => s.settings.testerMode);
  const projects = useStore((s) => s.projects);
  const projectRoot = useStore((s) => s.projectRoot);
  const doc = useStore((s) => S.activeDoc(s));
  const all = Object.values(problems).flat();
  const errs = all.filter((d) => d.severity !== 'warning').length;
  const warns = all.length - errs;
  const dbg = debug.phase !== 'idle';
  return (
    <div className={`statusbar${dbg ? ' debugging' : ''}`}>
      {git?.repo && <div className="st" onClick={() => S.setSideView('git')} title="Source control"><GitBranch size={13} />{git.branch || 'HEAD'}{git.ahead > 0 && ` ↑${git.ahead}`}{git.behind > 0 && ` ↓${git.behind}`}</div>}
      <div className="st" onClick={() => S.showPanel('problems')} title="Problems"><AlertCircle size={13} />{errs}<AlertTriangle size={13} style={{ marginLeft: 6 }} />{warns}</div>
      {running && <div className="st plain"><LoaderCircle size={13} className="spin" />Running</div>}
      {dbg && <div className="st plain"><Bug size={13} />{debug.phase === 'paused' ? `Paused at line ${debug.line}` : debug.phase === 'starting' ? 'Starting debugger' : 'Debugging'}</div>}
      {tester && <div className="st tester" onClick={() => S.showPanel('logs')} title="Tester mode: open the logs">TESTER</div>}
      <div className="st-spacer" />
      {doc?.kind === 'file' && <><div className="st" onClick={() => S.openPalette('goto')}>Ln {cursor.line}, Col {cursor.col}</div><div className="st plain">{/\.coy$/i.test(doc.path) ? 'Coyote' : doc.title.split('.').pop()?.toUpperCase()}</div></>}
      {projects.length > 1 && <div className="st" onClick={() => S.setSideView('project')} title="Active project"><Rocket size={13} />{base(projectRoot ?? '')}</div>}
      <div className="st" onClick={S.openSettings} title={info?.toolchain.dir ?? 'No toolchain found'}>{info?.toolchain.dir ? `Coyote ${info.version}` : 'Toolchain missing'}</div>
    </div>
  );
}

export function App() {
  const ready = useStore((s) => s.ready);
  const sideOpen = useStore((s) => s.sideOpen);
  const panelOpen = useStore((s) => s.panelOpen);
  const settings = useStore((s) => s.settings);
  const view = useStore((s) => s.view);
  const [failed, setFailed] = useState<string | null>(null);
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => { S.initApp().catch((e) => setFailed(String(e))); }, []);
  useEffect(() => { if (ready) applyTheme(settings); }, [ready, settings]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt') return; runKey(e); };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  useEffect(() => {
    const block = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    window.addEventListener('dragover', block); window.addEventListener('drop', block);
    return () => { window.removeEventListener('dragover', block); window.removeEventListener('drop', block); };
  }, []);

  if (!ready || !splashDone) return <Splash ready={ready} error={failed} onDone={() => setSplashDone(true)} />;
  if (view === 'start') return (
    <div className="app is-start">
      <StartScreen />
      <Dialogs />
      <Toasts />
      <ContextMenu />
    </div>
  );
  return (
    <div className="app">
      <TopBar />
      <Toolbar />
      <div className="main">
        <ActivityBar />
        {sideOpen && <SideBar />}
        <div className="center">
          <EditorArea />
          {panelOpen && <Panel />}
        </div>
      </div>
      <StatusBar />
      <Palette />
      <Dialogs />
      <Toasts />
      <ContextMenu />
    </div>
  );
}
