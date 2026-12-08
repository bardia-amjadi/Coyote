// Browser-only stand-in for the Rust side, used for screenshots and `npm run dev`.
import type { Manifest, State } from './api';

const manifest: Manifest = { product: 'Coyote', version: '0.15.0', tasks: [], components: [
  { id: 'core', title: 'Coyote tools and libraries', description: 'The compiler, the PVM, cpm, cpx, cdt, the standard libraries, docs and samples.', required: true, sizeBytes: 96_000_000, needs: [] },
  { id: 'studio', title: 'Coyote Studio', description: 'The editor: projects, solutions, debugger, Vision UI designer, Git, terminal.', sizeBytes: 71_000_000, needs: ['core'] },
  { id: 'vision', title: 'Vision UI', description: 'Windows desktop apps with XML windows (the Windows App (VUI) project type).', sizeBytes: 12_000_000, needs: ['core'], default: true },
  { id: 'native', title: 'Native compiler (LLVM / clang)', description: 'Builds fast native programs. Needs about 300 MB.', sizeBytes: 300_000_000, needs: ['core'], url: 'https://example.invalid/native.zip' },
  { id: 'vscode', title: 'VS Code extension', description: 'Highlighting, diagnostics and file nesting for .coy files in VS Code.', sizeBytes: 400_000, needs: ['core'], default: false },
] };
const state: State = { mode: 'install', manifest, missing: ['native'], defaultDir: 'C:\\Users\\you\\AppData\\Local\\Coyote', installedDir: null, error: null, platform: 'windows' };

let tick: ((p: { fraction: number; text: string }) => void) | null = null;
export const mockProgress = async (fn: (p: { fraction: number; text: string }) => void) => { tick = fn; return () => { tick = null; }; };

export async function mockCall(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  switch (cmd) {
    case 'setup_state': return new URLSearchParams(location.search).has('uninstall') ? { ...state, mode: 'uninstall', installedDir: 'C:\\Users\\you\\AppData\\Local\\Coyote' } : state;
    case 'pick_dir': return 'D:\\Dev\\Coyote';
    case 'components_size': return (args!.components as string[]).length * 50_000_000 + 96_000_000;
    case 'run_install': {
      for (let i = 1; i <= 20; i++) { await new Promise((r) => setTimeout(r, 120)); tick?.({ fraction: i / 20, text: i < 12 ? 'Installing Coyote tools and libraries…' : 'Installing Coyote Studio…' }); }
      return { files: 1423, components: ['core', 'studio'], studio: true, warnings: [] };
    }
    default: return null;
  }
}
