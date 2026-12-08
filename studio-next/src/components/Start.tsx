import { useEffect, useMemo, useState } from 'react';
import { FolderOpen, FilePlus2, Layers, Settings as Cog, Pin, PinOff, X, Trash2, Search, Rocket, Sparkles, FolderPlus } from 'lucide-react';
import * as S from '../store';
import { useStore } from '../store';
import { base } from '../lib/paths';
import { showMenu } from './ui';
import { chooseFolder, chooseProject } from '../commands';

/** The loading screen: the logo, a progress bar and what is being prepared. `ready` completes the bar; `onDone` runs after the fade. */
export function Splash({ ready, onDone, error }: { ready: boolean; onDone: () => void; error: string | null }) {
  const steps = ['Loading settings', 'Finding the toolchain', 'Starting the language service', 'Preparing the workbench', 'Ready'];
  const [pct, setPct] = useState(0);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setPct((p) => {
      const cap = ready ? 100 : 88;         // the bar waits for the real start-up at 88%
      const step = ready ? 4 : Math.max(0.4, (cap - p) * 0.045);
      return Math.min(cap, p + step);
    }), 40);
    return () => clearInterval(t);
  }, [ready]);
  useEffect(() => {
    if (pct >= 100 && !error) {
      const a = setTimeout(() => setLeaving(true), 250);
      const b = setTimeout(onDone, 750);
      return () => { clearTimeout(a); clearTimeout(b); };
    }
  }, [pct, error, onDone]);
  const label = error ? 'Coyote Studio could not start' : steps[Math.min(steps.length - 1, Math.floor((pct / 100) * steps.length))];
  return (
    <div className={`splash2${leaving ? ' leaving' : ''}`}>
      <div className="splash-glow" />
      <div className="splash-logo"><Sparkles size={44} /></div>
      <h1>Coyote Studio</h1>
      <p>Write, run and design Coyote programs</p>
      <div className="splash-bar"><i style={{ width: `${pct}%` }} /></div>
      <div className={`splash-status${error ? ' err' : ''}`}>{label}</div>
      {error && <div className="err-box">{error}</div>}
    </div>
  );
}

/** The first page after loading: recent projects on the left, the main actions on the right. */
export function StartScreen() {
  const info = useStore((s) => s.info);
  const recent = useStore((s) => s.settings.recent) as string[] | undefined;
  const pinned = useStore((s) => s.settings.pinned) as string[] | undefined;
  const hasWorkspace = useStore((s) => !!s.root);
  const [q, setQ] = useState('');
  useEffect(() => { void S.loadTemplates(); }, []);
  const rows = useMemo(() => {
    const pins = (pinned ?? []).filter((p) => typeof p === 'string');
    const rest = (recent ?? []).filter((p) => typeof p === 'string' && !pins.includes(p));
    const match = (p: string) => !q || (base(p) + ' ' + p).toLowerCase().includes(q.toLowerCase());
    return { pins: pins.filter(match), rest: rest.filter(match), total: pins.length + rest.length };
  }, [recent, pinned, q]);

  const open = (p: string) => void S.openFolder(p, true).catch((e) => S.toast(String(e), 'err'));
  const item = (p: string, isPinned: boolean) => (
    <div key={p} className="recent-row" onClick={() => open(p)}
      onContextMenu={(e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, [
        { label: 'Open', icon: <FolderOpen size={14} />, run: () => open(p) },
        { label: isPinned ? 'Unpin' : 'Pin to the top', icon: isPinned ? <PinOff size={14} /> : <Pin size={14} />, run: () => void S.togglePin(p) },
        { label: 'Remove from list', icon: <X size={14} />, run: () => void S.removeRecent(p) },
        { sep: true },
        { label: 'Delete from disk…', icon: <Trash2 size={14} />, danger: true, run: () => void S.deleteRecentProject(p) },
      ]); }}>
      <div className="rr-ic">{isPinned ? <Pin size={15} /> : <Rocket size={15} />}</div>
      <div className="rr-text"><b>{base(p)}</b><span title={p}>{p}</span></div>
      <div className="rr-actions" onClick={(e) => e.stopPropagation()}>
        <button className="iconbtn" title={isPinned ? 'Unpin' : 'Pin to the top'} onClick={() => void S.togglePin(p)}>{isPinned ? <PinOff size={14} /> : <Pin size={14} />}</button>
        <button className="iconbtn" title="Remove from list" onClick={() => void S.removeRecent(p)}><X size={14} /></button>
        <button className="iconbtn danger" title="Delete the project from disk" onClick={() => void S.deleteRecentProject(p)}><Trash2 size={14} /></button>
      </div>
    </div>
  );

  return (
    <div className="start">
      <div className="start-left">
        <div className="start-brand"><div className="brand-logo big"><Sparkles size={18} /></div><div><b>Coyote Studio</b><span>{info ? `Version ${info.version}` : ''}</span></div></div>
        <div className="start-search"><Search size={14} /><input placeholder="Search recent projects" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="start-list">
          {rows.pins.length > 0 && <div className="start-h">Pinned</div>}
          {rows.pins.map((p) => item(p, true))}
          {rows.rest.length > 0 && <div className="start-h">Recent</div>}
          {rows.rest.map((p) => item(p, false))}
          {rows.total === 0 && <div className="start-empty"><FolderPlus size={28} /><b>No projects yet</b><span>Create a solution or a project, or open a folder. It will be listed here.</span></div>}
          {rows.total > 0 && rows.pins.length + rows.rest.length === 0 && <div className="start-empty"><span>Nothing matches “{q}”.</span></div>}
        </div>
      </div>
      <div className="start-right">
        <div className="start-hero"><h1>Let’s build something</h1><p>Open what you were working on, or start a new solution.</p></div>
        <div className="start-actions">
          <button className="act-card primary" onClick={() => void S.openSolution()}><FolderOpen size={26} /><b>Open a solution</b><span>Pick a .cysln file</span></button>
          <button className="act-card" onClick={() => void S.newSolution()}><Layers size={26} /><b>Create a solution</b><span>Group several projects</span></button>
          <button className="act-card" onClick={() => S.openSettings()}><Cog size={26} /><b>Settings</b><span>Themes, fonts, toolchain</span></button>
        </div>
        <div className="start-links">
          <button className="link" onClick={() => S.setNewProjectOpen(true)}><FilePlus2 size={15} />New project…</button>
          <button className="link" onClick={chooseFolder}><FolderOpen size={15} />Open a folder…</button>
          <button className="link" onClick={chooseProject}><Rocket size={15} />Open a project file…</button>
          {hasWorkspace && <button className="link" onClick={() => S.setView('ide')}>Back to the workbench</button>}
        </div>
      </div>
    </div>
  );
}
