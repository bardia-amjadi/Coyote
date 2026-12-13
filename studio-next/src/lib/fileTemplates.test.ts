import { describe, expect, it } from 'vitest';
import { BUILTIN_TEMPLATES, allTemplates, classNameOf, nameProblem, suggestFor, userTemplate, withExt } from './fileTemplates';

describe('file templates', () => {
  it('makes class names from file names', () => {
    expect(classNameOf('my window-1.coy')).toBe('MyWindow1');
    expect(classNameOf('src/util.coy')).toBe('Util');
    expect(classNameOf('Main.xml.coy')).toBe('Main');
    expect(classNameOf('9lives.coy')).toBe('_9lives');
    expect(classNameOf('---.coy')).toBe('Item');
  });
  it('adds the extension only when the name has none', () => {
    expect(withExt('Foo', '.coy')).toBe('Foo.coy');
    expect(withExt('Foo.txt', '.coy')).toBe('Foo.txt');
    expect(withExt('a.b/Foo', '.coy')).toBe('a.b/Foo.coy');
    expect(withExt('Foo', '')).toBe('Foo');
  });
  it('a window template creates the xml and the code next to it, in the typed folder', () => {
    const t = BUILTIN_TEMPLATES.find((x) => x.id === 'vui-window')!;
    const files = t.build('windows/Settings', { namespace: 'Demo' });
    expect(files.map((f) => f.path)).toEqual(['windows/Settings.xml', 'windows/Settings.xml.coy']);
    expect(files[0].text).toContain('<Window ns="Demo.Windows" name="Settings">');
    expect(files[1].text).toContain('public class Settings : Window');
  });
  it('every built-in template builds text for a plain name', () => {
    for (const t of BUILTIN_TEMPLATES) {
      const files = t.build('Sample', { namespace: 'App' });
      expect(files.length).toBeGreaterThan(0);
      for (const f of files) expect(f.path.length).toBeGreaterThan(0);
    }
  });
  it('the network templates use Standard.Net', () => {
    expect(BUILTIN_TEMPLATES.find((x) => x.id === 'net-http-server')!.build('Srv', { namespace: 'A' })[0].text).toContain('HttpListener.Start');
  });
  it('user templates replace $name$', () => {
    const t = userTemplate({ id: 'u1', name: 'Mine', ext: '.coy', text: 'class $name$ {}' });
    expect(t.build('Hello World', { namespace: 'A' })).toEqual([{ path: 'Hello World.coy', text: 'class HelloWorld {}' }]);
    expect(allTemplates([{ id: 'u1', name: 'Mine', ext: '.coy', text: '' }]).slice(-1)[0].group).toBe('My templates');
  });
  it('suggests a template from a typed name and rejects bad names', () => {
    expect(suggestFor('a.xml.coy')).toBe('vui-window');
    expect(suggestFor('notes.md')).toBe('md');
    expect(suggestFor('thing')).toBeNull();
    expect(nameProblem('')).not.toBeNull();
    expect(nameProblem('a/../b.coy')).not.toBeNull();
    expect(nameProblem('what?.coy')).not.toBeNull();
    expect(nameProblem('src/util.coy')).toBeNull();
  });
});
