import { useEffect, useRef, useState } from 'react';
import { Terminal, Package, LayoutTemplate, X, Check, Info, AlertCircle, FileArchive, Trash2, Upload, Download } from 'lucide-react';
import * as S from '../store';
import { useStore } from '../store';
import { api } from '../api';
import { nameProblem, suggestFor, withExt, type FileTemplate } from '../lib/fileTemplates';
import { rel } from '../lib/paths';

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

/** "New File…": folder shown on top, the templates on the left, a name on the right. */
function NewFileDialog() {
  const nf = useStore((s) => s.newFile);
  const root = useStore((s) => s.root);
  const settings = useStore((s) => s.settings);
  const [sel, setSel] = useState('coy-class');
  const [name, setName] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (nf) { setName(''); setSel('coy-class'); setTimeout(() => ref.current?.focus(), 0); } }, [nf]);
  if (!nf) return null;
  const all = S.fileTemplates();
  void settings;
  const t = all.find((x) => x.id === sel) ?? all[0];
  const groups = Array.from(new Set(all.map((x) => x.group)));
  const folder = root ? (rel(root, nf.dir) || '.') : nf.dir;
  const problem = name ? nameProblem(name) : null;
  const preview = name && !problem ? t.build(name.trim(), { namespace: 'App' }).map((f) => f.path) : [];
  const create = () => { if (name.trim() && !problem) nf.resolve({ template: t, name: name.trim() }); };
  const typed = (v: string) => { setName(v); const sg = suggestFor(v); if (sg && sg !== sel && !all.find((x) => x.id === sel)?.user) setSel(sg); };
  const pick = (x: FileTemplate) => { setSel(x.id); setTimeout(() => ref.current?.focus(), 0); };
  return (
    <Scrim onClose={() => nf.resolve(null)}>
      <div className="dialog newfile" style={{ width: 640 }} onKeyDown={(e) => { if (e.key === 'Escape') nf.resolve(null); }}>
        <h2>New file</h2>
        <div style={{ color: 'var(--muted)', fontSize: 12, margin: '-4px 0 10px' }}>in folder <b data-testid="nf-folder" style={{ color: 'var(--fg)' }}>{folder}</b></div>
        <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 14, minHeight: 280 }}>
          <div className="nf-list" style={{ overflow: 'auto', maxHeight: 320, borderRight: '1px solid var(--border)', paddingRight: 8 }}>
            {groups.map((g) => (
              <div key={g}><div className="section-title" style={{ padding: '6px 4px 2px' }}>{g}</div>
                {all.filter((x) => x.group === g).map((x) => (
                  <div key={x.id} className={`tree-row${x.id === sel ? ' active' : ''}`} data-template={x.id} style={{ paddingLeft: 8 }} onClick={() => pick(x)} onDoubleClick={() => { pick(x); create(); }}>
                    <span className="name">{x.name}</span>
                    {x.user && <button className="iconbtn" title="Remove this template" onClick={(e) => { e.stopPropagation(); void S.deleteFileTemplate(x.id); setSel('coy-class'); }}><Trash2 size={12} /></button>}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div>
            <h3 style={{ margin: '0 0 4px' }}>{t.name}</h3>
            <p style={{ color: 'var(--muted)', marginTop: 0 }}>{t.description}</p>
            <div className="field"><label>Name {t.ext ? `(${t.ext} is added when you leave it out)` : ''}</label>
              <input ref={ref} className="input" value={name} placeholder={t.id === 'vui-window' ? 'SettingsWindow' : t.ext ? `Name${t.ext}` : 'name.ext'} onChange={(e) => typed(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') create(); }} /></div>
            {problem && <div style={{ color: 'var(--err, #e5484d)', fontSize: 12, marginTop: 6 }}>{problem}</div>}
            {preview.length > 0 && <div style={{ marginTop: 10, fontSize: 12, color: 'var(--muted)' }}>Creates:<ul style={{ margin: '4px 0 0 16px', padding: 0 }}>{preview.map((p) => <li key={p} data-testid="nf-creates">{folder === '.' ? '' : folder + '/'}{p}</li>)}</ul></div>}
          </div>
        </div>
        <div className="actions"><button className="btn" onClick={() => nf.resolve(null)}>Cancel</button><button className="btn primary" disabled={!name.trim() || !!problem} onClick={create}>Create</button></div>
      </div>
    </Scrim>
  );
}
void withExt;

const TYPES: { id: string; name: string; desc: string; icon: React.ReactNode }[] = [
  { id: 'windows-app-vui', name: 'Windows App (VUI)', desc: 'A desktop window built with Vision UI.', icon: <LayoutTemplate size={22} /> },
  { id: 'console-app', name: 'Console App', desc: 'A program that runs in the terminal.', icon: <Terminal size={22} /> },
  { id: 'library', name: 'Library', desc: 'Reusable code you can pack and share.', icon: <Package size={22} /> },
  { id: 'mine', name: 'My templates', desc: 'Templates you saved or imported.', icon: <FileArchive size={22} /> },
];
const NAME_RE = /^[A-Za-z][A-Za-z0-9_.-]*$/;

function NewProjectDialog() {
  const open = useStore((s) => s.newProjectOpen);
  const last = useStore((s) => s.settings.lastProjectDir);
  const home = useStore((s) => s.info?.home);
  const templates = useStore((s) => s.templates);
  const solution = useStore((s) => s.solution);
  const root = useStore((s) => s.root);
  const [step, setStep] = useState<1 | 2>(1);
  const [type, setType] = useState('windows-app-vui');
  const [tpl, setTpl] = useState('');
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const [inSolution, setInSolution] = useState(true);
  useEffect(() => { if (open) { setStep(1); setParent((p) => p || (last ? last.replace(/[\\/][^\\/]*$/, '') : home ?? '')); } }, [open, last, home]);
  const joined = !!solution && !solution.error && !!root && inSolution;
  if (!open) return null;
  const list = templates.filter((t) => (type === 'mine' ? t.source === 'user' : t.source === 'built-in' && t.projectType === type));
  const chosen = list.find((t) => t.id === tpl) ?? list[0];
  const typeInfo = TYPES.find((t) => t.id === type)!;
  const place = joined ? (root as string) : parent;
  const nameOk = NAME_RE.test(name);
  const pick = (id: string) => {
    setType(id);
    const first = templates.find((t) => (id === 'mine' ? t.source === 'user' : t.source === 'built-in' && t.projectType === id));
    setTpl(first?.id ?? '');
    const sample = id === 'library' ? 'MyLibrary' : id === 'console-app' ? 'MyConsoleApp' : id === 'mine' ? 'MyProject' : 'MyApp';
    setName((n) => (n && !['MyLibrary', 'MyConsoleApp', 'MyProject', 'MyApp'].includes(n) ? n : sample));
    setStep(2);
  };
  return (
    <Scrim onClose={() => S.setNewProjectOpen(false)}>
      <div className="dialog wizard">
        <div className="wiz-steps"><span className={step === 1 ? 'on' : 'done'}>1  Project type</span><i /><span className={step === 2 ? 'on' : ''}>2  Name, location and template</span></div>
        {step === 1 && <>
          <h2>Create a new project</h2><p>What do you want to build?</p>
          <div className="type-grid">
            {TYPES.map((t) => (
              <div key={t.id} className="type-card" onClick={() => pick(t.id)}>
                <div className="ic">{t.icon}</div><b>{t.name}</b><span>{t.desc}</span>
              </div>
            ))}
          </div>
          <div className="actions"><button className="btn" onClick={() => void S.importTemplate()}><Upload size={14} />Import template…</button><span style={{ flex: 1 }} /><button className="btn" onClick={() => S.setNewProjectOpen(false)}>Cancel</button></div>
        </>}
        {step === 2 && <>
          <h2>{typeInfo.name}</h2><p>Pick a starting point, then name the project.</p>
          <div className="wiz-body">
            <div className="tpl-list">
              {list.length === 0 && <div className="empty">{type === 'mine' ? 'No templates yet. Save a project as a template, or import a .cytpl file.' : 'No templates.'}</div>}
              {list.map((t) => (
                <div key={t.id} className={`tpl${chosen?.id === t.id ? ' on' : ''}`} onClick={() => setTpl(t.id)}>
                  <div className="ic"><FileArchive size={16} /></div>
                  <div><b>{t.title}</b><span>{t.description}</span></div>
                  {t.source === 'user' && <div className="tile-actions">
                    <button className="iconbtn" title="Export this template to a file" onClick={(e) => { e.stopPropagation(); void S.exportTemplate(t.id); }}><Download size={13} /></button>
                    <button className="iconbtn" title="Delete this template" onClick={(e) => { e.stopPropagation(); void S.removeTemplate(t.id); }}><Trash2 size={13} /></button>
                  </div>}
                </div>
              ))}
            </div>
            <div className="wiz-form">
              <div className="field"><label>Project name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />{name && !nameOk && <span style={{ color: 'var(--err)', fontSize: 12 }}>Start with a letter; use letters, digits, “_”, “.” or “-”.</span>}</div>
              <div className="field"><label>Location</label><div style={{ display: 'flex', gap: 6 }}><input className="input" value={place} disabled={joined} onChange={(e) => setParent(e.target.value)} /><button className="btn" disabled={joined} onClick={async () => { const d = await api.pickFolder(); if (d) setParent(d); }}>Browse…</button></div></div>
              {solution && !solution.error && <label className="check"><input type="checkbox" checked={inSolution} onChange={(e) => setInSolution(e.target.checked)} /> Add to the open solution “{solution.name}”</label>}
              <div className="hint">The project goes into <code>{place ? `${place.replace(/[\\/]+$/, '')}${joined ? '' : '/' + (name || '…')}` : '…'}</code></div>
            </div>
          </div>
          <div className="actions"><button className="btn" onClick={() => setStep(1)}>Back</button><span style={{ flex: 1 }} /><button className="btn" onClick={() => S.setNewProjectOpen(false)}>Cancel</button><button className="btn primary" disabled={!nameOk || !place || !chosen} onClick={() => void S.newProject(place, name, `template:${chosen!.id}`, joined)}>Create project</button></div>
        </>}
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

export function Dialogs() { return <><PromptDialog /><ConfirmDialog /><NewFileDialog /><NewProjectDialog /></>; }
