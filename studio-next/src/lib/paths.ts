// Path helpers that work for both separators (Windows paths come from Rust with backslashes).
export const norm = (p: string) => p.replace(/\\/g, '/');
export const base = (p: string) => norm(p).replace(/\/+$/, '').split('/').pop() ?? p;
export const dirOf = (p: string) => {
  const n = norm(p).replace(/\/+$/, '');
  const i = n.lastIndexOf('/');
  return i <= 0 ? n.slice(0, i + 1) || '/' : n.slice(0, i);
};
export const join = (a: string, b: string) => `${norm(a).replace(/\/+$/, '')}/${norm(b).replace(/^\/+/, '')}`;
export const ext = (p: string) => { const b = base(p); const i = b.lastIndexOf('.'); return i <= 0 ? '' : b.slice(i + 1).toLowerCase(); };
export const keyOf = (p: string) => norm(p).toLowerCase();
export const rel = (root: string, p: string) => { const r = norm(root).replace(/\/+$/, ''); const n = norm(p); return n.toLowerCase().startsWith(r.toLowerCase() + '/') ? n.slice(r.length + 1) : n; };
export const languageOf = (p: string) => {
  const e = ext(p);
  if (e === 'coy') return 'coyote';
  if (e === 'json' || e === 'cyproj') return 'json';
  if (e === 'md') return 'markdown';
  if (e === 'xml' || e === 'xaml' || e === 'csproj') return 'xml';
  if (e === 'ts' || e === 'tsx') return 'typescript';
  if (e === 'js') return 'javascript';
  if (e === 'yml' || e === 'yaml') return 'yaml';
  if (e === 'ml') return 'plaintext';
  return 'plaintext';
};
// Vision: "MainWindow.xml.coy" is the code behind "MainWindow.xml".
export const isCodeBehind = (name: string) => /\.xml\.coy$/i.test(name);
