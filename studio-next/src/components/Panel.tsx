import { useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { X, Trash2, Plus, Play, Square, AlertCircle, AlertTriangle, ChevronDown } from 'lucide-react';
import * as S from '../store';
import { useStore } from '../store';
import { api, listen } from '../api';
import { base } from '../lib/paths';
import { resolveTheme } from '../theme';
import { useLog, formatEntry, clearLog } from '../lib/log';
import { copyReport, saveReport } from '../lib/report';

function OutputView() {
  const output = useStore((s) => s.output);
  const running = useStore((s) => s.running);
  const debug = useStore((s) => s.debug);
  const ref = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  useEffect(() => { const e = ref.current; if (e) e.scrollTop = e.scrollHeight; }, [output]);
  const waiting = running || debug.phase === 'running' || debug.phase === 'paused';
  const send = () => { void S.sendInput(text); setText(''); };
  return (
    <>
      <div className="panel-body" ref={ref}>
        {output.length === 0 && <div style={{ color: 'var(--faint)', padding: '10px 14px', fontFamily: 'var(--font)' }}>Run the project with F5. Output appears here.</div>}
        {output.map((l) => <div key={l.id} className={`out-line ${l.kind}`}>{l.text}</div>)}
      </div>
      {waiting && (
        <div className="stdin-row">
          <span style={{ color: 'var(--faint)' }}>input</span>
          <input value={text} placeholder="Type a line for the program and press Enter" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} />
          <button className="btn sm" onClick={send}>Send</button>
          <button className="btn sm" title="Close input (Ctrl+D)" onClick={() => void api.closeStdin()}>EOF</button>
        </div>
      )}
    </>
  );
}

