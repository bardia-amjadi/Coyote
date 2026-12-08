// Calls into the Rust side (src-tauri/src/lib.rs). In a plain browser (npm run dev, screenshots) a small mock answers instead.
export interface Component { id: string; title: string; description: string; required?: boolean; default?: boolean | null; sizeBytes: number; needs: string[]; url?: string }
export interface Manifest { product: string; version: string; components: Component[]; tasks: { id: string; title: string }[] }
export interface State { mode: 'install' | 'uninstall'; manifest: Manifest | null; missing: string[]; defaultDir: string; installedDir: string | null; error: string | null; platform: string }
export interface Options { dir: string; components: string[]; tasks: string[]; theme: string; accent: string; uiFont: string; codeFont: string }
export interface Result { files: number; components: string[]; studio: boolean; warnings: string[] }

const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!inTauri()) return (await import('./mock')).mockCall(cmd, args) as Promise<T>;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function onProgress(fn: (p: { fraction: number; text: string }) => void): Promise<() => void> {
  if (!inTauri()) return (await import('./mock')).mockProgress(fn);
  const { listen } = await import('@tauri-apps/api/event');
  return listen<{ fraction: number; text: string }>('setup:progress', (e) => fn(e.payload));
}

export async function windowAction(a: 'minimize' | 'close') {
  if (!inTauri()) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const w = getCurrentWindow();
  if (a === 'minimize') await w.minimize(); else await w.close();
}

export const errText = (e: unknown): string => (typeof e === 'string' ? e : e instanceof Error ? e.message : JSON.stringify(e));

export const api = {
  state: () => call<State>('setup_state'),
  pickDir: () => call<string | null>('pick_dir'),
  size: (components: string[]) => call<number>('components_size', { components }),
  install: (opts: Options) => call<Result>('run_install', { opts }),
  launchStudio: (dir: string) => call<void>('launch_studio', { dir }),
  uninstall: (dir: string) => call<void>('run_uninstall', { dir }),
  quit: () => call<void>('quit'),
};
