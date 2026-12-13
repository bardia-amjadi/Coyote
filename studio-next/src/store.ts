// The application state (zustand) and every action the UI can perform. Rust does the work (api.ts); this file decides what happens next.
import { create } from 'zustand';
import { api, errText, listen } from './api';
import { applyTheme } from './theme';
import { setMonacoTheme, initMonaco } from './lib/monaco';
import { base, dirOf, isCodeBehind, join, keyOf, norm, rel } from './lib/paths';
import { allTemplates, type FileTemplate, type UserTemplate } from './lib/fileTemplates';
import { disposeModel, ensureModel, markSaved, modelOf, reloadModel, savedText, setMarkers } from './lib/models';
import { indexFile, forgetFile, loadLibs, loadWorkspace, setLangProject, setLangSettings, registerModelFile } from './lang/workspace';
import { monaco } from './lib/monaco';
import type { AppInfo, DebugEvent, DebugFrame, DebugVar, Diagnostic, GitStatus, ManifestInfo, Settings, SolutionInfo, TemplateInfo } from './types';

export type DocKind = 'file' | 'virtual' | 'settings' | 'project' | 'designer' | 'diff' | 'welcome';
export interface Doc { key: string; kind: DocKind; path: string; title: string; dirty: boolean; readOnly: boolean; extra?: string }
export interface Group { id: number; tabs: string[]; active: string | null }
export type SideView = 'explorer' | 'search' | 'git' | 'debug' | 'project' | 'libs' | 'outline';
export type PanelTab = 'run' | 'problems' | 'terminal' | 'debug' | 'logs';
export interface OutLine { id: number; kind: 'out' | 'err' | 'info' | 'cmd'; text: string }
export interface Toast { id: number; kind: 'info' | 'ok' | 'err'; text: string }
export interface Prompt { title: string; label?: string; value: string; confirmText?: string; resolve: (v: string | null) => void }
export interface Confirm { title: string; text: string; confirmText: string; danger?: boolean; extra?: string; resolve: (v: 'yes' | 'no' | 'extra') => void }
export type PaletteMode = 'commands' | 'files' | 'goto' | 'symbols' | 'workspaceSymbols';
export interface DebugState { phase: 'idle' | 'starting' | 'running' | 'paused'; file: string; line: number; stack: DebugFrame[]; vars: DebugVar[]; globals: DebugVar[]; frame: number }

interface State {
  ready: boolean;
  info: AppInfo | null;
  settings: Settings;
  root: string | null;
  projectRoot: string | null;
  manifest: ManifestInfo | null;
  docs: Record<string, Doc>;
  groups: Group[];
  activeGroup: number;
  sideView: SideView;
  sideOpen: boolean;
  sideWidth: number;
  panelOpen: boolean;
  panelTab: PanelTab;
  panelHeight: number;
  treeVersion: number;
  expanded: Record<string, boolean>;
  selected: string;
  output: OutLine[];
  running: boolean;
  debug: DebugState;
  breakpoints: Record<string, number[]>;
  problems: Record<string, Diagnostic[]>;
  git: GitStatus | null;
  palette: { open: boolean; mode: PaletteMode; query: string };
  toasts: Toast[];
  prompt: Prompt | null;
  newFile: { dir: string; resolve: (v: { template: FileTemplate; name: string } | null) => void } | null;
  confirm: Confirm | null;
  newProjectOpen: boolean;
  cursor: { line: number; col: number };
  focusLine: { key: string; line: number; col: number; n: number } | null;
  terminalCount: number;
  projects: string[]; // every project folder found in the opened folder
  view: 'start' | 'ide'; // the start page (recent projects) or the workbench
  solution: SolutionInfo | null; // the .cysln of the opened folder
  templates: TemplateInfo[];
}

const emptyDebug: DebugState = { phase: 'idle', file: '', line: 0, stack: [], vars: [], globals: [], frame: 0 };
let outId = 1;
let toastId = 1;

export const useStore = create<State>(() => ({
  ready: false, info: null, settings: {} as Settings, root: null, projectRoot: null, manifest: null,
  docs: {}, groups: [{ id: 1, tabs: [], active: null }], activeGroup: 1,
  sideView: 'explorer', sideOpen: true, sideWidth: 280, panelOpen: false, panelTab: 'run', panelHeight: 260,
  treeVersion: 0, expanded: {}, selected: '', output: [], running: false, debug: emptyDebug, breakpoints: {}, problems: {}, git: null,
  palette: { open: false, mode: 'commands', query: '' }, toasts: [], prompt: null, newFile: null, confirm: null, newProjectOpen: false, cursor: { line: 1, col: 1 }, focusLine: null, terminalCount: 0, projects: [], view: 'start', solution: null, templates: [],
}));

const get = useStore.getState;
const set = useStore.setState;

// ------------------------------------------------------------------ small helpers
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = toastId++;
  set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'err' ? 7000 : 3500);
}
export const dismissToast = (id: number) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));

