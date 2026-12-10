import { useEffect, useMemo, useState } from 'react';
import { Check, FolderOpen, Minus, X, Sparkles, Package, Palette, HardDrive, Download, PartyPopper, Trash2, Lock } from 'lucide-react';
import { api, errText, onProgress, windowAction, type Component, type Options, type Result, type State } from './api';
import { THEMES, applyTheme } from '../../studio-next/src/theme';

const EDITOR_FONTS: [string, string][] = [['', 'Default (Cascadia Code, JetBrains Mono, Consolas)'], ['JetBrains Mono', 'JetBrains Mono'], ['Cascadia Code', 'Cascadia Code'], ['Fira Code', 'Fira Code'], ['Source Code Pro', 'Source Code Pro'], ['Consolas', 'Consolas'], ['Courier New', 'Courier New']];
const UI_FONTS: [string, string][] = [['', 'Default (Inter, Segoe UI)'], ['Inter', 'Inter'], ['Segoe UI', 'Segoe UI'], ['Roboto', 'Roboto'], ['system-ui', 'System font'], ['Verdana', 'Verdana'], ['Georgia', 'Georgia (serif)']];
const TASKS: [string, string, string][] = [
  ['addtopath', 'Add Coyote to my PATH', 'So cpm, cpx and coyote work in any terminal.'],
  ['assoc', 'Open Coyote files with Studio', '.coy, .cyproj, .cysln and .cytpl.'],
  ['startmenu', 'Start menu shortcut', ''],
  ['desktop', 'Desktop shortcut', ''],
];
type Step = 'welcome' | 'components' | 'location' | 'look' | 'install' | 'done';
const STEPS: [Step, string, typeof Package][] = [['welcome', 'Welcome', Sparkles], ['look', 'Theme', Palette], ['components', 'Components', Package], ['location', 'Location', HardDrive], ['install', 'Install', Download], ['done', 'Finish', PartyPopper]];

const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

