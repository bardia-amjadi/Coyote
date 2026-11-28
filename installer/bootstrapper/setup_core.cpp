#include "setup_core.hpp"

#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <memory>

namespace setup {

// ---- a small JSON reader (objects, arrays, strings, numbers, booleans, null) ----
namespace {

struct Json {
    enum Kind { Null, Bool, Num, Str, Arr, Obj } kind = Null;
    bool b = false;
    double n = 0;
    std::string s;
    std::vector<Json> a;
    std::vector<std::pair<std::string, Json>> o;
    const Json* get(const std::string& key) const {
        for (const auto& kv : o) if (kv.first == key) return &kv.second;
        return nullptr;
    }
};

class Reader {
public:
    explicit Reader(const std::string& t) : t_(t) {}
    bool parse(Json& out, std::string& err) {
        ws();
        if (!value(out)) { err = err_ + " (at offset " + std::to_string(p_) + ")"; return false; }
        ws();
        if (p_ != t_.size()) { err = "unexpected text after the JSON value (at offset " + std::to_string(p_) + ")"; return false; }
        return true;
    }
private:
    const std::string& t_;
    size_t p_ = 0;
    std::string err_;
    void ws() { while (p_ < t_.size() && std::isspace(static_cast<unsigned char>(t_[p_]))) ++p_; }
    bool fail(const char* m) { err_ = m; return false; }
    bool lit(const char* w) {
        size_t n = std::char_traits<char>::length(w);
        if (t_.compare(p_, n, w) != 0) return false;
        p_ += n;
        return true;
    }
    static void utf8(std::string& s, unsigned cp) {
        if (cp < 0x80) s += static_cast<char>(cp);
        else if (cp < 0x800) { s += static_cast<char>(0xC0 | (cp >> 6)); s += static_cast<char>(0x80 | (cp & 0x3F)); }
        else { s += static_cast<char>(0xE0 | (cp >> 12)); s += static_cast<char>(0x80 | ((cp >> 6) & 0x3F)); s += static_cast<char>(0x80 | (cp & 0x3F)); }
    }
    bool str(std::string& out) {
        if (p_ >= t_.size() || t_[p_] != '"') return fail("a string was expected");
        ++p_;
        while (p_ < t_.size() && t_[p_] != '"') {
            char c = t_[p_++];
            if (c != '\\') { out += c; continue; }
            if (p_ >= t_.size()) break;
            char e = t_[p_++];
            switch (e) {
                case 'n': out += '\n'; break;
                case 't': out += '\t'; break;
                case 'r': out += '\r'; break;
                case 'b': out += '\b'; break;
                case 'f': out += '\f'; break;
                case 'u': {
                    if (p_ + 4 > t_.size()) return fail("bad \\u escape");
                    unsigned cp = 0;
                    for (int i = 0; i < 4; ++i) {
                        char h = t_[p_++];
                        cp <<= 4;
                        if (h >= '0' && h <= '9') cp |= static_cast<unsigned>(h - '0');
                        else if (h >= 'a' && h <= 'f') cp |= static_cast<unsigned>(h - 'a' + 10);
                        else if (h >= 'A' && h <= 'F') cp |= static_cast<unsigned>(h - 'A' + 10);
                        else return fail("bad \\u escape");
                    }
                    utf8(out, cp);
                    break;
                }
                default: out += e;
            }
        }
        if (p_ >= t_.size()) return fail("a string is not closed");
        ++p_;
        return true;
    }
    bool value(Json& v) {
        if (p_ >= t_.size()) return fail("unexpected end of the JSON text");
        char c = t_[p_];
        if (c == '{') {
            v.kind = Json::Obj;
            ++p_; ws();
            if (p_ < t_.size() && t_[p_] == '}') { ++p_; return true; }
            for (;;) {
                ws();
                std::string key;
                if (!str(key)) return false;
                ws();
                if (p_ >= t_.size() || t_[p_] != ':') return fail("':' was expected");
                ++p_; ws();
                Json child;
                if (!value(child)) return false;
                v.o.emplace_back(key, std::move(child));
                ws();
                if (p_ < t_.size() && t_[p_] == ',') { ++p_; continue; }
                if (p_ < t_.size() && t_[p_] == '}') { ++p_; return true; }
                return fail("',' or '}' was expected");
            }
        }
        if (c == '[') {
            v.kind = Json::Arr;
            ++p_; ws();
            if (p_ < t_.size() && t_[p_] == ']') { ++p_; return true; }
            for (;;) {
                ws();
                Json child;
                if (!value(child)) return false;
                v.a.push_back(std::move(child));
                ws();
                if (p_ < t_.size() && t_[p_] == ',') { ++p_; continue; }
                if (p_ < t_.size() && t_[p_] == ']') { ++p_; return true; }
                return fail("',' or ']' was expected");
            }
        }
        if (c == '"') { v.kind = Json::Str; return str(v.s); }
        if (lit("true")) { v.kind = Json::Bool; v.b = true; return true; }
        if (lit("false")) { v.kind = Json::Bool; v.b = false; return true; }
        if (lit("null")) { v.kind = Json::Null; return true; }
        char* end = nullptr;
        double d = std::strtod(t_.c_str() + p_, &end);
        if (end == t_.c_str() + p_) return fail("a value was expected");
        v.kind = Json::Num;
        v.n = d;
        p_ = static_cast<size_t>(end - t_.c_str());
        return true;
    }
};

std::string strOf(const Json& o, const char* key) {
    const Json* v = o.get(key);
    return v && v->kind == Json::Str ? v->s : std::string();
}
bool boolOf(const Json& o, const char* key, bool dflt) {
    const Json* v = o.get(key);
    return v && v->kind == Json::Bool ? v->b : dflt;
}

} // namespace

const Component* Manifest::find(const std::string& id) const {
    for (const auto& c : components) if (c.id == id) return &c;
    return nullptr;
}

bool parseManifest(const std::string& json, Manifest& out, std::string& error) {
    Json root;
    if (!Reader(json).parse(root, error)) return false;
    if (root.kind != Json::Obj) { error = "the manifest must be a JSON object"; return false; }
    out = Manifest();
    out.product = strOf(root, "product");
    out.version = strOf(root, "version");
    const Json* comps = root.get("components");
    if (!comps || comps->kind != Json::Arr || comps->a.empty()) { error = "the manifest has no \"components\" list"; return false; }
    for (const Json& j : comps->a) {
        if (j.kind != Json::Obj) { error = "a component must be an object"; return false; }
        Component c;
        c.id = strOf(j, "id");
        if (c.id.empty()) { error = "a component has no \"id\""; return false; }
        if (out.find(c.id)) { error = "component '" + c.id + "' is listed twice"; return false; }
        c.title = strOf(j, "title");
        if (c.title.empty()) c.title = c.id;
        c.description = strOf(j, "description");
        c.payload = strOf(j, "payload");
        c.url = strOf(j, "url");
        c.sha256 = strOf(j, "sha256");
        for (char& ch : c.sha256) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
        if (!c.sha256.empty() && c.sha256.size() != 64) { error = "component '" + c.id + "': sha256 must be 64 hex digits"; return false; }
        c.required = boolOf(j, "required", false);
        c.defaultOn = c.required || boolOf(j, "default", true);
        if (const Json* sz = j.get("sizeBytes")) if (sz->kind == Json::Num && sz->n >= 0) c.sizeBytes = static_cast<long long>(sz->n);
        if (const Json* nd = j.get("needs")) {
            if (nd->kind != Json::Arr) { error = "component '" + c.id + "': \"needs\" must be a list"; return false; }
            for (const Json& x : nd->a) if (x.kind == Json::Str) c.needs.push_back(x.s);
        }
        out.components.push_back(std::move(c));
    }
    for (const auto& c : out.components)
        for (const auto& n : c.needs)
            if (!out.find(n)) { error = "component '" + c.id + "' needs '" + n + "', which is not in the manifest"; return false; }
    if (const Json* ts = root.get("tasks")) {
        if (ts->kind != Json::Arr) { error = "\"tasks\" must be a list"; return false; }
        for (const Json& j : ts->a) {
            if (j.kind != Json::Obj) continue;
            Task t;
            t.id = strOf(j, "id");
            t.title = strOf(j, "title");
            t.defaultOn = boolOf(j, "default", true);
            if (!t.id.empty()) out.tasks.push_back(std::move(t));
        }
    }
    return true;
}

bool resolveSelection(const Manifest& m, const std::set<std::string>& chosen, std::vector<const Component*>& out, std::string& error) {
    std::set<std::string> want;
    for (const auto& id : chosen)
        if (!m.find(id)) { error = "unknown component '" + id + "'"; return false; }
    for (const auto& c : m.components) if (c.required) want.insert(c.id);
    for (const auto& id : chosen) want.insert(id);
    // add what the wanted components need, until nothing changes
    for (bool changed = true; changed;) {
        changed = false;
        for (const auto& c : m.components) {
            if (!want.count(c.id)) continue;
            for (const auto& n : c.needs) if (want.insert(n).second) changed = true;
        }
    }
    out.clear();
    for (const auto& c : m.components) if (want.count(c.id)) out.push_back(&c);
    return true;
}

std::set<std::string> defaultSelection(const Manifest& m) {
    std::set<std::string> s;
    for (const auto& c : m.components) if (c.required || c.defaultOn) s.insert(c.id);
    return s;
}

long long totalBytes(const std::vector<const Component*>& list) {
    long long t = 0;
    for (const Component* c : list) t += c->sizeBytes;
    return t;
}

std::string formatSize(long long bytes) {
    char b[48];
    if (bytes >= 1024LL * 1024 * 1024) std::snprintf(b, sizeof b, "%.1f GB", static_cast<double>(bytes) / (1024.0 * 1024 * 1024));
    else if (bytes >= 1024LL * 1024) std::snprintf(b, sizeof b, "%.1f MB", static_cast<double>(bytes) / (1024.0 * 1024));
    else if (bytes >= 1024) std::snprintf(b, sizeof b, "%.0f KB", static_cast<double>(bytes) / 1024.0);
    else std::snprintf(b, sizeof b, "%lld B", bytes);
    return b;
}

Source chooseSource(const Component& c, bool zipIsNextToSetup) {
    if (c.payload.empty()) return Source::Local;   // nothing to copy (a component made only of settings)
    if (zipIsNextToSetup) return Source::Local;
    if (!c.url.empty()) return Source::Download;
    return Source::Missing;
}

// ---- SHA-256 ----
namespace {
const uint32_t K[64] = {
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};
inline uint32_t rotr(uint32_t x, unsigned n) { return (x >> n) | (x << (32 - n)); }
}

Sha256::Sha256() : h_{0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19}, buf_{} {}

void Sha256::block(const unsigned char* p) {
    uint32_t w[64];
    for (int i = 0; i < 16; ++i)
        w[i] = (static_cast<uint32_t>(p[i * 4]) << 24) | (static_cast<uint32_t>(p[i * 4 + 1]) << 16) |
               (static_cast<uint32_t>(p[i * 4 + 2]) << 8) | static_cast<uint32_t>(p[i * 4 + 3]);
    for (int i = 16; i < 64; ++i) {
        uint32_t s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3);
        uint32_t s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10);
        w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    uint32_t a = h_[0], b = h_[1], c = h_[2], d = h_[3], e = h_[4], f = h_[5], g = h_[6], h = h_[7];
    for (int i = 0; i < 64; ++i) {
        uint32_t S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        uint32_t ch = (e & f) ^ (~e & g);
        uint32_t t1 = h + S1 + ch + K[i] + w[i];
        uint32_t S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        uint32_t mj = (a & b) ^ (a & c) ^ (b & c);
        uint32_t t2 = S0 + mj;
        h = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;
    }
    h_[0] += a; h_[1] += b; h_[2] += c; h_[3] += d; h_[4] += e; h_[5] += f; h_[6] += g; h_[7] += h;
}

