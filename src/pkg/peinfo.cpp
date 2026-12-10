#include "peinfo.hpp"

#include <cstring>
#include <fstream>
#include <sstream>
#include <stdexcept>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

#include <filesystem>
#endif

namespace coyote::pkg {

bool parseFileVersion(const std::string& text, uint16_t out[4]) {
    for (int i = 0; i < 4; i++) out[i] = 0;
    if (text.empty()) return false;
    int part = 0;
    long cur = -1;
    for (size_t i = 0; i <= text.size(); i++) {
        const char c = i < text.size() ? text[i] : '.';
        if (c >= '0' && c <= '9') {
            cur = (cur < 0 ? 0 : cur) * 10 + (c - '0');
            if (cur > 65535) return false;
        } else if (c == '.') {
            if (cur < 0 || part >= 4) return false;
            out[part++] = static_cast<uint16_t>(cur);
            cur = -1;
        } else {
            return false;
        }
    }
    return true;
}

namespace {

using Bytes = std::vector<uint8_t>;

void u16(Bytes& v, uint32_t x) {
    v.push_back(static_cast<uint8_t>(x & 0xFF));
    v.push_back(static_cast<uint8_t>((x >> 8) & 0xFF));
}
void u32(Bytes& v, uint32_t x) {
    u16(v, x & 0xFFFF);
    u16(v, x >> 16);
}
void align4(Bytes& v) {
    while (v.size() % 4) v.push_back(0);
}

// UTF-8 -> UTF-16LE, with the terminating zero. Returns the number of 16-bit units written (zero included).
size_t wstr(Bytes& v, const std::string& s) {
    size_t units = 0;
    for (size_t i = 0; i < s.size();) {
        const unsigned char c = static_cast<unsigned char>(s[i]);
        uint32_t cp = c;
        int extra = 0;
        if (c >= 0xF0) { cp = c & 0x07; extra = 3; }
        else if (c >= 0xE0) { cp = c & 0x0F; extra = 2; }
        else if (c >= 0xC0) { cp = c & 0x1F; extra = 1; }
        i++;
        while (extra-- > 0 && i < s.size()) cp = (cp << 6) | (static_cast<unsigned char>(s[i++]) & 0x3F);
        if (cp >= 0x10000) {
            cp -= 0x10000;
            u16(v, 0xD800 + (cp >> 10));
            u16(v, 0xDC00 + (cp & 0x3FF));
            units += 2;
        } else {
            u16(v, cp);
            units++;
        }
    }
    u16(v, 0);
    return units + 1;
}

// A block header: length (patched by endBlock), value length, type (1 = text), key. Returns where the block starts.
size_t beginBlock(Bytes& v, const std::string& key, uint32_t valueLen, uint32_t type) {
    const size_t start = v.size();
    u16(v, 0);
    u16(v, valueLen);
    u16(v, type);
    wstr(v, key);
    align4(v);
    return start;
}
void endBlock(Bytes& v, size_t start) {
    const size_t len = v.size() - start;
    v[start] = static_cast<uint8_t>(len & 0xFF);
    v[start + 1] = static_cast<uint8_t>((len >> 8) & 0xFF);
}

void addString(Bytes& v, const std::string& key, const std::string& value) {
    if (value.empty()) return;
    const size_t start = v.size();
    u16(v, 0);
    const size_t lenAt = start + 2;
    u16(v, 0);
    u16(v, 1);
    wstr(v, key);
    align4(v);
    const size_t units = wstr(v, value);
    v[lenAt] = static_cast<uint8_t>(units & 0xFF);
    v[lenAt + 1] = static_cast<uint8_t>((units >> 8) & 0xFF);
    endBlock(v, start);
    align4(v);
}

}  // namespace

std::vector<uint8_t> buildVersionResource(const AppInfo& app, const std::string& projectVersion, const std::string& exeName) {
    const std::string fileVersion = !app.fileVersion.empty() ? app.fileVersion : (!app.version.empty() ? app.version : projectVersion);
    const std::string productVersion = !app.version.empty() ? app.version : projectVersion;
    uint16_t fv[4], pv[4];
    if (!parseFileVersion(fileVersion, fv)) for (int i = 0; i < 4; i++) fv[i] = 0;
    if (!parseFileVersion(productVersion, pv)) for (int i = 0; i < 4; i++) pv[i] = 0;

    Bytes v;
    const size_t root = beginBlock(v, "VS_VERSION_INFO", 52, 0);
    u32(v, 0xFEEF04BD);
    u32(v, 0x00010000);
    u32(v, (static_cast<uint32_t>(fv[0]) << 16) | fv[1]);
    u32(v, (static_cast<uint32_t>(fv[2]) << 16) | fv[3]);
    u32(v, (static_cast<uint32_t>(pv[0]) << 16) | pv[1]);
    u32(v, (static_cast<uint32_t>(pv[2]) << 16) | pv[3]);
    u32(v, 0x3F);
    u32(v, 0);
    u32(v, 0x00040004);  // VOS_NT_WINDOWS32
    u32(v, 1);           // VFT_APP
    u32(v, 0);
    u32(v, 0);
    u32(v, 0);
    align4(v);

    const size_t sfi = beginBlock(v, "StringFileInfo", 0, 1);
    const size_t table = beginBlock(v, "040904b0", 0, 1);
    addString(v, "Comments", app.comments.empty() ? app.description : app.comments);
    addString(v, "CompanyName", app.company);
    addString(v, "FileDescription", app.title.empty() ? app.description : app.title);
    addString(v, "FileVersion", fileVersion);
    addString(v, "InternalName", app.assemblyName);
    addString(v, "LegalCopyright", app.copyright);
    addString(v, "LegalTrademarks", app.trademark);
    addString(v, "OriginalFilename", exeName);
    addString(v, "ProductName", app.product.empty() ? app.title : app.product);
    addString(v, "ProductVersion", productVersion);
    endBlock(v, table);
    align4(v);
    endBlock(v, sfi);
    align4(v);

    const size_t vfi = beginBlock(v, "VarFileInfo", 0, 1);
    const size_t var = beginBlock(v, "Translation", 4, 0);
    u32(v, 0x04B00409);
    endBlock(v, var);
    align4(v);
    endBlock(v, vfi);
    align4(v);
    endBlock(v, root);
    return v;
}

namespace {
std::string readFile(const std::string& path) {
    std::ifstream in(path, std::ios::binary);
    if (!in) throw std::runtime_error("cannot read " + path);
    std::ostringstream b;
    b << in.rdbuf();
    return b.str();
}
uint32_t rd16(const std::string& s, size_t i) { return static_cast<unsigned char>(s[i]) | (static_cast<uint32_t>(static_cast<unsigned char>(s[i + 1])) << 8); }
uint32_t rd32(const std::string& s, size_t i) { return rd16(s, i) | (rd16(s, i + 2) << 16); }
uint32_t be32(const std::string& s, size_t i) {
    return (static_cast<uint32_t>(static_cast<unsigned char>(s[i])) << 24) | (static_cast<uint32_t>(static_cast<unsigned char>(s[i + 1])) << 16) |
           (static_cast<uint32_t>(static_cast<unsigned char>(s[i + 2])) << 8) | static_cast<unsigned char>(s[i + 3]);
}
}  // namespace

IconImages loadIcon(const std::string& path) {
    const std::string data = readFile(path);
    IconImages r;
    struct Entry { uint8_t w, h, colors; uint16_t planes, bpp; std::string bytes; };
    std::vector<Entry> entries;
    if (data.size() >= 24 && data.compare(0, 8, "\x89PNG\r\n\x1a\n") == 0) {
        const uint32_t w = be32(data, 16), h = be32(data, 20);
        if (w == 0 || h == 0 || w > 256 || h > 256) throw std::runtime_error(path + ": a PNG icon must be at most 256 x 256 pixels (it is " + std::to_string(w) + " x " + std::to_string(h) + ")");
        entries.push_back({static_cast<uint8_t>(w == 256 ? 0 : w), static_cast<uint8_t>(h == 256 ? 0 : h), 0, 1, 32, data});
    } else if (data.size() >= 22 && rd16(data, 0) == 0 && rd16(data, 2) == 1) {
        const uint32_t n = rd16(data, 4);
        if (n == 0 || n > 64 || data.size() < 6 + 16 * static_cast<size_t>(n)) throw std::runtime_error(path + ": the icon directory is damaged");
        for (uint32_t i = 0; i < n; i++) {
            const size_t e = 6 + 16 * i;
            const uint32_t size = rd32(data, e + 8), off = rd32(data, e + 12);
            if (static_cast<uint64_t>(off) + size > data.size() || size == 0) throw std::runtime_error(path + ": icon image " + std::to_string(i + 1) + " is outside the file");
            entries.push_back({static_cast<uint8_t>(data[e]), static_cast<uint8_t>(data[e + 1]), static_cast<uint8_t>(data[e + 2]), static_cast<uint16_t>(rd16(data, e + 4)), static_cast<uint16_t>(rd16(data, e + 6)), data.substr(off, size)});
        }
    } else {
        throw std::runtime_error(path + ": not an icon: use a .ico file or a .png picture");
    }
    u16(r.group, 0);
    u16(r.group, 1);
    u16(r.group, static_cast<uint32_t>(entries.size()));
    uint32_t id = 1;
    for (const Entry& e : entries) {
        r.group.push_back(e.w);
        r.group.push_back(e.h);
        r.group.push_back(e.colors);
        r.group.push_back(0);
        u16(r.group, e.planes);
        u16(r.group, e.bpp);
        u32(r.group, static_cast<uint32_t>(e.bytes.size()));
        u16(r.group, id++);
        r.images.emplace_back(e.bytes.begin(), e.bytes.end());
        r.sizes.push_back(std::to_string(e.w == 0 ? 256 : e.w) + "x" + std::to_string(e.h == 0 ? 256 : e.h));
    }
    return r;
}

std::string stampExecutable(const std::string& exe, const AppInfo& app, const std::string& projectVersion, const std::string& iconPath) {
#ifndef _WIN32
    (void)exe; (void)app; (void)projectVersion; (void)iconPath;
    return "skipped";
#else
    namespace fs = std::filesystem;
    try {
        IconImages icon;
        if (!iconPath.empty()) icon = loadIcon(iconPath);
        const std::string name = fs::path(exe).filename().string();
        const Bytes ver = buildVersionResource(app, projectVersion, name);

        // a bundled program trails the exe (ML text, 8-byte length, "CYBNDL01"): UpdateResource would drop it, so it is set aside and put back
        std::string image = readFile(exe);
        std::string trailer;
        if (image.size() >= 16 && image.compare(image.size() - 8, 8, "CYBNDL01") == 0) {
            uint64_t len = 0;
            for (int i = 7; i >= 0; i--) len = (len << 8) | static_cast<unsigned char>(image[image.size() - 16 + static_cast<size_t>(i)]);
            if (len + 16 <= image.size()) {
                trailer = image.substr(image.size() - static_cast<size_t>(len) - 16);
                image.resize(image.size() - trailer.size());
            }
        }
        const std::string tmp = exe + ".stamp.tmp";
        { std::ofstream o(tmp, std::ios::binary); o.write(image.data(), static_cast<std::streamsize>(image.size())); if (!o) return "cannot write " + tmp; }

        const std::wstring wtmp = fs::path(tmp).wstring();
        HANDLE h = BeginUpdateResourceW(wtmp.c_str(), FALSE);
        if (!h) { fs::remove(tmp); return "cannot open the program for updating (is it running?) - error " + std::to_string(GetLastError()); }
        bool ok = true;
        if (!iconPath.empty()) {
            for (size_t i = 0; i < icon.images.size() && ok; i++)
                ok = UpdateResourceW(h, MAKEINTRESOURCEW(3), MAKEINTRESOURCEW(i + 1), 0, const_cast<uint8_t*>(icon.images[i].data()), static_cast<DWORD>(icon.images[i].size())) != FALSE;
            if (ok) ok = UpdateResourceW(h, MAKEINTRESOURCEW(14), MAKEINTRESOURCEW(1), 0, icon.group.data(), static_cast<DWORD>(icon.group.size())) != FALSE;
        }
        if (ok) ok = UpdateResourceW(h, MAKEINTRESOURCEW(16), MAKEINTRESOURCEW(1), 0x0409, const_cast<uint8_t*>(ver.data()), static_cast<DWORD>(ver.size())) != FALSE;
        const DWORD err = GetLastError();
        if (!EndUpdateResourceW(h, ok ? FALSE : TRUE) && ok) { fs::remove(tmp); return "writing the resources failed - error " + std::to_string(GetLastError()); }
        if (!ok) { fs::remove(tmp); return "updating the resources failed - error " + std::to_string(err); }

        std::string out = readFile(tmp);
        out += trailer;
        { std::ofstream o(exe, std::ios::binary | std::ios::trunc); o.write(out.data(), static_cast<std::streamsize>(out.size())); if (!o) { fs::remove(tmp); return "cannot write " + exe; } }
        fs::remove(tmp);
        return "";
    } catch (const std::exception& e) {
        return e.what();
    }
#endif
}

}  // namespace coyote::pkg
