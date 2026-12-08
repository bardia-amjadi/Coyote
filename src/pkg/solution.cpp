#include "solution.hpp"

#include <algorithm>
#include <cctype>
#include <filesystem>
#include <fstream>
#include <functional>
#include <set>
#include <sstream>

#include "json.hpp"
#include "projectxml.hpp"

namespace coyote::pkg {

namespace fs = std::filesystem;

namespace {

[[noreturn]] void bad(const Json& at, const std::string& msg) { throw SolutionError{at.line, at.col, msg}; }

bool readFile(const std::string& path, std::string& out) {
    std::ifstream in(path, std::ios::binary);
    std::ostringstream ss;
    if (!in || !(ss << in.rdbuf())) return false;
    out = ss.str();
    return true;
}

bool endsWith(const std::string& s, const std::string& suf) {
    return s.size() >= suf.size() && s.compare(s.size() - suf.size(), suf.size(), suf) == 0;
}

std::string lower(std::string s) {
    for (char& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return s;
}

// A path written in a solution file: relative, '/' separated, no '..', no drive letter.
void checkRelative(const Json& at, const std::string& p) {
    if (p.empty()) bad(at, "a project path is empty");
    if (p[0] == '/' || p[0] == '\\' || (p.size() > 1 && p[1] == ':')) bad(at, "project path '" + p + "' must be relative to the solution folder");
    if (p.find('\\') != std::string::npos) bad(at, "project path '" + p + "' must use '/' as the separator");
    std::stringstream ss(p);
    std::string part;
    while (std::getline(ss, part, '/'))
        if (part == "..") bad(at, "project path '" + p + "' must stay inside the solution folder (no '..')");
}

}  // namespace

std::vector<std::string> findSolutionFiles(const std::string& dir) {
    std::vector<std::string> out;
    std::error_code ec;
    for (const auto& e : fs::directory_iterator(dir.empty() ? "." : dir, ec))
        if (e.is_regular_file(ec) && e.path().extension() == ".cysln") out.push_back(e.path().filename().string());
    std::sort(out.begin(), out.end());
    return out;
}

std::string solutionLibsDir(const Solution& s) { return (fs::path(s.dir) / ".coyote" / "libs").string(); }
std::string solutionLibFile(const SolutionProject& p) { return lower(p.manifest.name) + ".lib"; }

Solution loadSolution(const std::string& file) {
    std::string text;
    if (!readFile(file, text)) throw SolutionError{0, 0, "cannot read '" + file + "'"};
    Json root;
    try {
        root = parseSolutionText(text);
    } catch (const JsonError& e) {
        throw SolutionError{e.line, e.col, std::string(looksLikeXml(text) ? "invalid XML: " : "invalid JSON: ") + e.message};
    }
    if (root.kind != Json::Object) bad(root, "a solution file must contain an object");
    static const std::set<std::string> known = {"schemaVersion", "name", "projects", "startup"};
    for (const auto& m : root.members)
        if (!known.count(m.first)) bad(m.second, "unknown key '" + m.first + "' (known keys: schemaVersion, name, projects, startup)");

    Solution s;
    std::error_code ec;
    s.file = fs::absolute(file, ec).lexically_normal().string();
    s.dir = fs::path(s.file).parent_path().string();

    const Json* sv = root.find("schemaVersion");
    if (!sv) throw SolutionError{root.line, root.col, "missing required key 'schemaVersion'"};
    if (sv->kind != Json::Number || !sv->isInteger || sv->number != 1) bad(*sv, "unsupported schemaVersion (this cpx supports 1)");
    const Json* name = root.find("name");
    if (!name) throw SolutionError{root.line, root.col, "missing required key 'name'"};
    if (name->kind != Json::String || name->string.empty() || name->string.size() > 64) bad(*name, "'name' must be a string of 1 to 64 characters");
    for (char c : name->string)
        if (!(std::isalnum(static_cast<unsigned char>(c)) || c == '_' || c == '-' || c == '.')) bad(*name, "'name' may only use letters, digits, '_', '-' and '.'");
    s.name = name->string;

    if (const Json* st = root.find("startup")) {
        if (st->kind != Json::String) bad(*st, "'startup' must be a project name");
        s.startup = st->string;
    }

    const Json* ps = root.find("projects");
    if (!ps || ps->kind != Json::Array) throw SolutionError{root.line, root.col, "'projects' must be an array of project paths"};
    if (ps->items.size() > 256) bad(*ps, "too many projects (at most 256)");
    std::set<std::string> names, dirs;
    for (const Json& item : ps->items) {
        if (item.kind != Json::String) bad(item, "'projects' entries must be strings");
        checkRelative(item, item.string);
        SolutionProject p;
        p.path = item.string;
        fs::path full = fs::path(s.dir) / item.string;
        const bool isFile = endsWith(lower(item.string), ".cyproj") || endsWith(item.string, "packages.json");
        fs::path dir = isFile ? full.parent_path() : full;
        p.dir = dir.lexically_normal().string();
        while (p.dir.size() > 1 && (p.dir.back() == '/' || p.dir.back() == '\\')) p.dir.pop_back();
        if (!fs::is_directory(p.dir, ec)) bad(item, "project folder '" + p.dir + "' does not exist");
        p.file = isFile ? full.lexically_normal().string() : findManifestFile(p.dir);
        if (p.file.empty() || !fs::is_regular_file(p.file, ec)) bad(item, "no project file (packages.json or *.cyproj) in '" + item.string + "'");
        std::string mtext;
        if (!readFile(p.file, mtext)) bad(item, "cannot read '" + p.file + "'");
        try {
            p.manifest = loadManifest(mtext);
        } catch (const ManifestError& e) {
            bad(item, p.file + ":" + std::to_string(e.line) + ":" + std::to_string(e.col) + ": " + e.message);
        }
        if (!names.insert(p.manifest.name).second) bad(item, "two projects are named '" + p.manifest.name + "'");
        if (!dirs.insert(p.dir).second) bad(item, "the project '" + item.string + "' is listed twice");
        s.projects.push_back(std::move(p));
    }

    // references: `requires` naming a library project of the solution
    const int n = static_cast<int>(s.projects.size());
    for (int i = 0; i < n; ++i)
        for (const std::string& r : s.projects[i].manifest.requires_)
            for (int j = 0; j < n; ++j)
                if (j != i && s.projects[j].manifest.name == r && s.projects[j].manifest.type == "library") s.projects[i].refs.push_back(j);

    // build order: depth-first, in the order of the file; a cycle is an error
    std::vector<int> state(n, 0);
    std::vector<int> stack;
    std::function<void(int)> visit = [&](int i) {
        if (state[i] == 2) return;
        if (state[i] == 1) {
            std::string cyc;
            auto it = std::find(stack.begin(), stack.end(), i);
            for (; it != stack.end(); ++it) cyc += s.projects[*it].manifest.name + " -> ";
            throw SolutionError{0, 0, "projects reference each other in a circle: " + cyc + s.projects[i].manifest.name};
        }
        state[i] = 1;
        stack.push_back(i);
        for (int r : s.projects[i].refs) visit(r);
        stack.pop_back();
        state[i] = 2;
        s.order.push_back(i);
    };
    for (int i = 0; i < n; ++i) visit(i);

    if (!s.startup.empty()) {
        for (int i = 0; i < n; ++i)
            if (s.projects[i].manifest.name == s.startup) s.startupIndex = i;
        if (s.startupIndex < 0) throw SolutionError{0, 0, "'startup' names '" + s.startup + "', which is not a project of the solution"};
        if (s.projects[s.startupIndex].manifest.type != "app") throw SolutionError{0, 0, "the startup project '" + s.startup + "' is a library; it must be an app"};
    } else {
        int apps = 0, last = -1;
        for (int i = 0; i < n; ++i)
            if (s.projects[i].manifest.type == "app") { ++apps; last = i; }
        if (apps == 1) s.startupIndex = last;
    }
    return s;
}

std::vector<int> buildPlan(const Solution& s, int index) {
    std::set<int> need;
    std::vector<int> todo{index};
    while (!todo.empty()) {
        int i = todo.back();
        todo.pop_back();
        if (!need.insert(i).second) continue;
        for (int r : s.projects[i].refs) todo.push_back(r);
    }
    std::vector<int> plan;
    for (int i : s.order)
        if (need.count(i)) plan.push_back(i);
    return plan;
}

std::string solutionText(const std::string& name, const std::vector<std::string>& projects, const std::string& startup) {
    auto str = [](const std::string& v) { Json j; j.kind = Json::String; j.string = v; return j; };
    Json root, one, list;
    root.kind = Json::Object;
    list.kind = Json::Array;
    one.kind = Json::Number; one.number = 1; one.isInteger = true;
    root.members.push_back({"schemaVersion", one});
    root.members.push_back({"name", str(name)});
    if (!startup.empty()) root.members.push_back({"startup", str(startup)});
    for (const std::string& p : projects) list.items.push_back(str(p));
    root.members.push_back({"projects", list});
    return solutionToXml(root);
}

}  // namespace coyote::pkg