void Sha256::update(const void* data, size_t len) {
    const unsigned char* p = static_cast<const unsigned char*>(data);
    total_ += len;
    while (len > 0) {
        size_t take = 64 - used_;
        if (take > len) take = len;
        for (size_t i = 0; i < take; ++i) buf_[used_ + i] = p[i];
        used_ += take; p += take; len -= take;
        if (used_ == 64) { block(buf_); used_ = 0; }
    }
}

std::string Sha256::finishHex() {
    uint64_t bits = total_ * 8;
    unsigned char pad = 0x80;
    update(&pad, 1);
    unsigned char zero = 0;
    while (used_ != 56) update(&zero, 1);
    unsigned char len[8];
    for (int i = 0; i < 8; ++i) len[i] = static_cast<unsigned char>(bits >> (56 - 8 * i));
    update(len, 8);
    char out[65];
    for (int i = 0; i < 8; ++i) std::snprintf(out + i * 8, 9, "%08x", static_cast<unsigned>(h_[i]));
    return std::string(out, 64);
}

std::string sha256Hex(const void* data, size_t len) {
    Sha256 s;
    s.update(data, len);
    return s.finishHex();
}

// ---- PATH ----
namespace {
std::string pathKey(std::string s) {
    while (!s.empty() && (s.back() == '\\' || s.back() == '/')) s.pop_back();
    for (char& c : s) { c = static_cast<char>(std::tolower(static_cast<unsigned char>(c))); if (c == '/') c = '\\'; }
    return s;
}
std::vector<std::string> splitPath(const std::string& p) {
    std::vector<std::string> v;
    size_t i = 0;
    while (i <= p.size()) {
        size_t j = p.find(';', i);
        if (j == std::string::npos) j = p.size();
        if (j > i) v.push_back(p.substr(i, j - i));
        i = j + 1;
    }
    return v;
}
}

