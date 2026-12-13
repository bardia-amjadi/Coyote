// File templates for "New File…": what each kind of file starts with. Pure functions, no I/O (see fileTemplates.test.ts).
export interface FileTemplate {
  id: string;
  name: string;
  description: string;
  /** extension added when the typed name has none ('' = none) */
  ext: string;
  group: 'Coyote' | 'Vision UI' | 'Network' | 'Other' | 'My templates';
  /** the files to create for a name (a template may create several, like a window and its code) */
  build: (name: string, ctx: TemplateContext) => { path: string; text: string }[];
  user?: boolean;
}
export interface TemplateContext { namespace: string }

/** "my window-1.coy" -> "MyWindow1": a name that is valid as a class name. */
export function classNameOf(fileName: string): string {
  const stem = fileName.replace(/^.*[\\/]/, '').replace(/\.xml\.coy$/i, '').replace(/\.[^.]*$/, '');
  const parts = stem.split(/[^A-Za-z0-9]+/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1));
  let n = parts.join('');
  if (!n) n = 'Item';
  if (/^[0-9]/.test(n)) n = '_' + n;
  return n;
}

export const withExt = (name: string, ext: string) => (!ext || /\.[A-Za-z0-9]+$/.test(name.replace(/^.*[\\/]/, '')) ? name : name + ext);

const dirPart = (name: string) => { const m = name.match(/^(.*[\\/])[^\\/]*$/); return m ? m[1] : ''; };

const windowXml = (ns: string, cls: string, title: string) => `<Window ns="${ns}.Windows" name="${cls}">
    <Meta>
        <Basic title="${title}" width="480" height="320" />
    </Meta>

    <StackPanel padding="16" spacing="10">
        <Heading text="${title}" />
        <Label text="Hello from ${cls}" />
        <Button id="ok" text="OK" onClick="OnOk" />
    </StackPanel>
</Window>
`;
const windowCode = (ns: string, cls: string) => `namespace ${ns}.Windows
use "Standard"
use "VisionUI"

public class ${cls} : Window {
    constructor() {
        here.Handle("OnOk", (EventArgs e) : EventResults => here.Ok())
    }

    method Ok(): EventResults {
        here.Close()
        return EventResults.Handled
    }
}
`;

