import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, FileText, Hash, Terminal as T } from 'lucide-react';
import * as S from '../store';
import { useStore } from '../store';
import { COMMANDS } from '../commands';
import { Hl, fuzzy } from './ui';
import { FileIcon } from './Explorer';
import { api } from '../api';
import { base, dirOf, rel } from '../lib/paths';
import { monaco } from '../lib/monaco';
import { modelOf } from '../lib/models';
import { wsEntries } from '../lang/workspace';

interface Item { id: string; label: string; sub?: string; keys?: string; icon?: JSX.Element; run: () => void }

let fileCache: { root: string; files: string[] } | null = null;

export function Palette() {
  const p = useStore((s) => s.palette);
  const root = useStore((s) => s.root);
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const [files, setFiles] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => { if (p.open) { setQ(p.query); setIdx(0); setTimeout(() => input.current?.focus(), 0); } }, [p.open, p.mode, p.query]);
  useEffect(() => {
    if (!p.open || p.mode !== 'files' || !root) return;
    if (fileCache?.root === root) setFiles(fileCache.files);
    api.files(root).then((f) => { fileCache = { root, files: f }; setFiles(f); }).catch(() => setFiles([]));
  }, [p.open, p.mode, root]);

  const items: Item[] = useMemo(() => {
    if (!p.open) return [];
    const close = S.closePalette;
    if (p.mode === 'commands') {
      return COMMANDS.filter((c) => !c.when || c.when()).map((c) => ({ id: c.id, label: c.title, sub: c.category, keys: c.keys, icon: <T size={14} />, run: () => { close(); void c.run(); } }));
    }
    if (p.mode === 'files') {
      return files.map((f) => ({ id: f, label: base(f), sub: root ? dirOf(rel(root, f)) : f, icon: <FileIcon name={base(f)} />, run: () => { close(); void S.openFile(f); } }));
    }
    if (p.mode === 'symbols') {
      const d = S.activeDoc(useStore.getState());
      const m = d && modelOf(d.key);
      if (!m) return [];
      const out: Item[] = [];
      m.getLinesContent().forEach((line, i) => {
        const r = /^\s*(?:public |private |protected |static |abstract |sealed )*(class|method|constructor|enum|interface|function)\s+([A-Za-z_]\w*)/.exec(line);
        if (r) out.push({ id: `${i}`, label: r[2], sub: `${r[1]} · line ${i + 1}`, icon: <Hash size={14} />, run: () => { close(); S.goTo(i + 1); } });
      });
      return out;
    }
    if (p.mode === 'workspaceSymbols') {
      const out: Item[] = [];
      for (const e of wsEntries() as { path: string; ix: { classes: { name: string; kind: string; line: number; members: { name: string; kind: string; line: number }[] }[]; methods: { name: string; line: number }[] } }[]) {
        const file = e.path;
        for (const c of e.ix.classes) {
          out.push({ id: `${file}#${c.name}`, label: c.name, sub: `${c.kind} · ${base(file)}`, icon: <Hash size={14} />, run: () => { close(); void S.openFile(file, c.line); } });
          for (const mt of c.members) out.push({ id: `${file}#${c.name}.${mt.name}${mt.line}`, label: `${c.name}.${mt.name}`, sub: `${mt.kind} · ${base(file)}`, icon: <Hash size={14} />, run: () => { close(); void S.openFile(file, mt.line); } });
        }
        for (const mt of e.ix.methods) out.push({ id: `${file}#${mt.name}${mt.line}`, label: mt.name, sub: `method · ${base(file)}`, icon: <Hash size={14} />, run: () => { close(); void S.openFile(file, mt.line); } });
      }
      return out;
    }
    return [];
  }, [p.open, p.mode, files, root]);

  const shown = useMemo(() => {
    if (p.mode === 'goto') return [];
    if (!q) return items.slice(0, 200);
    return items.map((it) => ({ it, s: fuzzy(it.label, q) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).slice(0, 200).map((x) => x.it);
  }, [items, q, p.mode]);

  useEffect(() => { setIdx(0); }, [q]);
  useEffect(() => { (list.current?.children[idx] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' }); }, [idx]);
  if (!p.open) return null;

  const gotoLine = () => { const n = parseInt(q, 10); S.closePalette(); if (n > 0) S.goTo(n); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { S.closePalette(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, shown.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (p.mode === 'goto') gotoLine(); else shown[idx]?.run(); }
  };
  const ph: Record<string, string> = { commands: 'Type a command', files: 'Go to file by name', goto: 'Line number', symbols: 'Go to symbol in this file', workspaceSymbols: 'Go to symbol in the workspace' };
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) S.closePalette(); }}>
      <div className="palette">
        <div className="palette-input">{p.mode === 'files' ? <FileText size={16} /> : <Search size={16} />}<input ref={input} value={q} placeholder={ph[p.mode]} onChange={(e) => setQ(e.target.value)} onKeyDown={key} /></div>
        {p.mode !== 'goto' && (
          <div className="palette-list" ref={list}>
            {shown.length === 0 && <div style={{ padding: 14, color: 'var(--faint)' }}>{p.mode === 'files' && !root ? 'Open a folder first.' : 'Nothing matches.'}</div>}
            {shown.map((it, i) => (
              <div key={it.id} className={`pitem${i === idx ? ' on' : ''}`} onMouseMove={() => setIdx(i)} onClick={it.run}>
                {it.icon}<span><Hl text={it.label} q={q} /></span>{it.sub && <span className="sub">{it.sub}</span>}{it.keys && <kbd>{it.keys}</kbd>}
              </div>
            ))}
          </div>
        )}
        <div className="palette-foot"><span>↑↓ choose</span><span>Enter open</span><span>Esc close</span>{p.mode !== 'commands' && <span style={{ marginLeft: 'auto' }}>Ctrl+Shift+P for commands</span>}</div>
      </div>
    </div>
  );
}
export { monaco };