export function askText(title: string, value = '', label?: string, confirmText = 'OK'): Promise<string | null> {
  return new Promise((resolve) => set({ prompt: { title, value, label, confirmText, resolve: (v) => { set({ prompt: null }); resolve(v); } } }));
}
export const docText = (key: string): string => modelOf(key)?.getValue() ?? '';
/** The "New File" pop-up: pick a template and a name for a file in `dir`. null when cancelled. */
export function askNewFile(dir: string): Promise<{ template: FileTemplate; name: string } | null> {
  return new Promise((resolve) => set({ newFile: { dir, resolve: (v) => { set({ newFile: null }); resolve(v); } } }));
}
export const userTemplates = (): UserTemplate[] => ((get().settings.fileTemplates as UserTemplate[] | undefined) ?? []);
export const fileTemplates = (): FileTemplate[] => allTemplates(userTemplates());
export async function saveFileTemplate(t: Omit<UserTemplate, 'id'>) {
  const id = 'user-' + Date.now().toString(36);
  await updateSetting('fileTemplates', [...userTemplates(), { ...t, id }]);
  toast(`File template “${t.name}” saved. Find it under New File.`, 'ok');
}
export async function deleteFileTemplate(id: string) {
  await updateSetting('fileTemplates', userTemplates().filter((u) => u.id !== id));
}
export function askConfirm(title: string, text: string, confirmText: string, opts: { danger?: boolean; extra?: string } = {}): Promise<'yes' | 'no' | 'extra'> {
  return new Promise((resolve) => set({ confirm: { title, text, confirmText, ...opts, resolve: (v) => { set({ confirm: null }); resolve(v); } } }));
}

export function out(text: string, kind: OutLine['kind'] = 'out') {
  set((s) => {
    const last = s.output[s.output.length - 1];
    // merge consecutive chunks of the same stream so long output stays one block
    if (last && last.kind === kind && kind !== 'cmd' && !last.text.endsWith('\n\n') && s.output.length > 0 && last.text.length < 20000) {
      const o = s.output.slice(0, -1);
      o.push({ ...last, text: last.text + text });
      return { output: o };
    }
    const o = [...s.output, { id: outId++, kind, text }];
    return { output: o.length > 4000 ? o.slice(-3000) : o };
  });
}
export const clearOutput = () => set({ output: [] });
export const showPanel = (tab: PanelTab) => set({ panelOpen: true, panelTab: tab });
export const togglePanel = () => set((s) => ({ panelOpen: !s.panelOpen }));
export const setSideView = (v: SideView) => set((s) => (s.sideView === v && s.sideOpen ? { sideOpen: false } : { sideView: v, sideOpen: true }));
export const toggleSide = () => set((s) => ({ sideOpen: !s.sideOpen }));
export const openPalette = (mode: PaletteMode = 'commands', query = '') => set({ palette: { open: true, mode, query } });
export const closePalette = () => set({ palette: { open: false, mode: 'commands', query: '' } });

export const activeGroupOf = (s: State) => s.groups.find((g) => g.id === s.activeGroup) ?? s.groups[0];
export const activeDoc = (s: State): Doc | null => {
  const g = activeGroupOf(s);
  return g?.active ? s.docs[g.active] ?? null : null;
};
export const dirtyDocs = () => Object.values(get().docs).filter((d) => d.dirty);
const rootForRun = () => get().projectRoot ?? get().root ?? undefined;

// ------------------------------------------------------------------ settings
export async function updateSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  const settings = { ...get().settings, [key]: value } as Settings;
  set({ settings });
  setLangSettings(settings);
  if (['theme', 'accentColor', 'uiFontSize', 'uiFontFamily'].includes(key as string)) { applyTheme(settings); setMonacoTheme(settings); }
  try {
    const r = await api.setSetting(key as string, value);
    if (key === 'toolchainDir') {
      set((s) => ({ info: s.info ? { ...s.info, toolchain: r.toolchain } : s.info }));
      toast(r.toolchain.dir ? `Toolchain found in ${r.toolchain.dir}` : 'No Coyote toolchain found in that folder', r.toolchain.dir ? 'ok' : 'err');
    }
  } catch (e) { toast(errText(e), 'err'); }
}

// ------------------------------------------------------------------ init
export async function initApp() {
  const info = await api.info();
  applyTheme(info.settings);
  initMonaco(info.settings);
  setLangSettings(info.settings);
  set({ info, settings: info.settings, ready: true });
  const unsub = await Promise.all([
    listen<{ phase: string; text: string }>('run:out', (p) => out(p.text, 'out')),
    listen<{ phase: string; text: string }>('run:err', (p) => out(p.text, 'err')),
    listen<{ code: number; phase: string }>('run:exit', onRunExit),
    listen<DebugEvent>('debug:event', onDebugEvent),
  ]);
  window.addEventListener('beforeunload', () => unsub.forEach((u) => u()));
  openDoc({ key: 'welcome', kind: 'welcome', path: '', title: 'Welcome', dirty: false, readOnly: true });
  const arg = await api.takeOpenPath();
  if (arg) await openPath(arg);
  // no automatic reopening: the start page lists the recent projects
}

export const setView = (view: 'start' | 'ide') => set({ view });
export const showStartPage = () => set({ view: 'start' });

// ------------------------------------------------------------------ the start page: recent, pinned, remove, delete
const listOf = (k: 'recent' | 'pinned') => ((get().settings[k] as string[] | undefined) ?? []).filter((x) => typeof x === 'string');
export const togglePin = (path: string) => {
  const pinned = listOf('pinned');
  return updateSetting('pinned', pinned.includes(path) ? pinned.filter((p) => p !== path) : [path, ...pinned]);
};
export async function removeRecent(path: string) {
  await updateSetting('recent', listOf('recent').filter((p) => p !== path));
  await updateSetting('pinned', listOf('pinned').filter((p) => p !== path));
}
export async function deleteRecentProject(path: string) {
  const a = await askConfirm('Delete project', `Delete the folder “${base(path)}” and everything in it from your disk?\n\n${path}\n\nThis cannot be undone. To only hide it from this list, use Remove from list.`, 'Delete from disk', { danger: true });
  if (a !== 'yes') return;
  try {
    await api.projectDelete(path);
    set((s) => ({ settings: { ...s.settings, recent: listOf('recent').filter((p) => p !== path), pinned: listOf('pinned').filter((p) => p !== path) } as Settings }));
    toast(`Deleted ${base(path)}`, 'ok');
  } catch (e) { toast(errText(e), 'err'); }
}

