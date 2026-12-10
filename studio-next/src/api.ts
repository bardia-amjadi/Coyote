// The only place that talks to the Rust side. Outside Tauri (plain browser: `npm run dev`, screenshots) a small mock answers instead.
import { log, briefArgs, briefValue } from './lib/log';
import type { AppInfo, Diagnostic, Entry, GitLog, GitStatus, LibsReply, ManifestInfo, ProjectReply, SearchOpts, SearchResult, SolutionInfo, TemplateInfo } from './types';

type Unlisten = () => void;
const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let mockMod: Promise<typeof import('./mock')> | null = null;
const mock = () => (mockMod ??= import('./mock'));

async function call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const t0 = performance.now();
  try {
    let r: T;
    if (inTauri) {
      const { invoke } = await import('@tauri-apps/api/core');
      r = await invoke<T>(cmd, args);
    } else r = (await (await mock()).invokeMock(cmd, args)) as T;
    // file contents and terminal data stay out of the log
    const quiet = cmd === 'fs_read' || cmd === 'fs_files' || cmd.startsWith('term_');
    if (!cmd.startsWith('term_')) log('call', cmd, `${briefArgs(args)} -> ${quiet ? 'ok' : briefValue(r)} (${Math.round(performance.now() - t0)} ms)`);
    return r;
  } catch (e) {
    log('error', cmd, `${briefArgs(args)} FAILED: ${typeof e === 'string' ? e : e instanceof Error ? e.message : briefValue(e)} (${Math.round(performance.now() - t0)} ms)`);
    throw e;
  }
}
const noisy = new Set(['term:data']);
const logEvent = (event: string, p: unknown) => { if (!noisy.has(event)) log('event', event, briefValue(p)); };

export async function listen<T>(event: string, fn: (payload: T) => void): Promise<Unlisten> {
  if (inTauri) {
    const { listen: l } = await import('@tauri-apps/api/event');
    return l<T>(event, (e) => { logEvent(event, e.payload); fn(e.payload); });
  }
  return (await mock()).listenMock(event, ((p: unknown) => { logEvent(event, p); (fn as (p: unknown) => void)(p); }));
}

export const errText = (e: unknown): string => (typeof e === 'string' ? e : e instanceof Error ? e.message : JSON.stringify(e));

