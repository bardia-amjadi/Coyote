import { useEffect, useRef, useState } from 'react';
import { Terminal, Package, LayoutTemplate, X, Check, Info, AlertCircle } from 'lucide-react';
import * as S from '../store';
import { useStore } from '../store';
import { api } from '../api';

function Scrim({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return <div className="scrim center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>{children}</div>;
}

function PromptDialog() {
  const p = useStore((s) => s.prompt);
  const [v, setV] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (p) { setV(p.value); setTimeout(() => { ref.current?.focus(); ref.current?.select(); }, 0); } }, [p]);
  if (!p) return null;
  return (
    <Scrim onClose={() => p.resolve(null)}>
      <div className="dialog" onKeyDown={(e) => { if (e.key === 'Escape') p.resolve(null); }}>
        <h2>{p.title}</h2>
        <div className="field" style={{ marginTop: 12 }}>{p.label && <label>{p.label}</label>}<input ref={ref} className="input" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && v.trim()) p.resolve(v.trim()); }} /></div>
        <div className="actions"><button className="btn" onClick={() => p.resolve(null)}>Cancel</button><button className="btn primary" disabled={!v.trim()} onClick={() => p.resolve(v.trim())}>{p.confirmText ?? 'OK'}</button></div>
      </div>
    </Scrim>
  );
}

function ConfirmDialog() {
  const c = useStore((s) => s.confirm);
  if (!c) return null;
  return (
    <Scrim onClose={() => c.resolve('no')}>
      <div className="dialog" onKeyDown={(e) => { if (e.key === 'Escape') c.resolve('no'); }}>
        <h2>{c.title}</h2><p style={{ marginBottom: 0 }}>{c.text}</p>
        <div className="actions">
          <button className="btn" onClick={() => c.resolve('no')}>Cancel</button>
          {c.extra && <button className="btn" onClick={() => c.resolve('extra')}>{c.extra}</button>}
          <button autoFocus className={`btn ${c.danger ? 'danger' : 'primary'}`} onClick={() => c.resolve('yes')}>{c.confirmText}</button>
        </div>
      </div>
    </Scrim>
  );
}

const KINDS = [
  { id: 'app', name: 'Console App', desc: 'A program that runs in the terminal.', icon: <Terminal size={18} /> },
  { id: 'library', name: 'Library', desc: 'Reusable code you can pack and share.', icon: <Package size={18} /> },
  { id: 'vui', name: 'Windows App (VUI)', desc: 'A window built with Vision UI, with a counter to start from.', icon: <LayoutTemplate size={18} /> },
];

function NewProjectDialog() {
  const open = useStore((s) => s.newProjectOpen);
  const last = useStore((s) => s.settings.lastProjectDir);
  const home = useStore((s) => s.info?.home);
  const [kind, setKind] = useState('app');
  const [name, setName] = useState('MyApp');
  const [parent, setParent] = useState('');
  useEffect(() => { if (open) { setParent((p) => p || (last ? last.replace(/[\\/][^\\/]*$/, '') : home ?? '')); } }, [open, last, home]);
  if (!open) return null;
  const valid = /^[A-Za-z][A-Za-z0-9_.-]*$/.test(name) && !!parent;
  return (
    <Scrim onClose={() => S.setNewProjectOpen(false)}>
      <div className="dialog wide">
        <h2>New project</h2><p>Pick a template, name it, and choose where it goes.</p>
        <div className="tiles">
          {KINDS.map((k) => <div key={k.id} className={`tile${kind === k.id ? ' on' : ''}`} onClick={() => setKind(k.id)}><div className="ic">{k.icon}</div><b>{k.name}</b><span>{k.desc}</span></div>)}
        </div>
        <div className="grid2">
          <div className="field"><label>Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />{name && !valid && <span style={{ color: 'var(--err)', fontSize: 12 }}>Start with a letter; use letters, digits, “_”, “.” or “-”.</span>}</div>
          <div className="field"><label>Location</label><div style={{ display: 'flex', gap: 6 }}><input className="input" value={parent} onChange={(e) => setParent(e.target.value)} /><button className="btn" onClick={async () => { const d = await api.pickFolder(); if (d) setParent(d); }}>Browse…</button></div></div>
        </div>
        <div className="actions"><button className="btn" onClick={() => S.setNewProjectOpen(false)}>Cancel</button><button className="btn primary" disabled={!valid} onClick={() => void S.newProject(parent, name, kind)}>Create project</button></div>
      </div>
    </Scrim>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.kind === 'ok' ? <Check size={16} /> : t.kind === 'err' ? <AlertCircle size={16} /> : <Info size={16} />}
          <span style={{ flex: 1 }}>{t.text}</span>
          <button className="iconbtn" onClick={() => S.dismissToast(t.id)}><X size={13} /></button>
        </div>
      ))}
    </div>
  );
}

export function Dialogs() { return <><PromptDialog /><ConfirmDialog /><NewProjectDialog /></>; }
