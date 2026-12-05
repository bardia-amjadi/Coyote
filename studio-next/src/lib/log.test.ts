import { beforeEach, describe, expect, it } from 'vitest';
import { briefArgs, clearLog, log, logText, useLog } from './log';

beforeEach(() => clearLog());

describe('log', () => {
  it('keeps entries in order and filters by level and text', () => {
    log('call', 'run_file', 'a'); log('error', 'run_file', 'boom'); log('event', 'run:exit', 'code 1');
    expect(useLog.getState().entries.map((e) => e.level)).toEqual(['call', 'error', 'event']);
    expect(logText({ level: 'error' })).toContain('boom');
    expect(logText({ level: 'error' })).not.toContain('code 1');
    expect(logText({ q: 'CODE' })).toContain('run:exit');
  });
  it('is a ring buffer of 4000 entries', () => {
    for (let i = 0; i < 4100; i++) log('info', 't', String(i));
    const e = useLog.getState().entries;
    expect(e.length).toBe(4000);
    expect(e[e.length - 1].text).toBe('4099');
    expect(e[0].text).toBe('100');
  });
  it('shortens long strings and arrays in call arguments', () => {
    const s = briefArgs({ file: 'x'.repeat(500), list: [1, 2, 3], n: 4 });
    expect(s.length).toBeLessThan(250);
    expect(s).toContain('[3 items]');
    expect(s).toContain('"n":4');
  });
});
