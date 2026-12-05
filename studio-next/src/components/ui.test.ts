import { describe, expect, it } from 'vitest';
import { fuzzy } from './ui';
import { matchKey } from '../keys';

const ev = (o: Partial<KeyboardEvent>) => ({ ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, key: '', code: '', ...o }) as KeyboardEvent;

describe('fuzzy', () => {
  it('rejects text that lacks the letters, in order', () => { expect(fuzzy('main.coy', 'xyz')).toBe(-1); expect(fuzzy('main.coy', 'yam')).toBe(-1); });
  it('prefers consecutive and start-of-word matches', () => {
    expect(fuzzy('main.coy', 'main')).toBeGreaterThan(fuzzy('my_awesome_index.coy', 'main'));
    expect(fuzzy('src/MainWindow.xml', 'mw')).toBeGreaterThan(-1);
  });
  it('matches everything for an empty query', () => { expect(fuzzy('anything', '')).toBe(0); });
});

describe('matchKey', () => {
  it('matches Ctrl and Shift combinations exactly', () => {
    expect(matchKey(ev({ ctrlKey: true, key: 'p' }), 'Ctrl+P')).toBe(true);
    expect(matchKey(ev({ ctrlKey: true, shiftKey: true, key: 'P' }), 'Ctrl+Shift+P')).toBe(true);
    expect(matchKey(ev({ ctrlKey: true, shiftKey: true, key: 'P' }), 'Ctrl+P')).toBe(false);
  });
  it('matches function keys and ignores the second half of a chord', () => {
    expect(matchKey(ev({ key: 'F5' }), 'F5')).toBe(true);
    expect(matchKey(ev({ ctrlKey: true, key: 'k' }), 'Ctrl+K Ctrl+O')).toBe(true);
  });
  it('matches the backtick by its physical key', () => { expect(matchKey(ev({ ctrlKey: true, key: '`', code: 'Backquote' }), 'Ctrl+`')).toBe(true); });
});
