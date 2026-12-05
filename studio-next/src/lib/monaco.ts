// Monaco bootstrap: workers (bundled by Vite, no CDN), the Coyote language, the live theme.
// Only the editor core and the few languages Studio shows (a plain `import 'monaco-editor'` pulls in 80+ languages, ~4 MB).
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import 'monaco-editor/esm/vs/editor/edcore.main';
import 'monaco-editor/esm/vs/basic-languages/xml/xml.contribution';
import 'monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution';
import 'monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution';
import 'monaco-editor/esm/vs/basic-languages/typescript/typescript.contribution';
import 'monaco-editor/esm/vs/basic-languages/ini/ini.contribution';
import 'monaco-editor/esm/vs/basic-languages/yaml/yaml.contribution';
import 'monaco-editor/esm/vs/basic-languages/shell/shell.contribution';
import 'monaco-editor/esm/vs/language/json/monaco.contribution';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import { registerCoyote } from '../lang/workspace';
import { monacoTheme, resolveTheme } from '../theme';
import type { Settings } from '../types';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker: (_id, label) => (label === 'json' ? new JsonWorker() : new EditorWorker()),
};

let ready = false;
export function initMonaco(settings: Partial<Settings>) {
  if (!ready) {
    ready = true;
    registerCoyote();
  }
  setMonacoTheme(settings);
  return monaco;
}

export function setMonacoTheme(settings: Partial<Settings>) {
  monaco.editor.defineTheme('coyote-live', monacoTheme(resolveTheme(settings)));
  monaco.editor.setTheme('coyote-live');
}

export const MONO = "'JetBrains Mono', 'Cascadia Code', 'Cascadia Mono', Consolas, 'SF Mono', Menlo, monospace";

export function editorOptions(s: Settings): monaco.editor.IStandaloneEditorConstructionOptions {
  return {
    automaticLayout: true, glyphMargin: true, fontSize: s.fontSize || 14, fontFamily: s.fontFamily || MONO, fontLigatures: !!s.ligatures,
    minimap: { enabled: !!s.minimap, renderCharacters: false, scale: 1 }, wordWrap: s.wordWrap ? 'on' : 'off', tabSize: s.tabSize || 4, insertSpaces: true, detectIndentation: false,
    scrollBeyondLastLine: false, renderWhitespace: 'selection', smoothScrolling: true, cursorSmoothCaretAnimation: 'on', cursorBlinking: 'smooth', bracketPairColorization: { enabled: true },
    guides: { bracketPairs: true, indentation: true }, 'semanticHighlighting.enabled': true, quickSuggestions: { other: true, comments: false, strings: true },
    suggest: { showWords: false, preview: true, showIcons: true }, parameterHints: { enabled: true }, stickyScroll: { enabled: !!s.stickyScroll }, lineNumbers: s.lineNumbers ? 'on' : 'off',
    lineNumbersMinChars: 3, padding: { top: 10, bottom: 10 }, fixedOverflowWidgets: true, acceptSuggestionOnCommitCharacter: true, roundedSelection: true, renderLineHighlight: 'all',
  };
}

export { monaco };
