// Shapes of the data the Rust side sends (see src-tauri/src/*.rs). Keep in step with them.
export interface Toolchain { dir: string | null; tools: Record<string, string>; missing: string[] }
export type Settings = {
  toolchainDir: string; recent: string[]; theme: string; accentColor: string; fontSize: number; fontFamily: string; uiFontFamily: string; uiFontSize: number;
  tabSize: number; minimap: boolean; wordWrap: boolean; autoSave: 'off' | 'afterDelay'; formatOnSave: boolean; checkOnType: boolean;
  lineNumbers: boolean; stickyScroll: boolean; ligatures: boolean; breadcrumbs: boolean; terminalFontSize: number; testerMode: boolean; lastProjectDir: string; pinned: string[];
  [k: string]: unknown;
};
export interface AppInfo { version: string; toolchain: Toolchain; platform: string; settings: Settings; defaults: Settings; home: string; docs: string | null; shell: string }
export interface Entry { name: string; path: string; dir: boolean }
export interface BuildSettings { hasOutput: boolean; directory: string; name: string; kind: string; mode: string; keepUnused: boolean; file: string; args: string[] }
export interface ManifestInfo { ok: boolean; file: string | null; kind: string | null; manifest: Record<string, any> | null; entry: string; workflows: string[]; settings: BuildSettings | null; error: string | null }
export interface Diagnostic { file: string; line: number; column: number; message: string; severity: string }
export interface Hit { file: string; line: number; column: number; length: number; text: string }
export interface SearchResult { results: Hit[]; truncated: boolean; error: string | null }
export interface SearchOpts { caseSensitive?: boolean; regex?: boolean; wholeWord?: boolean; include?: string; limit?: number }
export interface GitChange { path: string; staged: string; unstaged: string }
export interface GitStatus { repo: boolean; branch: string; ahead: number; behind: number; changes: GitChange[]; error: string | null }
export interface GitLog { hash: string; author: string; date: string; subject: string }
export interface LibFile { file: string; text: string }
export interface LibsReply { dirs: string[]; libs: LibFile[] }
export interface DebugFrame { function?: string; file?: string; line?: number }
export interface DebugVar { name: string; value: string; type?: string }
export type DebugEvent =
  | { event: 'output'; text: string }
  | { event: 'log'; text: string }
  | { event: 'stopped'; reason?: string; file: string; line: number; function?: string }
  | { event: 'runtimeError'; message?: string; file?: string; line?: number }
  | { event: 'inputRequested' }
  | { event: 'exited'; code?: number };
export interface ProjectReply { root: string | null; manifest: ManifestInfo | null }
export interface SolutionProject { path: string; dir: string; name: string; type: string; projectType: string; requires: string[]; ok: boolean }
export interface SolutionInfo { file: string; name: string; startup: string; projects: SolutionProject[]; error: string | null }
export interface TemplateInfo { id: string; title: string; source: 'built-in' | 'user'; description: string; projectType: string }
