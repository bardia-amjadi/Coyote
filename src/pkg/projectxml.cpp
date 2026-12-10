#include "projectxml.hpp"

#include <cstdio>
#include <set>

namespace coyote::pkg {

namespace {

struct Node {
    std::string name;
    std::vector<std::pair<std::string, std::string>> attrs;
    std::vector<Node> kids;
    std::string text;
    int line = 1, col = 1;
    const std::string* attr(const std::string& n) const {
        for (const auto& a : attrs) if (a.first == n) return &a.second;
        return nullptr;
    }
};

[[noreturn]] void fail(int line, int col, const std::string& msg) { throw JsonError{line, col, msg}; }

struct Reader {
    const std::string& s;
    size_t i = 0;
    int line = 1, col = 1;
    explicit Reader(const std::string& t) : s(t) {}
    bool end() const { return i >= s.size(); }
    char cur() const { return s[i]; }
    void adv() { if (s[i] == '\n') { ++line; col = 1; } else ++col; ++i; }
    bool at(const char* p) const { return s.compare(i, std::char_traits<char>::length(p), p) == 0; }
    void skip(size_t n) { while (n-- && !end()) adv(); }
    void ws() { while (!end() && (cur() == ' ' || cur() == '\t' || cur() == '\r' || cur() == '\n')) adv(); }
};

void utf8(std::string& out, unsigned cp) {
    if (cp < 0x80) out += static_cast<char>(cp);
    else if (cp < 0x800) { out += static_cast<char>(0xC0 | (cp >> 6)); out += static_cast<char>(0x80 | (cp & 63)); }
    else if (cp < 0x10000) { out += static_cast<char>(0xE0 | (cp >> 12)); out += static_cast<char>(0x80 | ((cp >> 6) & 63)); out += static_cast<char>(0x80 | (cp & 63)); }
    else { out += static_cast<char>(0xF0 | (cp >> 18)); out += static_cast<char>(0x80 | ((cp >> 12) & 63)); out += static_cast<char>(0x80 | ((cp >> 6) & 63)); out += static_cast<char>(0x80 | (cp & 63)); }
}

std::string decode(const std::string& raw, int line, int col) {
    std::string out;
    for (size_t k = 0; k < raw.size(); ++k) {
        if (raw[k] != '&') { out += raw[k]; continue; }
        size_t semi = raw.find(';', k);
        if (semi == std::string::npos || semi - k > 10) fail(line, col, "an '&' must be written as &amp;");
        std::string e = raw.substr(k + 1, semi - k - 1);
        if (e == "amp") out += '&';
        else if (e == "lt") out += '<';
        else if (e == "gt") out += '>';
        else if (e == "quot") out += '"';
        else if (e == "apos") out += '\'';
        else if (!e.empty() && e[0] == '#') {
            unsigned cp = 0;
            try { cp = e.size() > 1 && (e[1] == 'x' || e[1] == 'X') ? static_cast<unsigned>(std::stoul(e.substr(2), nullptr, 16)) : static_cast<unsigned>(std::stoul(e.substr(1))); }
            catch (...) { fail(line, col, "invalid character reference '&" + e + ";'"); }
            if (cp == 0 || cp > 0x10FFFF) fail(line, col, "invalid character reference '&" + e + ";'");
            utf8(out, cp);
        } else fail(line, col, "unknown entity '&" + e + ";'");
        k = semi;
    }
    return out;
}

bool nameStart(char c) { return std::isalpha(static_cast<unsigned char>(c)) || c == '_'; }
bool nameChar(char c) { return nameStart(c) || std::isdigit(static_cast<unsigned char>(c)) || c == '-' || c == '.'; }

std::string readName(Reader& r) {
    if (r.end() || !nameStart(r.cur())) fail(r.line, r.col, "a name was expected");
    std::string n;
    while (!r.end() && nameChar(r.cur())) { n += r.cur(); r.adv(); }
    return n;
}

void skipMisc(Reader& r) {  // whitespace, comments, <?xml ?>
    for (;;) {
        r.ws();
        if (r.at("<!--")) {
            size_t e = r.s.find("-->", r.i);
            if (e == std::string::npos) fail(r.line, r.col, "unterminated comment");
            r.skip(e + 3 - r.i);
        } else if (r.at("<?")) {
            size_t e = r.s.find("?>", r.i);
            if (e == std::string::npos) fail(r.line, r.col, "unterminated <? ?> declaration");
            r.skip(e + 2 - r.i);
        } else return;
    }
}

Node readElement(Reader& r, int depth) {
    if (depth > 32) fail(r.line, r.col, "elements are nested too deeply");
    if (r.end() || r.cur() != '<') fail(r.line, r.col, "an element was expected");
    Node n;
    n.line = r.line; n.col = r.col;
    r.adv();
    n.name = readName(r);
    for (;;) {
        r.ws();
        if (r.end()) fail(r.line, r.col, "unterminated tag <" + n.name + ">");
        if (r.at("/>")) { r.skip(2); return n; }
        if (r.cur() == '>') { r.adv(); break; }
        int al = r.line, ac = r.col;
        std::string an = readName(r);
        r.ws();
        if (r.end() || r.cur() != '=') fail(r.line, r.col, "attribute '" + an + "' needs a value (=\"...\")");
        r.adv(); r.ws();
        if (r.end() || (r.cur() != '"' && r.cur() != '\'')) fail(r.line, r.col, "attribute values must be quoted");
        char q = r.cur(); r.adv();
        std::string raw;
        while (!r.end() && r.cur() != q) { if (r.cur() == '<') fail(r.line, r.col, "'<' is not allowed in an attribute value"); raw += r.cur(); r.adv(); }
        if (r.end()) fail(r.line, r.col, "unterminated attribute value");
        r.adv();
        for (const auto& a : n.attrs) if (a.first == an) fail(al, ac, "duplicate attribute '" + an + "'");
        n.attrs.push_back({an, decode(raw, al, ac)});
    }
    std::string text;
    for (;;) {
        if (r.end()) fail(r.line, r.col, "unterminated element <" + n.name + ">");
        if (r.at("<!--")) { size_t e = r.s.find("-->", r.i); if (e == std::string::npos) fail(r.line, r.col, "unterminated comment"); r.skip(e + 3 - r.i); continue; }
        if (r.at("<![CDATA[")) { size_t e = r.s.find("]]>", r.i); if (e == std::string::npos) fail(r.line, r.col, "unterminated CDATA"); text += r.s.substr(r.i + 9, e - r.i - 9); r.skip(e + 3 - r.i); continue; }
        if (r.at("</")) {
            r.skip(2);
            std::string cn = readName(r);
            r.ws();
            if (r.end() || r.cur() != '>') fail(r.line, r.col, "'>' expected");
            if (cn != n.name) fail(r.line, r.col, "</" + cn + "> does not match <" + n.name + ">");
            r.adv();
            break;
        }
        if (r.cur() == '<') { n.kids.push_back(readElement(r, depth + 1)); continue; }
        int tl = r.line, tc = r.col;
        std::string raw;
        while (!r.end() && r.cur() != '<') { raw += r.cur(); r.adv(); }
        text += decode(raw, tl, tc);
    }
    // text is only meaningful for leaf elements; trim it
    size_t a = text.find_first_not_of(" \t\r\n"), b = text.find_last_not_of(" \t\r\n");
    n.text = a == std::string::npos ? "" : text.substr(a, b - a + 1);
    if (!n.kids.empty() && !n.text.empty()) fail(n.line, n.col, "<" + n.name + "> has both text and child elements");
    return n;
}

Node parseXml(const std::string& text) {
    Reader r(text);
    if (text.compare(0, 3, "\xEF\xBB\xBF") == 0) r.skip(3);
    skipMisc(r);
    Node root = readElement(r, 0);
    skipMisc(r);
    if (!r.end()) fail(r.line, r.col, "unexpected content after the root element");
    return root;
}

Json mk(Json::Kind k, const Node& at) { Json j; j.kind = k; j.line = at.line; j.col = at.col; return j; }
Json str(const std::string& s, const Node& at) { Json j = mk(Json::String, at); j.string = s; return j; }
void put(Json& obj, const std::string& k, Json v) { obj.members.push_back({k, std::move(v)}); }

Json typedAttr(const std::string& key, const std::string& val, const Node& at, const std::set<std::string>& ints, const std::set<std::string>& bools) {
    if (ints.count(key)) {
        Json j = mk(Json::Number, at);
        try { size_t used = 0; long long v = std::stoll(val, &used); if (used != val.size()) throw 0; j.number = static_cast<double>(v); j.isInteger = true; }
        catch (...) { fail(at.line, at.col, "attribute '" + key + "' must be a whole number"); }
        return j;
    }
    if (bools.count(key)) {
        if (val != "true" && val != "false") fail(at.line, at.col, "attribute '" + key + "' must be true or false");
        Json j = mk(Json::Bool, at); j.boolean = val == "true"; return j;
    }
    return str(val, at);
}

Json attrsToObject(const Node& n, const std::set<std::string>& ints = {}, const std::set<std::string>& bools = {}) {
    Json o = mk(Json::Object, n);
    for (const auto& a : n.attrs) put(o, a.first, typedAttr(a.first, a.second, n, ints, bools));
    return o;
}

void noKids(const Node& n) { if (!n.kids.empty()) fail(n.kids[0].line, n.kids[0].col, "<" + n.name + "> cannot contain <" + n.kids[0].name + ">"); }
void expectKids(const Node& n, const char* childName) {
    if (!n.attrs.empty()) fail(n.line, n.col, "<" + n.name + "> has no attributes");
    for (const Node& k : n.kids) if (k.name != childName) fail(k.line, k.col, "<" + n.name + "> can only contain <" + childName + "> (found <" + k.name + ">)");
}

Json stepToJson(const Node& s) {
    if (const std::string* ref = s.attr("ref")) {
        if (s.attrs.size() != 1 || !s.kids.empty() || !s.text.empty()) fail(s.line, s.col, "<Step ref=\"...\" /> takes nothing else");
        return str("@" + *ref, s);
    }
    if (!s.attrs.empty()) fail(s.line, s.col, "unknown attribute '" + s.attrs[0].first + "' on <Step> (use ref=\"name\")");
    if (!s.kids.empty()) {
        Json a = mk(Json::Array, s);
        expectKids(s, "Arg");
        for (const Node& k : s.kids) a.items.push_back(str(k.text, k));
        return a;
    }
    return str(s.text, s);
}

Json projectNodeToJson(const Node& root) {
    if (root.name != "Project") fail(root.line, root.col, "the root element of a project file must be <Project>");
    Json o = attrsToObject(root, {"schemaVersion"});
    for (const Node& k : root.kids) {
        if (k.name == "Description") { noKids(k); put(o, "description", str(k.text, k)); }
        else if (k.name == "Output") { noKids(k); put(o, "output", attrsToObject(k, {}, {"keepUnused"})); }
        else if (k.name == "Application") { noKids(k); put(o, "application", attrsToObject(k)); }
        else if (k.name == "Run") {
            expectKids(k, "Arg");
            Json run = mk(Json::Object, k), args = mk(Json::Array, k);
            for (const Node& a : k.kids) args.items.push_back(str(a.text, a));
            put(run, "args", std::move(args));
            put(o, "run", std::move(run));
        } else if (k.name == "Requires") {
            expectKids(k, "Library");
            Json a = mk(Json::Array, k);
            for (const Node& l : k.kids) a.items.push_back(str(l.text, l));
            put(o, "requires", std::move(a));
        } else if (k.name == "Dependencies") {
            expectKids(k, "Dependency");
            Json d = mk(Json::Object, k);
            for (const Node& dep : k.kids) {
                const std::string* name = dep.attr("name");
                if (!name) fail(dep.line, dep.col, "<Dependency> needs a name=\"...\"");
                for (const auto& m : d.members) if (m.first == *name) fail(dep.line, dep.col, "dependency '" + *name + "' is listed twice");
                Json spec = mk(Json::Object, dep);
                for (const auto& a : dep.attrs) if (a.first != "name") put(spec, a.first, str(a.second, dep));
                if (spec.members.size() == 1 && spec.members[0].first == "version") put(d, *name, str(spec.members[0].second.string, dep));
                else put(d, *name, std::move(spec));
            }
            put(o, "dependencies", std::move(d));
        } else if (k.name == "Workflows") {
            expectKids(k, "Workflow");
            Json w = mk(Json::Object, k);
            for (const Node& wf : k.kids) {
                const std::string* name = wf.attr("name");
                if (!name || wf.attrs.size() != 1) fail(wf.line, wf.col, "<Workflow> needs exactly name=\"...\"");
                for (const auto& m : w.members) if (m.first == *name) fail(wf.line, wf.col, "workflow '" + *name + "' is listed twice");
                Json steps = mk(Json::Array, wf);
                for (const Node& s : wf.kids) {
                    if (s.name != "Step") fail(s.line, s.col, "<Workflow> can only contain <Step>");
                    steps.items.push_back(stepToJson(s));
                }
                put(w, *name, std::move(steps));
            }
            put(o, "workflows", std::move(w));
        } else if (k.name == "Editor") {
            noKids(k);
            put(o, "editor", attrsToObject(k));
        } else fail(k.line, k.col, "unknown element <" + k.name + "> (known: Description, Output, Application, Run, Requires, Dependencies, Workflows)");
    }
    return o;
}

Json solutionNodeToJson(const Node& root) {
    if (root.name != "Solution") fail(root.line, root.col, "the root element of a solution file must be <Solution>");
    Json o = attrsToObject(root, {"schemaVersion"});
    Json list = mk(Json::Array, root);
    for (const Node& k : root.kids) {
        if (k.name != "Project") fail(k.line, k.col, "unknown element <" + k.name + "> (a solution only contains <Project path=\"...\" />)");
        noKids(k);
        const std::string* p = k.attr("path");
        if (!p || k.attrs.size() != 1) fail(k.line, k.col, "<Project> needs exactly path=\"...\"");
        list.items.push_back(str(*p, k));
    }
    put(o, "projects", std::move(list));
    return o;
}

// ---- JSON -> XML ----
std::string esc(const std::string& s, bool attr) {
    std::string r;
    for (char c : s) {
        switch (c) {
            case '&': r += "&amp;"; break;
            case '<': r += "&lt;"; break;
            case '>': r += "&gt;"; break;
            case '"': if (attr) r += "&quot;"; else r += c; break;
            case '\n': if (attr) r += "&#10;"; else r += c; break;
            case '\r': if (attr) r += "&#13;"; else r += c; break;
            case '\t': if (attr) r += "&#9;"; else r += c; break;
            default: r += c;
        }
    }
    return r;
}

[[noreturn]] void shape(const Json& at, const std::string& msg) { fail(at.line, at.col, msg); }

std::string scalarText(const Json& v, const std::string& what) {
    if (v.kind == Json::String) return v.string;
    if (v.kind == Json::Bool) return v.boolean ? "true" : "false";
    if (v.kind == Json::Number && v.isInteger) return std::to_string(static_cast<long long>(v.number));
    shape(v, what + " must be a string, whole number or true/false");
}

std::string attrList(const Json& obj, const std::vector<std::string>& order, const std::set<std::string>& skip = {}) {
    std::string r;
    std::set<std::string> done;
    auto one = [&](const std::string& k) {
        if (skip.count(k) || done.count(k)) return;
        if (const Json* v = obj.find(k)) { r += " " + k + "=\"" + esc(scalarText(*v, "'" + k + "'"), true) + "\""; done.insert(k); }
    };
    for (const auto& k : order) one(k);
    for (const auto& m : obj.members) one(m.first);
    return r;
}

std::string stepToXml(const Json& s, const std::string& ind) {
    if (s.kind == Json::String) {
        if (!s.string.empty() && s.string[0] == '@') return ind + "<Step ref=\"" + esc(s.string.substr(1), true) + "\" />\n";
        return ind + "<Step>" + esc(s.string, false) + "</Step>\n";
    }
    if (s.kind == Json::Array) {
        std::string r = ind + "<Step>\n";
        for (const Json& a : s.items) {
            if (a.kind != Json::String) shape(a, "step arguments must be strings");
            r += ind + "  <Arg>" + esc(a.string, false) + "</Arg>\n";
        }
        return r + ind + "</Step>\n";
    }
    shape(s, "a step must be a string or an array of strings");
}

} // namespace

bool looksLikeXml(const std::string& text) {
    size_t i = text.compare(0, 3, "\xEF\xBB\xBF") == 0 ? 3 : 0;
    while (i < text.size() && (text[i] == ' ' || text[i] == '\t' || text[i] == '\r' || text[i] == '\n')) ++i;
    return i < text.size() && text[i] == '<';
}

Json parseProjectText(const std::string& text) { return looksLikeXml(text) ? projectNodeToJson(parseXml(text)) : parseJson(text); }
Json parseSolutionText(const std::string& text) { return looksLikeXml(text) ? solutionNodeToJson(parseXml(text)) : parseJson(text); }

std::string projectToXml(const Json& root) {
    if (root.kind != Json::Object) shape(root, "a project must be an object");
    std::string r = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<Project" + attrList(root, {"schemaVersion", "name", "version", "type", "projectType", "entry"},
        {"description", "output", "application", "run", "requires", "dependencies", "workflows", "editor"}) + ">\n";
    if (const Json* d = root.find("description")) { if (d->kind != Json::String) shape(*d, "'description' must be a string"); if (!d->string.empty()) r += "  <Description>" + esc(d->string, false) + "</Description>\n"; }
    if (const Json* o = root.find("output")) { if (o->kind != Json::Object) shape(*o, "'output' must be an object"); r += "  <Output" + attrList(*o, {"directory", "name", "kind", "mode", "keepUnused"}) + " />\n"; }
    if (const Json* ap = root.find("application")) { if (ap->kind != Json::Object) shape(*ap, "'application' must be an object"); r += "  <Application" + attrList(*ap, {"assemblyName", "title", "company", "product", "version", "fileVersion", "copyright", "trademark", "description", "comments", "icon"}) + " />\n"; }
    if (const Json* e = root.find("editor")) { if (e->kind != Json::Object) shape(*e, "'editor' must be an object"); r += "  <Editor" + attrList(*e, {}) + " />\n"; }
    if (const Json* ru = root.find("run")) {
        if (ru->kind != Json::Object) shape(*ru, "'run' must be an object");
        const Json* args = ru->find("args");
        if (args && args->kind == Json::Array && !args->items.empty()) {
            r += "  <Run>\n";
            for (const Json& a : args->items) { if (a.kind != Json::String) shape(a, "'run.args' entries must be strings"); r += "    <Arg>" + esc(a.string, false) + "</Arg>\n"; }
            r += "  </Run>\n";
        } else r += "  <Run />\n";
    }
    if (const Json* rq = root.find("requires")) {
        if (rq->kind != Json::Array) shape(*rq, "'requires' must be an array");
        if (!rq->items.empty()) {
            r += "  <Requires>\n";
            for (const Json& a : rq->items) { if (a.kind != Json::String) shape(a, "'requires' entries must be strings"); r += "    <Library>" + esc(a.string, false) + "</Library>\n"; }
            r += "  </Requires>\n";
        }
    }
    if (const Json* ds = root.find("dependencies")) {
        if (ds->kind != Json::Object) shape(*ds, "'dependencies' must be an object");
        if (ds->members.empty()) r += "  <Dependencies />\n";
        else r += "  <Dependencies>\n";
        for (const auto& m : ds->members) {
            if (m.second.kind == Json::String) r += "    <Dependency name=\"" + esc(m.first, true) + "\" version=\"" + esc(m.second.string, true) + "\" />\n";
            else if (m.second.kind == Json::Object) r += "    <Dependency name=\"" + esc(m.first, true) + "\"" + attrList(m.second, {"path", "git", "rev", "url", "sha256", "version"}) + " />\n";
            else shape(m.second, "a dependency must be a version string or an object");
        }
        if (!ds->members.empty()) r += "  </Dependencies>\n";
    }
    if (const Json* w = root.find("workflows")) {
        if (w->kind != Json::Object) shape(*w, "'workflows' must be an object");
        if (w->members.empty()) r += "  <Workflows />\n";
        else r += "  <Workflows>\n";
        for (const auto& m : w->members) {
            r += "    <Workflow name=\"" + esc(m.first, true) + "\">\n";
            if (m.second.kind == Json::Array) { for (const Json& st : m.second.items) r += stepToXml(st, "      "); }
            else r += stepToXml(m.second, "      ");
            r += "    </Workflow>\n";
        }
        if (!w->members.empty()) r += "  </Workflows>\n";
    }
    return r + "</Project>\n";
}

std::string solutionToXml(const Json& root) {
    if (root.kind != Json::Object) shape(root, "a solution must be an object");
    std::string r = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<Solution" + attrList(root, {"schemaVersion", "name", "startup"}, {"projects"}) + ">\n";
    if (const Json* p = root.find("projects")) {
        if (p->kind != Json::Array) shape(*p, "'projects' must be an array");
        for (const Json& x : p->items) { if (x.kind != Json::String) shape(x, "'projects' entries must be strings"); r += "  <Project path=\"" + esc(x.string, true) + "\" />\n"; }
    }
    return r + "</Solution>\n";
}

std::string convertProjectText(const std::string& text) { return projectToXml(parseProjectText(text)); }
std::string convertSolutionText(const std::string& text) { return solutionToXml(parseSolutionText(text)); }

} // namespace coyote::pkg
