import { useEffect, useState } from 'react';
import { FolderOpen, FilePlus2, Rocket, Terminal, Palette as PaletteIcon, GitBranch, LayoutTemplate, Search, Command, Save, RefreshCw } from 'lucide-react';
import * as S from '../store';
import { useStore } from '../store';
import { api, errText } from '../api';
import { THEMES } from '../theme';
import { base } from '../lib/paths';
import { Switch, Seg } from './ui';
import { chooseFolder, chooseProject } from '../commands';
import { copyReport, saveReport } from '../lib/report';

export function WelcomePage({ compact }: { compact?: boolean }) {
  const info = useStore((s) => s.info);
  const recent = useStore((s) => s.settings.recent) as string[] | undefined;
  const root = useStore((s) => s.root);
  return (
    <div className="page" style={compact ? { flex: 1 } : undefined}>
      <div className="hero">
        <div className="logo">C</div>
        <div>
          <h1>Coyote Studio</h1>
          <p>Write, run, debug and design Coyote programs. {info ? `Version ${info.version}.` : ''} Press <kbd>Ctrl+Shift+P</kbd> to find any command.</p>
        </div>
      </div>
      <div className="cols">
        <div>
          <h3>Start</h3>
          <div className="link-row" onClick={() => S.setNewProjectOpen(true)}><FilePlus2 size={16} />New Project…<kbd className="k2">Ctrl+Shift+N</kbd></div>
          <div className="link-row" onClick={chooseFolder}><FolderOpen size={16} />Open Folder…</div>
          <div className="link-row" onClick={chooseProject}><Rocket size={16} />Open Project…</div>
          <div className="link-row" onClick={() => S.openPalette('commands')}><Command size={16} />Command Palette…</div>
          <h3 style={{ marginTop: 22 }}>Recent</h3>
          {(recent ?? []).length === 0 && <div style={{ color: 'var(--faint)', padding: '6px 10px' }}>No recent projects yet.</div>}
          {(recent ?? []).slice(0, 8).map((p) => <div key={p} className="link-row" onClick={() => void S.openFolder(p)}><FolderOpen size={16} />{base(p)}<span className="sub">{p}</span></div>)}
        </div>
        <div>
          <h3>What’s inside</h3>
          <div className="tiles" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {[[<LayoutTemplate size={18} key="a" />, 'Vision Designer', 'Drag controls onto a window and edit the XML visually.'], [<GitBranch size={18} key="b" />, 'Source control', 'Stage, commit, diff and switch branches.'], [<Search size={18} key="c" />, 'Find anything', 'Files, symbols and text across the project.'], [<Terminal size={18} key="d" />, 'Terminal', 'A real shell right in the panel.'], [<PaletteIcon size={18} key="e" />, 'Themes', 'Six themes and your own accent color.']].map(([ic, t, d]) => (
              <div className="tile" key={String(t)} style={{ cursor: 'default' }}><div className="ic">{ic as React.ReactNode}</div><b>{String(t)}</b><span>{String(d)}</span></div>
            ))}
          </div>
          {root && <div style={{ color: 'var(--faint)' }}>Folder: {root}</div>}
        </div>
      </div>
    </div>
  );
}