// ------------------------------------------------------------------ projects and folders
export async function openPath(p: string) {
  if (/\.cytpl$/i.test(p)) return importTemplate(p);
  if (/\.cysln$/i.test(p)) return openFolder(dirOf(p));
  if (/\.(coy|xml|json|cyproj|md|txt)$/i.test(p)) {
    const r = await api.projectRoot(p);
    if (r.root && !get().root) await openFolder(r.root, true);
    await openFile(p);
  } else await openFolder(p);
}

export async function openFolder(dir: string, quiet = false) {
  if (dirtyDocs().length && !quiet) {
    const a = await askConfirm('Unsaved changes', 'Some files have unsaved changes. Save them before switching folders?', 'Save all', { extra: "Don't save" });
    if (a === 'no') return;
    if (a === 'yes') await saveAll();
  }
  await closeEverything();
  const r = await api.projectOpen(dir);
  set({ view: 'ide' });
  const projectRoot = r.root;
  set((st) => ({ settings: { ...st.settings, recent: [dir, ...listOf('recent').filter((x) => x !== dir)].slice(0, 12) } as Settings }));
  set({ root: dir, projectRoot, manifest: r.manifest, expanded: { [norm(dir)]: true }, selected: dir, treeVersion: get().treeVersion + 1, problems: {}, breakpoints: {}, git: null, projects: [], solution: null });
  void findProjects(dir);
  void loadSolution(dir, !projectRoot);
  setLangProject(projectRoot ?? dir, (r.manifest?.manifest?.name as string) ?? base(dir));
  void api.setSetting('lastProjectDir', dir);
  set((s) => ({ settings: { ...s.settings, lastProjectDir: dir } }));
  document.title = `${base(dir)} - Coyote Studio`;
  void loadLibs(projectRoot ?? dir).catch(() => undefined);
  void loadWorkspace(dir, (p) => modelOf(keyOf(p))?.getValue()).catch(() => undefined);
  void refreshGit();
  // show the entry file of the project, or the Vision window when there is one
  const entry = r.manifest?.ok ? r.manifest.entry : null;
  if (projectRoot && entry) {
    const f = join(projectRoot, entry);
    try { await api.read(f); await openFile(f); } catch { /* no entry file yet */ }
  }
  void api.info().then((i) => set({ info: i }));
}

/** Folders below `dir` that hold a project file: the projects of the workspace. */
export async function findProjects(dir: string) {
  try {
    const files = await api.files(dir);
    const dirs = new Set<string>();
    for (const f of files) if (/(^|[\\/])([^\\/]+\.cyproj|packages\.json)$/i.test(f) && !/node_modules/.test(f)) dirs.add(dirOf(f));
    if (get().root === dir) set({ projects: [...dirs].sort() });
  } catch { /* no list */ }
}

/** Makes another project of the workspace the one Run, Build and the language service use. */
export async function setActiveProject(dir: string) {
  try {
    const r = await api.projectOpen(dir);
    if (!r.root) return toast('That folder has no project file', 'err');
    set({ projectRoot: r.root, manifest: r.manifest, problems: {} });
    setLangProject(r.root, (r.manifest?.manifest?.name as string) ?? base(dir));
    void loadLibs(r.root).catch(() => undefined);
    void refreshGit();
    refreshAllChecks();
    toast(`Active project: ${base(r.root)}`, 'ok');
  } catch (e) { toast(errText(e), 'err'); }
}

export async function reloadProject() {
  const root = get().projectRoot ?? get().root;
  if (!root) return;
  const r = await api.projectRoot(root);
  set({ manifest: r.manifest, projectRoot: r.root });
}

export async function refreshTree() {
  set((s) => ({ treeVersion: s.treeVersion + 1 }));
  void refreshGit();
}

async function closeEverything() {
  for (const k of Object.keys(get().docs)) disposeModel(k);
  set({ docs: {}, groups: [{ id: 1, tabs: [], active: null }], activeGroup: 1, problems: {} });
}

/** `addToSolution`: the new project joins the open solution (its folder is where the project is created) instead of replacing the workspace. */
export async function newProject(parent: string, name: string, kind: string, addToSolution = false) {
  try {
    const dir = await api.projectNew(parent, name, kind);
    set({ newProjectOpen: false });
    const sln = get().solution;
    if (addToSolution && sln && get().root) {
      const root = get().root as string;
      await api.solutionCmd(root, ['add', rel(root, dir)]);
      await loadSolution(root, false);
      await refreshTree();
      await setActiveProject(dir);
      toast(`Added ${name} to ${sln.name}`, 'ok');
      return;
    }
    await openFolder(dir, true);
    toast(`Created ${name}`, 'ok');
  } catch (e) { toast(errText(e), 'err'); }
}