function ProblemsView() {
  const problems = useStore((s) => s.problems);
  const files = Object.entries(problems).filter(([, d]) => d.length);
  if (!files.length) return <div className="panel-body"><div style={{ color: 'var(--faint)', padding: '10px 14px', fontFamily: 'var(--font)' }}>No problems found.</div></div>;
  return (
    <div className="panel-body">
      {files.map(([key, list]) => (
        <div key={key}>
          <div style={{ padding: '4px 14px', fontFamily: 'var(--font)', fontWeight: 600, color: 'var(--muted)' }}>{base(list[0].file || key)} <span className="pcount">{list.length}</span></div>
          {list.map((d, i) => (
            <div key={i} className="problem" onClick={() => void S.openFile(d.file || key, d.line, d.column)}>
              {d.severity === 'warning' ? <AlertTriangle size={14} style={{ color: 'var(--warn)', alignSelf: 'center' }} /> : <AlertCircle size={14} style={{ color: 'var(--err)', alignSelf: 'center' }} />}
              <span>{d.message}</span><span className="loc">{base(d.file || key)}:{d.line}:{d.column}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function LogsView() {
  const entries = useLog((l) => l.entries);
  const [level, setLevel] = useState('all');
  const [q, setQ] = useState('');
  const [stick, setStick] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const shown = entries.filter((e) => (level === 'all' || e.level === level) && (!q || `${e.src} ${e.text}`.toLowerCase().includes(q.toLowerCase())));
  useEffect(() => { const e = ref.current; if (e && stick) e.scrollTop = e.scrollHeight; }, [shown.length, stick]);
  const doCopy = async () => S.toast((await copyReport()) ? 'Report copied. Paste it into the chat.' : 'Could not copy. Use Save report instead.', 'ok');
  const doSave = async () => { try { const f = await saveReport(); if (f) S.toast(`Report saved to ${f}`, 'ok'); } catch (e) { S.toast(String(e), 'err'); } };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="log-bar">
        <select className="input" style={{ width: 110 }} value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="all">All</option><option value="error">Errors</option><option value="warn">Warnings</option><option value="call">Backend calls</option><option value="event">Events</option><option value="info">Console</option>
        </select>
        <input className="input" style={{ width: 220 }} placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} />
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', color: 'var(--muted)' }}><input type="checkbox" checked={stick} onChange={(e) => setStick(e.target.checked)} />Follow</label>
        <span style={{ color: 'var(--faint)' }}>{shown.length} / {entries.length}</span>
        <div style={{ flex: 1 }} />
        <button className="btn sm primary" onClick={doCopy}>Copy report</button>
        <button className="btn sm" onClick={doSave}>Save report…</button>
        <button className="btn sm" onClick={clearLog}>Clear</button>
      </div>
      <div className="panel-body" ref={ref}>
        {shown.length === 0 && <div style={{ color: 'var(--faint)', padding: '10px 14px', fontFamily: 'var(--font)' }}>Nothing logged yet.</div>}
        {shown.map((e) => <div key={e.id} className={`out-line log-${e.level}`}>{formatEntry(e)}</div>)}
      </div>
    </div>
  );
}

interface Term { id: number; name: string }
const terms = new Map<number, { xt: XTerm; fit: FitAddon }>();

function TerminalPane({ t, visible }: { t: Term; visible: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const entry = terms.get(t.id);
    if (!entry || !host.current) return;
    if (!entry.xt.element) entry.xt.open(host.current);
    else if (entry.xt.element.parentElement !== host.current) host.current.appendChild(entry.xt.element);
    if (visible) { try { entry.fit.fit(); entry.xt.focus(); void api.termResize(t.id, entry.xt.cols, entry.xt.rows); } catch { /* not laid out yet */ } }
  }, [t.id, visible]);
  useEffect(() => {
    const ro = new ResizeObserver(() => { const e = terms.get(t.id); if (e && visible) { try { e.fit.fit(); void api.termResize(t.id, e.xt.cols, e.xt.rows); } catch { /* hidden */ } } });
    if (host.current) ro.observe(host.current);
    return () => ro.disconnect();
  }, [t.id, visible]);
  return <div ref={host} className="term-host" style={{ display: visible ? 'block' : 'none' }} />;
}

function TerminalView() {
  const [list, setList] = useState<Term[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const cwd = useStore((s) => s.projectRoot ?? s.root ?? '');
  const settings = useStore((s) => s.settings);
  const opening = useRef(false);

  const open = async () => {
    if (opening.current) return;
    opening.current = true;
    try {
      const th = resolveTheme(useStore.getState().settings);
      const xt = new XTerm({ fontFamily: 'Cascadia Code, JetBrains Mono, Consolas, monospace', fontSize: settings.terminalFontSize || 13, cursorBlink: true, theme: { background: th.ui.editor, foreground: th.ui.fg, cursor: th.ui.accent, selectionBackground: th.ui.accent + '55' } });
      const fit = new FitAddon();
      xt.loadAddon(fit);
      const id = await api.termOpen(cwd, 80, 24);
      terms.set(id, { xt, fit });
      xt.onData((d) => void api.termWrite(id, d));
      setList((l) => [...l, { id, name: `Terminal ${l.length + 1}` }]);
      setActive(id);
    } catch (e) { S.toast(`Could not start a terminal: ${String(e)}`, 'err'); } finally { opening.current = false; }
  };
  const close = (id: number) => {
    void api.termClose(id);
    terms.get(id)?.xt.dispose(); terms.delete(id);
    setList((l) => { const n = l.filter((x) => x.id !== id); setActive((a) => (a === id ? n[n.length - 1]?.id ?? null : a)); return n; });
  };

  useEffect(() => {
    const offs: (() => void)[] = [];
    void listen<{ id: number; data: string }>('term:data', (p) => terms.get(p.id)?.xt.write(p.data)).then((o) => offs.push(o));
    void listen<{ id: number; code: number }>('term:exit', (p) => { terms.get(p.id)?.xt.writeln(`\r\n[process exited with code ${p.code}]`); }).then((o) => offs.push(o));
    return () => offs.forEach((o) => o());
  }, []);
  useEffect(() => {
    const th = resolveTheme(settings);
    for (const { xt } of terms.values()) xt.options.theme = { background: th.ui.editor, foreground: th.ui.fg, cursor: th.ui.accent, selectionBackground: th.ui.accent + '55' };
  }, [settings]);
  useEffect(() => { if (list.length === 0) void open(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div style={{ display: 'flex', gap: 4, padding: '4px 8px', borderBottom: '1px solid var(--border)' }}>
        {list.map((t) => <button key={t.id} className={`btn sm ${active === t.id ? '' : 'ghost'}`} onClick={() => setActive(t.id)}>{t.name}<X size={12} onClick={(e) => { e.stopPropagation(); close(t.id); }} /></button>)}
        <button className="iconbtn" title="New terminal" onClick={() => void open()}><Plus size={14} /></button>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>{list.map((t) => <TerminalPane key={t.id} t={t} visible={active === t.id} />)}</div>
    </div>
  );
}

export function Panel() {
  const tab = useStore((s) => s.panelTab);
  const height = useStore((s) => s.panelHeight);
  const running = useStore((s) => s.running);
  const problems = useStore((s) => s.problems);
  const tester = useStore((s) => s.settings.testerMode);
  const [termMounted, setTermMounted] = useState(false);
  useEffect(() => { if (tab === 'terminal') setTermMounted(true); }, [tab]);
  const count = Object.values(problems).reduce((n, l) => n + l.length, 0);
  const startY = useRef(0); const startH = useRef(0);
  const drag = (e: React.MouseEvent) => {
    startY.current = e.clientY; startH.current = height; e.preventDefault();
    const mv = (ev: MouseEvent) => S.setPanelHeight(startH.current + (startY.current - ev.clientY));
    const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
  };
  return (
    <div className="panel" style={{ height }}>
      <div style={{ height: 4, cursor: 'ns-resize', marginTop: -2 }} onMouseDown={drag} />
      <div className="panel-tabs">
        <button className={`ptab${tab === 'run' ? ' on' : ''}`} onClick={() => S.showPanel('run')}>Output {running && <Play size={11} className="tool-run" />}</button>
        <button className={`ptab${tab === 'problems' ? ' on' : ''}`} onClick={() => S.showPanel('problems')}>Problems {count > 0 && <span className="pcount err">{count}</span>}</button>
        <button className={`ptab${tab === 'terminal' ? ' on' : ''}`} onClick={() => S.showPanel('terminal')}>Terminal</button>
        {tester && <button className={`ptab${tab === 'logs' ? ' on' : ''}`} onClick={() => S.showPanel('logs')}>Logs</button>}
        <div style={{ flex: 1 }} />
        {tab === 'run' && <>
          {running && <button className="btn sm danger" onClick={S.stopRun}><Square size={12} />Stop</button>}
          <button className="iconbtn" title="Clear output" onClick={S.clearOutput}><Trash2 size={14} /></button>
        </>}
        <button className="iconbtn" title="Hide panel" onClick={S.togglePanel}><ChevronDown size={15} /></button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {tab === 'run' && <OutputView />}
        {tab === 'problems' && <ProblemsView />}
        {tab === 'logs' && tester && <LogsView />}
        {termMounted && <div style={{ flex: 1, minHeight: 0, display: tab === 'terminal' ? 'block' : 'none' }}><TerminalView /></div>}
      </div>
    </div>
  );
}
