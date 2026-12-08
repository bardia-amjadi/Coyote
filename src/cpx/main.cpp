// cpx: the Coyote project executer. Runs the workflows declared in packages.json.
// See docs/cpx.md for the exact semantics.
#include <filesystem>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <system_error>
#include <vector>

#include "manifest.hpp"
#include "process.hpp"
#include "solution.hpp"

#ifndef COYOTE_VERSION
#define COYOTE_VERSION "0.0.0"
#endif

namespace {

using namespace coyote::pkg;

// cpx's own errors use 64 so they are not confused with the exit code of a step (which cpx passes
// through unchanged).
constexpr int kExitUsage = 64;
constexpr int kExitCannotRun = 127;

constexpr std::uintmax_t kMaxManifestBytes = 1024 * 1024;

void usage(std::ostream& os) {
    os << "cpx " COYOTE_VERSION " - Coyote project executer\n"
       << "usage:\n"
       << "  cpx [options] <workflow>   run a workflow from packages.json (for example: start, build)\n"
       << "  cpx [options] run <workflow>\n"
       << "  cpx [options] list         list the workflows\n"
       << "  cpx [options] check        validate packages.json\n"
       << "options:\n"
       << "  -C <dir>   use the project (or solution) in <dir> instead of the current directory\n"
       << "  -S <file>  use the solution file <file> (*.cysln); also chosen when the folder has no project file but one *.cysln\n"
       << "in a solution: build packs the libraries then builds every project; start builds what the startup project needs and runs it;\n"
       << "  list shows the projects in build order; check validates the solution; any other workflow runs in every project that has it\n"
       << "  -q         do not print the steps being run\n"
       << "exit codes: 0 ok; a failing step's own exit code; 64 usage or packages.json error;\n"
       << "            127 a step's program could not be started\n";
}

std::string quoteForDisplay(const std::string& a) {
    if (!a.empty() && a.find_first_of(" \t\"") == std::string::npos) return a;
    std::string r = "\"";
    for (char c : a) {
        if (c == '"') r += '\\';
        r += c;
    }
    return r + "\"";
}

struct Runner {
    const Manifest& manifest;
    std::string siblingDir;
    bool quiet;

