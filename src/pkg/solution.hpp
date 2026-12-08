#pragma once

#include <string>
#include <vector>

#include "manifest.hpp"

namespace coyote::pkg {

// One project of a solution.
struct SolutionProject {
    std::string path;       // as written in the solution file (relative, '/')
    std::string dir;        // absolute project folder
    std::string file;       // absolute project file (packages.json or *.cyproj)
    Manifest manifest;
    std::vector<int> refs;  // indexes of the library projects of the solution this one `requires`
};

// A solution (`<Name>.cysln`, schema version 1): a list of projects built together.
//   { "schemaVersion": 1, "name": "Suite", "projects": ["App", "libs/Core/Core.cyproj"], "startup": "App" }
// A project references another by naming it in `requires` (the other one must be a library project of the solution).
// Libraries are packed into `<solution folder>/.coyote/libs`, which `use "Name"` finds from every project below the solution folder.
struct Solution {
    std::string name;
    std::string file;       // absolute path of the .cysln
    std::string dir;        // its folder
    std::string startup;    // project name; empty when not set
    std::vector<SolutionProject> projects;
    std::vector<int> order; // build order: a project comes after the libraries it references
    int startupIndex = -1;  // resolved startup project (the `startup` key, else the only app project), -1 when there is none
};

struct SolutionError {
    int line, col;          // 0 when the problem is not tied to a position
    std::string message;
};

// The *.cysln files of `dir` (names only, sorted).
std::vector<std::string> findSolutionFiles(const std::string& dir);

// Reads and validates a solution file and every project it lists. Throws SolutionError.
Solution loadSolution(const std::string& file);

// Projects needed to build/run project `index`: its libraries (transitively) in build order, then the project itself.
std::vector<int> buildPlan(const Solution& s, int index);

// Where the libraries of the solution are packed.
std::string solutionLibsDir(const Solution& s);
// File name of the packed library of a project: lowercase name + ".lib".
std::string solutionLibFile(const SolutionProject& p);

// Text of a new solution file. `projects` are paths relative to the solution folder.
std::string solutionText(const std::string& name, const std::vector<std::string>& projects, const std::string& startup);

} // namespace coyote::pkg