// ------------------------------------------------------------------ solutions (a .cysln file and the projects it lists)
export async function loadSolution(dir: string, selectStartup = false) {
  try {
    const sln = await api.solutionRead(dir);
    if (get().root !== dir) return;
    set({ solution: sln });
    if (sln && selectStartup && !sln.error) {
      const p = sln.projects.find((x) => x.name === sln.startup) ?? sln.projects[0];
      if (p) await setActiveProject(p.dir);
    }
  } catch { /* no solution */ }
}

async function solutionDo(args: string[], done?: string) {
  const root = get().root;
  if (!root) return;
  try {
    await api.solutionCmd(root, args);
    await loadSolution(root, false);
    if (done) toast(done, 'ok');
  } catch (e) { toast(errText(e), 'err'); }
}

export async function newSolution() {
  const name = await askText('New solution', 'MySolution', 'Name', 'Create');
  if (!name) return;
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(name)) return toast('Start with a letter; use letters, digits, “_”, “.” or “-”.', 'err');
  const parent = await api.pickFolder();
  if (!parent) return;
  const dir = join(parent, name);
  try {
    await api.mkdir(dir);
    await api.solutionCmd(dir, ['new', name]);
    await openFolder(dir, true);
    set({ sideView: 'project', sideOpen: true });
    toast(`Created solution ${name}. Add projects with New Project… or Add Existing Project…`, 'ok');
  } catch (e) { toast(errText(e), 'err'); }
}

export async function openSolution() {
  const d = await api.pickSolution();
  if (d) await openFolder(d);
}

export async function addExistingProject() {
  const root = get().root;
  if (!root || !get().solution) return toast('Open a solution first (File → New Solution…)', 'info');
  const d = await api.pickFolder();
  if (!d) return;
  await solutionDo(['add', rel(root, d)], `Added ${base(d)}`);
}
export const removeFromSolution = (name: string) => solutionDo(['remove', name], `Removed ${name}`);
export const setStartupProject = (name: string) => solutionDo(['startup', name], `Startup project: ${name}`);

/** Runs a cpx command (build, start, check, list) on the whole solution. */
export async function runSolutionCommand(workflow: string) {
  const sln = get().solution;
  if (!sln) return toast('Open a solution first', 'info');
  if (get().running) return toast('Something is already running', 'info');
  await saveAll();
  clearOutput();
  showPanel('run');
  out(`> cpx ${workflow}  (solution ${sln.name})\n`, 'cmd');
  set({ running: true });
  try { await api.runSolution(sln.file, workflow); } catch (e) { set({ running: false }); out(`${errText(e)}\n`, 'err'); }
}

// ------------------------------------------------------------------ project templates (.cytpl files, made and read by `cpm template`)
export async function loadTemplates() {
  try { set({ templates: await api.templateList() }); } catch { /* no toolchain yet */ }
}

/** Saves the active project into the user's template folder, so New Project offers it. */
export async function saveAsTemplate() {
  const root = get().projectRoot;
  if (!root) return toast('Open a project first', 'info');
  await saveAll();
  const name = await askText('Save project as template', get().manifest?.manifest?.name ?? base(root), 'Template name', 'Next');
  if (!name) return;
  const description = (await askText('Save project as template', '', 'Description (shown in New Project)', 'Save')) ?? '';
  try {
    await api.templateSave(root, name, description);
    await loadTemplates();
    toast(`Template “${name}” saved. It is in the New Project dialog now.`, 'ok');
  } catch (e) { toast(errText(e), 'err'); }
}

/** Writes the active project as a single .cytpl file to share. */
export async function exportProjectAsTemplate() {
  const root = get().projectRoot;
  if (!root) return toast('Open a project first', 'info');
  await saveAll();
  const name = get().manifest?.manifest?.name ?? base(root);
  const file = await api.pickTemplateFile(true, `${name}.cytpl`);
  if (!file) return;
  try { await api.templateSave(root, name, '', file); toast(`Template written to ${file}`, 'ok'); }
  catch (e) { toast(errText(e), 'err'); }
}

export async function exportTemplate(id: string) {
  const file = await api.pickTemplateFile(true, `${id}.cytpl`);
  if (!file) return;
  try { await api.templateExport(id, file); toast(`Template written to ${file}`, 'ok'); }
  catch (e) { toast(errText(e), 'err'); }
}

export async function importTemplate(path?: string) {
  const file = path ?? (await api.pickTemplateFile(false));
  if (!file) return;
  try {
    await api.templateImport(file, false);
  } catch (e) {
    if (!/already exists/.test(errText(e))) return toast(errText(e), 'err');
    if ((await askConfirm('Replace template?', `${errText(e).replace(/^cpm: error: /, '')}\nReplace it with the imported one?`, 'Replace')) !== 'yes') return;
    try { await api.templateImport(file, true); } catch (e2) { return toast(errText(e2), 'err'); }
  }
  await loadTemplates();
  toast('Template imported. It is in the New Project dialog now.', 'ok');
}

export async function removeTemplate(id: string) {
  if ((await askConfirm('Delete template', `Delete the template “${id}”? Projects made from it are not affected.`, 'Delete', { danger: true })) !== 'yes') return;
  try { await api.templateRemove(id); await loadTemplates(); toast(`Deleted template ${id}`, 'ok'); }
  catch (e) { toast(errText(e), 'err'); }
}