    // Returns 0, or the exit code to stop with.
    int run(const std::string& name) {
        const Workflow& wf = manifest.workflows.at(name);
        for (size_t i = 0; i < wf.steps.size(); ++i) {
            const Step& st = wf.steps[i];
            int rc = 0;
            switch (st.kind) {
                case Step::Ref:
                    rc = run(st.ref);
                    break;
                case Step::Mkdir: {
                    std::error_code ec;
                    std::filesystem::create_directories(st.argv[0], ec);
                    if (ec) {
                        std::cerr << "cpx: error: cannot create directory '" << st.argv[0] << "': " << ec.message() << "\n";
                        return kExitCannotRun;
                    }
                    break;
                }
                case Step::Run: {
                    if (!quiet) {
                        std::cerr << "cpx: " << name << "> ";
                        for (size_t k = 0; k < st.argv.size(); ++k) std::cerr << (k ? " " : "") << quoteForDisplay(st.argv[k]);
                        std::cerr << "\n";
                    }
                    ProcessResult pr = runProcess(st.argv, siblingDir);
                    if (!pr.started) {
                        std::cerr << "cpx: error: workflow '" << name << "' step " << (i + 1) << ": " << pr.error << "\n";
                        return kExitCannotRun;
                    }
                    rc = pr.exitCode;
                    if (rc != 0)
                        std::cerr << "cpx: workflow '" << name << "' step " << (i + 1) << " failed with exit code " << rc << "\n";
                    break;
                }
            }
            if (rc != 0) return rc;
        }
        return 0;
    }
};

bool readManifestText(const std::string& dir, std::string& out, std::string& path) {
    path = coyote::pkg::findManifestFile(dir);
    std::error_code ec;
    if (path.empty()) {
        std::cerr << "cpx: error: no packages.json in " << (dir == "." ? "the current directory" : "'" + dir + "'")
                  << " (use -C <dir> to choose another project)\n";
        return false;
    }
    if (std::filesystem::file_size(path, ec) > kMaxManifestBytes) {
        std::cerr << "cpx: error: '" << path << "' is larger than the 1 MiB limit\n";
        return false;
    }
    std::ifstream in(path, std::ios::binary);
    std::ostringstream ss;
    if (!in || !(ss << in.rdbuf())) {
        std::cerr << "cpx: error: cannot read '" << path << "'\n";
        return false;
    }
    out = ss.str();
    return true;
}


// ---- solutions -----------------------------------------------------------------------------------

int cannotRun(const std::string& what, const std::string& why) {
    std::cerr << "cpx: error: " << what << ": " << why << "\n";
    return kExitCannotRun;
}

// Runs `workflow` of one project in its own folder. Returns 0 or the exit code to stop with.
int runInProject(const SolutionProject& p, const std::string& workflow, const std::string& siblingDir, bool quiet) {
    std::error_code ec;
    std::filesystem::current_path(p.dir, ec);
    if (ec) return cannotRun(p.manifest.name, "cannot enter '" + p.dir + "': " + ec.message());
    if (!quiet) std::cerr << "cpx: [" << p.manifest.name << "] " << workflow << "\n";
    Runner r{p.manifest, siblingDir, quiet};
    return r.run(workflow);
}

// A library project of a solution: pack it into <solution>/.coyote/libs.
int packLibrary(const Solution& s, const SolutionProject& p, const std::string& siblingDir, bool quiet) {
    std::error_code ec;
    std::filesystem::create_directories(solutionLibsDir(s), ec);
    if (ec) return cannotRun("cannot create '" + solutionLibsDir(s) + "'", ec.message());
    std::filesystem::current_path(p.dir, ec);
    if (!quiet) std::cerr << "cpx: [" << p.manifest.name << "] pack -> " << (std::filesystem::path(solutionLibsDir(s)) / solutionLibFile(p)).string() << "\n";
    std::vector<std::string> argv{"coyote", "lib", "pack", p.dir, "-o", (std::filesystem::path(solutionLibsDir(s)) / solutionLibFile(p)).string()};
    ProcessResult pr = runProcess(argv, siblingDir);
    if (!pr.started) return cannotRun("[" + p.manifest.name + "] pack", pr.error);
    if (pr.exitCode != 0) std::cerr << "cpx: [" << p.manifest.name << "] pack failed with exit code " << pr.exitCode << "\n";
    return pr.exitCode;
}

int buildProjects(const Solution& s, const std::vector<int>& plan, const std::string& siblingDir, bool quiet) {
    for (int i : plan) {
        const SolutionProject& p = s.projects[static_cast<size_t>(i)];
        int rc = p.manifest.type == "library" ? packLibrary(s, p, siblingDir, quiet) : runInProject(p, "build", siblingDir, quiet);
        if (rc != 0) return rc;
    }
    return 0;
}

int solutionMain(const std::string& file, const std::string& command, const std::string& workflow, const std::string& argv0, bool quiet) {
    Solution s;
    try {
        s = loadSolution(file);
    } catch (const SolutionError& e) {
        std::cerr << file;
        if (e.line > 0) std::cerr << ":" << e.line << ":" << e.col;
        std::cerr << ": error: " << e.message << "\n";
        return kExitUsage;
    }
    const std::string sibling = executableDir(argv0.c_str());
    if (command == "check") {
        std::cout << "solution ok: " << s.name << ", " << s.projects.size() << " project(s)"
                  << (s.startupIndex >= 0 ? ", startup " + s.projects[static_cast<size_t>(s.startupIndex)].manifest.name : std::string(", no startup project")) << "\n";
        return 0;
    }
    if (command == "list") {
        for (int i : s.order) {
            const SolutionProject& p = s.projects[static_cast<size_t>(i)];
            std::cout << p.manifest.name << "  " << p.manifest.type << "  " << p.path << (i == s.startupIndex ? "  (startup)" : "");
            if (!p.refs.empty()) {
                std::cout << "  uses";
                for (int r : p.refs) std::cout << " " << s.projects[static_cast<size_t>(r)].manifest.name;
            }
            std::cout << "\n";
        }
        return 0;
    }
    if (workflow == "build") return buildProjects(s, s.order, sibling, quiet);
    if (workflow == "start") {
        if (s.startupIndex < 0) {
            std::cerr << "cpx: error: " << s.file << ": no startup project. Set \"startup\" to the name of the app to run.\n";
            return kExitUsage;
        }
        std::vector<int> plan = buildPlan(s, s.startupIndex);
        plan.pop_back();  // the startup project itself is built by its own `start` workflow
        int rc = buildProjects(s, plan, sibling, quiet);
        if (rc != 0) return rc;
        return runInProject(s.projects[static_cast<size_t>(s.startupIndex)], "start", sibling, quiet);
    }
    // any other workflow: every project that declares it, in build order
    bool any = false;
    for (int i : s.order) {
        const SolutionProject& p = s.projects[static_cast<size_t>(i)];
        if (!p.manifest.workflows.count(workflow)) continue;
        any = true;
        int rc = runInProject(p, workflow, sibling, quiet);
        if (rc != 0) return rc;
    }
    if (!any) {
        std::cerr << "cpx: error: no project of the solution has a workflow named '" << workflow << "'\n";
        return kExitUsage;
    }
    return 0;
}

} // namespace