export const api = {
  info: () => call<AppInfo>('app_info'),
  setSetting: (key: string, value: unknown) => call<{ toolchain: AppInfo['toolchain'] }>('set_setting', { key, value }),
  takeOpenPath: () => call<string | null>('take_open_path'),
  versions: () => call<Record<string, string | null>>('tool_versions'),
  doctor: () => call<string>('tool_doctor'),
  openExternal: (url: string) => call<void>('open_external', { url }),

  pickFolder: () => call<string | null>('dialog_open_folder'),
  pickFile: (start?: string) => call<string | null>('dialog_open_file', { start }),
  pickProject: () => call<string | null>('dialog_open_project'),
  pickSave: (def?: string) => call<string | null>('dialog_save_as', { default: def }),

  list: (dir: string) => call<Entry[]>('fs_list', { dir }),
  read: (file: string) => call<string>('fs_read', { file }),
  write: (file: string, text: string) => call<void>('fs_write', { file, text }),
  create: (file: string, text = '') => call<void>('fs_create', { file, text }),
  mkdir: (dir: string) => call<void>('fs_mkdir', { dir }),
  rename: (from: string, to: string) => call<void>('fs_rename', { from, to }),
  remove: (path: string) => call<void>('fs_delete', { path }),
  projectDelete: (path: string) => call<void>('project_delete', { path }),
  reveal: (path: string) => call<void>('fs_reveal', { path }),
  files: (root: string) => call<string[]>('fs_files', { root }),
  search: (root: string, query: string, opts: SearchOpts) => call<SearchResult>('fs_search', { root, query, opts }),

  projectOpen: (dir: string) => call<ProjectReply>('project_open', { dir }),
  projectRoot: (file: string) => call<ProjectReply>('project_root', { file }),
  projectNew: (parent: string, name: string, kind: string) => call<string>('project_new', { parent, name, kind }),
  solutionRead: (dir: string) => call<SolutionInfo | null>('solution_read', { dir }),
  solutionCmd: (dir: string, args: string[]) => call<string>('solution_cmd', { dir, args }),
  runSolution: (file: string, workflow: string) => call<void>('run_solution', { file, workflow }),
  pickLib: () => call<string | null>('dialog_open_lib'),
  libAddFile: (root: string, file: string) => call<string>('lib_add_file', { root, file }),
  visionPacks: (project: string) => call<{ name: string; installed: boolean; inProject: boolean }[]>('vision_packs', { project }),
  visionPackAdd: (project: string, name: string) => call<string>('vision_pack_add', { project, name }),
  visionComponents: (project: string) => call<{ ns: string; name: string; title: string; src: string; file: string }[]>('vision_components', { project }),
  pickSolution: () => call<string | null>('dialog_open_solution'),
  templateList: () => call<TemplateInfo[]>('template_list'),
  templateSave: (root: string, name: string, description: string, file?: string) => call<string>('template_save', { root, name, description, file }),
  templateImport: (file: string, force: boolean) => call<string>('template_import', { file, force }),
  templateExport: (name: string, file: string) => call<string>('template_export', { name, file }),
  templateRemove: (name: string) => call<string>('template_remove', { name }),
  pickTemplateFile: (save: boolean, defaultName?: string) => call<string | null>('dialog_template_file', { save, default: defaultName }),
  projectSave: (root: string, patch: Record<string, unknown>) => call<ManifestInfo>('project_save', { root, patch }),
  projectCreateFile: (dir: string, name: string, entry: string) => call<{ file: string; manifest: ManifestInfo }>('project_create_file', { dir, name, entry }),
  projectClean: (root: string) => call<string[]>('project_clean', { root }),
  libPack: (root: string, install: boolean) => call<{ ok: boolean; output: string; file?: string; installedTo?: string }>('lib_pack', { root, install }),
  libs: (projectRoot?: string) => call<LibsReply>('lang_libs', { projectRoot }),

  check: (file: string, cwd?: string) => call<Diagnostic[]>('tool_check', { file, cwd }),
  checkText: (file: string, text: string, cwd?: string) => call<Diagnostic[]>('tool_check_text', { file, text, cwd }),
  formatText: (text: string) => call<string>('tool_format_text', { text }),
  formatFile: (file: string, cwd?: string) => call<string>('tool_format', { file, cwd }),
  showMl: (file: string, cwd?: string) => call<string>('tool_show_ml', { file, cwd }),

  runFile: (file: string, cwd?: string) => call<void>('run_file', { file, cwd }),
  runWorkflow: (root: string, name: string) => call<void>('run_workflow', { root, name }),
  runCpm: (root: string, args: string[]) => call<void>('run_cpm', { root, args }),
  stdin: (text: string) => call<void>('run_stdin', { text }),
  closeStdin: () => call<void>('run_close_stdin'),
  stop: () => call<void>('run_stop'),

  debugStart: (file: string, cwd: string | undefined, breakpoints: { file: string; line: number }[]) => call<{ ok: boolean; error?: string; compile?: boolean }>('debug_start', { file, cwd, breakpoints }),
  debugBreak: (file: string, line: number, on: boolean) => call<void>('debug_break', { file, line, on }),
  debugStep: (kind: 'continue' | 'over' | 'into' | 'out') => call<void>('debug_step', { kind }),
  debugStack: () => call<{ function?: string; file?: string; line?: number }[]>('debug_stack'),
  debugVars: (frame: number) => call<{ name: string; value: string; type?: string }[]>('debug_vars', { frame }),
  debugGlobals: () => call<{ name: string; value: string; type?: string }[]>('debug_globals'),

  termOpen: (cwd: string, cols: number, rows: number, shell?: string) => call<number>('term_open', { cwd, cols, rows, shell }),
  termWrite: (id: number, data: string) => call<void>('term_write', { id, data }),
  termResize: (id: number, cols: number, rows: number) => call<void>('term_resize', { id, cols, rows }),
  termClose: (id: number) => call<void>('term_close', { id }),

  gitStatus: (root: string) => call<GitStatus>('git_status', { root }),
  gitDiff: (root: string, path: string, staged: boolean) => call<string>('git_diff', { root, path, staged }),
  gitShowHead: (root: string, path: string) => call<string>('git_show_head', { root, path }),
  gitStage: (root: string, paths: string[]) => call<void>('git_stage', { root, paths }),
  gitUnstage: (root: string, paths: string[]) => call<void>('git_unstage', { root, paths }),
  gitDiscard: (root: string, path: string, untracked: boolean) => call<void>('git_discard', { root, path, untracked }),
  gitCommit: (root: string, message: string) => call<string>('git_commit', { root, message }),
  gitInit: (root: string) => call<string>('git_init', { root }),
  gitLog: (root: string, limit = 40) => call<GitLog[]>('git_log', { root, limit }),
  gitBranches: (root: string) => call<string[]>('git_branches', { root }),
  gitCheckout: (root: string, branch: string, create: boolean) => call<void>('git_checkout', { root, branch, create }),
};

export const isTauri = inTauri;