// ------------------------------------------------------------------ documents and tabs
function openDoc(doc: Doc, groupId?: number) {
  set((s) => {
    const gid = groupId ?? s.activeGroup;
    const groups = s.groups.map((g) => ({ ...g, tabs: [...g.tabs] }));
    const g = groups.find((x) => x.id === gid) ?? groups[0];
    // a document is open once: focus the group that has it
    const owner = groups.find((x) => x.tabs.includes(doc.key));
    const target = owner ?? g;
    if (!owner) target.tabs.push(doc.key);
    target.active = doc.key;
    return { docs: { ...s.docs, [doc.key]: s.docs[doc.key] ? { ...s.docs[doc.key], ...doc, dirty: s.docs[doc.key].dirty } : doc }, groups, activeGroup: target.id };
  });
}

export async function openFile(path: string, line?: number, col?: number, groupId?: number) {
  const key = keyOf(path);
  if (!get().docs[key]) {
    let text: string;
    try { text = await api.read(path); } catch (e) { toast(`Cannot open ${base(path)}: ${errText(e)}`, 'err'); return; }
    const m = ensureModel(key, path, text);
    registerModelFile(m.uri.toString(), path);
    m.onDidChangeContent(() => onModelChange(key));
    if (path.toLowerCase().endsWith('.coy')) { indexFile(path, text); scheduleCheck(key, 0); }
    openDoc({ key, kind: 'file', path, title: base(path), dirty: false, readOnly: false }, groupId);
  } else openDoc(get().docs[key], groupId);
  if (line) set({ focusLine: { key, line, col: col ?? 1, n: Date.now() } });
}

/** A library source (go to definition on a library symbol): read-only. */
export function openVirtual(uri: monaco.Uri, line?: number) {
  const key = uri.toString();
  const m = monaco.editor.getModel(uri);
  if (!m) return;
  ensureModel(key, uri.path, m.getValue(), uri);
  const lib = decodeURIComponent(uri.authority);
  openDoc({ key, kind: 'virtual', path: '', title: `${uri.path.replace(/^\//, '')} (${lib})`, dirty: false, readOnly: true, extra: lib });
  if (line) set({ focusLine: { key, line, col: 1, n: Date.now() } });
}

export function openSettings() { set({ view: 'ide' }); openDoc({ key: 'settings', kind: 'settings', path: '', title: 'Settings', dirty: false, readOnly: true }); }
export function openProjectPage() {
  if (get().projectRoot) openDoc({ key: 'project', kind: 'project', path: '', title: 'Project', dirty: false, readOnly: true });
  else toast('Open a folder that has a .cyproj project file first', 'info');
}
export function openWelcome() { openDoc({ key: 'welcome', kind: 'welcome', path: '', title: 'Welcome', dirty: false, readOnly: true }); }

/** Opens the visual designer for windows/X.xml (or for the XML a code-behind file belongs to). */
export async function openDesigner(path: string) {
  const xmlPath = isCodeBehind(path) ? path.slice(0, -4) : path;
  await openFile(xmlPath);
  openDoc({ key: `designer:${keyOf(xmlPath)}`, kind: 'designer', path: xmlPath, title: `${base(xmlPath)} (Designer)`, dirty: false, readOnly: false });
}

export async function openDiff(path: string) {
  const root = get().git ? (get().projectRoot ?? get().root) : null;
  if (!root) return;
  openDoc({ key: `diff:${keyOf(path)}`, kind: 'diff', path, title: `${base(path)} (changes)`, dirty: false, readOnly: true });
}

function onModelChange(key: string) {
  const m = modelOf(key);
  if (!m) return;
  const dirty = m.getValue() !== savedText(key);
  const d = get().docs[key];
  if (d && d.dirty !== dirty) set((s) => ({ docs: { ...s.docs, [key]: { ...s.docs[key], dirty } } }));
  if (d && d.kind === 'file' && d.path.toLowerCase().endsWith('.coy')) {
    scheduleCheck(key);
    scheduleIndex(key);
    if (get().settings.autoSave === 'afterDelay') scheduleAutosave(key);
  }
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
function debounce(id: string, ms: number, fn: () => void) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.set(id, setTimeout(() => { timers.delete(id); fn(); }, ms));
}
const scheduleIndex = (key: string) => debounce(`i:${key}`, 400, () => { const d = get().docs[key]; const m = modelOf(key); if (d && m) indexFile(d.path, m.getValue()); });
const scheduleAutosave = (key: string) => debounce(`s:${key}`, 1200, () => { void saveDoc(key); });

export function scheduleCheck(key: string, delay = 650) {
  if (!get().settings.checkOnType && delay > 0) return;
  debounce(`c:${key}`, delay, () => { void runCheck(key); });
}

async function runCheck(key: string) {
  const d = get().docs[key];
  const m = modelOf(key);
  if (!d || !m || d.kind !== 'file' || !get().info?.toolchain.tools.cdt) return;
  try {
    const diags = await api.checkText(d.path, m.getValue(), rootForRun());
    const mine = diags.filter((x) => !x.file || keyOf(x.file) === key);
    setMarkers(key, mine);
    set((s) => ({ problems: { ...s.problems, [key]: diags.map((x) => ({ ...x, file: x.file || d.path })) } }));
  } catch { /* cdt not available: no markers */ }
}
export const refreshAllChecks = () => Object.keys(get().docs).forEach((k) => scheduleCheck(k, 0));

