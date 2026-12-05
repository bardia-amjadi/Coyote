// The language service's view of the world: parsed libraries and the project's own .coy files (see lang/editor-lang.js for the host contract).
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import './langindex.js';
import './editor-lang.js';
import { api } from '../api';
import { keyOf, norm, dirOf, base } from '../lib/paths';
import type { LibsReply } from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */
const L = (window as any).CoyoteLang;

interface WsEntry { path: string; ix: any; text: string }
const ws = new Map<string, WsEntry>();
let libs: Map<string, any> = new Map();
let gen = 0;
let settings: Record<string, unknown> = {};
let project: { root: string; name: string } = { root: '', name: '' };
const fileOfUri = new Map<string, string>(); // model uri -> file path
const onChange = new Set<() => void>();
const notify = () => onChange.forEach((f) => f());
export const onIndexChange = (f: () => void) => { onChange.add(f); return () => onChange.delete(f); };

export const setLangSettings = (s: Record<string, unknown>) => { settings = s; };
export const setLangProject = (root: string, name: string) => { project = { root, name }; };
export const registerModelFile = (uri: string, path: string) => fileOfUri.set(uri, path);
export const libCount = () => libs.size;
export const libMap = () => libs;
export const bumpGeneration = () => { gen++; notify(); };

export function setLibs(r: LibsReply) {
  const parsed = r.libs.map((f) => ({ lib: L.parseLib(f.text), path: f.file }));
  libs = L.buildLibIndex(parsed);
  gen++;
  notify();
}

export function indexFile(path: string, text: string) {
  const ix = L.indexSource(text);
  const tag = (s: any) => { s.path = path; return s; };
  for (const c of ix.classes) { tag(c); c.members.forEach(tag); }
  ix.methods.forEach(tag);
  ws.set(keyOf(path), { path, ix, text });
  gen++;
  notify();
}
export const forgetFile = (path: string) => { ws.delete(keyOf(path)); gen++; notify(); };
export const wsEntries = () => [...ws.values()];
export const clearWorkspace = () => { ws.clear(); gen++; };

/** Symbols of all files, for the Outline and "Go to symbol in workspace". */
export const indexOf = (path: string) => ws.get(keyOf(path))?.ix;

export async function loadLibs(root: string) {
  setLibs(await api.libs(root || undefined));
}

export async function loadWorkspace(root: string, openText: (path: string) => string | undefined) {
  ws.clear();
  const files = (await api.files(root)).filter((f) => f.toLowerCase().endsWith('.coy')).slice(0, 400);
  for (const f of files) {
    const open = openText(f);
    if (open !== undefined) { indexFile(f, open); continue; }
    try {
      const t = await api.read(f);
      if (t.length < 400000) indexFile(f, t);
    } catch { /* unreadable file: skip */ }
  }
  gen++;
  notify();
}

const usedNamespaces = (text: string) => new Set([...text.matchAll(/^\s*use\s+"([^"]+)"/gm)].map((m) => m[1]));
const ownNamespace = (text: string) => { const m = /^\s*namespace\s+([A-Za-z_][\w.]*)/m.exec(text); return m ? m[1] : ''; };
const fileOfModel = (m: monaco.editor.ITextModel) => fileOfUri.get(m.uri.toString()) ?? '';

/** Default namespace of a file: <project name>.<folders below the project, without src>, each part capitalised. */
export function suggestNamespace(path: string): string {
  const cap = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '').replace(/^./, (c) => c.toUpperCase());
  const root = norm(project.root);
  const parts = [cap(project.name || base(root) || 'App')];
  const dir = norm(dirOf(norm(path || '')));
  if (root && dir.toLowerCase().startsWith(root.toLowerCase()) && dir.length > root.length) {
    for (const seg of dir.slice(root.length + 1).split('/')) if (seg && seg.toLowerCase() !== 'src' && cap(seg)) parts.push(cap(seg));
  }
  return parts.filter(Boolean).join('.');
}

const host = {
  libs: () => libs,
  settings: () => settings,
  generation: () => gen,
  importedSymbols(model: monaco.editor.ITextModel) {
    const out: { classes: any[]; methods: any[] } = { classes: [], methods: [] };
    const text = model.getValue();
    const from = fileOfModel(model);
    const names = usedNamespaces(text);
    const own = ownNamespace(text);
    if (own) names.add(own);
    if (!names.size) return out;
    for (const e of ws.values()) {
      if (!e.ix.namespace || !names.has(e.ix.namespace) || (from && keyOf(e.path) === keyOf(from))) continue;
      for (const c of e.ix.classes) if (c.exported) out.classes.push(c);
      for (const x of e.ix.methods) if (x.exported && !x.extension) out.methods.push(x);
    }
    return out;
  },
  importCandidates(model: monaco.editor.ITextModel) {
    const text = model.getValue();
    const from = fileOfModel(model);
    const have = usedNamespaces(text);
    const own = ownNamespace(text);
    if (own) have.add(own);
    const out: { sym: any; spec: string }[] = [];
    for (const e of ws.values()) {
      const spec = e.ix.namespace;
      if (!spec || have.has(spec) || (from && keyOf(e.path) === keyOf(from))) continue;
      for (const c of e.ix.classes) if (c.exported) out.push({ sym: c, spec });
      for (const m of e.ix.methods) if (m.exported && !m.extension) out.push({ sym: m, spec });
    }
    return out;
  },
  namespaces(model: monaco.editor.ITextModel) {
    const own = ownNamespace(model.getValue());
    const map = new Map<string, { ns: string; files: number; exports: string[] }>();
    for (const e of ws.values()) {
      const ns = e.ix.namespace;
      if (!ns || ns === own) continue;
      const item = map.get(ns) ?? { ns, files: 0, exports: [] as string[] };
      item.files++;
      for (const c of e.ix.classes) if (c.exported) item.exports.push(c.name);
      for (const m of e.ix.methods) if (m.exported && !m.extension) item.exports.push(m.name);
      map.set(ns, item);
    }
    return [...map.values()].sort((a, b) => a.ns.localeCompare(b.ns));
  },
  namespaceSuggestions(model: monaco.editor.ITextModel) {
    const names = new Set([suggestNamespace(fileOfModel(model))]);
    for (const e of ws.values()) if (e.ix.namespace) names.add(e.ix.namespace);
    return [...names];
  },
  ensureLibModel(libName: string, file: string) {
    const uri = monaco.Uri.parse(`coyote-lib://${encodeURIComponent(libName)}/${file}`);
    if (!monaco.editor.getModel(uri)) {
      const lib = libs.get(libName.toLowerCase());
      const src = lib?.sources?.[file];
      if (src === undefined) return null;
      monaco.editor.createModel(src, 'coyote', uri);
    }
    return uri;
  },
  ensureFileModel(path: string) {
    const uri = monaco.Uri.file(path);
    if (!monaco.editor.getModel(uri)) {
      const e = ws.get(keyOf(path));
      if (!e) return null;
      monaco.editor.createModel(e.text, 'coyote', uri);
      fileOfUri.set(uri.toString(), path);
    }
    return uri;
  },
  formatText: (text: string) => api.formatText(text),
};

let registered = false;
export function registerCoyote() {
  if (registered) return;
  registered = true;
  (window as any).registerCoyoteLanguage(monaco, host);
}

/** Makes sure the read-only model of a library source exists and returns its URI. */
export const libModelUri = (lib: string, file: string) => host.ensureLibModel(lib, file);