function Row({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return <div className="row-set"><div><div>{title}</div>{desc && <div className="d">{desc}</div>}</div>{children}</div>;
}

const EDITOR_FONTS: [string, string][] = [
  ['', 'Default (Cascadia Code, JetBrains Mono, Consolas)'], ['JetBrains Mono', 'JetBrains Mono'], ['Cascadia Code', 'Cascadia Code'], ['Fira Code', 'Fira Code'],
  ['Source Code Pro', 'Source Code Pro'], ['Consolas', 'Consolas'], ['Menlo', 'Menlo'], ['Courier New', 'Courier New'],
];
const UI_FONTS: [string, string][] = [
  ['', 'Default (Inter, Segoe UI)'], ['Inter', 'Inter'], ['Segoe UI', 'Segoe UI'], ['Roboto', 'Roboto'], ['system-ui', 'System font'], ['Verdana', 'Verdana'], ['Georgia', 'Georgia (serif)'],
];

/** A drop-down of known fonts plus “Custom…”, which shows a text box for any CSS font list. */
function FontPick({ value, options, mono, onChange }: { value: string; options: [string, string][]; mono?: boolean; onChange: (v: string) => void }) {
  const known = options.some(([v]) => v === value);
  const [custom, setCustom] = useState(!known);
  return (
    <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <select className="input" style={{ width: 250 }} value={custom ? '__custom' : value} onChange={(e) => { if (e.target.value === '__custom') setCustom(true); else { setCustom(false); onChange(e.target.value); } }}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        <option value="__custom">Custom…</option>
      </select>
      {custom && <input className="input" style={{ width: 200 }} defaultValue={value} placeholder="Font name or CSS list" onBlur={(e) => onChange(e.target.value)} />}
      <span style={{ fontFamily: value || (mono ? 'var(--mono)' : 'var(--font)'), color: 'var(--muted)' }}>Aa 123</span>
    </span>
  );
}

const SETTINGS_TABS = ['Appearance', 'Editor', 'Files', 'Toolchain', 'Import', 'Tester'] as const;

export function SettingsPage() {
  const s = useStore((x) => x.settings);
  const info = useStore((x) => x.info);
  const u = S.updateSetting;
  const [tab, setTab] = useState<(typeof SETTINGS_TABS)[number]>('Appearance');
  const [vers, setVers] = useState<Record<string, string | null>>({});
  const refresh = () => api.versions().then(setVers).catch(() => setVers({}));
  useEffect(() => { void refresh(); }, [info?.toolchain.dir]);
  const num = (k: 'fontSize' | 'uiFontSize' | 'tabSize' | 'terminalFontSize', min: number, max: number) => (
    <input className="input" type="number" style={{ width: 84 }} min={min} max={max} value={s[k]} onChange={(e) => { const v = Number(e.target.value); if (v >= min && v <= max) void u(k, v); }} />
  );
  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <h1 style={{ margin: '0 0 14px' }}>Settings</h1>
      <div className="seg set-tabs" role="tablist">{SETTINGS_TABS.map((n) => <button key={n} role="tab" className={n === tab ? 'on' : ''} onClick={() => setTab(n)}>{n}</button>)}</div>
      {tab === 'Appearance' && <>
        <div className="card">
          <h4>Theme</h4>
          <div className="swatches">
            {THEMES.map((t) => (
              <div key={t.id} className={`swatch${s.theme === t.id ? ' on' : ''}`} onClick={() => void u('theme', t.id)}>
                <div className="prev" style={{ background: t.ui.editor }}><i style={{ background: '#' + t.syntax.keyword, width: '60%' }} /><i style={{ background: '#' + t.syntax.string, width: '80%' }} /><i style={{ background: '#' + t.syntax.function, width: '45%' }} /><i style={{ background: t.ui.accent, width: '30%' }} /></div>
                <div className="nm">{t.name}</div>
              </div>
            ))}
          </div>
          <Row title="Accent color" desc="Overrides the theme’s accent. Reset to use the theme’s own.">
            <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="color" value={s.accentColor || '#7c5cff'} onChange={(e) => void u('accentColor', e.target.value)} style={{ width: 40, height: 28, border: 0, background: 'none' }} />
              <button className="btn sm" onClick={() => void u('accentColor', '')}>Reset</button>
            </span>
          </Row>
        </div>
        <div className="card">
          <h4>Fonts</h4>
          <Row title="Interface font"><FontPick value={s.uiFontFamily ?? ''} options={UI_FONTS} onChange={(v) => void u('uiFontFamily', v)} /></Row>
          <Row title="Interface font size">{num('uiFontSize', 11, 18)}</Row>
          <Row title="Code font"><FontPick mono value={s.fontFamily} options={EDITOR_FONTS} onChange={(v) => void u('fontFamily', v)} /></Row>
          <Row title="Code font size">{num('fontSize', 8, 32)}</Row>
          <Row title="Font ligatures" desc="Joins characters like => and != in fonts that support it."><Switch on={s.ligatures} onChange={(v) => void u('ligatures', v)} /></Row>
        </div>
      </>}
      {tab === 'Editor' && <div className="card">
        <h4>Editor</h4>
        <Row title="Tab size">{num('tabSize', 1, 8)}</Row>
        <Row title="Minimap"><Switch on={s.minimap} onChange={(v) => void u('minimap', v)} /></Row>
        <Row title="Word wrap"><Switch on={s.wordWrap} onChange={(v) => void u('wordWrap', v)} /></Row>
        <Row title="Line numbers"><Switch on={s.lineNumbers} onChange={(v) => void u('lineNumbers', v)} /></Row>
        <Row title="Sticky scroll" desc="Keeps the current class or method header at the top."><Switch on={s.stickyScroll} onChange={(v) => void u('stickyScroll', v)} /></Row>
        <Row title="Breadcrumbs"><Switch on={s.breadcrumbs} onChange={(v) => void u('breadcrumbs', v)} /></Row>
        <Row title="Terminal font size">{num('terminalFontSize', 8, 28)}</Row>
      </div>}
      {tab === 'Files' && <div className="card">
        <h4>Files and checking</h4>
        <Row title="Auto save"><Seg value={s.autoSave} options={[['off', 'Off'], ['afterDelay', 'After a delay']]} onChange={(v) => void u('autoSave', v)} /></Row>
        <Row title="Format on save" desc="Runs cdt format when you save a .coy file."><Switch on={s.formatOnSave} onChange={(v) => void u('formatOnSave', v)} /></Row>
        <Row title="Check while typing" desc="Shows compiler errors as you type."><Switch on={s.checkOnType} onChange={(v) => void u('checkOnType', v)} /></Row>
      </div>}
      {tab === 'Toolchain' && <div className="card">
        <h4>Toolchain</h4>
        <Row title="Toolchain folder" desc={info?.toolchain.dir ? `Using ${info.toolchain.dir}` : 'Not found. Pick the folder that has coyote and pvm.'}>
          <span style={{ display: 'flex', gap: 8 }}>
            <input className="input" style={{ width: 260 }} defaultValue={s.toolchainDir} placeholder="(automatic)" onBlur={(e) => { if (e.target.value !== s.toolchainDir) void u('toolchainDir', e.target.value); }} />
            <button className="btn" onClick={async () => { const d = await api.pickFolder(); if (d) await u('toolchainDir', d); }}>Browse…</button>
          </span>
        </Row>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 8, marginTop: 8 }}>
          {['coyote', 'pvm', 'cpm', 'cpx', 'cdt', 'coyote-llvm'].map((t) => {
            const found = !!info?.toolchain.tools[t];
            return <div key={t} className={`chip ${found ? 'ok' : 'err'}`} title={info?.toolchain.tools[t] ?? 'missing'}>{t} {found ? (vers[t] ?? 'found') : 'missing'}</div>;
          })}
        </div>
        <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
          <button className="btn sm" onClick={() => void refresh()}><RefreshCw size={13} />Re-check</button>
          <button className="btn sm" onClick={async () => { S.showPanel('run'); try { S.out(await api.doctor()); } catch (e) { S.out(errText(e), 'err'); } }}>Run doctor</button>
        </div>
      </div>}
      {tab === 'Import' && <div className="card">
        <h4>Import</h4>
        <Row title="Project template" desc="Adds a .cytpl file to the New Project dialog."><button className="btn" onClick={() => void S.importTemplate()}>Import template…</button></Row>
        <Row title="Solution" desc="Opens a .cysln file with all its projects."><button className="btn" onClick={() => void S.openSolution()}>Open solution…</button></Row>
        <Row title="Older project" desc="Projects saved as JSON still open. Saving them in Studio writes XML."><button className="btn" onClick={() => void chooseProject()}>Open project…</button></Row>
        <Row title="Library" desc="Adds a .lib file to the open project (also in the Libraries side bar)."><button className="btn" onClick={() => void S.addLibraryFromFile()}>Add library…</button></Row>
      </div>}
      {tab === 'Tester' && <div className="card">
        <h4>Tester mode</h4>
        <Row title="Tester mode" desc="Adds a Logs tab to the bottom panel: every backend call, event, console message and error. If something fails, press Copy report and paste it into the chat.">
          <Switch on={s.testerMode} onChange={(v) => { void u('testerMode', v); if (v) S.showPanel('logs'); }} />
        </Row>
        {s.testerMode && <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button className="btn sm primary" onClick={async () => S.toast((await copyReport()) ? 'Report copied' : 'Could not copy', 'ok')}>Copy report</button>
          <button className="btn sm" onClick={async () => { try { const f = await saveReport(); if (f) S.toast(`Saved ${f}`, 'ok'); } catch (e) { S.toast(errText(e), 'err'); } }}>Save report…</button>
          <button className="btn sm" onClick={() => S.showPanel('logs')}>Open logs</button>
        </div>}
        <div style={{ color: 'var(--faint)', marginTop: 8, fontSize: 12 }}>Logging runs all the time in memory (last 4000 lines); this switch only shows it. File contents and terminal text are not logged.</div>
      </div>}
    </div>
  );
}