export async function saveDoc(key: string): Promise<boolean> {
  const d = get().docs[key];
  const m = modelOf(key);
  if (!d || d.kind !== 'file' || !m) return true;
  try {
    let text = m.getValue();
    if (get().settings.formatOnSave && d.path.toLowerCase().endsWith('.coy') && get().info?.toolchain.tools.cdt) {
      try { const f = await api.formatText(text); if (f && f !== text) { m.pushEditOperations([], [{ range: m.getFullModelRange(), text: f }], () => null); text = f; } } catch { /* format errors must not block saving */ }
    }
    await api.write(d.path, text);
    markSaved(key, text);
    set((s) => ({ docs: { ...s.docs, [key]: { ...s.docs[key], dirty: m.getValue() !== text } } }));
    if (d.path.toLowerCase().endsWith('.cyproj') || base(d.path) === 'packages.json') void reloadProject();
    if (d.path.toLowerCase().endsWith('.coy')) { indexFile(d.path, text); scheduleCheck(key, 0); }
    void refreshGit();
    return true;
  } catch (e) { toast(`Could not save ${d.title}: ${errText(e)}`, 'err'); return false; }
}

export async function saveAll() {
  for (const d of dirtyDocs()) if (!(await saveDoc(d.key))) return false;
  return true;
}

export async function saveActiveAs() {
  const d = activeDoc(get());
  const m = d && modelOf(d.key);
  if (!d || d.kind !== 'file' || !m) return;
  const target = await api.pickSave(d.path);
  if (!target) return;
  await api.write(target, m.getValue());
  await openFile(target);
}

export async function closeTab(key: string, groupId?: number, force = false) {
  const d = get().docs[key];
  if (!d) return;
  if (d.dirty && !force) {
    const a = await askConfirm(`Close ${d.title}?`, 'This file has unsaved changes.', 'Save', { extra: "Don't save" });
    if (a === 'no') return;
    if (a === 'yes' && !(await saveDoc(key))) return;
    if (a === 'extra') reloadModel(key, savedText(key) ?? '');
  }
  set((s) => {
    const groups = s.groups.map((g) => {
      if (!g.tabs.includes(key) || (groupId && g.id !== groupId)) return g;
      const i = g.tabs.indexOf(key);
      const tabs = g.tabs.filter((t) => t !== key);
      return { ...g, tabs, active: g.active === key ? tabs[Math.min(i, tabs.length - 1)] ?? null : g.active };
    });
    const still = groups.some((g) => g.tabs.includes(key));
    const docs = { ...s.docs };
    if (!still) delete docs[key];
    // the designer of a file goes away with that file's tab? no: they are separate tabs
    let gs = groups;
    if (gs.length > 1 && gs.some((g) => !g.tabs.length)) gs = gs.filter((g) => g.tabs.length);
    if (!gs.length) gs = [{ id: 1, tabs: [], active: null }];
    return { docs, groups: gs, activeGroup: gs.some((g) => g.id === s.activeGroup) ? s.activeGroup : gs[0].id };
  });
  if (!get().docs[key] && d.kind === 'file') disposeModel(key);
}

export async function closeOthers(key: string) { for (const k of get().groups.flatMap((g) => g.tabs)) if (k !== key) await closeTab(k); }
export async function closeAllTabs() { for (const k of get().groups.flatMap((g) => g.tabs)) await closeTab(k); }
export function activateTab(key: string, groupId: number) {
  set((s) => ({ groups: s.groups.map((g) => (g.id === groupId ? { ...g, active: key } : g)), activeGroup: groupId }));
}
export function setActiveGroup(id: number) { if (get().activeGroup !== id) set({ activeGroup: id }); }

/** Splits the editor: moves (or copies for the same file) the active tab into a second group. */
export function splitEditor() {
  const s = get();
  const g = activeGroupOf(s);
  if (!g.active) return;
  if (s.groups.length >= 2) { // merge back
    const rest = s.groups.filter((x) => x.id !== 2);
    const tabs = [...new Set(s.groups.flatMap((x) => x.tabs))];
    set({ groups: [{ id: 1, tabs, active: rest[0]?.active ?? tabs[0] ?? null }], activeGroup: 1 });
    return;
  }
  set({ groups: [{ ...g, tabs: g.tabs.filter((t) => t !== g.active) .length ? g.tabs.filter((t) => t !== g.active) : g.tabs, active: g.tabs.filter((t) => t !== g.active)[0] ?? g.active }, { id: 2, tabs: [g.active], active: g.active }], activeGroup: 2 });
}

export function moveTab(key: string, toGroup: number) {
  set((s) => {
    let groups = s.groups.map((g) => ({ ...g, tabs: g.tabs.filter((t) => t !== key || g.id === toGroup) }));
    groups = groups.map((g) => (g.id === toGroup ? { ...g, tabs: g.tabs.includes(key) ? g.tabs : [...g.tabs, key], active: key } : { ...g, active: g.active === key ? g.tabs[0] ?? null : g.active }));
    return { groups: groups.filter((g) => g.tabs.length || g.id === 1), activeGroup: toGroup };
  });
}

