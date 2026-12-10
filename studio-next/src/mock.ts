// A stand-in for the Rust side so the UI can run in a normal browser (npm run dev) and be screenshotted. Never used inside Tauri.
import { MOCK_FILES } from './mockdata';
import type { AppInfo, Entry, SolutionInfo, TemplateInfo } from './types';

const listeners = new Map<string, Set<(p: unknown) => void>>();
export function listenMock(event: string, fn: (p: unknown) => void) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event)!.add(fn);
  return () => listeners.get(event)?.delete(fn);
}
const emit = (event: string, payload: unknown) => listeners.get(event)?.forEach((f) => f(payload));

const files = { ...MOCK_FILES };
const ROOT = '/demo/CounterApp';
const settings: Record<string, unknown> = {
  toolchainDir: '', recent: [ROOT, '/demo/Calculator', '/demo/Library', '/demo/Notes', '/demo/Suite'], pinned: ['/demo/Suite'], theme: 'midnight', accentColor: '', fontSize: 14, fontFamily: '', uiFontFamily: '', uiFontSize: 13, tabSize: 4,
  minimap: true, wordWrap: false, autoSave: 'off', formatOnSave: false, checkOnType: true, lineNumbers: true, stickyScroll: true, ligatures: false, breadcrumbs: true, terminalFontSize: 13, testerMode: false, lastProjectDir: '',
};
const info = (): AppInfo => ({
  version: '0.12.0', platform: 'linux', home: '/home/demo', docs: null, shell: '/bin/bash', settings: settings as AppInfo['settings'], defaults: settings as AppInfo['settings'],
  toolchain: { dir: '/opt/coyote/bin', tools: { coyote: '/opt/coyote/bin/coyote', pvm: '/opt/coyote/bin/pvm', cpm: '/opt/coyote/bin/cpm', cpx: '/opt/coyote/bin/cpx', cdt: '/opt/coyote/bin/cdt' }, missing: ['coyote-llvm'] },
});

function listDir(dir: string): Entry[] {
  const seen = new Map<string, Entry>();
  for (const p of Object.keys(files)) {
    if (!p.startsWith(dir + '/')) continue;
    const rest = p.slice(dir.length + 1).split('/');
    const name = rest[0];
    if (!seen.has(name)) seen.set(name, { name, path: `${dir}/${name}`, dir: rest.length > 1 });
  }
  return [...seen.values()].sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
}

const manifestInfo = () => {
  const m = JSON.parse(files[`${ROOT}/CounterApp.cyproj`]);
  return { ok: true, file: `${ROOT}/CounterApp.cyproj`, kind: 'cyproj', manifest: m, entry: m.entry, workflows: ['start', 'build'], error: null,
    settings: { hasOutput: true, directory: 'bin', name: 'CounterApp', kind: 'native', mode: 'auto', keepUnused: false, file: 'bin/CounterApp', args: [] } };
};

const sln: SolutionInfo = { file: `${ROOT}/Suite.cysln`, name: 'Suite', startup: 'CounterApp', error: null, projects: [
  { path: 'CounterApp', dir: ROOT, name: 'CounterApp', type: 'app', projectType: 'windows-app-vui', requires: ['Core'], ok: true },
  { path: 'Core', dir: `${ROOT}/../Core`, name: 'Core', type: 'library', projectType: '', requires: [], ok: true }] };
const T = (id: string, title: string, description: string, projectType: string): TemplateInfo => ({ id, title, description, projectType, source: 'built-in' });
const templates: TemplateInfo[] = [
  T('console/blank', 'Blank', 'An empty program that prints one line.', 'console-app'), T('console/guess', 'Number guessing game', 'Guess a number between 1 and 100.', 'console-app'), T('console/todo', 'To-do list', 'A small command line list.', 'console-app'),
  T('library/blank', 'Blank library', 'One class with one method.', 'library'), T('library/mathhelpers', 'Math helpers', 'Clamp, Gcd, IsPrime and Factorial.', 'library'), T('library/texthelpers', 'Text helpers', 'IsPalindrome, WordCount, Title.', 'library'),
  T('vui/blank', 'Blank window', 'An empty window with one label.', 'windows-app-vui'), T('vui/counter', 'Counter', 'The classic Vision hello world.', 'windows-app-vui'), T('vui/notepad', 'Notepad', 'Open, edit and save a text file.', 'windows-app-vui'),
  T('vui/calculator', 'Calculator', 'Display, digits and operators.', 'windows-app-vui'), T('vui/login', 'Login form', 'Two text boxes and a Sign in button.', 'windows-app-vui'), T('vui/converter', 'Temperature converter', 'Celsius and Fahrenheit.', 'windows-app-vui'),
  { id: 'Dashboard Starter', title: 'Dashboard Starter', source: 'user', description: 'Window with a sidebar and three pages.', projectType: '' }];