int main(int argc, char** argv) {
    std::vector<std::string> args(argv + 1, argv + argc);
    std::string dir = ".";
    std::string solutionFile;
    bool quiet = false;
    std::vector<std::string> rest;
    for (size_t i = 0; i < args.size(); ++i) {
        const std::string& a = args[i];
        if (a == "--help" || a == "-h") { usage(std::cout); return 0; }
        if (a == "--version") { std::cout << "cpx " COYOTE_VERSION "\n"; return 0; }
        if (a == "-q") { quiet = true; continue; }
        if (a == "-S") {
            if (i + 1 >= args.size()) { std::cerr << "cpx: error: '-S' needs a solution file\n"; return kExitUsage; }
            solutionFile = args[++i];
            continue;
        }
        if (a == "-C") {
            if (i + 1 >= args.size()) { std::cerr << "cpx: error: '-C' needs a directory\n"; return kExitUsage; }
            dir = args[++i];
            continue;
        }
        if (!a.empty() && a[0] == '-') { std::cerr << "cpx: error: unknown option '" << a << "'\n"; return kExitUsage; }
        rest.push_back(a);
    }
    if (rest.empty()) { usage(std::cerr); return kExitUsage; }

    std::string command = rest[0], workflow;
    if (command == "run") {
        if (rest.size() != 2) { std::cerr << "cpx: error: 'run' needs exactly one workflow name\n"; return kExitUsage; }
        workflow = rest[1];
    } else if (command == "list" || command == "check") {
        if (rest.size() != 1) { std::cerr << "cpx: error: '" << command << "' takes no arguments\n"; return kExitUsage; }
    } else {
        if (rest.size() != 1) { std::cerr << "cpx: error: unexpected argument '" << rest[1] << "'\n"; return kExitUsage; }
        workflow = command;
        command = "run";
    }

    // A folder with no project file but a solution file is a solution.
    if (solutionFile.empty() && coyote::pkg::findManifestFile(dir).empty()) {
        std::vector<std::string> slns = findSolutionFiles(dir);
        if (slns.size() > 1) { std::cerr << "cpx: error: '" << dir << "' has several solution files; choose one with -S <file>\n"; return kExitUsage; }
        if (slns.size() == 1) solutionFile = (std::filesystem::path(dir) / slns[0]).string();
    }
    if (!solutionFile.empty()) return solutionMain(solutionFile, command, workflow, argv[0], quiet);

    std::string text, path;
    if (!readManifestText(dir, text, path)) return kExitUsage;
    Manifest manifest;
    try {
        manifest = loadManifest(text);
    } catch (const ManifestError& e) {
        std::cerr << path;
        if (e.line > 0) std::cerr << ":" << e.line << ":" << e.col;
        std::cerr << ": error: " << e.message << "\n";
        return kExitUsage;
    }

    if (command == "check") {
        std::cout << "packages.json ok: " << manifest.name << (manifest.version.empty() ? "" : " " + manifest.version)
                  << ", entry " << manifest.entry << ", " << manifest.workflows.size() << " workflow(s)\n";
        return 0;
    }
    if (command == "list") {
        for (const auto& w : manifest.workflows)
            std::cout << w.first << (w.second.synthesized ? "  (default)" : "") << "\n";
        return 0;
    }

    if (!manifest.workflows.count(workflow)) {
        std::cerr << "cpx: error: no workflow named '" << workflow << "' (see 'cpx list')\n";
        return kExitUsage;
    }
    std::error_code ec;
    std::filesystem::current_path(dir, ec);
    if (ec) { std::cerr << "cpx: error: cannot enter '" << dir << "': " << ec.message() << "\n"; return kExitUsage; }

    Runner r{manifest, executableDir(argv[0]), quiet};
    return r.run(workflow);
}
