import { describe, expect, it } from 'vitest';
import { monacoTheme, resolveTheme, themeById, THEMES } from './theme';

describe('themes', () => {
  it('every theme defines the same variables and syntax groups', () => {
    const ui = Object.keys(THEMES[0].ui).sort();
    const sx = Object.keys(THEMES[0].syntax).sort();
    for (const t of THEMES) {
      expect(Object.keys(t.ui).sort()).toEqual(ui);
      expect(Object.keys(t.syntax).sort()).toEqual(sx);
    }
  });
  it('falls back to the first theme and accepts an accent override', () => {
    expect(themeById('nope').id).toBe('midnight');
    expect(resolveTheme({ theme: 'light', accentColor: '#ff0000' }).ui.accent).toBe('#ff0000');
    expect(resolveTheme({ theme: 'light', accentColor: 'red' }).ui.accent).toBe(themeById('light').ui.accent);
  });
  it('builds monaco rules for the coyote tokens', () => {
    const m = monacoTheme(themeById('midnight'));
    expect(m.rules.some((r) => r.token === 'keyword.control')).toBe(true);
    expect(m.colors['editor.background']).toBe('#151220');
  });
});

describe('monaco colors', () => {
  it('are all #rrggbb or #rrggbbaa (Monaco rejects rgba())', () => {
    for (const t of THEMES) for (const [k, v] of Object.entries(monacoTheme(t).colors)) expect(v, `${t.id}:${k}`).toMatch(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/);
  });
});