export function ProjectPage() {
  const m = useStore((x) => x.manifest);
  const root = useStore((x) => x.projectRoot);
  const [f, setF] = useState({ name: '', version: '', description: '', entry: '', projectType: '', directory: 'bin', outName: '', kind: 'native', mode: 'auto', keepUnused: false, args: '', requires: '', app: { assemblyName: '', title: '', company: '', product: '', version: '', fileVersion: '', copyright: '', description: '', icon: '' } as Record<string, string> });
  useEffect(() => {
    if (!m?.ok || !m.manifest) return;
    const p = m.manifest; const st = m.settings;
    setF({ name: String(p.name ?? ''), version: String(p.version ?? ''), description: String(p.description ?? ''), entry: String(p.entry ?? m.entry ?? ''), projectType: String(p.projectType ?? ''), directory: st?.directory ?? 'bin', outName: st?.name ?? '', kind: st?.kind ?? 'native', mode: st?.mode ?? 'auto', keepUnused: !!st?.keepUnused, args: (st?.args ?? []).join(' '), requires: (Array.isArray(p.requires) ? p.requires : []).join('\n'), app: Object.fromEntries(['assemblyName', 'title', 'company', 'product', 'version', 'fileVersion', 'copyright', 'description', 'icon'].map((k) => [k, String(p.application?.[k] ?? '')])) });
  }, [m]);
  if (!root || !m?.ok) return <div className="page"><h1>Project</h1><p style={{ color: 'var(--muted)' }}>This folder has no project file.</p></div>;
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    try {
      await api.projectSave(root, {
        name: f.name, version: f.version, description: f.description, entry: f.entry, projectType: f.projectType,
        requires: f.requires.split(/\s*\n\s*/).map((x) => x.trim()).filter(Boolean),
        output: { directory: f.directory, name: f.outName, kind: f.kind, mode: f.mode, keepUnused: f.keepUnused },
        run: { args: f.args.split(/\s+/).filter(Boolean) },
        application: f.app,
      });
      await S.reloadProject(); await S.loadLibs(root); S.toast('Project saved', 'ok');
    } catch (e) { S.toast(errText(e), 'err'); }
  };
  const fld = (label: string, k: 'name' | 'version' | 'description' | 'entry' | 'directory' | 'outName' | 'args') => <div className="field"><label>{label}</label><input className="input" value={f[k]} onChange={(e) => set(k, e.target.value)} /></div>;
  const afld = (label: string, k: string) => <div className="field"><label>{label}</label><input className="input" value={f.app[k] ?? ''} onChange={(e) => setF((x) => ({ ...x, app: { ...x.app, [k]: e.target.value } }))} /></div>;
  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 18 }}><h1 style={{ margin: 0 }}>{f.name || 'Project'}</h1><div style={{ flex: 1 }} /><button className="btn primary" onClick={save}><Save size={14} />Save</button></div>
      <div className="card"><h4>General</h4><div className="grid2">{fld('Name', 'name')}{fld('Version', 'version')}</div>{fld('Description', 'description')}<div className="grid2">{fld('Entry file', 'entry')}<div className="field"><label>Project type</label><select className="input" value={f.projectType} onChange={(e) => set('projectType', e.target.value)}><option value="">Console app</option><option value="vui">Windows App (VUI)</option></select></div></div></div>
      <div className="card"><h4>Build output</h4><div className="grid2">{fld('Output folder', 'directory')}{fld('Output name', 'outName')}
        <div className="field"><label>Kind</label><select className="input" value={f.kind} onChange={(e) => set('kind', e.target.value)}><option value="native">Native executable</option><option value="ml">ML bytecode</option></select></div>
        <div className="field"><label>Mode</label><select className="input" value={f.mode} onChange={(e) => set('mode', e.target.value)}><option value="auto">Auto</option><option value="bundle">Bundle</option><option value="native-only">Native only</option></select></div></div>
        <Row title="Keep unused code" desc="Keeps declarations nothing uses in the build output."><Switch on={f.keepUnused} onChange={(v) => set('keepUnused', v)} /></Row></div>
      <div className="card"><h4>Application (program properties)</h4>
        <p style={{ color: 'var(--muted)', fontSize: 12, margin: '0 0 10px' }}>Shown in Windows Explorer and the file's Properties window. The icon (.ico or .png) and the version information are written into the built .exe; on other systems they are ignored.</p>
        <div className="grid2">{afld('Assembly name (file name)', 'assemblyName')}{afld('Title', 'title')}{afld('Company', 'company')}{afld('Product', 'product')}{afld('Product version (1.2.3.4)', 'version')}{afld('File version (1.2.3.4)', 'fileVersion')}</div>
        {afld('Copyright', 'copyright')}{afld('Description', 'description')}{afld('Icon file (relative to the project)', 'icon')}</div>
      <div className="card"><h4>Run</h4>{fld('Arguments', 'args')}</div>
      <div className="card"><h4>Required libraries</h4><div className="field"><label>One per line</label><textarea className="input" style={{ height: 90, padding: 8, fontFamily: 'var(--mono)' }} value={f.requires} onChange={(e) => set('requires', e.target.value)} /></div></div>
    </div>
  );
}
