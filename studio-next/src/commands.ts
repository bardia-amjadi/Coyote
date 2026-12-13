// Every command of the IDE in one list: the command palette, the menus and the keyboard shortcuts all use it.
import * as S from './store';
import { api } from './api';
import { monaco } from './lib/monaco';
import { showMenu } from './components/ui';
import { base, join } from './lib/paths';
import { classNameOf } from './lib/fileTemplates';
import { copyReport, saveReport } from './lib/report';

export interface Command { id: string; title: string; category: string; keys?: string; run: () => void | Promise<void>; when?: () => boolean }

const st = () => S.useStore.getState();
const hasProject = () => !!st().projectRoot;
const activeFileDoc = () => { const d = S.activeDoc(st()); return d && d.kind === 'file' ? d : null; };

export async function chooseFolder() {
  const d = await api.pickFolder();
  if (d) await S.openFolder(d);
}
export async function chooseProject() {
  const d = await api.pickProject();
  if (d) await S.openFolder(d);
}
export async function chooseFile() {
  const f = await api.pickFile(st().projectRoot ?? undefined);
  if (f) await S.openPath(f);
}

/** "New File…": pick a template and a name; the file is made in `dir` (the folder that was right-clicked), or the folder that is open. */
export async function newFileIn(dir?: string) {
  // no folder given (toolbar, Ctrl+N): the folder selected in the explorer, else the open folder
  const sel = st().selected;
  const selDir = sel && st().root && /[\\/]/.test(sel) ? (/\.[A-Za-z0-9]+$/.test(base(sel)) ? sel.replace(/[\\/][^\\/]*$/, '') : sel) : null;
  const root = dir ?? selDir ?? st().root;
  if (!root) return S.toast('Open a folder first', 'info');
  const r = await S.askNewFile(root);
  if (!r) return;
  const nsName = classNameOf(String(st().manifest?.manifest?.name ?? 'App'));
  const files = r.template.build(r.name.trim(), { namespace: nsName });
  const made: string[] = [];
  for (const f of files) { await S.createFile(root, f.path, f.text); made.push(f.path); }
  const xml = made.find((f) => /\.xml$/i.test(f) && !/\.xml\.coy$/i.test(f));
  if (r.template.id === 'vui-window' && xml) await S.openDesigner(join(root, xml));
}
export async function saveCurrentAsFileTemplate() {
  const d = S.activeDoc(st());
  if (!d || d.kind !== 'file') return S.toast('Open a file first', 'info');
  const name = await S.askText('Save as file template', base(d.path).replace(/\.[^.]*$/, ''), 'Template name', 'Save');
  if (!name) return;
  const text = S.docText(d.key);
  const m = base(d.path).match(/(\.xml\.coy|\.[^.]+)$/);
  const cls = classNameOf(base(d.path));
  await S.saveFileTemplate({ name, ext: m ? m[1] : '', text: text.split(cls).join('$name$') });
}