// ------------------------------------------------------------------ files in the tree
export async function createFile(dir: string, name: string, text = '') {
  const p = join(dir, name);
  try { await api.create(p, text); await refreshTree(); await openFile(p); } catch (e) { toast(errText(e), 'err'); }
}
export async function createFolder(dir: string, name: string) {
  try { await api.mkdir(join(dir, name)); set((s) => ({ expanded: { ...s.expanded, [norm(dir)]: true } })); await refreshTree(); } catch (e) { toast(errText(e), 'err'); }
}
export async function renamePath(path: string, newName: string) {
  const to = join(dirOf(path), newName);
  try {
    await api.rename(path, to);
    const k = keyOf(path);
    const d = get().docs[k];
    if (d) { await closeTab(k, undefined, true); await openFile(to); }
    forgetFile(path);
    await refreshTree();
  } catch (e) { toast(errText(e), 'err'); }
}
export async function deletePath(path: string, isDir: boolean) {
  const a = await askConfirm(`Delete ${base(path)}?`, isDir ? 'The folder and everything in it will be deleted.' : 'The file will be deleted.', 'Delete', { danger: true });
  if (a !== 'yes') return;
  try {
    await api.remove(path);
    for (const k of Object.keys(get().docs)) if (k === keyOf(path) || k.startsWith(keyOf(path) + '/')) await closeTab(k, undefined, true);
    forgetFile(path);
    await refreshTree();
  } catch (e) { toast(errText(e), 'err'); }
}
export function toggleExpanded(path: string) { const k = norm(path); set((s) => ({ expanded: { ...s.expanded, [k]: !s.expanded[k] } })); }

// ------------------------------------------------------------------ run
function onRunExit(p: { code: number; phase: string }) {
  set({ running: false });
  const ok = p.code === 0;
  out(`\n${ok ? 'Finished' : p.phase === 'compile' ? 'Build failed' : p.code === 130 ? 'Stopped' : `Exited with code ${p.code}`}${ok ? ' (exit code 0)' : ''}.\n`, ok ? 'info' : 'err');
}

export async function runFile(path?: string) {
  const s = get();
  const d = activeDoc(s);
  const file = path ?? (d && d.kind === 'file' ? d.path : null) ?? (s.projectRoot && s.manifest?.ok ? join(s.projectRoot, s.manifest.entry) : null);
  if (!file) return toast('Open a .coy file or a project first', 'info');
  if (s.running) return toast('Something is already running', 'info');
  await saveAll();
  clearOutput();
  showPanel('run');
  out(`> run ${base(file)}\n`, 'cmd');
  set({ running: true });
  try { await api.runFile(file, rootForRun()); } catch (e) { set({ running: false }); out(`${errText(e)}\n`, 'err'); }
}

export async function runEntry() {
  const s = get();
  if (!s.projectRoot || !s.manifest?.ok) return runFile();
  const wf = s.manifest.workflows;
  if (wf.includes('start')) return runWorkflowByName('start');
  return runFile(join(s.projectRoot, s.manifest.entry));
}

export async function runWorkflowByName(name: string) {
  const s = get();
  if (!s.projectRoot) return toast('Open a project first', 'info');
  if (s.running) return toast('Something is already running', 'info');
  await saveAll();
  clearOutput();
  showPanel('run');
  out(`> cpx ${name}\n`, 'cmd');
  set({ running: true });
  try { await api.runWorkflow(s.projectRoot, name); } catch (e) { set({ running: false }); out(`${errText(e)}\n`, 'err'); }
}

export async function runCpmCommand(args: string[]) {
  const s = get();
  if (!s.projectRoot) return toast('Open a project first', 'info');
  if (s.running) return toast('Something is already running', 'info');
  clearOutput();
  showPanel('run');
  out(`> cpm ${args.join(' ')}\n`, 'cmd');
  set({ running: true });
  try { await api.runCpm(s.projectRoot, args); } catch (e) { set({ running: false }); out(`${errText(e)}\n`, 'err'); }
}

export async function stopRun() { try { await api.stop(); } catch { /* nothing running */ } }
export async function sendInput(text: string) {
  out(text.endsWith('\n') ? text : text + '\n', 'cmd');
  try { await api.stdin(text.endsWith('\n') ? text : text + '\n'); } catch (e) { toast(errText(e), 'err'); }
}

export async function formatActive() {
  const d = activeDoc(get());
  const m = d && modelOf(d.key);
  if (!d || !m || d.kind !== 'file' || !d.path.toLowerCase().endsWith('.coy')) return toast('Format works on .coy files', 'info');
  try {
    const f = await api.formatText(m.getValue());
    if (f !== m.getValue()) { m.pushEditOperations([], [{ range: m.getFullModelRange(), text: f }], () => null); m.pushStackElement(); }
    toast('Formatted', 'ok');
  } catch (e) { toast(errText(e), 'err'); }
}

export async function showMl() {
  const d = activeDoc(get());
  if (!d || d.kind !== 'file') return;
  await saveDoc(d.key);
  showPanel('run');
  try { out(`> ml of ${d.title}\n${await api.showMl(d.path, rootForRun())}\n`, 'out'); } catch (e) { out(`${errText(e)}\n`, 'err'); }
}

export async function cleanProject() {
  const r = get().projectRoot;
  if (!r) return;
  const gone = await api.projectClean(r);
  toast(gone.length ? `Removed ${gone.length} build item(s)` : 'Nothing to clean', 'ok');
  await refreshTree();
}

// ------------------------------------------------------------------ debug
export const hasBreakpoint = (key: string, line: number) => (get().breakpoints[key] ?? []).includes(line);

export async function toggleBreakpoint(path: string, line: number) {
  const key = keyOf(path);
  const cur = get().breakpoints[key] ?? [];
  const on = !cur.includes(line);
  set((s) => ({ breakpoints: { ...s.breakpoints, [key]: on ? [...cur, line].sort((a, b) => a - b) : cur.filter((l) => l !== line) } }));
  if (get().debug.phase !== 'idle') { try { await api.debugBreak(path, line, on); } catch { /* session ended */ } }
}