export const BUILTIN_TEMPLATES: FileTemplate[] = [
  { id: 'coy-class', name: 'Class', description: 'A Coyote file with one class and a constructor.', ext: '.coy', group: 'Coyote', build: (n) => [{ path: withExt(n, '.coy'), text: `use "Standard"\n\npublic class ${classNameOf(n)} {\n    constructor() {\n    }\n}\n` }] },
  { id: 'coy-main', name: 'Program', description: 'A Coyote program that prints a line.', ext: '.coy', group: 'Coyote', build: (n) => [{ path: withExt(n, '.coy'), text: `use "Standard"\n\nShell.PrintLine("Hello from ${classNameOf(n)}!")\n` }] },
  { id: 'coy-interface', name: 'Interface', description: 'An interface with one method.', ext: '.coy', group: 'Coyote', build: (n) => [{ path: withExt(n, '.coy'), text: `public interface ${classNameOf(n)} {\n    method Run(): int\n}\n` }] },
  { id: 'coy-enum', name: 'Enum', description: 'A list of named constants.', ext: '.coy', group: 'Coyote', build: (n) => [{ path: withExt(n, '.coy'), text: `public enum ${classNameOf(n)} {\n    First,\n    Second\n}\n` }] },
  { id: 'vui-window', name: 'Window (XML + code)', description: 'A Vision UI window: the .xml file and its .xml.coy code next to it.', ext: '', group: 'Vision UI', build: (n, c) => {
      const cls = classNameOf(n); const d = dirPart(n); const stem = d + cls;
      return [{ path: `${stem}.xml`, text: windowXml(c.namespace, cls, cls) }, { path: `${stem}.xml.coy`, text: windowCode(c.namespace, cls) }];
    } },
  { id: 'vui-style', name: 'Style pack', description: 'A Vision UI style file with a heading and a muted style (put it in the styles folder).', ext: '.xml', group: 'Vision UI', build: (n) => {
      const cls = classNameOf(n);
      return [{ path: withExt(n, '.xml'), text: `<StylePack ns="${cls}">\n    <Style ns="${cls}.Heading" base="x:Label"><Attribute fontSize="22" bold="true" /></Style>\n    <Style ns="${cls}.Muted" base="x:Label"><Attribute color="muted" /></Style>\n</StylePack>\n` }];
    } },
  { id: 'net-http-server', name: 'Web server', description: 'A program that answers web requests with HttpListener.', ext: '.coy', group: 'Network', build: (n) => [{ path: withExt(n, '.coy'), text: `use "Standard"\nuse "Standard.Net"\n\nvar server = HttpListener.Start("127.0.0.1", 8080)\nif (server == null) {\n    Shell.PrintLine("cannot start: " + Net.LastError())\n} else {\n    Shell.PrintLine("listening on http://127.0.0.1:8080/ (stop with Ctrl+C)")\n    while (true) {\n        var req = server!.GetRequest(1000)\n        if (req != null) {\n            Shell.PrintLine(req!.Method + " " + req!.Path)\n            req!.Respond(200, "Hello from Coyote: " + req!.Path, "text/plain")\n        }\n    }\n}\n` }] },
  { id: 'net-http-client', name: 'Web client', description: 'A program that fetches a web address with HttpClient.', ext: '.coy', group: 'Network', build: (n) => [{ path: withExt(n, '.coy'), text: `use "Standard"\nuse "Standard.Net"\n\nvar http = new HttpClient()\nvar r = http.Get("http://127.0.0.1:8080/")\nif (r.Ok) {\n    Shell.PrintLine("status " + r.Status + ": " + r.Body)\n} else {\n    Shell.PrintLine("failed: " + r.Error)\n}\n` }] },
  { id: 'net-tcp-echo', name: 'TCP echo server', description: 'A TcpListener that sends every line back.', ext: '.coy', group: 'Network', build: (n) => [{ path: withExt(n, '.coy'), text: `use "Standard"\nuse "Standard.Net"\n\nvar server = TcpListener.Start("127.0.0.1", 9000)\nShell.PrintLine("echo server on port 9000")\nwhile (true) {\n    var client = server!.Accept(1000)\n    if (client != null) {\n        string line = client!.ReadLine(5000)\n        client!.Send("echo: " + line + "\\n")\n        client!.Close()\n    }\n}\n` }] },
  { id: 'json', name: 'JSON file', description: 'An empty JSON object.', ext: '.json', group: 'Other', build: (n) => [{ path: withExt(n, '.json'), text: '{\n}\n' }] },
  { id: 'md', name: 'Markdown', description: 'A Markdown page with a title.', ext: '.md', group: 'Other', build: (n) => [{ path: withExt(n, '.md'), text: `# ${classNameOf(n)}\n\n` }] },
  { id: 'txt', name: 'Text file', description: 'A plain text file.', ext: '.txt', group: 'Other', build: (n) => [{ path: withExt(n, '.txt'), text: '' }] },
  { id: 'empty', name: 'Empty file', description: 'Any file: type the full name with its extension.', ext: '', group: 'Other', build: (n) => [{ path: n, text: '' }] },
];

export interface UserTemplate { id: string; name: string; description?: string; ext: string; text: string }

/** A template of the user: the saved text, with $name$ replaced by the class name made from the file name. */
export function userTemplate(u: UserTemplate): FileTemplate {
  return { id: u.id, name: u.name, description: u.description || 'Your template', ext: u.ext, group: 'My templates', user: true,
    build: (n) => [{ path: withExt(n, u.ext), text: u.text.split('$name$').join(classNameOf(n)) }] };
}

export const allTemplates = (users: UserTemplate[]): FileTemplate[] => [...BUILTIN_TEMPLATES, ...users.map(userTemplate)];

/** The template that fits a typed file name best (a .xml name suggests a window or style, a .coy name a class...). */
export function suggestFor(name: string): string | null {
  if (/\.xml\.coy$/i.test(name)) return 'vui-window';
  if (/\.json$/i.test(name)) return 'json';
  if (/\.md$/i.test(name)) return 'md';
  if (/\.txt$/i.test(name)) return 'txt';
  if (/\.coy$/i.test(name)) return 'coy-class';
  return null;
}

/** Why a file name cannot be used, or null. */
export function nameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Type a name.';
  if (/[<>:"|?*]/.test(n.replace(/^[A-Za-z]:/, ''))) return 'A file name cannot contain < > : " | ? *';
  if (/(^|[\\/])\.\.([\\/]|$)/.test(n)) return 'The name cannot go up a folder (..).';
  if (/[\\/]$/.test(n)) return 'The name ends with a slash: type a file name.';
  return null;
}