export const COMMANDS: Command[] = [
  { id: 'file.openFolder', title: 'Open Folder…', category: 'File', keys: 'Ctrl+K Ctrl+O', run: chooseFolder },
  { id: 'file.openProject', title: 'Open Project…', category: 'File', keys: 'Ctrl+Shift+O', run: chooseProject },
  { id: 'file.openFile', title: 'Open File…', category: 'File', keys: 'Ctrl+O', run: chooseFile },
  { id: 'file.newProject', title: 'New Project…', category: 'File', keys: 'Ctrl+Shift+N', run: () => S.setNewProjectOpen(true) },
  { id: 'solution.new', title: 'New Solution…', category: 'File', run: () => S.newSolution() },
  { id: 'solution.open', title: 'Open Solution…', category: 'File', run: () => S.openSolution() },
  { id: 'solution.build', title: 'Solution: Build All Projects', category: 'Build', run: () => S.runSolutionCommand('build'), when: () => !!st().solution },
  { id: 'solution.start', title: 'Solution: Run Startup Project', category: 'Build', run: () => S.runSolutionCommand('start'), when: () => !!st().solution },
  { id: 'solution.addProject', title: 'Solution: Add Existing Project…', category: 'Build', run: () => S.addExistingProject(), when: () => !!st().solution },
  { id: 'template.save', title: 'Template: Save Project as Template…', category: 'File', run: () => S.saveAsTemplate() },
  { id: 'template.export', title: 'Template: Export Project as Template File…', category: 'File', run: () => S.exportProjectAsTemplate() },
  { id: 'template.import', title: 'Template: Import Template File…', category: 'File', run: () => S.importTemplate() },
  { id: 'file.saveAsFileTemplate', title: 'Save Current File as File Template…', category: 'File', run: saveCurrentAsFileTemplate },
  { id: 'file.newFile', title: 'New File…', category: 'File', keys: 'Ctrl+N', run: () => newFileIn() },
  { id: 'project.switch', title: 'Switch Active Project…', category: 'File', run: () => { const ps = st().projects; if (ps.length < 2) return S.toast('This folder has only one project', 'info'); showMenu(window.innerWidth / 2 - 100, 120, ps.map((d) => ({ label: base(d), run: () => void S.setActiveProject(d) }))); }, when: () => st().projects.length > 1 },
  { id: 'file.save', title: 'Save', category: 'File', keys: 'Ctrl+S', run: async () => { const d = S.activeDoc(st()); if (d) await S.saveDoc(d.key); } },
  { id: 'file.saveAs', title: 'Save As…', category: 'File', keys: 'Ctrl+Shift+S', run: S.saveActiveAs },
  { id: 'file.saveAll', title: 'Save All', category: 'File', keys: 'Ctrl+Alt+S', run: async () => { await S.saveAll(); } },
  { id: 'file.close', title: 'Close Tab', category: 'File', keys: 'Ctrl+W', run: async () => { const d = S.activeDoc(st()); if (d) await S.closeTab(d.key); } },
  { id: 'file.closeAll', title: 'Close All Tabs', category: 'File', run: S.closeAllTabs },
  { id: 'file.quickOpen', title: 'Go to File…', category: 'Go', keys: 'Ctrl+P', run: () => S.openPalette('files') },
  { id: 'go.line', title: 'Go to Line…', category: 'Go', keys: 'Ctrl+G', run: () => S.openPalette('goto') },
  { id: 'go.symbol', title: 'Go to Symbol in File…', category: 'Go', keys: 'Ctrl+Shift+.', run: () => S.openPalette('symbols') },
  { id: 'go.wsSymbol', title: 'Go to Symbol in Workspace…', category: 'Go', keys: 'Ctrl+T', run: () => S.openPalette('workspaceSymbols') },
  { id: 'tester.logs', title: 'Tester: Show Logs', category: 'Tester', run: async () => { if (!st().settings.testerMode) await S.updateSetting('testerMode', true); S.showPanel('logs'); } },
  { id: 'tester.copy', title: 'Tester: Copy Report', category: 'Tester', run: async () => S.toast((await copyReport()) ? 'Report copied. Paste it into the chat.' : 'Could not copy. Use Save Report.', 'ok') },
  { id: 'tester.save', title: 'Tester: Save Report…', category: 'Tester', run: async () => { try { const f = await saveReport(); if (f) S.toast(`Report saved to ${f}`, 'ok'); } catch (e) { S.toast(String(e), 'err'); } } },
  { id: 'view.palette', title: 'Command Palette…', category: 'View', keys: 'Ctrl+Shift+P', run: () => S.openPalette('commands') },
  { id: 'view.explorer', title: 'Show Explorer', category: 'View', keys: 'Ctrl+Shift+E', run: () => S.setSideView('explorer') },
  { id: 'view.search', title: 'Find in Files', category: 'View', keys: 'Ctrl+Shift+F', run: () => S.setSideView('search') },
  { id: 'view.git', title: 'Show Source Control', category: 'View', keys: 'Ctrl+Shift+G', run: () => S.setSideView('git') },
  { id: 'view.debug', title: 'Show Run and Debug', category: 'View', keys: 'Ctrl+Shift+D', run: () => S.setSideView('debug') },
  { id: 'view.libs', title: 'Show Libraries', category: 'View', run: () => S.setSideView('libs') },
  { id: 'view.outline', title: 'Show Outline', category: 'View', run: () => S.setSideView('outline') },
  { id: 'view.sidebar', title: 'Toggle Side Bar', category: 'View', keys: 'Ctrl+B', run: S.toggleSide },
  { id: 'view.panel', title: 'Toggle Panel', category: 'View', keys: 'Ctrl+J', run: S.togglePanel },
  { id: 'view.problems', title: 'Show Problems', category: 'View', keys: 'Ctrl+Shift+M', run: () => S.showPanel('problems') },
  { id: 'view.output', title: 'Show Output', category: 'View', run: () => S.showPanel('run') },
  { id: 'view.terminal', title: 'Show Terminal', category: 'View', keys: 'Ctrl+`', run: () => S.showPanel('terminal') },
  { id: 'view.split', title: 'Split Editor / Merge Editors', category: 'View', keys: 'Ctrl+\\', run: S.splitEditor },
  { id: 'view.settings', title: 'Settings', category: 'View', keys: 'Ctrl+,', run: S.openSettings },
  { id: 'view.welcome', title: 'Welcome Page', category: 'View', run: S.openWelcome },
  { id: 'view.project', title: 'Project Properties', category: 'View', run: S.openProjectPage, when: hasProject },
  { id: 'view.designer', title: 'Open Vision Designer for This Window', category: 'View', keys: 'Ctrl+Shift+V', run: async () => { const d = activeFileDoc(); if (d && /\.xml(\.coy)?$/i.test(d.path)) await S.openDesigner(d.path); else S.toast('Open a windows/*.xml file (or its .xml.coy) first', 'info'); } },
  { id: 'run.run', title: 'Run Project', category: 'Run', keys: 'F5', run: () => S.runEntry(), when: () => !st().running },
  { id: 'run.file', title: 'Run Current File', category: 'Run', keys: 'Ctrl+F5', run: () => S.runFile(), when: () => !st().running },
  { id: 'run.stop', title: 'Stop', category: 'Run', keys: 'Shift+F5', run: S.stopRun, when: () => st().running },
  { id: 'run.debug', title: 'Start Debugging', category: 'Run', keys: 'F6', run: S.startDebug },
  { id: 'run.continue', title: 'Debug: Continue', category: 'Run', keys: 'F8', run: () => S.debugStep('continue') },
  { id: 'run.over', title: 'Debug: Step Over', category: 'Run', keys: 'F10', run: () => S.debugStep('over') },
  { id: 'run.into', title: 'Debug: Step Into', category: 'Run', keys: 'F11', run: () => S.debugStep('into') },
  { id: 'run.out', title: 'Debug: Step Out', category: 'Run', keys: 'Shift+F11', run: () => S.debugStep('out') },
  { id: 'run.bp', title: 'Toggle Breakpoint', category: 'Run', keys: 'F9', run: () => { const d = activeFileDoc(); const ed = monaco.editor.getEditors().find((e) => e.hasTextFocus()) ?? monaco.editor.getEditors()[0]; const p = ed?.getPosition(); if (d && p) void S.toggleBreakpoint(d.path, p.lineNumber); } },
  { id: 'build.build', title: 'Build (cpx build)', category: 'Build', keys: 'Ctrl+Shift+B', run: () => S.runWorkflowByName('build'), when: hasProject },
  { id: 'build.clean', title: 'Clean Project', category: 'Build', run: S.cleanProject, when: hasProject },
  { id: 'build.restore', title: 'Restore Packages (cpm install)', category: 'Build', run: () => S.runCpmCommand(['install']), when: hasProject },
  { id: 'build.pack', title: 'Pack Library', category: 'Build', run: async () => { const r = st().projectRoot; if (!r) return; const x = await api.libPack(r, false); S.showPanel('run'); S.out(`${x.output}\n`, x.ok ? 'info' : 'err'); await S.loadLibs(r); } },
  { id: 'build.packInstall', title: 'Pack and Install Library', category: 'Build', run: async () => { const r = st().projectRoot; if (!r) return; const x = await api.libPack(r, true); S.showPanel('run'); S.out(`${x.output}\n${x.installedTo ? `installed to ${x.installedTo}\n` : ''}`, x.ok ? 'info' : 'err'); await S.loadLibs(r); } },
  { id: 'code.format', title: 'Format Document', category: 'Code', keys: 'Shift+Alt+F', run: S.formatActive },
  { id: 'code.ml', title: 'Show Compiled ML', category: 'Code', run: S.showMl },
  { id: 'code.doctor', title: 'Toolchain: Run Doctor', category: 'Tools', run: async () => { S.showPanel('run'); try { S.out(`> cdt doctor\n${await api.doctor()}\n`, 'out'); } catch (e) { S.out(`${String(e)}\n`, 'err'); } } },
  { id: 'git.refresh', title: 'Git: Refresh', category: 'Git', run: S.refreshGit },
  { id: 'git.init', title: 'Git: Initialize Repository', category: 'Git', run: () => S.gitAction(() => api.gitInit(S.gitRoot()), 'Repository created'), when: hasProject },
  { id: 'tool.reloadLibs', title: 'Reload Libraries', category: 'Tools', run: async () => { await S.loadLibs(st().projectRoot ?? st().root ?? ''); S.refreshAllChecks(); S.toast('Libraries reloaded', 'ok'); } },
  ...(['midnight', 'light', 'graphite', 'ocean', 'solarized', 'contrast'] as const).map((id): Command => ({ id: `theme.${id}`, title: `Theme: ${id[0].toUpperCase() + id.slice(1)}`, category: 'Theme', run: () => S.updateSetting('theme', id) })),
];

import { matchKey } from './keys';
export { matchKey };

export function runKey(e: KeyboardEvent): boolean {
  for (const c of COMMANDS) {
    // two-key chords (Ctrl+K Ctrl+O) are shown in the palette but fire from their first part only when it is unique
    if (!c.keys || c.keys.includes(' ')) continue;
    if (matchKey(e, c.keys) && (!c.when || c.when())) { e.preventDefault(); void c.run(); return true; }
  }
  return false;
}
