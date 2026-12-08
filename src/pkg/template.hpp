#pragma once

#include <string>
#include <vector>

namespace coyote::pkg {

// A project template: a whole project folder packed into one `.cytpl` file (strict JSON, schema version 1).
//   { "schemaVersion": 1, "name": "My App", "description": "...",
//     "files": [ { "path": "$projectname$.cyproj", "text": "..." }, { "path": "assets/logo.png", "base64": "..." } ] }
// Placeholders, replaced in file paths and in text files when a project is created from the template:
//   $projectname$  the new project's name        $namespace$  the name without characters other than letters and digits
struct TemplateFile {
    std::string path;     // relative, '/' separated, may contain placeholders
    bool binary = false;
    std::string data;     // the text, or the raw bytes of a binary file
};

struct Template {
    std::string name;
    std::string description;
    std::vector<TemplateFile> files;
};

struct TemplateError {
    std::string message;
};

// A template name is a file name: letters, digits, space, '.', '_' and '-', 1 to 64 characters, not starting with '.'.
bool validTemplateName(const std::string& name);

// Parses and validates the text of a .cytpl file. Throws TemplateError.
Template parseTemplate(const std::string& text);
// The .cytpl text of a template.
std::string templateText(const Template& t);

// Packs the project folder `dir` (project file `projectName`.cyproj or packages.json, named `projectName`) into a template.
// The project name is replaced by the placeholders; build output (bin, obj, .coyote, .git) is left out. Throws TemplateError.
Template templateFromProject(const std::string& dir, const std::string& projectName, const std::string& name,
                             const std::string& description, bool placeholders);

// Creates a project in `dir` from the template. Existing files are never overwritten (throws before writing anything).
// Returns the paths written, relative to `dir`.
std::vector<std::string> applyTemplate(const Template& t, const std::string& dir, const std::string& projectName);

// The templates that ship inside the toolchain (generated from templates/ by tools/make_builtin_templates.py).
// id is "<kind>/<name>", e.g. "vui/calculator"; projectType is console-app, library or windows-app-vui.
struct BuiltinTemplate {
    std::string id;
    std::string projectType;
    Template tpl;   // tpl.name is the title shown to people
};
const std::vector<BuiltinTemplate>& builtinTemplates();

// Folder of the user's templates: $COYOTE_TEMPLATES, else ~/coyote/templates.
std::string userTemplatesDir();
// Names of the *.cytpl files of the user's template folder (sorted, without the extension).
std::vector<std::string> userTemplateNames();

// Name of the project file inside a template ("" when there is none): the file that is `$projectname$.cyproj` or `packages.json`.
std::string templateProjectFile(const Template& t);

} // namespace coyote::pkg