let timer: ReturnType<typeof setTimeout> | null = null;
export async function invokeMock(cmd: string, a: Record<string, unknown>): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 8));
  switch (cmd) {
    case 'app_info': return info();
    case 'set_setting': settings[a.key as string] = a.value; return { toolchain: info().toolchain };
    case 'take_open_path': return null;
    case 'tool_versions': return { coyote: 'Coyote compiler 0.12.0', pvm: 'pvm 0.12.0', cpm: 'cpm 0.12.0', cpx: 'cpx 0.12.0', cdt: 'cdt 0.12.0', 'coyote-llvm': null };
    case 'tool_doctor': return 'toolchain ok\nstandard libraries: 15 found\nvisionui: found';
    case 'dialog_open_folder': case 'dialog_open_project': return ROOT;
    case 'dialog_open_lib': return '/downloads/Fancy.Math.lib';
    case 'lib_add_file': return 'Fancy.Math';
    case 'vision_packs': return [{ name: 'Bootstrap', installed: true, inProject: true }, { name: 'Material', installed: true, inProject: true }, { name: 'Nord', installed: true, inProject: false }, { name: 'Dracula', installed: true, inProject: false }];
    case 'vision_pack_add': return `${ROOT}/styles/${(a as { name: string }).name}.xml`;
    case 'vision_components': return [{ ns: 'Demo.Models.Components', name: 'AccentButton', title: 'Accent button', src: 'Demo.Models.Components.AccentButton', file: `${ROOT}/models/Components/AccentButton.xml` }];
    case 'dialog_open_file': return `${ROOT}/src/main.coy`;
    case 'dialog_save_as': return `${ROOT}/untitled.coy`;
    case 'fs_list': return listDir(a.dir as string);
    case 'fs_read': { const t = files[a.file as string]; if (t === undefined) throw 'file not found'; return t; }
    case 'fs_write': files[a.file as string] = a.text as string; return null;
    case 'fs_create': files[a.file as string] = (a.text as string) || ''; return null;
    case 'fs_mkdir': return null;
    case 'fs_rename': files[a.to as string] = files[a.from as string]; delete files[a.from as string]; return null;
    case 'fs_delete': delete files[a.path as string]; return null;
    case 'fs_files': return Object.keys(files);
    case 'fs_search': {
      const q = String(a.query).toLowerCase();
      const results: unknown[] = [];
      for (const [f, t] of Object.entries(files)) t.split('\n').forEach((l, i) => { const c = l.toLowerCase().indexOf(q); if (q && c >= 0) results.push({ file: f, line: i + 1, column: c + 1, length: q.length, text: l }); });
      return { results, truncated: false, error: null };
    }
    case 'project_open': case 'project_root': return { root: ROOT, manifest: manifestInfo() };
    case 'solution_read': return sln;
    case 'solution_cmd': {
      const args = a.args as string[];
      if (args[0] === 'startup') sln.startup = args[1];
      if (args[0] === 'remove') sln.projects = sln.projects.filter((p) => p.name !== args[1]);
      if (args[0] === 'add') sln.projects.push({ path: args[1], dir: `${ROOT}/../${args[1]}`, name: args[1], type: 'app', projectType: '', requires: [], ok: true });
      return `${args[0]} ok`;
    }
    case 'run_solution': emit('run:out', { phase: 'run', text: `Hello from the mock solution (${a.workflow})\n` }); timer = setTimeout(() => emit('run:exit', { code: 0, phase: 'run' }), 700); return null;
    case 'template_list': return templates;
    case 'template_save': if (!a.file) templates.push({ id: String(a.name), title: String(a.name), source: 'user', description: String(a.description), projectType: '' }); return `saved template '${a.name}'`;
    case 'template_import': templates.push({ id: 'Imported', title: 'Imported', source: 'user', description: 'From a file', projectType: '' }); return 'imported';
    case 'template_export': return 'exported';
    case 'template_remove': { const i = templates.findIndex((t) => t.id === a.name); if (i >= 0) templates.splice(i, 1); return 'removed'; }
    case 'dialog_template_file': return a.save ? '/home/demo/MyApp.cytpl' : '/home/demo/shared.cytpl';
    case 'dialog_open_solution': return `${ROOT}/..`;
    case 'project_new': return `${a.parent}/${a.name}`;
    case 'project_save': { const m = JSON.parse(files[`${ROOT}/CounterApp.cyproj`]); Object.assign(m, a.patch); files[`${ROOT}/CounterApp.cyproj`] = JSON.stringify(m, null, 2); return manifestInfo(); }
    case 'lang_libs': return { dirs: ['/opt/coyote/libs'], libs: [] };
    case 'tool_check_text': case 'tool_check': {
      const text = (a.text as string) ?? '';
      return text.includes('TODO') ? [{ file: a.file, line: text.split('\n').findIndex((l) => l.includes('TODO')) + 1, column: 1, message: 'unresolved TODO marker (demo diagnostic)', severity: 'warning' }] : [];
    }
    case 'tool_format_text': return a.text;
    case 'tool_show_ml': return 'ml 12\n; demo output';
    case 'run_file': case 'run_workflow': case 'run_cpm':
      emit('run:out', { phase: 'run', text: 'Hello from the mock run\n' });
      timer = setTimeout(() => emit('run:exit', { code: 0, phase: 'run' }), 700);
      return null;
    case 'run_stop': if (timer) clearTimeout(timer); emit('run:exit', { code: 130, phase: 'run' }); return null;
    case 'run_stdin': case 'run_close_stdin': return null;
    case 'debug_start': setTimeout(() => emit('debug:event', { event: 'stopped', reason: 'breakpoint', file: `${ROOT}/windows/MainWindow.xml.coy`, line: 17, function: 'Change' }), 300); return { ok: true };
    case 'debug_stack': return [{ function: 'Change', file: `${ROOT}/windows/MainWindow.xml.coy`, line: 17 }, { function: 'Increment', file: `${ROOT}/windows/MainWindow.xml.coy`, line: 11 }];
    case 'debug_vars': return [{ name: 'by', value: '1', type: 'int' }, { name: 'n', value: '3', type: 'int' }];
    case 'debug_globals': return [];
    case 'debug_break': case 'debug_step': return null;
    case 'term_open': setTimeout(() => emit('term:data', { id: 1, data: 'demo@studio:~/CounterApp$ ' }), 50); return 1;
    case 'term_write': emit('term:data', { id: a.id, data: String(a.data).replace(/\r/g, '\r\n') + (String(a.data).includes('\r') ? 'demo@studio:~/CounterApp$ ' : '') }); return null;
    case 'term_resize': case 'term_close': return null;
    case 'git_status': return { repo: true, branch: 'main', ahead: 1, behind: 0, error: null, changes: [
      { path: 'windows/MainWindow.xml', staged: ' ', unstaged: 'M' }, { path: 'src/main.coy', staged: 'M', unstaged: ' ' }, { path: 'notes.txt', staged: ' ', unstaged: '?' }] };
    case 'git_log': return [{ hash: 'a1b2c3d', author: 'Bardia', date: '2026-11-28', subject: 'Counter template' }, { hash: '9f8e7d6', author: 'Bardia', date: '2026-11-26', subject: 'Vision UI styling' }];
    case 'git_branches': return ['main', 'installer'];
    case 'git_show_head': return files[a.path as string] ?? '';
    case 'git_diff': return '';
    case 'git_stage': case 'git_unstage': case 'git_discard': case 'git_checkout': return null;
    case 'git_commit': return '[main a1b2c3d] mock commit';
    case 'lib_pack': return { ok: true, output: 'packed', file: `${ROOT}/out/counterapp.lib` };
    case 'project_clean': return [];
    case 'open_external': return null;
    default: throw `mock: unknown command ${cmd}`;
  }
}
