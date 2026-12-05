// Monaco text models live outside the React store (they are not serializable); the store refers to them by document key.
import { monaco } from './monaco';
import { languageOf } from './paths';

const models = new Map<string, monaco.editor.ITextModel>();
const saved = new Map<string, string>();

export const modelOf = (key: string) => models.get(key);
export const savedText = (key: string) => saved.get(key);
export const markSaved = (key: string, text: string) => saved.set(key, text);
export const allModelKeys = () => [...models.keys()];

export function ensureModel(key: string, path: string, text: string, uri?: monaco.Uri): monaco.editor.ITextModel {
  const have = models.get(key);
  if (have) return have;
  const u = uri ?? monaco.Uri.file(path);
  let m = monaco.editor.getModel(u);
  if (m) m.setValue(text);
  else m = monaco.editor.createModel(text, languageOf(path), u);
  models.set(key, m);
  saved.set(key, text);
  return m;
}

export function reloadModel(key: string, text: string) {
  const m = models.get(key);
  if (m) { m.setValue(text); saved.set(key, text); }
}

export function disposeModel(key: string) {
  const m = models.get(key);
  if (m) { m.dispose(); models.delete(key); saved.delete(key); }
}

/** Replaces the whole text through an edit operation so undo keeps working (used by the designer). */
export function replaceAll(key: string, text: string) {
  const m = models.get(key);
  if (!m || m.getValue() === text) return;
  m.pushEditOperations([], [{ range: m.getFullModelRange(), text }], () => null);
  m.pushStackElement();
}

export function setMarkers(key: string, diags: { line: number; column: number; message: string; severity: string }[]) {
  const m = models.get(key);
  if (!m) return;
  monaco.editor.setModelMarkers(m, 'coyote', diags.map((d) => {
    const line = Math.min(Math.max(1, d.line), m.getLineCount());
    const word = m.getWordAtPosition({ lineNumber: line, column: Math.max(1, d.column) });
    return {
      severity: d.severity === 'warning' ? monaco.MarkerSeverity.Warning : d.severity === 'info' ? monaco.MarkerSeverity.Info : monaco.MarkerSeverity.Error,
      message: d.message, startLineNumber: line, startColumn: Math.max(1, d.column), endLineNumber: line, endColumn: word && word.startColumn <= d.column ? word.endColumn : Math.max(1, d.column) + 1,
    };
  }));
}
