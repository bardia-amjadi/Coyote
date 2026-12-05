// Tester mode: a ring buffer of what Studio did (backend calls, events, console output, errors) that can be viewed in the Logs panel
// and copied or saved as one report. Capturing is always on (cheap, memory only); Settings > Tester mode decides whether the tab shows.
import { create } from 'zustand';

export type LogLevel = 'info' | 'warn' | 'error' | 'call' | 'event';
export interface LogEntry { id: number; t: number; level: LogLevel; src: string; text: string }

const MAX = 4000;
let seq = 1;
export const useLog = create<{ entries: LogEntry[] }>(() => ({ entries: [] }));

const clip = (s: string, n = 400) => (s.length > n ? `${s.slice(0, n)}… (${s.length} chars)` : s);

export function log(level: LogLevel, src: string, text: string) {
  const e: LogEntry = { id: seq++, t: Date.now(), level, src, text: clip(text, 2000) };
  useLog.setState((s) => ({ entries: s.entries.length >= MAX ? [...s.entries.slice(s.entries.length - MAX + 1), e] : [...s.entries, e] }));
}
export const clearLog = () => useLog.setState({ entries: [] });

/** Arguments of a backend call, short enough for a log and without file contents. */
export function briefArgs(args: Record<string, unknown>): string {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) o[k] = typeof v === 'string' ? clip(v, 120) : Array.isArray(v) ? `[${v.length} items]` : v;
  return JSON.stringify(o);
}
export const briefValue = (v: unknown) => { try { return clip(typeof v === 'string' ? v : JSON.stringify(v) ?? 'undefined', 160); } catch { return String(v); } };

const fmtTime = (t: number) => new Date(t).toISOString().slice(11, 23);
export const formatEntry = (e: LogEntry) => `${fmtTime(e.t)} ${e.level.toUpperCase().padEnd(5)} [${e.src}] ${e.text}`;

let installed = false;
export function installLogCapture() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  for (const lvl of ['log', 'info', 'warn', 'error'] as const) {
    const orig = console[lvl].bind(console);
    console[lvl] = (...a: unknown[]) => {
      orig(...a);
      log(lvl === 'error' ? 'error' : lvl === 'warn' ? 'warn' : 'info', 'console', a.map((x) => (typeof x === 'string' ? x : x instanceof Error ? `${x.name}: ${x.message}\n${x.stack ?? ''}` : briefValue(x))).join(' '));
    };
  }
  window.addEventListener('error', (e) => log('error', 'window', `${e.message} (${e.filename}:${e.lineno}:${e.colno})\n${e.error?.stack ?? ''}`));
  window.addEventListener('unhandledrejection', (e) => log('error', 'promise', e.reason instanceof Error ? `${e.reason.message}\n${e.reason.stack ?? ''}` : briefValue(e.reason)));
}

export function logText(filter?: { level?: string; q?: string }): string {
  const q = filter?.q?.toLowerCase();
  return useLog.getState().entries.filter((e) => (!filter?.level || filter.level === 'all' || e.level === filter.level) && (!q || `${e.src} ${e.text}`.toLowerCase().includes(q))).map(formatEntry).join('\n');
}
