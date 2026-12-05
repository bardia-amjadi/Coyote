import { describe, expect, it } from 'vitest';
import { base, dirOf, ext, isCodeBehind, join, languageOf, rel } from './paths';

describe('paths', () => {
  it('handles both separators', () => {
    expect(base('C:\\a\\b\\c.coy')).toBe('c.coy');
    expect(dirOf('C:\\a\\b\\c.coy')).toBe('C:/a/b');
    expect(dirOf('/c.coy')).toBe('/');
    expect(join('/a/', '/b')).toBe('/a/b');
    expect(ext('x.XML.coy')).toBe('coy');
    expect(rel('C:\\p', 'c:/p/src/m.coy')).toBe('src/m.coy');
    expect(languageOf('a.cyproj')).toBe('json');
  });
  it('knows code-behind files', () => {
    expect(isCodeBehind('MainWindow.xml.coy')).toBe(true);
    expect(isCodeBehind('main.coy')).toBe(false);
  });
});