export async function startDebug() {
  const s = get();
  const d = activeDoc(s);
  const file = (d && d.kind === 'file' ? d.path : null) ?? (s.projectRoot && s.manifest?.ok ? join(s.projectRoot, s.manifest.entry) : null);
  if (!file) return toast('Open a .coy file first', 'info');
  if (s.running || s.debug.phase !== 'idle') return toast('Something is already running', 'info');
  await saveAll();
  clearOutput();
  showPanel('debug');
  set({ debug: { ...emptyDebug, phase: 'starting' }, running: true });
  const bps: { file: string; line: number }[] = [];
  for (const doc of Object.values(s.docs)) if (doc.kind === 'file') for (const l of s.breakpoints[doc.key] ?? []) bps.push({ file: doc.path, line: l });
  try {
    const r = await api.debugStart(file, rootForRun(), bps);
    if (!r.ok) { set({ debug: emptyDebug, running: false }); showPanel('run'); out(`${r.error ?? 'could not start'}\n`, 'err'); return; }
    set((st) => ({ debug: { ...st.debug, phase: 'running' } }));
    out(`> debug ${base(file)}\n`, 'cmd');
  } catch (e) { set({ debug: emptyDebug, running: false }); out(`${errText(e)}\n`, 'err'); }
}

async function onDebugEvent(e: DebugEvent) {
  switch (e.event) {
    case 'output': case 'log': out(e.text, e.event === 'log' ? 'err' : 'out'); break;
    case 'stopped': {
      set((s) => ({ debug: { ...s.debug, phase: 'paused', file: e.file, line: e.line, frame: 0 } }));
      await openFile(e.file, e.line);
      const [stack, vars, globals] = await Promise.all([api.debugStack().catch(() => []), api.debugVars(0).catch(() => []), api.debugGlobals().catch(() => [])]);
      set((s) => ({ debug: { ...s.debug, stack, vars, globals } }));
      break;
    }
    case 'runtimeError': out(`runtime error: ${e.message ?? ''}\n`, 'err'); break;
    case 'inputRequested': showPanel('debug'); break;
    case 'exited':
      set({ debug: emptyDebug, running: false });
      out(`\nProgram ended${e.code ? ` (exit code ${e.code})` : ''}.\n`, e.code ? 'err' : 'info');
      break;
  }
}

export async function debugStep(kind: 'continue' | 'over' | 'into' | 'out') {
  if (get().debug.phase !== 'paused') return;
  set((s) => ({ debug: { ...s.debug, phase: 'running' } }));
  try { await api.debugStep(kind); } catch (e) { toast(errText(e), 'err'); }
}
export async function selectFrame(i: number) {
  set((s) => ({ debug: { ...s.debug, frame: i } }));
  const f = get().debug.stack[i];
  if (f?.file && f.line) await openFile(f.file, f.line);
  const vars = await api.debugVars(i).catch(() => []);
  set((s) => ({ debug: { ...s.debug, vars } }));
}

// ------------------------------------------------------------------ git
export async function refreshGit() {
  const root = get().projectRoot ?? get().root;
  if (!root) return set({ git: null });
  try { set({ git: await api.gitStatus(root) }); } catch { set({ git: null }); }
}
export const gitRoot = () => get().projectRoot ?? get().root ?? '';

export async function gitAction(fn: () => Promise<unknown>, okText?: string) {
  try { await fn(); if (okText) toast(okText, 'ok'); } catch (e) { toast(errText(e), 'err'); }
  await refreshGit();
}

// ------------------------------------------------------------------ misc
export function goTo(line: number, col = 1) {
  const d = activeDoc(get());
  if (d) set({ focusLine: { key: d.key, line, col, n: Date.now() } });
}
export const setCursor = (line: number, col: number) => set({ cursor: { line, col } });
export const setPanelHeight = (h: number) => set({ panelHeight: Math.max(120, Math.min(h, 700)) });
export const setSideWidth = (w: number) => set({ sideWidth: Math.max(200, Math.min(w, 560)) });
export const setNewProjectOpen = (open: boolean) => { set({ newProjectOpen: open }); if (open) void loadTemplates(); };
export { loadLibs };

// ------------------------------------------------------------------ libraries of the open project
async function addRequire(name: string) {
  const root = get().projectRoot;
  if (!root) return toast('Open a project first', 'info');
  const cur: string[] = Array.isArray(get().manifest?.manifest?.requires) ? get().manifest!.manifest!.requires : [];
  if (cur.includes(name)) return toast(`${name} is already required`, 'info');
  try {
    await api.projectSave(root, { requires: [...cur, name] });
    await reloadProject(); await loadLibs(root);
    toast(`Added library ${name}`, 'ok');
  } catch (e) { toast(errText(e), 'err'); }
}

/** A .lib file from anywhere: copied into the project's own .coyote/libs and required. */
export async function addLibraryFromFile() {
  const root = get().projectRoot;
  if (!root) return toast('Open a project first', 'info');
  const f = await api.pickLib();
  if (!f) return;
  try { await addRequire(await api.libAddFile(root, f)); } catch (e) { toast(errText(e), 'err'); }
}

/** A library project of the open solution: only its name is required, the solution build packs it first. */
export const addLibraryFromSolution = (name: string) => addRequire(name);
