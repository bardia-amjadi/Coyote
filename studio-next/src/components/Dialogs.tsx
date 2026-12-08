import { useEffect, useRef, useState } from 'react';
import { Terminal, Package, LayoutTemplate, X, Check, Info, AlertCircle, FileArchive, Trash2, Upload, Download } from 'lucide-react';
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

const BUILTIN: Record<string, { name: string; desc: string; icon: React.ReactNode }> = {
  console: { name: 'Console App', desc: 'A program that runs in the terminal.', icon: <Terminal size={18} /> },
  library: { name: 'Library', desc: 'Reusable code you can pack and share.', icon: <Package size={18} /> },
  vui: { name: 'Windows App (VUI)', desc: 'A window built with Vision UI, with a counter to start from.', icon: <LayoutTemplate size={18} /> },
};
// the dialog's kinds are what project_new takes: app, library, vui, or template:<name>
const kindOf = (id: string, source: string) => (source === 'user' ? `template:${id}` : id === 'console' ? 'app' : id);

function NewProjectDialog() {
  const open = useStore((s) => s.newProjectOpen);
  const last = useStore((s) => s.settings.lastProjectDir);
  const home = useStore((s) => s.info?.home);
  const templates = useStore((s) => s.templates);
  const solution = useStore((s) => s.solution);
  const root = useStore((s) => s.root);
  const [kind, setKind] = useState('app');
  const [name, setName] = useState('MyApp');
  const [parent, setParent] = useState('');
  const [inSolution, setInSolution] = useState(true);
  useEffect(() => { if (open) { setParent((p) => p || (last ? last.replace(/[\\/][^\\/]*$/, '') : home ?? '')); } }, [open, last, home]);
  const joined = !!solution && !solution.error && !!root && inSolution;
  if (!open) return null;
  const valid = /^[A-Za-z][A-Za-z0-9_.-]*$/.test(name) && (!!parent || joined);
  const list = templates.length ? templates : Object.keys(BUILTIN).map((id) => ({ id, title: BUILTIN[id].name, source: 'built-in' as const, description: BUILTIN[id].desc }));
  const place = joined ? (root as string) : parent;
  return (
    <Scrim onClose={() => S.setNewProjectOpen(false)}>
      <div className="dialog wide">
        <h2>New project</h2><p>Pick a template, name it, and choose where it goes.</p>
        <div className="tiles">
          {list.map((t) => {
            const k = kindOf(t.id, t.source);
            const b = BUILTIN[t.id];
            return (
              <div key={`${t.source}:${t.id}`} className={`tile${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>
                <div className="ic">{t.source === 'built-in' && b ? b.icon : <FileArchive size={18} />}</div>
                <b>{t.title}</b><span>{(t.source === 'built-in' ? b?.desc : t.description) || (t.source === 'user' ? 'Your template.' : '')}</span>
                {t.source === 'user' && <div className="tile-actions">
                  <button className="iconbtn" title="Export this template to a file" onClick={(e) => { e.stopPropagation(); void S.exportTemplate(t.id); }}><Download size={13} /></button>
                  <button className="iconbtn" title="Delete this template" onClick={(e) => { e.stopPropagation(); void S.removeTemplate(t.id).then(() => { if (kind === k) setKind('app'); }); }}><Trash2 size={13} /></button>
                </div>}
              </div>
            );
          })}
          <div className="tile" onClick={() => void S.importTemplate()} title="Read a .cytpl template file"><div className="ic"><Upload size={18} /></div><b>Import template…</b><span>Add a template someone shared as a .cytpl file.</span></div>
        </div>
        <div className="grid2">
          <div className="field"><label>Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />{name && !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(name) && <span style={{ color: 'var(--err)', fontSize: 12 }}>Start with a letter; use letters, digits, “_”, “.” or “-”.</span>}</div>
          <div className="field"><label>Location</label><div style={{ display: 'flex', gap: 6 }}><input className="input" value={place} disabled={joined} onChange={(e) => setParent(e.target.value)} /><button className="btn" disabled={joined} onClick={async () => { const d = await api.pickFolder(); if (d) setParent(d); }}>Browse…</button></div></div>
        </div>
        {solution && !solution.error && <label className="check"><input type="checkbox" checked={inSolution} onChange={(e) => setInSolution(e.target.checked)} /> Add to the open solution “{solution.name}”</label>}
        <div className="actions"><button className="btn" onClick={() => S.setNewProjectOpen(false)}>Cancel</button><button className="btn primary" disabled={!valid} onClick={() => void S.newProject(place, name, kind, joined)}>Create project</button></div>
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