std::string addPathEntry(const std::string& path, const std::string& dir) {
    std::vector<std::string> v = splitPath(path);
    for (const auto& e : v) if (pathKey(e) == pathKey(dir)) return path;
    v.push_back(dir);
    std::string r;
    for (size_t i = 0; i < v.size(); ++i) { if (i) r += ';'; r += v[i]; }
    return r;
}

std::string removePathEntry(const std::string& path, const std::string& dir) {
    std::string r;
    for (const auto& e : splitPath(path)) {
        if (pathKey(e) == pathKey(dir)) continue;
        if (!r.empty()) r += ';';
        r += e;
    }
    return r;
}

// ---- command line ----
Options parseArgs(const std::vector<std::string>& args) {
    Options o;
    auto lower = [](std::string s) { for (char& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c))); return s; };
    for (const std::string& raw : args) {
        std::string a = raw;
        if (a.empty()) continue;
        if (a[0] != '/' && a[0] != '-') { o.error = "unexpected argument '" + raw + "'"; return o; }
        size_t start = (a.size() > 1 && a[0] == '-' && a[1] == '-') ? 2 : 1;
        std::string body = a.substr(start);
        std::string key = body, val;
        size_t eq = body.find('=');
        if (eq != std::string::npos) { key = body.substr(0, eq); val = body.substr(eq + 1); }
        std::string k = lower(key);
        if (k == "s" || k == "silent" || k == "verysilent" || k == "quiet") o.silent = true;
        else if (k == "?" || k == "h" || k == "help") o.help = true;
        else if (k == "uninstall") o.uninstall = true;
        else if (k == "repair") o.repair = true;
        else if (k == "d" || k == "dir") { if (val.empty()) { o.error = "/D needs a folder: /D=C:\\Coyote"; return o; } o.dir = val; }
        else if (k == "components") {
            o.haveComponents = true;
            size_t i = 0;
            while (i <= val.size()) {
                size_t j = val.find(',', i);
                if (j == std::string::npos) j = val.size();
                std::string id = val.substr(i, j - i);
                if (!id.empty()) o.components.insert(id);
                i = j + 1;
            }
        }
        else if (k == "path") o.addToPath = (val == "0" || lower(val) == "no") ? 0 : 1;
        else if (k == "assoc") o.assoc = (val == "0" || lower(val) == "no") ? 0 : 1;
        else { o.error = "unknown option '" + raw + "' (try /?)"; return o; }
    }
    return o;
}

} // namespace setup
