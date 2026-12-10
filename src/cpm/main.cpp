// cpm: the Coyote package manager. Resolves the dependencies declared in packages.json, writes a
// deterministic lock file and installs the packages into .coyote/packages. See docs/cpm.md.
#include <algorithm>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

#include "manifest.hpp"
#include "peinfo.hpp"
#include "projectxml.hpp"
#include "process.hpp"
#include "resolver.hpp"
#include "solution.hpp"
#include "template.hpp"

#ifndef COYOTE_VERSION
#define COYOTE_VERSION "0.0.0"
#endif

namespace fs = std::filesystem;
using namespace coyote::pkg;

namespace {

constexpr int kExitFailure = 1;  // resolution, provider, lock or install failure
constexpr int kExitUsage = 64;   // usage error or invalid packages.json

void usage(std::ostream& os) {
    os << "cpm " COYOTE_VERSION " - Coyote package manager\n"
       << "usage: cpm [-C dir] <command> [options]\n"
       << "commands:\n"
       << "  install [--locked]   install the packages in packages.lock.json (resolving and writing it if it\n"
       << "                       is missing or out of date; --locked fails instead of changing it)\n"
       << "  update               re-resolve everything, rewrite the lock file and install\n"
       << "  lock                 re-resolve and write the lock file without installing\n"
       << "  list                 list the locked packages\n"
       << "  verify               check the installed packages against the lock file\n"
       << "  init [name] [--structured|--library|--cyproj|--vision (alias --vui: Windows App (VUI))]  create packages.json and app.coy (or <name>.cyproj and src/main.coy), or a library project (never overwrites)\n"
       << "  init ... --template <name|file.cytpl>  create the project from a template (see 'template list')\n"
       << "  stamp <exe> [--project dir] [--icon f] [--title t] [--company c] [--product p] [--app-version v] [--copyright c] [--dry-run]\n"
       << "                       write icon and version information into a Windows program (Windows only; reads the project's 'application' section)\n"
       << "  convert [--all]      rewrite old JSON .cyproj / .cysln files as XML (keeps .bak copies)\n"
       << "  sln new <name> [projects...] | add <project> | remove <name> | startup <name>   manage the <name>.cysln solution in the folder\n"
       << "  template list | export [-o file.cytpl] [--name N] [--description D] [--no-placeholders] | import <file> [--force] | show <name> | remove <name>\n"
       << "                       project templates (single .cytpl files; saved in ~/coyote/templates or $COYOTE_TEMPLATES)\n"
       << "  layout --structured [--apply]  show (or with --apply, perform) the move of root .coy files into src/\n"
       << "exit codes: 0 ok; 1 operation failed; 64 usage error or invalid packages.json\n";
}

std::string readFile(const fs::path& p) {
    std::ifstream in(p, std::ios::binary);
    std::ostringstream ss;
    ss << in.rdbuf();
    return ss.str();
}

bool writeFile(const fs::path& p, const std::string& text) {
    std::ofstream out(p, std::ios::binary);
    return out && (out << text) && out.flush();
}

struct Project {
    fs::path dir;
    Manifest manifest;
    fs::path lockPath() const { return dir / "packages.lock.json"; }
    fs::path packagesDir() const { return dir / ".coyote" / "packages"; }
};

// Returns 0 or the exit code to stop with.
int loadProject(const std::string& dir, Project& p) {
    p.dir = dir;
    const std::string found = coyote::pkg::findManifestFile(dir);
    fs::path file = found.empty() ? p.dir / "packages.json" : fs::path(found);
    std::error_code ec;
    if (found.empty()) {
        std::cerr << "cpm: error: no packages.json in " << (dir == "." ? "the current directory" : "'" + dir + "'") << " (use 'cpm init' to create one)\n";
        return kExitUsage;
    }
    if (fs::file_size(file, ec) > 1024 * 1024) {
        std::cerr << "cpm: error: packages.json is larger than the 1 MiB limit\n";
        return kExitUsage;
    }
    const std::string shown = dir == "." ? file.filename().string() : file.string();
    try {
        p.manifest = loadManifest(readFile(file));
    } catch (const ManifestError& e) {
        std::cerr << shown;
        if (e.line > 0) std::cerr << ":" << e.line << ":" << e.col;
        std::cerr << ": error: " << e.message << "\n";
        return kExitUsage;
    }
    return 0;
}

std::string describeSource(const SourceInfo& s) {
    switch (s.type) {
        case SourceInfo::Path: return "path " + s.path;
        case SourceInfo::Git: return "git " + s.url + " @ " + s.commit;
        case SourceInfo::Url: return "url " + s.url;
    }
    return "";
}

bool readLock(const Project& p, Lock& lock, bool& exists, std::string& text) {
    std::error_code ec;
    exists = fs::is_regular_file(p.lockPath(), ec);
    if (!exists) return true;
    text = readFile(p.lockPath());
    try {
        lock = lockFromJson(text);
    } catch (const LockError& e) {
        std::cerr << "cpm: error: packages.lock.json is invalid: " << e.message << " (delete it and run 'cpm lock' to recreate it)\n";
        return false;
    }
    return true;
}

// mode: Install uses an up-to-date lock as is; Update ignores the lock; LockOnly resolves and writes the lock only.
enum class Mode { Install, Update, LockOnly };

int runResolve(Project& p, Mode mode, bool locked, ProviderSet& providers) {
    Lock lock;
    bool haveLock = false;
    std::string oldText;
    if (!readLock(p, lock, haveLock, oldText)) return kExitFailure;

    std::map<std::string, std::unique_ptr<Fetched>> fetched;
    const bool noDeps = p.manifest.dependencies.empty();
    const bool matches = haveLock && lock.requested == requestedOf(p.manifest);
    bool wroteLock = false;

    try {
        if (mode == Mode::Install && matches) {
            fetchLocked(lock, p.dir, providers, fetched);
        } else {
            if (mode == Mode::Install && locked && !(noDeps && !haveLock)) {
                std::cerr << "cpm: error: packages.json and packages.lock.json are out of sync; run 'cpm lock' (or 'cpm install' without --locked)\n";
                return kExitFailure;
            }
            if (!(noDeps && !haveLock && mode != Mode::LockOnly)) {
                lock = resolve(p.manifest, p.dir, providers, fetched);
                std::string text = lockToJson(lock);
                if (!haveLock || text != oldText) {
                    if (!writeFile(p.lockPath(), text)) {
                        std::cerr << "cpm: error: cannot write packages.lock.json\n";
                        return kExitFailure;
                    }
                    wroteLock = true;
                }
            }
        }
    } catch (const ResolveError& e) {
        std::cerr << "cpm: error: " << e.message << "\n";
        return kExitFailure;
    } catch (const ProviderError& e) {
        std::cerr << "cpm: error: " << e.message << "\n";
        return kExitFailure;
    }

    if (mode != Mode::LockOnly) {
        std::error_code ec;
        fs::create_directories(p.packagesDir(), ec);
        try {
            for (const LockedPackage& lp : lock.packages) copyTree(fetched.at(lp.name)->dir, p.packagesDir() / lp.name);
        } catch (const ResolveError& e) {
            std::cerr << "cpm: error: " << e.message << "\n";
            return kExitFailure;
        }
        // Everything under .coyote/packages is managed by cpm: remove what the lock no longer lists.
        std::vector<std::string> keep;
        for (const LockedPackage& lp : lock.packages) keep.push_back(lp.name);
        for (const auto& entry : fs::directory_iterator(p.packagesDir(), ec)) {
            std::string n = entry.path().filename().string();
            if (std::find(keep.begin(), keep.end(), n) == keep.end()) fs::remove_all(entry.path(), ec);
        }
    }

    for (const LockedPackage& lp : lock.packages)
        std::cout << (mode == Mode::LockOnly ? "locked " : "installed ") << lp.name << " " << (lp.version.empty() ? "(no version)" : lp.version)
                  << " [" << describeSource(lp.source) << "]\n";
    std::cout << lock.packages.size() << " package(s); packages.lock.json " << (wroteLock ? "written" : "unchanged") << "\n";
    return 0;
}

int cmdList(const Project& p) {
    Lock lock;
    bool exists = false;
    std::string text;
    if (!readLock(p, lock, exists, text)) return kExitFailure;
    if (!exists) {
        std::cout << "no packages.lock.json (run 'cpm lock')\n";
        return 0;
    }
    for (const LockedPackage& lp : lock.packages)
        std::cout << lp.name << " " << (lp.version.empty() ? "-" : lp.version) << " [" << describeSource(lp.source) << "]\n";
    return 0;
}

int cmdVerify(const Project& p) {
    Lock lock;
    bool exists = false;
    std::string text;
    if (!readLock(p, lock, exists, text)) return kExitFailure;
    if (!exists) {
        std::cerr << "cpm: error: no packages.lock.json\n";
        return kExitFailure;
    }
    int bad = 0;
    for (const LockedPackage& lp : lock.packages) {
        fs::path dir = p.packagesDir() / lp.name;
        std::error_code ec;
        if (!fs::is_directory(dir, ec)) {
            std::cout << "missing   " << lp.name << "\n";
            ++bad;
            continue;
        }
        try {
            if (hashTree(dir) != lp.integrity) {
                std::cout << "modified  " << lp.name << "\n";
                ++bad;
                continue;
            }
        } catch (const ResolveError& e) {
            std::cout << "invalid   " << lp.name << ": " << e.message << "\n";
            ++bad;
            continue;
        }
        std::cout << "ok        " << lp.name << "\n";
    }
    return bad ? kExitFailure : 0;
}

std::string sanitizeName(const std::string& s) {
    std::string r;
    for (char c : s) r += (std::isalnum(static_cast<unsigned char>(c)) || c == '_' || c == '-') ? c : '-';
    if (r.empty() || r.size() > 64) r = "app";
    return r;
}

struct BuiltinTemplate { const char* id; const char* title; const char* flags; };
const BuiltinTemplate kBuiltin[] = {
    {"console", "Console App", ""},
    {"library", "Library", "--library"},
    {"vui", "Windows App (VUI)", "--vision"},
};
bool findTemplate(const std::string& ref, Template& t);

int cmdInit(const std::string& dir, std::vector<std::string> args) {
    bool structured = false, library = false, cyproj = false, vision = false;
    std::string name, tplRef;
    for (size_t ai = 0; ai < args.size(); ++ai) {
        const std::string& a = args[ai];
        if (a == "--template") {
            if (ai + 1 >= args.size()) { std::cerr << "cpm: error: '--template' needs a template name or file\n"; return kExitUsage; }
            tplRef = args[++ai];
        }
        else if (a == "--cyproj") cyproj = true;
        else if (a == "--vision" || a == "--vui") { vision = true; cyproj = true; }  // a Vision UI app (Gen One): window files, appsettings.json
        else if (a == "--structured") structured = true;
        else if (a == "--library") library = true;
        else if (!a.empty() && a[0] == '-') { std::cerr << "cpm: error: unknown option '" << a << "'\n"; return kExitUsage; }
        else if (name.empty()) name = a;
        else { std::cerr << "cpm: error: only one project name is allowed\n"; return kExitUsage; }
    }
    if (!tplRef.empty()) {
        for (const auto& b : kBuiltin)
            if (tplRef == b.id) {  // a built-in template is the same as its flag
                std::string flag = b.flags;
                if (flag == "--library") library = true;
                else if (flag == "--vision") { vision = true; cyproj = true; }
                tplRef.clear();
                break;
            }
    }
    if (!tplRef.empty()) {
        if (library || structured || cyproj || vision) { std::cerr << "cpm: error: --template cannot be combined with --library, --structured, --cyproj or --vision\n"; return kExitUsage; }
        Template t;
        if (!findTemplate(tplRef, t)) return kExitFailure;
        fs::path troot = dir;
        std::error_code tec;
        if (name.empty()) name = sanitizeName(fs::absolute(troot, tec).lexically_normal().filename().string());
        try {
            std::vector<std::string> written = applyTemplate(t, dir, name);
            for (const std::string& w : written) std::cout << "created " << w << "\n";
        } catch (const TemplateError& e) { std::cerr << "cpm: error: " << e.message << "\n"; return kExitFailure; }
        return 0;
    }
    if (library && structured) { std::cerr << "cpm: error: --library and --structured cannot be combined\n"; return kExitUsage; }
    if (vision && (library || structured)) { std::cerr << "cpm: error: --vision cannot be combined with --library or --structured\n"; return kExitUsage; }
    if (cyproj && structured) { std::cerr << "cpm: error: --cyproj and --structured cannot be combined\n"; return kExitUsage; }
    fs::path root = dir;
    std::error_code ec;
    if (name.empty()) name = sanitizeName(fs::absolute(root, ec).lexically_normal().filename().string());

    std::string manifest;
    std::string manifestFile = "packages.json";
    std::string appEntry = "app.coy";
    if (cyproj) {  // a Visual-Studio-style project file: <Name>.cyproj with build and run settings
        manifestFile = name + ".cyproj";
        appEntry = "src/main.coy";
        if (library)
            manifest = "{\n  \"schemaVersion\": 1,\n  \"name\": \"" + name + "\",\n  \"version\": \"1.0.0\",\n  \"type\": \"library\",\n  \"description\": \"\"\n}\n";
        else
            manifest = "{\n  \"schemaVersion\": 1,\n  \"name\": \"" + name + "\",\n  \"version\": \"1.0.0\",\n  \"type\": \"app\",\n  \"entry\": \"src/main.coy\",\n  \"description\": \"\",\n"
                       "  \"output\": { \"directory\": \"bin\", \"name\": \"" + name + "\", \"kind\": \"native\", \"mode\": \"auto\", \"keepUnused\": false },\n"
                       "  \"run\": { \"args\": [] }" + (vision ? ",\n  \"projectType\": \"windows-app-vui\",\n  \"requires\": [\"VisionUI\"]" : "") + "\n}\n";
    } else if (structured) {
        manifest = "{\n  \"schemaVersion\": 1,\n  \"name\": \"" + name + "\",\n  \"version\": \"0.1.0\",\n  \"entry\": \"app.coy\",\n"
                   "  \"workflows\": {\n    \"build\": [[\"coyote\", \"build\", \"app.coy\", \"-o\", \"bin/" + name + ".ml\"]],\n"
                   "    \"start\": [\"@build\", [\"pvm\", \"bin/" + name + ".ml\"]]\n  },\n  \"dependencies\": {}\n}\n";
    } else if (library) {
        manifest = "{\n  \"schemaVersion\": 1,\n  \"name\": \"" + name + "\",\n  \"version\": \"0.1.0\",\n  \"type\": \"library\"\n}\n";
    } else {
        manifest = "{\n  \"schemaVersion\": 1,\n  \"name\": \"" + name + "\",\n  \"version\": \"0.1.0\"\n}\n";
    }
    try {
        loadManifest(manifest);
    } catch (const ManifestError& e) {
        std::cerr << "cpm: error: invalid project name '" << name << "': " << e.message << "\n";
        return kExitUsage;
    }
    if (cyproj) {  // .cyproj files are XML (0.15.0)
        try { manifest = convertProjectText(manifest); }
        catch (const JsonError& e) { std::cerr << "cpm: error: " << e.message << "\n"; return kExitFailure; }
    }

    // The class name of a library template: the project name with every non-alphanumeric character removed.
    std::string cls;
    for (char c : name) if (std::isalnum(static_cast<unsigned char>(c))) cls += c;
    if (cls.empty() || std::isdigit(static_cast<unsigned char>(cls[0]))) cls = "Lib" + cls;
    cls[0] = static_cast<char>(std::toupper(static_cast<unsigned char>(cls[0])));
    std::vector<std::pair<std::string, std::string>> files = {{manifestFile, manifest}};
    if (library)
        files.push_back({"src/" + cls + ".coy",
                         "# Library '" + name + "': build it with `coyote lib pack .`, then `use \"" + name + "\"` (or `use \"./path/" + name + ".lib\"`).\n"
                         "use \"Standard\"\n\n"
                         "public class " + cls + " {\n"
                         "    public shared method Greet(string who) {\n"
                         "        Shell.PrintLine(\"Hello, \" + who + \"!\")\n"
                         "    }\n"
                         "}\n"});
    else if (vision) {
        const std::string ns = cls + ".Windows";
        auto fill = [&](std::string t) {
            for (const auto& kv : std::vector<std::pair<std::string, std::string>>{{"@NS@", ns}, {"@NAME@", name}}) {
                size_t at;
                while ((at = t.find(kv.first)) != std::string::npos) t.replace(at, kv.first.size(), kv.second);
            }
            return t;
        };
        files.push_back({"appsettings.json", fill(R"({
  "Targeting": {
    "Platform": "Windows"
  },
  "Logging": {
    "Level": "Information"
  }
}
)")});
        files.push_back({"src/main.coy", fill(R"(use "Standard"
use "VisionUI"
use "@NS@"

var builder = ApplicationBuilder.Create()
builder.Configuration.Setup("appsettings.json")
var app = builder.Build()

app.Map("~/windows/MainWindow.xml", new MainWindow())

app.Run()
)")});
        files.push_back({"windows/MainWindow.xml", fill(R"(<Window ns="@NS@" name="MainWindow">
    <Meta>
        <Basic title="@NAME@" width="420" height="480" />
        <Import src="VisionUI.Designs.Material" type="Style" />
    </Meta>

    <Label text="@NAME@" background="accent" color="white" fontSize="14" bold="true" align="center" valign="middle" height="56" />
    <Label text="Hello, World!" fontSize="26" bold="true" align="center" margin="8" />
    <Label text="Press the button and watch the counter." color="muted" align="center" />

    <Label text="$Model.Counter" fontSize="64" bold="true" color="accent" align="center" valign="middle" height="112" />
    <Label text="$Model.Message" color="muted" align="center" />

    <StackPanel orientation="horizontal" align="center" spacing="12" margin="8">
        <Button id="minus" text="&#8722;" style="secondary" width="56" onClick="Decrement" />
        <Button id="plus" text="Count up" width="170" onClick="Increment" />
        <Button id="reset" text="Reset" style="secondary" width="88" onClick="Reset" />
    </StackPanel>
</Window>
)")});
        files.push_back({"windows/MainWindow.xml.coy", fill(R"(namespace @NS@
use "Standard"
use "VisionUI"

# The code behind windows/MainWindow.xml. The XML shows $Model.Counter and $Model.Message; the buttons call the handlers below.
public class MainWindow : Window {
    constructor() {
        here.Model.Set("Counter", 0)
        here.Model.Set("Message", "Press the button to start counting.")
        here.Handle("Increment", (EventArgs e) : EventResults => here.Change(1))
        here.Handle("Decrement", (EventArgs e) : EventResults => here.Change(-1))
        here.Handle("Reset", (EventArgs e) : EventResults => here.Change(0))
    }

    # by = 0 resets the counter.
    method Change(int by): EventResults {
        int n = here.Model.GetInt("Counter") + by
        if (by == 0 || n < 0) { n = 0 }
        string text = "You clicked " + n + " times."
        if (n == 0) { text = "Press the button to start counting." }
        else if (n == 1) { text = "That is your first click!" }
        else if (n >= 10) { text = "Wow, " + n + " clicks!" }
        here.Model.Set("Counter", n)
        here.Model.Set("Message", text)
        return EventResults.Handled
    }
}
)")});
        // the folder structure of a Vision UI project: src, windows, models, styles (the design packs it can import)
        for (const auto& b : builtinTemplates())
            if (b.id == "vui/blank")
                for (const auto& f : b.tpl.files)
                    if (f.path.rfind("styles/", 0) == 0 || f.path.rfind("models/", 0) == 0) files.push_back({f.path, f.data});
    } else
        files.push_back({appEntry, "use \"Standard\"\n\nShell.PrintLine(\"Hello from " + name + "\")\n"});
    if (structured) files.push_back({"appsettings.json", "{\n  \"appName\": \"" + name + "\"\n}\n"});
    for (const auto& f : files)
        if (fs::exists(root / f.first, ec)) {
            std::cerr << "cpm: error: '" << (root / f.first).string() << "' already exists; init never overwrites files\n";
            return kExitFailure;
        }
    fs::create_directories(root, ec);
    if (structured)
        for (const char* d : {"src", "modules", "bin"}) {
            fs::create_directories(root / d, ec);
            if (!fs::exists(root / d / ".gitkeep", ec)) writeFile(root / d / ".gitkeep", "");
        }
    for (const auto& f : files) {
        fs::create_directories((root / f.first).parent_path(), ec);
        if (!writeFile(root / f.first, f.second)) {
            std::cerr << "cpm: error: cannot write '" << (root / f.first).string() << "'\n";
            return kExitFailure;
        }
        std::cout << "created " << f.first << "\n";
    }
    return 0;
}

int cmdLayout(Project& p, const std::vector<std::string>& args) {
    bool structured = false, apply = false;
    for (const std::string& a : args) {
        if (a == "--structured") structured = true;
        else if (a == "--apply") apply = true;
        else { std::cerr << "cpm: error: unknown argument '" << a << "'\n"; return kExitUsage; }
    }
    if (!structured) {
        std::cerr << "cpm: error: 'layout' needs --structured (the only layout there is)\n";
        return kExitUsage;
    }
    std::vector<fs::path> moves;
    std::error_code ec;
    for (const auto& e : fs::directory_iterator(p.dir, ec))
        if (e.is_regular_file() && e.path().extension() == ".coy" && e.path().filename().generic_string() != p.manifest.entry)
            moves.push_back(e.path().filename());
    std::sort(moves.begin(), moves.end());
    for (const fs::path& m : moves)
        if (fs::exists(p.dir / "src" / m, ec)) {
            std::cerr << "cpm: error: src/" << m.generic_string() << " already exists; nothing was moved\n";
            return kExitFailure;
        }
    for (const fs::path& m : moves) std::cout << (apply ? "move " : "would move ") << m.generic_string() << " -> src/" << m.generic_string() << "\n";
    if (moves.empty()) std::cout << "no root .coy files other than the entry '" << p.manifest.entry << "' to move\n";
    if (!apply) {
        std::cout << "dry run: nothing was changed (pass --apply to move the files)\n";
        return 0;
    }
    for (const char* d : {"src", "modules", "bin"}) fs::create_directories(p.dir / d, ec);
    for (const fs::path& m : moves) {
        fs::rename(p.dir / m, p.dir / "src" / m, ec);
        if (ec) {
            std::cerr << "cpm: error: cannot move " << m.generic_string() << ": " << ec.message() << "\n";
            return kExitFailure;
        }
    }
    std::cout << "moved " << moves.size() << " file(s); imports are not rewritten (there are no imports yet)\n";
    return 0;
}

// cpm stamp <exe> [options]: icon and version information into a Windows executable. Values come from the project's `application`
// section (--project <dir>, the default is the directory given with -C) and can be overridden with options. --dry-run only prints
// what would be written (and checks the icon); --dump-version <file> writes the version resource there (for tests).
int cmdStamp(const std::string& dir, const std::vector<std::string>& args) {
    std::string exe, projectDir = dir, dumpVersion;
    bool dry = false;
    coyote::pkg::AppInfo app;
    std::string projectVersion = "0.0.0", iconOverride;
    bool haveProject = false;
    std::vector<std::pair<std::string, std::string>> over;
    for (size_t i = 0; i < args.size(); ++i) {
        const std::string& a = args[i];
        auto val = [&](const char* what) -> std::string {
            if (i + 1 >= args.size()) { std::cerr << "cpm: error: '" << a << "' needs " << what << "\n"; throw kExitUsage; }
            return args[++i];
        };
        try {
            if (a == "--dry-run") dry = true;
            else if (a == "--project") { projectDir = val("a folder"); haveProject = true; }
            else if (a == "--dump-version") dumpVersion = val("a file");
            else if (a == "--icon" || a == "--title" || a == "--company" || a == "--product" || a == "--app-version" || a == "--file-version" || a == "--copyright" || a == "--trademark" || a == "--description" || a == "--comments" || a == "--assembly-name") over.emplace_back(a, val("a value"));
            else if (!a.empty() && a[0] != '-' && exe.empty()) exe = a;
            else { std::cerr << "cpm: error: unknown option '" << a << "'\n"; return kExitUsage; }
        } catch (int code) { return code; }
    }
    if (exe.empty()) { std::cerr << "cpm: error: stamp needs the program to change: cpm stamp app.exe\n"; return kExitUsage; }
    (void)haveProject;
    try {
        const std::string mf = findManifestFile(projectDir);
        if (!mf.empty()) {
            const Manifest m = loadManifest(readFile(mf));
            app = m.app;
            projectVersion = m.version;
            if (!app.icon.empty()) app.icon = (fs::path(projectDir) / app.icon).string();
        }
    } catch (const ManifestError& e) { std::cerr << "cpm: error: " << e.message << "\n"; return kExitFailure; }
    for (const auto& o : over) {
        if (o.first == "--icon") app.icon = o.second;
        else if (o.first == "--title") app.title = o.second;
        else if (o.first == "--company") app.company = o.second;
        else if (o.first == "--product") app.product = o.second;
        else if (o.first == "--app-version") app.version = o.second;
        else if (o.first == "--file-version") app.fileVersion = o.second;
        else if (o.first == "--copyright") app.copyright = o.second;
        else if (o.first == "--trademark") app.trademark = o.second;
        else if (o.first == "--description") app.description = o.second;
        else if (o.first == "--comments") app.comments = o.second;
        else if (o.first == "--assembly-name") app.assemblyName = o.second;
    }
    uint16_t parts[4];
    for (const std::string* v : {&app.version, &app.fileVersion})
        if (!v->empty() && !coyote::pkg::parseFileVersion(*v, parts)) { std::cerr << "cpm: error: '" << *v << "' is not a version like 1.2.3.4\n"; return kExitFailure; }
    const std::string name = fs::path(exe).filename().string();
    if (!app.icon.empty()) {
        try {
            const auto ic = coyote::pkg::loadIcon(app.icon);
            std::cout << "icon: " << app.icon << " (" << ic.images.size() << " image(s):";
            for (const std::string& s : ic.sizes) std::cout << " " << s;
            std::cout << ")\n";
        } catch (const std::exception& e) { std::cerr << "cpm: error: " << e.what() << "\n"; return kExitFailure; }
    }
    const auto ver = coyote::pkg::buildVersionResource(app, projectVersion, name);
    std::cout << "version information for " << name << ": " << ver.size() << " bytes; title='" << app.title << "' company='" << app.company << "' product='" << app.product
              << "' version=" << (app.version.empty() ? projectVersion : app.version) << "\n";
    if (!dumpVersion.empty()) {
        std::ofstream o(dumpVersion, std::ios::binary);
        o.write(reinterpret_cast<const char*>(ver.data()), static_cast<std::streamsize>(ver.size()));
    }
    if (dry) return 0;
    const std::string err = coyote::pkg::stampExecutable(exe, app, projectVersion, app.icon);
    if (err == "skipped") { std::cout << "note: icon and version information are only written into Windows programs; skipped\n"; return 0; }
    if (!err.empty()) { std::cerr << "cpm: error: " << err << "\n"; return kExitFailure; }
    std::cout << "stamped " << exe << "\n";
    return 0;
}

// cpm convert [--all]: rewrites old JSON .cyproj / .cysln files as XML (a .bak copy of every old file is kept).
int cmdConvert(const std::string& dir, const std::vector<std::string>& args) {
    bool all = false;
    for (const std::string& a : args) {
        if (a == "--all") all = true;
        else { std::cerr << "cpm: error: unknown option '" << a << "'\n"; return kExitUsage; }
    }
    std::error_code ec;
    std::vector<fs::path> files;
    auto consider = [&](const fs::path& p) {
        const std::string e = p.extension().string();
        if (e == ".cyproj" || e == ".cysln") files.push_back(p);
    };
    if (all) {
        for (fs::recursive_directory_iterator it(dir, fs::directory_options::skip_permission_denied, ec), end; it != end; it.increment(ec)) {
            if (ec) break;
            const std::string n = it->path().filename().string();
            if (it->is_directory(ec) && (n == ".coyote" || n == ".git" || n == "node_modules" || n == "bin")) { it.disable_recursion_pending(); continue; }
            if (it->is_regular_file(ec)) consider(it->path());
        }
    } else {
        for (const auto& e : fs::directory_iterator(dir, ec)) if (e.is_regular_file(ec)) consider(e.path());
    }
    std::sort(files.begin(), files.end());
    int done = 0, bad = 0;
    for (const fs::path& f : files) {
        const std::string text = readFile(f);
        if (looksLikeXml(text)) { std::cout << "already XML  " << f.string() << "\n"; continue; }
        try {
            const bool sln = f.extension() == ".cysln";
            if (sln) loadSolution(f.string()); else loadManifest(text);
            const std::string xml = sln ? convertSolutionText(text) : convertProjectText(text);
            if (!writeFile(f.string() + ".bak", text) || !writeFile(f, xml)) { std::cerr << "cpm: error: cannot write '" << f.string() << "'\n"; ++bad; continue; }
            std::cout << "converted    " << f.string() << "\n";
            ++done;
        } catch (const ManifestError& e) { std::cerr << "cpm: error: " << f.string() << ": " << e.message << "\n"; ++bad; }
        catch (const SolutionError& e) { std::cerr << "cpm: error: " << f.string() << ": " << e.message << "\n"; ++bad; }
        catch (const JsonError& e) { std::cerr << "cpm: error: " << f.string() << ": " << e.message << "\n"; ++bad; }
    }
    std::cout << done << " file(s) converted\n";
    return bad ? kExitFailure : 0;
}

// ---- solutions: cpm sln new|add|remove|startup -------------------------------------------------------------------

int cmdSln(const std::string& dir, const std::vector<std::string>& args) {
    if (args.empty()) { std::cerr << "cpm: error: 'sln' needs a subcommand: new, add, remove or startup\n"; return kExitUsage; }
    const std::string sub = args[0];
    std::error_code ec;
    if (sub == "new") {
        if (args.size() < 2) { std::cerr << "cpm: error: usage: cpm sln new <name> [project folders...]\n"; return kExitUsage; }
        const std::string name = args[1];
        if (name.empty() || name.size() > 64) { std::cerr << "cpm: error: invalid solution name\n"; return kExitUsage; }
        for (unsigned char c : name)
            if (!(std::isalnum(c) || c == '_' || c == '-' || c == '.')) { std::cerr << "cpm: error: invalid solution name '" << name << "' (letters, digits, '_', '-', '.')\n"; return kExitUsage; }
        fs::path file = fs::path(dir) / (name + ".cysln");
        if (fs::exists(file, ec)) { std::cerr << "cpm: error: '" << file.string() << "' already exists\n"; return kExitFailure; }
        std::vector<std::string> projects(args.begin() + 2, args.end());
        fs::create_directories(dir, ec);
        if (!writeFile(file, solutionText(name, projects, ""))) { std::cerr << "cpm: error: cannot write '" << file.string() << "'\n"; return kExitFailure; }
        if (!projects.empty()) {
            try { loadSolution(file.string()); }
            catch (const SolutionError& e) {
                fs::remove(file, ec);
                std::cerr << "cpm: error: " << e.message << "\n";
                return kExitFailure;
            }
        }
        std::cout << "created " << name << ".cysln\n";
        return 0;
    }
    if (sub != "add" && sub != "remove" && sub != "startup") { std::cerr << "cpm: error: unknown 'sln' subcommand '" << sub << "'\n"; return kExitUsage; }
    if (args.size() != 2) { std::cerr << "cpm: error: usage: cpm sln " << sub << " <" << (sub == "add" ? "project folder or file" : "project name") << ">\n"; return kExitUsage; }
    std::vector<std::string> files = findSolutionFiles(dir);
    if (files.size() != 1) {
        std::cerr << "cpm: error: " << (files.empty() ? "no .cysln solution file in '" : "more than one .cysln file in '") << dir << "'\n";
        return kExitFailure;
    }
    const fs::path file = fs::path(dir) / files[0];
    const std::string before = readFile(file);
    Solution s;
    try { s = loadSolution(file.string()); }
    catch (const SolutionError& e) { std::cerr << "cpm: error: " << files[0] << ": " << e.message << "\n"; return kExitFailure; }
    std::vector<std::string> paths;
    for (const auto& p : s.projects) paths.push_back(p.path);
    std::string startup = s.startup;
    const std::string arg = args[1];
    if (sub == "add") {
        std::string rel = arg;
        fs::path ap = fs::absolute(fs::path(arg).is_absolute() ? fs::path(arg) : fs::path(dir) / arg, ec).lexically_normal();
        rel = fs::relative(ap, fs::absolute(dir, ec).lexically_normal(), ec).generic_string();
        if (std::find(paths.begin(), paths.end(), rel) != paths.end()) { std::cerr << "cpm: error: '" << rel << "' is already in the solution\n"; return kExitFailure; }
        paths.push_back(rel);
    } else {
        int idx = -1;
        for (size_t i = 0; i < s.projects.size(); ++i)
            if (s.projects[i].manifest.name == arg || s.projects[i].path == arg) idx = static_cast<int>(i);
        if (idx < 0) { std::cerr << "cpm: error: no project '" << arg << "' in the solution\n"; return kExitFailure; }
        if (sub == "remove") {
            for (size_t i = 0; i < s.projects.size(); ++i)
                for (int r : s.projects[i].refs)
                    if (r == idx && static_cast<int>(i) != idx) {
                        std::cerr << "cpm: error: '" << s.projects[i].manifest.name << "' requires '" << arg << "'; remove that reference first\n";
                        return kExitFailure;
                    }
            paths.erase(paths.begin() + idx);
            if (startup == s.projects[idx].manifest.name) startup.clear();
        } else {
            if (s.projects[idx].manifest.type != "app") { std::cerr << "cpm: error: '" << arg << "' is a library; the startup project must be an app\n"; return kExitFailure; }
            startup = s.projects[idx].manifest.name;
        }
    }
    if (!writeFile(file, solutionText(s.name, paths, startup))) { std::cerr << "cpm: error: cannot write '" << file.string() << "'\n"; return kExitFailure; }
    try { loadSolution(file.string()); }
    catch (const SolutionError& e) {
        writeFile(file, before);
        std::cerr << "cpm: error: " << e.message << "\n";
        return kExitFailure;
    }
    std::cout << (sub == "add" ? "added " : sub == "remove" ? "removed " : "startup project is now ") << arg << "\n";
    return 0;
}

// ---- project templates: cpm template list|export|import|remove|show -----------------------------------------------


bool loadTemplateFile(const fs::path& f, Template& t) {
    try { t = parseTemplate(readFile(f)); return true; }
    catch (const TemplateError& e) { std::cerr << "cpm: error: " << f.string() << ": " << e.message << "\n"; return false; }
}

// A template named on the command line: a path to a .cytpl file, or the name of one in the user's template folder.
bool findTemplate(const std::string& ref, Template& t) {
    for (const auto& b : builtinTemplates())
        if (b.id == ref) { t = b.tpl; return true; }
    std::error_code ec;
    fs::path f = ref;
    if (!fs::is_regular_file(f, ec)) f = fs::path(userTemplatesDir()) / (ref + ".cytpl");
    if (!fs::is_regular_file(f, ec)) { std::cerr << "cpm: error: no template '" << ref << "' (see: cpm template list)\n"; return false; }
    return loadTemplateFile(f, t);
}

// The name of the project in `dir`: the stem of its only .cyproj, else the "name" of packages.json.
std::string projectNameOf(const std::string& dir) {
    std::error_code ec;
    std::vector<std::string> proj;
    for (const auto& e : fs::directory_iterator(dir, ec))
        if (e.is_regular_file(ec) && e.path().extension() == ".cyproj") proj.push_back(e.path().stem().string());
    if (proj.size() == 1) return proj[0];
    if (proj.empty() && fs::exists(fs::path(dir) / "packages.json", ec)) {
        try { return loadManifest(readFile(fs::path(dir) / "packages.json")).name; } catch (const ManifestError&) {}
    }
    return "";
}

int cmdTemplate(const std::string& dir, const std::vector<std::string>& args) {
    if (args.empty()) { std::cerr << "cpm: error: 'template' needs a subcommand: list, export, import, remove or show\n"; return kExitUsage; }
    const std::string sub = args[0];
    std::error_code ec;
    if (sub == "list") {
        for (const auto& b : builtinTemplates())
            std::cout << b.id << "\t" << b.tpl.name << "\tbuilt-in\t" << b.tpl.description << "\t" << b.projectType << "\n";
        for (const std::string& n : userTemplateNames()) {
            Template t;
            std::string desc;
            try { t = parseTemplate(readFile(fs::path(userTemplatesDir()) / (n + ".cytpl"))); desc = t.description; }
            catch (const TemplateError&) { desc = "(invalid template file)"; }
            std::cout << n << "\t" << n << "\tuser\t" << desc << "\n";
        }
        return 0;
    }
    if (sub == "export") {
        std::string out, name, desc;
        bool placeholders = true, toLibrary = false;
        for (size_t i = 1; i < args.size(); ++i) {
            const std::string& a = args[i];
            auto value = [&](std::string& dst) { if (i + 1 >= args.size()) { std::cerr << "cpm: error: '" << a << "' needs a value\n"; return false; } dst = args[++i]; return true; };
            if (a == "-o" || a == "--output") { if (!value(out)) return kExitUsage; }
            else if (a == "--name") { if (!value(name)) return kExitUsage; }
            else if (a == "--description") { if (!value(desc)) return kExitUsage; }
            else if (a == "--no-placeholders") placeholders = false;
            else if (a == "--save") toLibrary = true;
            else { std::cerr << "cpm: error: unknown option '" << a << "'\n"; return kExitUsage; }
        }
        std::string project = projectNameOf(dir);
        if (project.empty()) { std::cerr << "cpm: error: '" << dir << "' has no single project file (<name>.cyproj or packages.json)\n"; return kExitFailure; }
        if (name.empty()) name = project;
        if (out.empty() && !toLibrary) toLibrary = true;  // no -o: save into the user's template folder
        try {
            Template t = templateFromProject(dir, project, name, desc, placeholders);
            std::string text = templateText(t);
            if (!out.empty()) {
                if (!writeFile(out, text)) { std::cerr << "cpm: error: cannot write '" << out << "'\n"; return kExitFailure; }
                std::cout << "exported " << t.files.size() << " file(s) to " << out << "\n";
            }
            if (toLibrary && out.empty()) {
                fs::create_directories(userTemplatesDir(), ec);
                fs::path f = fs::path(userTemplatesDir()) / (name + ".cytpl");
                if (!writeFile(f, text)) { std::cerr << "cpm: error: cannot write '" << f.string() << "'\n"; return kExitFailure; }
                std::cout << "saved template '" << name << "' (" << t.files.size() << " file(s)) to " << f.string() << "\n";
            }
        } catch (const TemplateError& e) { std::cerr << "cpm: error: " << e.message << "\n"; return kExitFailure; }
        return 0;
    }
    if (sub == "import") {
        bool force = false;
        std::string file;
        for (size_t i = 1; i < args.size(); ++i) {
            if (args[i] == "--force") force = true;
            else if (file.empty()) file = args[i];
            else { std::cerr << "cpm: error: usage: cpm template import <file.cytpl> [--force]\n"; return kExitUsage; }
        }
        if (file.empty()) { std::cerr << "cpm: error: usage: cpm template import <file.cytpl> [--force]\n"; return kExitUsage; }
        if (!fs::is_regular_file(file, ec)) { std::cerr << "cpm: error: '" << file << "' is not a file\n"; return kExitFailure; }
        Template t;
        if (!loadTemplateFile(file, t)) return kExitFailure;
        for (const auto& b : kBuiltin)
            if (t.name == b.id) { std::cerr << "cpm: error: '" << t.name << "' is the name of a built-in template\n"; return kExitFailure; }
        if (t.name.find('/') != std::string::npos) { std::cerr << "cpm: error: invalid template name\n"; return kExitFailure; }
        fs::path dest = fs::path(userTemplatesDir()) / (t.name + ".cytpl");
        if (fs::exists(dest, ec) && !force) { std::cerr << "cpm: error: a template named '" << t.name << "' already exists (use --force to replace it)\n"; return kExitFailure; }
        fs::create_directories(userTemplatesDir(), ec);
        if (!writeFile(dest, templateText(t))) { std::cerr << "cpm: error: cannot write '" << dest.string() << "'\n"; return kExitFailure; }
        std::cout << "imported template '" << t.name << "' (" << t.files.size() << " file(s))\n";
        return 0;
    }
    if (sub == "remove" || sub == "show") {
        if (args.size() != 2) { std::cerr << "cpm: error: usage: cpm template " << sub << " <name>\n"; return kExitUsage; }
        if (sub == "show") {
            for (const auto& b : builtinTemplates())
                if (b.id == args[1]) {
                    std::cout << b.tpl.name << "\n" << b.tpl.description << "\n";
                    for (const auto& tf : b.tpl.files) std::cout << "  " << tf.path << "\n";
                    return 0;
                }
        }
        fs::path f = fs::path(userTemplatesDir()) / (args[1] + ".cytpl");
        if (!validTemplateName(args[1]) || !fs::is_regular_file(f, ec)) { std::cerr << "cpm: error: no user template '" << args[1] << "'\n"; return kExitFailure; }
        if (sub == "remove") {
            fs::remove(f, ec);
            if (ec) { std::cerr << "cpm: error: cannot remove '" << f.string() << "'\n"; return kExitFailure; }
            std::cout << "removed template '" << args[1] << "'\n";
            return 0;
        }
        Template t;
        if (!loadTemplateFile(f, t)) return kExitFailure;
        std::cout << t.name << "\n" << t.description << "\n";
        for (const auto& tf : t.files) std::cout << "  " << tf.path << (tf.binary ? "  (binary)" : "") << "\n";
        return 0;
    }
    std::cerr << "cpm: error: unknown 'template' subcommand '" << sub << "'\n";
    return kExitUsage;
}

} // namespace

int main(int argc, char** argv) {
    std::vector<std::string> args(argv + 1, argv + argc);
    std::string dir = ".";
    std::vector<std::string> rest;
    for (size_t i = 0; i < args.size(); ++i) {
        if (args[i] == "--help" || args[i] == "-h") { usage(std::cout); return 0; }
        if (args[i] == "--version") { std::cout << "cpm " COYOTE_VERSION "\n"; return 0; }
        if (args[i] == "-C") {
            if (i + 1 >= args.size()) { std::cerr << "cpm: error: '-C' needs a directory\n"; return kExitUsage; }
            dir = args[++i];
            continue;
        }
        rest.push_back(args[i]);
    }
    if (rest.empty()) { usage(std::cerr); return kExitUsage; }
    const std::string cmd = rest[0];
    std::vector<std::string> opts(rest.begin() + 1, rest.end());

    setChildEnvironment();

    if (cmd == "init") return cmdInit(dir, opts);
    if (cmd == "sln") return cmdSln(dir, opts);
    if (cmd == "convert") return cmdConvert(dir, opts);
    if (cmd == "stamp") return cmdStamp(dir, opts);
    if (cmd == "template") return cmdTemplate(dir, opts);

    bool locked = false;
    if (cmd == "install") {
        for (const std::string& o : opts) {
            if (o == "--locked") locked = true;
            else { std::cerr << "cpm: error: unknown option '" << o << "'\n"; return kExitUsage; }
        }
    } else if ((cmd == "update" || cmd == "lock" || cmd == "list" || cmd == "verify") && !opts.empty()) {
        std::cerr << "cpm: error: '" << cmd << "' takes no arguments\n";
        return kExitUsage;
    } else if (cmd != "update" && cmd != "lock" && cmd != "list" && cmd != "verify" && cmd != "layout") {
        std::cerr << "cpm: error: unknown command '" << cmd << "'\n";
        usage(std::cerr);
        return kExitUsage;
    }

    Project p;
    if (int rc = loadProject(dir, p)) return rc;

    if (cmd == "list") return cmdList(p);
    if (cmd == "verify") return cmdVerify(p);
    if (cmd == "layout") return cmdLayout(p, opts);

    ProviderSet providers = makeProviders(executableDir(argv[0]));
    return runResolve(p, cmd == "install" ? Mode::Install : cmd == "update" ? Mode::Update : Mode::LockOnly, locked, providers);
}
