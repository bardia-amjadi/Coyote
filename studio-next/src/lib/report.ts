import { api, errText } from '../api';
import { useStore } from '../store';
import { logText } from './log';

/** Everything needed to understand a failure, as one text the tester can paste or save. */
export async function buildReport(): Promise<string> {
  const s = useStore.getState();
  const L: string[] = [];
  const add = (t: string) => L.push(t);
  add('=== Coyote Studio report ===');
  add(`time: ${new Date().toISOString()}`);
  add(`studio: ${s.info?.version ?? '?'} on ${s.info?.platform ?? '?'}`);
  add(`webview: ${navigator.userAgent}`);
  add(`folder: ${s.root ?? '(none)'}`);
  add(`active project: ${s.projectRoot ?? '(none)'}   all projects: ${s.projects.join(', ') || '(none)'}`);
  add(`toolchain dir: ${s.info?.toolchain.dir ?? '(not found)'}`);
  for (const [k, v] of Object.entries(s.info?.toolchain.tools ?? {})) add(`  ${k}: ${v ?? 'missing'}`);
  try { for (const [k, v] of Object.entries(await api.versions())) add(`  ${k} version: ${v ?? 'n/a'}`); } catch (e) { add(`  versions failed: ${errText(e)}`); }
  add('');
  add('--- settings ---');
  const { recent: _recent, ...rest } = s.settings as unknown as Record<string, unknown>;
  void _recent;
  add(JSON.stringify(rest));
  add('');
  add('--- open tabs ---');
  for (const g of s.groups) add(`group ${g.id}${g.id === s.activeGroup ? ' (active)' : ''}: ${g.tabs.map((k) => `${s.docs[k]?.title ?? k}${s.docs[k]?.dirty ? '*' : ''}`).join(', ')}`);
  add('');
  add('--- problems ---');
  const probs = Object.values(s.problems).flat();
  if (!probs.length) add('(none)');
  for (const d of probs.slice(0, 60)) add(`${d.severity} ${d.file}:${d.line}:${d.column} ${d.message}`);
  add('');
  add(`--- debug --- phase: ${s.debug.phase}`);
  add('');
  add('--- output panel (last 120 lines) ---');
  for (const o of s.output.slice(-120)) add(`${o.kind === 'err' ? '! ' : '  '}${o.text}`);
  add('');
  add('--- log (newest last) ---');
  add(logText());
  return L.join('\n');
}

export async function copyReport(): Promise<boolean> {
  const text = await buildReport();
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export async function saveReport(): Promise<string | null> {
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const file = await api.pickSave(`coyote-studio-report-${stamp}.txt`);
  if (!file) return null;
  await api.write(file, await buildReport());
  return file;
}
