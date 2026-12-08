#include "template.hpp"

#include <algorithm>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <set>
#include <sstream>

#include "json.hpp"

namespace fs = std::filesystem;

namespace coyote::pkg {

namespace {

constexpr size_t kMaxFile = 2u * 1024 * 1024;
constexpr size_t kMaxTotal = 32u * 1024 * 1024;
constexpr size_t kMaxFiles = 2000;

const char* kB64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

std::string b64encode(const std::string& in) {
    std::string out;
    size_t i = 0;
    for (; i + 2 < in.size(); i += 3) {
        unsigned v = (static_cast<unsigned char>(in[i]) << 16) | (static_cast<unsigned char>(in[i + 1]) << 8) | static_cast<unsigned char>(in[i + 2]);
        out += kB64[v >> 18]; out += kB64[(v >> 12) & 63]; out += kB64[(v >> 6) & 63]; out += kB64[v & 63];
    }
    if (i + 1 == in.size()) {
        unsigned v = static_cast<unsigned char>(in[i]) << 16;
        out += kB64[v >> 18]; out += kB64[(v >> 12) & 63]; out += "==";
    } else if (i + 2 == in.size()) {
        unsigned v = (static_cast<unsigned char>(in[i]) << 16) | (static_cast<unsigned char>(in[i + 1]) << 8);
        out += kB64[v >> 18]; out += kB64[(v >> 12) & 63]; out += kB64[(v >> 6) & 63]; out += '=';
    }
    return out;
}

bool b64decode(const std::string& in, std::string& out) {
    out.clear();
    unsigned v = 0;
    int bits = 0;
    size_t pad = 0;
    for (char c : in) {
        if (c == '\r' || c == '\n' || c == ' ') continue;
        if (c == '=') { ++pad; continue; }
        if (pad) return false;
        const char* p = std::char_traits<char>::find(kB64, 64, c);
        if (!p) return false;
        v = (v << 6) | static_cast<unsigned>(p - kB64);
        bits += 6;
        if (bits >= 8) { bits -= 8; out += static_cast<char>((v >> bits) & 0xFF); }
    }
    return pad <= 2;
}

bool validUtf8(const std::string& s) {
    size_t i = 0, n = s.size();
    while (i < n) {
        unsigned char c = static_cast<unsigned char>(s[i]);
        size_t len = c < 0x80 ? 1 : (c >> 5) == 6 ? 2 : (c >> 4) == 14 ? 3 : (c >> 3) == 30 ? 4 : 0;
        if (!len || i + len > n) return false;
        if (c == 0xC0 || c == 0xC1 || c > 0xF4) return false;
        for (size_t k = 1; k < len; ++k)
            if ((static_cast<unsigned char>(s[i + k]) & 0xC0) != 0x80) return false;
        i += len;
    }
    return true;
}

bool isText(const std::string& s) { return s.find('\0') == std::string::npos && validUtf8(s); }

std::string jsonString(const std::string& s) {
    std::string r = "\"";
    for (unsigned char c : s) {
        switch (c) {
            case '"': r += "\\\""; break;
            case '\\': r += "\\\\"; break;
            case '\n': r += "\\n"; break;
            case '\r': r += "\\r"; break;
            case '\t': r += "\\t"; break;
            default:
                if (c < 0x20) { char b[8]; std::snprintf(b, sizeof b, "\\u%04x", c); r += b; }
                else r += static_cast<char>(c);
        }
    }
    return r + "\"";
}

bool isWord(char c) { return std::isalnum(static_cast<unsigned char>(c)) || c == '_'; }

// Replaces `from` with `to`; with wholeWord only where it is not part of a longer identifier.
std::string replaceAll(const std::string& s, const std::string& from, const std::string& to, bool wholeWord) {
    if (from.empty()) return s;
    std::string r;
    size_t i = 0;
    while (i < s.size()) {
        size_t p = s.find(from, i);
        if (p == std::string::npos) { r.append(s, i, std::string::npos); break; }
        bool ok = true;
        if (wholeWord) {
            if (p > 0 && isWord(s[p - 1])) ok = false;
            size_t e = p + from.size();
            if (e < s.size() && isWord(s[e])) ok = false;
        }
        r.append(s, i, p - i);
        r += ok ? to : from;
        i = p + from.size();
    }
    return r;
}

std::string nsOf(const std::string& name) {
    std::string r;
    for (char c : name) if (std::isalnum(static_cast<unsigned char>(c))) r += c;
    if (r.empty() || std::isdigit(static_cast<unsigned char>(r[0]))) r = "App" + r;
    return r;
}

bool safeRelPath(const std::string& p) {
    if (p.empty() || p.size() > 240 || p[0] == '/' || p[0] == '\\' || p.find('\\') != std::string::npos || p.find(':') != std::string::npos) return false;
    if (p.find('\0') != std::string::npos) return false;
    std::stringstream ss(p);
    std::string part;
    while (std::getline(ss, part, '/')) {
        if (part.empty() || part == "." || part == "..") return false;
        for (unsigned char c : part) if (c < 0x20 || c == '<' || c == '>' || c == '"' || c == '|' || c == '?' || c == '*') return false;
        if (part.back() == ' ' || part.back() == '.') return false;
    }
    return true;
}

std::string readAll(const fs::path& p) {
    std::ifstream in(p, std::ios::binary);
    std::ostringstream ss;
    ss << in.rdbuf();
    return ss.str();
}

} // namespace

bool validTemplateName(const std::string& n) {
    if (n.empty() || n.size() > 64 || n[0] == '.' || n[0] == ' ' || n.back() == ' ' || n.back() == '.') return false;
    for (unsigned char c : n)
        if (!(std::isalnum(c) || c == ' ' || c == '.' || c == '_' || c == '-')) return false;
    return true;
}

Template parseTemplate(const std::string& text) {
    Json j;
    try { j = parseJson(text); }
    catch (const JsonError& e) { throw TemplateError{"not a valid template file: " + e.message + " (line " + std::to_string(e.line) + ")"}; }
    if (j.kind != Json::Object) throw TemplateError{"not a valid template file: the top level must be an object"};
    Template t;
    bool sawVersion = false;
    const Json* files = nullptr;
    for (const auto& m : j.members) {
        if (m.first == "schemaVersion") {
            if (m.second.kind != Json::Number || !m.second.isInteger || m.second.number != 1) throw TemplateError{"unsupported template schemaVersion (this toolchain reads version 1)"};
            sawVersion = true;
        } else if (m.first == "name") {
            if (m.second.kind != Json::String) throw TemplateError{"'name' must be a string"};
            t.name = m.second.string;
        } else if (m.first == "description") {
            if (m.second.kind != Json::String) throw TemplateError{"'description' must be a string"};
            t.description = m.second.string;
        } else if (m.first == "files") {
            files = &m.second;
        } else {
            throw TemplateError{"unknown key '" + m.first + "' in the template file"};
        }
    }
    if (!sawVersion) throw TemplateError{"the template file has no schemaVersion"};
    if (!validTemplateName(t.name)) throw TemplateError{"the template name '" + t.name + "' is not valid (letters, digits, space, '.', '_', '-'; up to 64 characters)"};
    if (!files || files->kind != Json::Array || files->items.empty()) throw TemplateError{"'files' must be a non-empty array"};
    if (files->items.size() > kMaxFiles) throw TemplateError{"the template has too many files"};
    std::set<std::string> seen;
    size_t total = 0;
    for (const Json& f : files->items) {
        if (f.kind != Json::Object) throw TemplateError{"every entry of 'files' must be an object"};
        TemplateFile tf;
        bool hasText = false, hasB64 = false, hasPath = false;
        for (const auto& m : f.members) {
            if (m.first == "path" && m.second.kind == Json::String) { tf.path = m.second.string; hasPath = true; }
            else if (m.first == "text" && m.second.kind == Json::String) { tf.data = m.second.string; hasText = true; }
            else if (m.first == "base64" && m.second.kind == Json::String) {
                if (!b64decode(m.second.string, tf.data)) throw TemplateError{"invalid base64 data in a file entry"};
                tf.binary = true; hasB64 = true;
            } else throw TemplateError{"unknown or mistyped key '" + m.first + "' in a file entry"};
        }
        if (!hasPath) throw TemplateError{"a file entry has no path"};
        if (hasText == hasB64) throw TemplateError{"file '" + tf.path + "' needs exactly one of 'text' and 'base64'"};
        if (!safeRelPath(tf.path)) throw TemplateError{"unsafe file path '" + tf.path + "' (paths are relative, use '/', no '..')"};
        std::string lower = tf.path;
        std::transform(lower.begin(), lower.end(), lower.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
        if (!seen.insert(lower).second) throw TemplateError{"file '" + tf.path + "' is listed twice"};
        total += tf.data.size();
        if (tf.data.size() > kMaxFile || total > kMaxTotal) throw TemplateError{"the template is too large"};
        t.files.push_back(std::move(tf));
    }
    if (templateProjectFile(t).empty()) throw TemplateError{"the template has no project file (expected '$projectname$.cyproj' or 'packages.json')"};
    return t;
}

std::string templateText(const Template& t) {
    std::string r = "{\n  \"schemaVersion\": 1,\n  \"name\": " + jsonString(t.name) + ",\n  \"description\": " + jsonString(t.description) + ",\n  \"files\": [\n";
    for (size_t i = 0; i < t.files.size(); ++i) {
        const TemplateFile& f = t.files[i];
        r += "    { \"path\": " + jsonString(f.path) + ", " + (f.binary ? "\"base64\": " + jsonString(b64encode(f.data)) : "\"text\": " + jsonString(f.data)) + " }";
        r += i + 1 < t.files.size() ? ",\n" : "\n";
    }
    return r + "  ]\n}\n";
}

std::string templateProjectFile(const Template& t) {
    for (const TemplateFile& f : t.files)
        if (f.path == "packages.json" || (f.path.find('/') == std::string::npos && f.path.size() > 7 && f.path.compare(f.path.size() - 7, 7, ".cyproj") == 0)) return f.path;
    return "";
}

Template templateFromProject(const std::string& dirText, const std::string& projectName, const std::string& name,
                             const std::string& description, bool placeholders) {
    fs::path dir = dirText;
    std::error_code ec;
    if (!fs::is_directory(dir, ec)) throw TemplateError{"'" + dirText + "' is not a folder"};
    if (!validTemplateName(name)) throw TemplateError{"the template name '" + name + "' is not valid (letters, digits, space, '.', '_', '-'; up to 64 characters)"};
    static const std::set<std::string> skipDirs = {"bin", "obj", ".coyote", ".git", ".vs", ".idea", "node_modules"};
    std::vector<fs::path> found;
    for (fs::recursive_directory_iterator it(dir, fs::directory_options::skip_permission_denied, ec), end; it != end; it.increment(ec)) {
        if (ec) break;
        const fs::path rel = fs::relative(it->path(), dir);
        if (it->is_directory(ec)) {
            if (skipDirs.count(rel.filename().string())) it.disable_recursion_pending();
            continue;
        }
        if (!it->is_regular_file(ec)) continue;
        if (rel.extension() == ".cytpl") continue;
        found.push_back(rel);
        if (found.size() > kMaxFiles) throw TemplateError{"the project has too many files for a template (more than " + std::to_string(kMaxFiles) + ")"};
    }
    std::sort(found.begin(), found.end());
    const std::string ns = nsOf(projectName);
    Template t;
    t.name = name;
    t.description = description;
    size_t total = 0;
    const bool contentToo = placeholders && projectName.size() >= 3;
    for (const fs::path& rel : found) {
        TemplateFile f;
        f.path = rel.generic_string();
        std::string data = readAll(dir / rel);
        if (data.size() > kMaxFile) throw TemplateError{"'" + f.path + "' is larger than 2 MB; it cannot go into a template"};
        total += data.size();
        if (total > kMaxTotal) throw TemplateError{"the project is too large for a template"};
        f.binary = !isText(data);
        if (placeholders) {
            f.path = replaceAll(f.path, projectName, "$projectname$", false);
            if (ns != projectName) f.path = replaceAll(f.path, ns, "$namespace$", false);
        }
        if (!f.binary && contentToo) {
            data = replaceAll(data, projectName, "$projectname$", true);
            if (ns != projectName) data = replaceAll(data, ns, "$namespace$", true);
        }
        f.data = std::move(data);
        t.files.push_back(std::move(f));
    }
    if (templateProjectFile(t).empty()) throw TemplateError{"'" + dirText + "' has no project file (<name>.cyproj or packages.json) in its top folder"};
    return t;
}

std::vector<std::string> applyTemplate(const Template& t, const std::string& dirText, const std::string& projectName) {
    fs::path dir = dirText;
    std::error_code ec;
    const std::string ns = nsOf(projectName);
    std::vector<std::pair<std::string, const TemplateFile*>> out;
    for (const TemplateFile& f : t.files) {
        std::string p = replaceAll(replaceAll(f.path, "$projectname$", projectName, false), "$namespace$", ns, false);
        if (!safeRelPath(p)) throw TemplateError{"the project name '" + projectName + "' makes the path '" + p + "' invalid"};
        if (fs::exists(dir / p, ec)) throw TemplateError{"'" + (dir / p).string() + "' already exists; a template never overwrites files"};
        out.push_back({p, &f});
    }
    std::vector<std::string> written;
    for (const auto& o : out) {
        fs::create_directories((dir / o.first).parent_path(), ec);
        std::string data = o.second->data;
        if (!o.second->binary) data = replaceAll(replaceAll(data, "$projectname$", projectName, false), "$namespace$", ns, false);
        std::ofstream f(dir / o.first, std::ios::binary);
        if (!f) throw TemplateError{"cannot write '" + (dir / o.first).string() + "'"};
        f.write(data.data(), static_cast<std::streamsize>(data.size()));
        written.push_back(o.first);
    }
    return written;
}

std::string userTemplatesDir() {
    if (const char* e = std::getenv("COYOTE_TEMPLATES"); e && *e) return e;
    const char* h = std::getenv("USERPROFILE");
    if (!h || !*h) h = std::getenv("HOME");
    return (fs::path(h ? h : ".") / "coyote" / "templates").string();
}

std::vector<std::string> userTemplateNames() {
    std::vector<std::string> r;
    std::error_code ec;
    for (const auto& e : fs::directory_iterator(userTemplatesDir(), ec))
        if (e.is_regular_file(ec) && e.path().extension() == ".cytpl") r.push_back(e.path().stem().string());
    std::sort(r.begin(), r.end());
    return r;
}

} // namespace coyote::pkg
