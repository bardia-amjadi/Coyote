// Keyboard shortcut matching, kept free of UI imports so it can be unit-tested.
const norm = (k: string) => k.toLowerCase();
export function matchKey(e: KeyboardEvent, combo: string): boolean {
  const parts = combo.split(' ')[0].split('+');
  const key = parts[parts.length - 1];
  const want = { ctrl: parts.includes('Ctrl'), shift: parts.includes('Shift'), alt: parts.includes('Alt') };
  if ((e.ctrlKey || e.metaKey) !== want.ctrl || e.shiftKey !== want.shift || e.altKey !== want.alt) return false;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  return norm(k) === norm(key) || (key === '`' && e.code === 'Backquote') || (key === '\\' && e.code === 'Backslash') || (key === '.' && e.code === 'Period') || (key === ',' && e.code === 'Comma');
}