function FontPick({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  const known = options.some(([v]) => v === value);
  const [custom, setCustom] = useState(!known);
  return (
    <div className="fontpick">
      <select className="input" value={custom ? '__custom' : value} onChange={(e) => { if (e.target.value === '__custom') setCustom(true); else { setCustom(false); onChange(e.target.value); } }}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        <option value="__custom">Custom…</option>
      </select>
      {custom && <input className="input" defaultValue={value} placeholder="Font name" onBlur={(e) => onChange(e.target.value)} />}
      <span className="sample" style={{ fontFamily: value || undefined }}>Aa 123</span>
    </div>
  );
}

function TitleBar() {
  return (
    <div className="titlebar" data-tauri-drag-region>
      <span className="tb-title" data-tauri-drag-region>Coyote Setup</span>
      <button className="tb" aria-label="Minimize" onClick={() => void windowAction('minimize')}><Minus size={14} /></button>
      <button className="tb close" aria-label="Close" onClick={() => void windowAction('close')}><X size={14} /></button>
    </div>
  );
}

export default function App() {
  const [st, setSt] = useState<State | null>(null);
  const [step, setStep] = useState<Step>('welcome');
  const [o, setO] = useState<Options>({ dir: '', components: [], tasks: ['addtopath', 'assoc', 'startmenu'], theme: 'midnight', accent: '', uiFont: '', codeFont: '' });
  const [need, setNeed] = useState(0);
  const [prog, setProg] = useState({ fraction: 0, text: 'Starting…' });
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState('');
  const [launch, setLaunch] = useState(true);

  useEffect(() => {
    api.state().then((s) => {
      setSt(s);
      const m = s.manifest;
      setO((x) => ({ ...x, dir: s.installedDir ?? s.defaultDir, components: m ? m.components.filter((c) => !s.missing.includes(c.id) && (c.required || c.default !== false)).map((c) => c.id) : [] }));
    }).catch((e) => setErr(errText(e)));
  }, []);
  useEffect(() => { applyTheme({ theme: o.theme, accentColor: o.accent, uiFontFamily: o.uiFont, uiFontSize: 13 }); }, [o.theme, o.accent, o.uiFont]);
  useEffect(() => { if (st?.mode === 'install') api.size(o.components).then(setNeed).catch(() => setNeed(0)); }, [o.components, st?.mode]);

  const comps = st?.manifest?.components ?? [];
  // ticking a component also ticks what it needs; unticking something others need is blocked in the UI
  const chosen = useMemo(() => {
    const s = new Set(o.components);
    for (let changed = true; changed; ) { changed = false; for (const c of comps) if (s.has(c.id)) for (const n of c.needs) if (!s.has(n)) { s.add(n); changed = true; } }
    return s;
  }, [o.components, comps]);
  const toggle = (c: Component) => {
    if (c.required || st?.missing.includes(c.id)) return;
    if (chosen.has(c.id) && comps.some((d) => d.id !== c.id && chosen.has(d.id) && d.needs.includes(c.id))) return;
    setO((x) => ({ ...x, components: chosen.has(c.id) ? x.components.filter((i) => i !== c.id) : [...x.components, c.id] }));
  };
  const task = (id: string) => setO((x) => ({ ...x, tasks: x.tasks.includes(id) ? x.tasks.filter((t) => t !== id) : [...x.tasks, id] }));

  const start = async () => {
    setStep('install'); setErr('');
    const off = await onProgress(setProg);
    try { setRes(await api.install({ ...o, components: [...chosen] })); setStep('done'); } catch (e) { setErr(errText(e)); } finally { off(); }
  };
  const uninstall = async () => {
    setErr(''); setStep('install'); setProg({ fraction: 0.5, text: 'Removing Coyote…' });
    try { await api.uninstall(st?.installedDir ?? ''); setProg({ fraction: 1, text: 'Done' }); setStep('done'); } catch (e) { setErr(errText(e)); }
  };

  if (!st) return <div className="shell"><TitleBar /><div className="body center">{err ? <div className="err">{err}</div> : 'Loading…'}</div></div>;

  // ------------------------------------------------------------- uninstall mode
  if (st.mode === 'uninstall') {
    return (
      <div className="shell"><TitleBar />
        <div className="body center">
          <div className="hero-icon"><Trash2 size={30} /></div>
          {step === 'welcome' && <>
            <h1>Remove Coyote?</h1>
            <p className="lead">This removes Coyote from <b>{st.installedDir}</b>, its file types, PATH entry and shortcuts. Your own projects are never touched.</p>
            <div className="row"><button className="btn" onClick={() => void api.quit()}>Cancel</button><button className="btn danger" onClick={() => void uninstall()}>Uninstall</button></div>
          </>}
          {step === 'install' && <>{err ? <div className="err">{err}</div> : <><h1>Removing…</h1><div className="bar"><i style={{ width: '60%' }} /></div></>}</>}
          {step === 'done' && <><h1>Coyote was removed</h1><p className="lead">The last files disappear in a moment.</p><button className="btn primary" onClick={() => void api.quit()}>Close</button></>}
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------- install mode
  const stepIdx = STEPS.findIndex(([s]) => s === step);
  const go = (s: Step) => setStep(s);
  const next = () => setStep(STEPS[Math.min(stepIdx + 1, STEPS.length - 1)][0]);
  const back = () => setStep(STEPS[Math.max(stepIdx - 1, 0)][0]);
  const m = st.manifest;

  return (
    <div className="shell"><TitleBar />
      <div className="main">
        <aside className="rail">
          <div className="brand"><div className="logo"><Sparkles size={20} /></div><div><b>Coyote</b><span>{m ? `Version ${m.version}` : 'Setup'}</span></div></div>
          <ol>{STEPS.map(([id, label, Icon], i) => (
            <li key={id} className={`${id === step ? 'on' : ''}${i < stepIdx ? ' past' : ''}`}><span className="dot">{i < stepIdx ? <Check size={13} /> : <Icon size={13} />}</span>{label}</li>
          ))}</ol>
        </aside>
        <section className="body">
          {st.error && <div className="center"><h1>Nothing to install</h1><div className="err">{st.error}</div><button className="btn" onClick={() => void api.quit()}>Close</button></div>}
          {!st.error && step === 'welcome' && <div className="center">
            <h1>Welcome to Coyote</h1>
            <p className="lead">The Coyote language, its tools, libraries and Coyote Studio. It installs for you only, so no administrator rights are needed.</p>
            {st.installedDir && <div className="note">Coyote is already installed in <b>{st.installedDir}</b>. Installing again updates it in place.</div>}
            <div className="row"><button className="btn primary big" onClick={next}>Get started</button>{st.installedDir && <button className="btn big" onClick={() => void uninstall()}>Uninstall</button>}</div>
          </div>}
          {!st.error && step === 'components' && <div className="page">
            <h2>What to install</h2>
            <div className="list">{comps.map((c) => {
              const missing = st.missing.includes(c.id); const on = chosen.has(c.id);
              return <div key={c.id} className={`opt${on ? ' on' : ''}${missing ? ' off' : ''}`} onClick={() => toggle(c)}>
                <span className="box">{c.required ? <Lock size={12} /> : on ? <Check size={14} /> : null}</span>
                <div><b>{c.title}</b><span className="d">{missing ? 'Not included in this setup.' : c.description}</span></div>
                <span className="sz">{missing ? '' : size(c.sizeBytes)}</span>
              </div>;
            })}</div>
            <h3>Extras</h3>
            <div className="list tight">{TASKS.map(([id, t, d]) => <div key={id} className={`opt${o.tasks.includes(id) ? ' on' : ''}`} onClick={() => task(id)}><span className="box">{o.tasks.includes(id) && <Check size={14} />}</span><div><b>{t}</b>{d && <span className="d">{d}</span>}</div></div>)}</div>
          </div>}
          {!st.error && step === 'location' && <div className="page">
            <h2>Where to install</h2>
            <p className="lead">Coyote goes into this folder. Pick another one if you like.</p>
            <div className="row"><input className="input" value={o.dir} onChange={(e) => setO({ ...o, dir: e.target.value })} /><button className="btn" onClick={async () => { const d = await api.pickDir(); if (d) setO({ ...o, dir: d }); }}><FolderOpen size={14} />Browse…</button></div>
            <div className="note">This install needs about <b>{size(need)}</b>.</div>
          </div>}
          {!st.error && step === 'look' && <div className="page">
            <h2>Choose your theme</h2>
            <p className="lead">Pick a theme and fonts first. This setup uses them right now, and Coyote Studio starts with them. You can change everything later in Studio’s Settings.</p>
            <div className="swatches">{THEMES.map((t) => (
              <div key={t.id} className={`swatch${o.theme === t.id ? ' on' : ''}`} onClick={() => setO({ ...o, theme: t.id })}>
                <div className="prev" style={{ background: t.ui.editor }}><i style={{ background: '#' + t.syntax.keyword, width: '60%' }} /><i style={{ background: '#' + t.syntax.string, width: '80%' }} /><i style={{ background: '#' + t.syntax.function, width: '45%' }} /><i style={{ background: t.ui.accent, width: '30%' }} /></div>
                <div className="nm">{t.name}</div>
              </div>))}</div>
            <div className="rowset"><span>Accent color</span><span className="row"><input type="color" value={o.accent || '#7c5cff'} onChange={(e) => setO({ ...o, accent: e.target.value })} /><button className="btn sm" onClick={() => setO({ ...o, accent: '' })}>Reset</button></span></div>
            <div className="rowset"><span>Interface font</span><FontPick value={o.uiFont} options={UI_FONTS} onChange={(v) => setO({ ...o, uiFont: v })} /></div>
            <div className="rowset"><span>Code font</span><FontPick value={o.codeFont} options={EDITOR_FONTS} onChange={(v) => setO({ ...o, codeFont: v })} /></div>
          </div>}
          {!st.error && step === 'install' && <div className="center">
            {err ? <><h1>Setup could not finish</h1><div className="err">{err}</div><div className="row"><button className="btn" onClick={() => go('components')}>Back</button><button className="btn primary" onClick={() => void start()}>Try again</button></div></>
              : <><h1>Installing…</h1><div className="bar"><i style={{ width: `${Math.round(prog.fraction * 100)}%` }} /></div><p className="lead">{prog.text} {Math.round(prog.fraction * 100)}%</p></>}
          </div>}
          {!st.error && step === 'done' && res && <div className="center">
            <div className="hero-icon ok"><Check size={30} /></div>
            <h1>Coyote is ready</h1>
            <p className="lead">{res.files} files installed in <b>{o.dir}</b>.{o.tasks.includes('addtopath') && ' Open a new terminal to use cpm, cpx and coyote.'}</p>
            {res.warnings.map((w) => <div key={w} className="note warn">{w}</div>)}
            {res.studio && <label className="opt on inline" onClick={() => setLaunch(!launch)}><span className="box">{launch && <Check size={14} />}</span><b>Start Coyote Studio</b></label>}
            <button className="btn primary big" onClick={async () => { if (launch && res.studio) { try { await api.launchStudio(o.dir); } catch (e) { setErr(errText(e)); return; } } await api.quit(); }}>Finish</button>
            {err && <div className="err">{err}</div>}
          </div>}
          {!st.error && step !== 'welcome' && step !== 'install' && step !== 'done' && <footer>
            <button className="btn" onClick={back}>Back</button>
            <span className="grow" />
            {step === 'location' ? <button className="btn primary" onClick={() => void start()} disabled={!o.dir.trim()}>Install</button> : <button className="btn primary" onClick={next}>Next</button>}
          </footer>}
        </section>
      </div>
    </div>
  );
}
