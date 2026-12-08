// Coyote-Setup.exe: a small Win32 bootstrapper in the style of the Visual Studio Installer.
// It reads components.json next to itself, lets the person choose components, then installs each component's zip
// (taken from next to the setup, or downloaded when the zip is not there), verifies its SHA-256 and extracts it.
// Per-user by default (no administrator needed). Silent use: Coyote-Setup.exe /S [/D=dir] [/components=a,b].
// NOT YET RUN ON REAL WINDOWS: see docs/installer.md.
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <commctrl.h>
#include <shellapi.h>
#include <shlobj.h>
#include <urlmon.h>

#include <cstdio>
#include <filesystem>
#include <memory>
#include <string>
#include <vector>

#include "setup_core.hpp"

#ifdef _MSC_VER
#pragma comment(lib, "comctl32.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "shlwapi.lib")
#pragma comment(lib, "urlmon.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "gdi32.lib")
#pragma comment(linker, "\"/manifestdependency:type='win32' name='Microsoft.Windows.Common-Controls' version='6.0.0.0' processorArchitecture='*' publicKeyToken='6595b64144ccf1df' language='*'\"")
#endif

namespace fs = std::filesystem;
using namespace setup;

namespace {

constexpr wchar_t kUninstallKey[] = L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\CoyoteBootstrapper";
constexpr wchar_t kClassKey[] = L"Software\\Classes\\Coyote.Source";
constexpr UINT WM_PROGRESS = WM_APP + 1;   // wParam = percent, lParam = new std::wstring* (status line)
constexpr UINT WM_FINISHED = WM_APP + 2;   // wParam = 1 on success, lParam = new std::wstring* (message)

std::wstring widen(const std::string& s) {
    if (s.empty()) return std::wstring();
    int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
    std::wstring w(static_cast<size_t>(n), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), &w[0], n);
    return w;
}
std::string narrow(const std::wstring& w) {
    if (w.empty()) return std::string();
    int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), nullptr, 0, nullptr, nullptr);
    std::string s(static_cast<size_t>(n), '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), &s[0], n, nullptr, nullptr);
    return s;
}

bool readFile(const fs::path& p, std::string& out) {
    FILE* f = _wfopen(p.c_str(), L"rb");
    if (!f) return false;
    char buf[65536];
    size_t n;
    out.clear();
    while ((n = fread(buf, 1, sizeof buf, f)) > 0) out.append(buf, n);
    fclose(f);
    return true;
}

bool hashFile(const fs::path& p, std::string& hex) {
    FILE* f = _wfopen(p.c_str(), L"rb");
    if (!f) return false;
    Sha256 h;
    static unsigned char buf[1 << 16];
    size_t n;
    while ((n = fread(buf, 1, sizeof buf, f)) > 0) h.update(buf, n);
    fclose(f);
    hex = h.finishHex();
    return true;
}

fs::path exePath() {
    wchar_t b[MAX_PATH * 2];
    DWORD n = GetModuleFileNameW(nullptr, b, static_cast<DWORD>(sizeof b / sizeof b[0]));
    return fs::path(std::wstring(b, n));
}

fs::path defaultDir() {
    wchar_t b[MAX_PATH];
    DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", b, MAX_PATH);
    fs::path base = n > 0 && n < MAX_PATH ? fs::path(std::wstring(b, n)) : fs::path(L"C:\\");
    return base / L"Programs" / L"Coyote";
}

// ---- registry helpers ----
bool setRegString(HKEY root, const wchar_t* key, const wchar_t* name, const std::wstring& value, DWORD type = REG_SZ) {
    HKEY k;
    if (RegCreateKeyExW(root, key, 0, nullptr, 0, KEY_SET_VALUE, nullptr, &k, nullptr) != ERROR_SUCCESS) return false;
    LONG r = RegSetValueExW(k, name, 0, type, reinterpret_cast<const BYTE*>(value.c_str()), static_cast<DWORD>((value.size() + 1) * sizeof(wchar_t)));
    RegCloseKey(k);
    return r == ERROR_SUCCESS;
}

std::wstring getUserPath() {
    HKEY k;
    std::wstring out;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Environment", 0, KEY_QUERY_VALUE, &k) != ERROR_SUCCESS) return out;
    DWORD type = 0, size = 0;
    if (RegQueryValueExW(k, L"Path", nullptr, &type, nullptr, &size) == ERROR_SUCCESS && size > 0) {
        std::wstring buf(size / sizeof(wchar_t) + 1, L'\0');
        if (RegQueryValueExW(k, L"Path", nullptr, &type, reinterpret_cast<BYTE*>(&buf[0]), &size) == ERROR_SUCCESS) out = buf.c_str();
    }
    RegCloseKey(k);
    return out;
}

void broadcastEnvironment() {
    DWORD_PTR res = 0;
    SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, 0, reinterpret_cast<LPARAM>(L"Environment"), SMTO_ABORTIFHUNG, 2000, &res);
}

void editPath(const fs::path& binDir, bool add) {
    std::string cur = narrow(getUserPath());
    std::string next = add ? addPathEntry(cur, narrow(binDir.wstring())) : removePathEntry(cur, narrow(binDir.wstring()));
    if (next != cur) {
        setRegString(HKEY_CURRENT_USER, L"Environment", L"Path", widen(next), REG_EXPAND_SZ);
        broadcastEnvironment();
    }
}

void setAssociation(const fs::path& dir, bool studio, bool on) {
    if (!on) {
        RegDeleteTreeW(HKEY_CURRENT_USER, kClassKey);
        RegDeleteKeyW(HKEY_CURRENT_USER, L"Software\\Classes\\.coy");
        RegDeleteKeyW(HKEY_CURRENT_USER, L"Software\\Classes\\.cyproj");
        RegDeleteKeyW(HKEY_CURRENT_USER, L"Software\\Classes\\.cysln");
        RegDeleteKeyW(HKEY_CURRENT_USER, L"Software\\Classes\\.cytpl");
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, nullptr, nullptr);
        return;
    }
    std::wstring opener = studio ? (dir / L"studio" / L"CoyoteStudio.exe").wstring() : L"notepad.exe";
    setRegString(HKEY_CURRENT_USER, L"Software\\Classes\\.coy", nullptr, L"Coyote.Source");
    setRegString(HKEY_CURRENT_USER, L"Software\\Classes\\.cyproj", nullptr, L"Coyote.Source");
    setRegString(HKEY_CURRENT_USER, L"Software\\Classes\\.cysln", nullptr, L"Coyote.Source");   // solutions (0.14.0)
    setRegString(HKEY_CURRENT_USER, L"Software\\Classes\\.cytpl", nullptr, L"Coyote.Source");   // project templates (0.14.0)
    setRegString(HKEY_CURRENT_USER, kClassKey, nullptr, L"Coyote source file");
    setRegString(HKEY_CURRENT_USER, (std::wstring(kClassKey) + L"\\DefaultIcon").c_str(), nullptr, (dir / L"coyote.ico").wstring());
    setRegString(HKEY_CURRENT_USER, (std::wstring(kClassKey) + L"\\shell\\open\\command").c_str(), nullptr, L"\"" + opener + L"\" \"%1\"");
    SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, nullptr, nullptr);
}

void registerUninstall(const fs::path& dir, const Manifest& m) {
    std::wstring self = (dir / L"Setup.exe").wstring();
    setRegString(HKEY_CURRENT_USER, kUninstallKey, L"DisplayName", L"Coyote");
    setRegString(HKEY_CURRENT_USER, kUninstallKey, L"DisplayVersion", widen(m.version));
    setRegString(HKEY_CURRENT_USER, kUninstallKey, L"Publisher", L"Coyote");
    setRegString(HKEY_CURRENT_USER, kUninstallKey, L"InstallLocation", dir.wstring());
    setRegString(HKEY_CURRENT_USER, kUninstallKey, L"DisplayIcon", (dir / L"coyote.ico").wstring());
    setRegString(HKEY_CURRENT_USER, kUninstallKey, L"UninstallString", L"\"" + self + L"\" /uninstall");
    setRegString(HKEY_CURRENT_USER, kUninstallKey, L"ModifyPath", L"\"" + self + L"\"");
}

std::wstring startMenuDir() {
    wchar_t b[MAX_PATH];
    if (FAILED(SHGetFolderPathW(nullptr, CSIDL_PROGRAMS, nullptr, SHGFP_TYPE_CURRENT, b))) return std::wstring();
    return std::wstring(b) + L"\\Coyote";
}

void makeShortcut(const std::wstring& lnk, const std::wstring& target, const std::wstring& work) {
    IShellLinkW* link = nullptr;
    if (FAILED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_IShellLinkW, reinterpret_cast<void**>(&link)))) return;
    link->SetPath(target.c_str());
    link->SetWorkingDirectory(work.c_str());
    IPersistFile* pf = nullptr;
    if (SUCCEEDED(link->QueryInterface(IID_IPersistFile, reinterpret_cast<void**>(&pf)))) {
        pf->Save(lnk.c_str(), TRUE);
        pf->Release();
    }
    link->Release();
}

// Runs a program hidden and waits. Returns its exit code, or -1 when it could not start.
int runHidden(const std::wstring& cmdline) {
    STARTUPINFOW si{};
    si.cb = sizeof si;
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    PROCESS_INFORMATION pi{};
    std::wstring cmd = cmdline;
    if (!CreateProcessW(nullptr, &cmd[0], nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi)) return -1;
    WaitForSingleObject(pi.hProcess, INFINITE);
    DWORD code = 1;
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);
    return static_cast<int>(code);
}

bool extractZip(const fs::path& zip, const fs::path& dir) {
    wchar_t sys[MAX_PATH];
    UINT n = GetSystemDirectoryW(sys, MAX_PATH);
    std::wstring tar = (n > 0 && n < MAX_PATH ? std::wstring(sys, n) : std::wstring(L"C:\\Windows\\System32")) + L"\\tar.exe";
    return runHidden(L"\"" + tar + L"\" -xf \"" + zip.wstring() + L"\" -C \"" + dir.wstring() + L"\"") == 0;
}

// ---- the installation itself (runs on a worker thread, or on the main thread when silent) ----
struct Job {
    Manifest manifest;
    std::vector<Component> chosen;
    fs::path dir, source;                // source = folder of the setup program
    bool addPath = true, assoc = true, shortcuts = true;
    HWND notify = nullptr;
};

void report(const Job& j, int pct, const std::wstring& text) {
    if (j.notify) PostMessageW(j.notify, WM_PROGRESS, static_cast<WPARAM>(pct), reinterpret_cast<LPARAM>(new std::wstring(text)));
}

bool runInstall(const Job& j, std::wstring& message) {
    std::error_code ec;
    fs::create_directories(j.dir, ec);
    if (ec) { message = L"Could not create " + j.dir.wstring(); return false; }
    fs::path temp = j.dir / L"_download";
    fs::create_directories(temp, ec);
    const int count = static_cast<int>(j.chosen.size());
    bool studio = false;
    for (int i = 0; i < count; ++i) {
        const Component& c = j.chosen[static_cast<size_t>(i)];
        int base = i * 90 / (count > 0 ? count : 1);
        if (c.id == "studio") studio = true;
        report(j, base, L"Installing " + widen(c.title) + L"...");
        if (c.payload.empty()) continue;
        fs::path zip = j.source / widen(c.payload);
        bool local = fs::exists(zip, ec);
        Source src = chooseSource(c, local);
        if (src == Source::Missing) { message = widen(c.title) + L": " + widen(c.payload) + L" is not next to the setup and has no download address."; return false; }
        if (src == Source::Download) {
            report(j, base, L"Downloading " + widen(c.title) + L"...");
            zip = temp / widen(c.payload);
            HRESULT hr = URLDownloadToFileW(nullptr, widen(c.url).c_str(), zip.c_str(), 0, nullptr);
            if (FAILED(hr)) { message = L"Could not download " + widen(c.title) + L". Check the internet connection and try again."; return false; }
        }
        if (!c.sha256.empty()) {
            std::string got;
            if (!hashFile(zip, got) || got != c.sha256) { message = widen(c.title) + L": the file is damaged (its SHA-256 does not match)."; return false; }
        }
        report(j, base + 45 / (count > 0 ? count : 1), L"Extracting " + widen(c.title) + L"...");
        if (!extractZip(zip, j.dir)) { message = L"Could not extract " + widen(c.title) + L" (Windows tar.exe failed)."; return false; }
    }
    fs::remove_all(temp, ec);
    report(j, 92, L"Registering Coyote...");
    // keep a copy of the setup so Add/Remove Programs can repair or uninstall
    fs::copy_file(exePath(), j.dir / L"Setup.exe", fs::copy_options::overwrite_existing, ec);
    std::string list;
    for (const Component& c : j.chosen) list += (list.empty() ? "" : ",") + c.id;
    {
        FILE* f = _wfopen((j.dir / L"installed.txt").c_str(), L"wb");
        if (f) { fprintf(f, "%s\n%s\n", j.manifest.version.c_str(), list.c_str()); fclose(f); }
    }
    registerUninstall(j.dir, j.manifest);
    if (j.addPath) editPath(j.dir / L"bin", true);
    if (j.assoc) setAssociation(j.dir, studio, true);
    if (j.shortcuts && studio) {
        std::wstring sm = startMenuDir();
        if (!sm.empty()) {
            fs::create_directories(sm, ec);
            makeShortcut(sm + L"\\Coyote Studio.lnk", (j.dir / L"studio" / L"CoyoteStudio.exe").wstring(), j.dir.wstring());
        }
    }
    report(j, 100, L"Done.");
    message = L"Coyote " + widen(j.manifest.version) + L" is installed in " + j.dir.wstring() + L".";
    return true;
}

bool runUninstall(std::wstring& message) {
    fs::path self = exePath();
    fs::path dir = self.parent_path();
    // setup copied into <install>\Setup.exe: anything else is not an installation we know
    if (!fs::exists(dir / L"installed.txt")) { message = L"No Coyote installation was found next to this program."; return false; }
    editPath(dir / L"bin", false);
    setAssociation(dir, false, false);
    RegDeleteKeyW(HKEY_CURRENT_USER, kUninstallKey);
    std::wstring sm = startMenuDir();
    std::error_code ec;
    if (!sm.empty()) fs::remove_all(sm, ec);
    // this running exe cannot delete itself: a hidden cmd removes the folder after we exit
    std::wstring cmd = L"cmd.exe /c ping 127.0.0.1 -n 3 >nul & rmdir /s /q \"" + dir.wstring() + L"\"";
    STARTUPINFOW si{};
    si.cb = sizeof si;
    PROCESS_INFORMATION pi{};
    if (CreateProcessW(nullptr, &cmd[0], nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi)) {
        CloseHandle(pi.hProcess);
        CloseHandle(pi.hThread);
    }
    message = L"Coyote was removed.";
    return true;
}

// ---- the window ----
constexpr COLORREF kAccent = RGB(0x6E, 0x3A, 0xC6);
constexpr COLORREF kHeader = RGB(0x26, 0x1B, 0x44);
constexpr COLORREF kPaper = RGB(0xFA, 0xF8, 0xFD);
constexpr COLORREF kMuted = RGB(0x6B, 0x66, 0x78);

enum Id { IdInstall = 100, IdCancel, IdBrowse, IdDir, IdProgress, IdStatus, IdSummary, IdCheckBase = 200 };

struct App {
    Manifest manifest;
    fs::path source;
    HWND wnd = nullptr, dir = nullptr, install = nullptr, cancel = nullptr, progress = nullptr, status = nullptr, summary = nullptr;
    std::vector<HWND> checks;          // components first, then tasks
    std::vector<HWND> pageOne;         // controls hidden once installing starts
    HFONT font = nullptr, bold = nullptr, big = nullptr;
    HBRUSH paper = nullptr;
    int dpi = 96;
    bool running = false, done = false, ok = false;
    Job job;
    HANDLE worker = nullptr;
} g;

int S(int v) { return MulDiv(v, g.dpi, 96); }

std::wstring windowText(HWND h) {
    int n = GetWindowTextLengthW(h);
    std::wstring s(static_cast<size_t>(n) + 1, L'\0');
    GetWindowTextW(h, &s[0], n + 1);
    s.resize(static_cast<size_t>(n));
    return s;
}

HWND make(const wchar_t* cls, const wchar_t* text, DWORD style, int x, int y, int w, int h, int id, HFONT f, bool firstPage) {
    HWND c = CreateWindowExW(0, cls, text, WS_CHILD | WS_VISIBLE | style, S(x), S(y), S(w), S(h), g.wnd, reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)), GetModuleHandleW(nullptr), nullptr);
    SendMessageW(c, WM_SETFONT, reinterpret_cast<WPARAM>(f), TRUE);
    if (firstPage) g.pageOne.push_back(c);
    return c;
}

std::set<std::string> ticked() {
    std::set<std::string> s;
    for (size_t i = 0; i < g.manifest.components.size(); ++i)
        if (SendMessageW(g.checks[i], BM_GETCHECK, 0, 0) == BST_CHECKED) s.insert(g.manifest.components[i].id);
    return s;
}
bool taskOn(const char* id) {
    for (size_t i = 0; i < g.manifest.tasks.size(); ++i)
        if (g.manifest.tasks[i].id == id) return SendMessageW(g.checks[g.manifest.components.size() + i], BM_GETCHECK, 0, 0) == BST_CHECKED;
    return false;
}

void updateSummary() {
    std::vector<const Component*> sel;
    std::string err;
    resolveSelection(g.manifest, ticked(), sel, err);
    long long total = totalBytes(sel);
    SetWindowTextW(g.summary, widen("Space needed: " + formatSize(total)).c_str());
}

// ticking a component also ticks what it needs
void syncNeeds() {
    std::vector<const Component*> sel;
    std::string err;
    resolveSelection(g.manifest, ticked(), sel, err);
    for (const Component* c : sel)
        for (size_t i = 0; i < g.manifest.components.size(); ++i)
            if (&g.manifest.components[i] == c) SendMessageW(g.checks[i], BM_SETCHECK, BST_CHECKED, 0);
}

DWORD WINAPI workerMain(LPVOID) {
    std::wstring msg;
    bool ok = runInstall(g.job, msg);
    PostMessageW(g.wnd, WM_FINISHED, ok ? 1 : 0, reinterpret_cast<LPARAM>(new std::wstring(msg)));
    return 0;
}

void startInstall() {
    std::wstring dirText = windowText(g.dir);
    if (dirText.empty()) { MessageBoxW(g.wnd, L"Choose a folder to install into.", L"Coyote Setup", MB_ICONINFORMATION); return; }
    std::vector<const Component*> sel;
    std::string err;
    if (!resolveSelection(g.manifest, ticked(), sel, err)) { MessageBoxW(g.wnd, widen(err).c_str(), L"Coyote Setup", MB_ICONERROR); return; }
    g.job = Job();
    g.job.manifest = g.manifest;
    for (const Component* c : sel) g.job.chosen.push_back(*c);
    g.job.dir = fs::path(dirText);
    g.job.source = g.source;
    g.job.addPath = taskOn("addtopath");
    g.job.assoc = taskOn("assoc");
    g.job.notify = g.wnd;
    for (HWND h : g.pageOne) ShowWindow(h, SW_HIDE);
    ShowWindow(g.progress, SW_SHOW);
    ShowWindow(g.status, SW_SHOW);
    EnableWindow(g.install, FALSE);
    g.running = true;
    InvalidateRect(g.wnd, nullptr, TRUE);
    DWORD id = 0;
    g.worker = CreateThread(nullptr, 0, workerMain, nullptr, 0, &id);
}

void browse() {
    BROWSEINFOW bi{};
    bi.hwndOwner = g.wnd;
    bi.lpszTitle = L"Choose where to install Coyote";
    bi.ulFlags = BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE;
    PIDLIST_ABSOLUTE pidl = SHBrowseForFolderW(&bi);
    if (!pidl) return;
    wchar_t path[MAX_PATH];
    if (SHGetPathFromIDListW(pidl, path)) {
        fs::path p(path);
        if (p.filename() != L"Coyote") p /= L"Coyote";
        SetWindowTextW(g.dir, p.c_str());
    }
    CoTaskMemFree(pidl);
}

void buildWindow(HWND hw) {
    g.wnd = hw;
    g.paper = CreateSolidBrush(kPaper);
    auto mk = [](int pt, int weight) {
        return CreateFontW(-MulDiv(pt, g.dpi, 72), 0, 0, 0, weight, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
    };
    g.font = mk(9, FW_NORMAL);
    g.bold = mk(9, FW_SEMIBOLD);
    g.big = mk(20, FW_SEMIBOLD);
    int y = 104;
    make(L"STATIC", L"Choose what to install", SS_LEFT, 28, y, 560, 22, 0, g.bold, true);
    y += 30;
    int idc = IdCheckBase;
    for (const Component& c : g.manifest.components) {
        HWND cb = make(L"BUTTON", widen(c.title).c_str(), BS_AUTOCHECKBOX | WS_TABSTOP, 36, y, 420, 22, idc++, g.bold, true);
        bool on = c.required || c.defaultOn;
        SendMessageW(cb, BM_SETCHECK, on ? BST_CHECKED : BST_UNCHECKED, 0);
        if (c.required) EnableWindow(cb, FALSE);
        g.checks.push_back(cb);
        HWND d = make(L"STATIC", widen(c.description).c_str(), SS_LEFT, 58, y + 22, 540, 20, 0, g.font, true);
        (void)d;
        y += 48;
    }
    y += 4;
    make(L"STATIC", L"Options", SS_LEFT, 28, y, 300, 22, 0, g.bold, true);
    y += 26;
    for (const Task& t : g.manifest.tasks) {
        HWND cb = make(L"BUTTON", widen(t.title).c_str(), BS_AUTOCHECKBOX | WS_TABSTOP, 36, y, 500, 22, idc++, g.font, true);
        SendMessageW(cb, BM_SETCHECK, t.defaultOn ? BST_CHECKED : BST_UNCHECKED, 0);
        g.checks.push_back(cb);
        y += 26;
    }
    y += 10;
    make(L"STATIC", L"Install location", SS_LEFT, 28, y, 300, 22, 0, g.bold, true);
    y += 26;
    g.dir = make(L"EDIT", defaultDir().c_str(), ES_AUTOHSCROLL | WS_BORDER | WS_TABSTOP, 36, y, 440, 26, IdDir, g.font, true);
    make(L"BUTTON", L"Browse...", BS_PUSHBUTTON | WS_TABSTOP, 486, y, 100, 26, IdBrowse, g.font, true);
    y += 40;
    g.summary = make(L"STATIC", L"", SS_LEFT, 36, y, 400, 22, IdSummary, g.font, true);
    g.install = make(L"BUTTON", L"Install", BS_DEFPUSHBUTTON | WS_TABSTOP, 392, y + 30, 100, 32, IdInstall, g.bold, false);
    g.cancel = make(L"BUTTON", L"Cancel", BS_PUSHBUTTON | WS_TABSTOP, 500, y + 30, 100, 32, IdCancel, g.font, false);
    g.progress = make(PROGRESS_CLASSW, L"", PBS_SMOOTH, 36, 200, 548, 18, IdProgress, g.font, false);
    SendMessageW(g.progress, PBM_SETRANGE, 0, MAKELPARAM(0, 100));
    SendMessageW(g.progress, PBM_SETBARCOLOR, 0, static_cast<LPARAM>(kAccent));
    g.status = make(L"STATIC", L"", SS_LEFT, 36, 232, 548, 60, IdStatus, g.font, false);
    ShowWindow(g.progress, SW_HIDE);
    ShowWindow(g.status, SW_HIDE);
    syncNeeds();
    updateSummary();
}

void paintHeader(HDC dc, const RECT& rc) {
    RECT band{0, 0, rc.right, S(88)};
    HBRUSH hb = CreateSolidBrush(kHeader);
    FillRect(dc, &band, hb);
    DeleteObject(hb);
    RECT line{0, S(88), rc.right, S(91)};
    hb = CreateSolidBrush(kAccent);
    FillRect(dc, &line, hb);
    DeleteObject(hb);
    SetBkMode(dc, TRANSPARENT);
    HGDIOBJ old = SelectObject(dc, g.big);
    SetTextColor(dc, RGB(255, 255, 255));
    RECT t{S(28), S(14), rc.right, S(52)};
    DrawTextW(dc, L"Coyote Setup", -1, &t, DT_LEFT | DT_SINGLELINE | DT_VCENTER);
    SelectObject(dc, g.font);
    SetTextColor(dc, RGB(0xCF, 0xC4, 0xEC));
    RECT s{S(30), S(54), rc.right, S(80)};
    std::wstring sub = L"Version " + widen(g.manifest.version) + L"  -  choose the parts you want";
    DrawTextW(dc, sub.c_str(), -1, &s, DT_LEFT | DT_SINGLELINE | DT_VCENTER);
    SelectObject(dc, old);
}

LRESULT CALLBACK wndProc(HWND hw, UINT msg, WPARAM wp, LPARAM lp) {
    switch (msg) {
        case WM_CREATE: buildWindow(hw); return 0;
        case WM_ERASEBKGND: {
            RECT rc;
            GetClientRect(hw, &rc);
            FillRect(reinterpret_cast<HDC>(wp), &rc, g.paper);
            return 1;
        }
        case WM_PAINT: {
            PAINTSTRUCT ps;
            HDC dc = BeginPaint(hw, &ps);
            RECT rc;
            GetClientRect(hw, &rc);
            paintHeader(dc, rc);
            EndPaint(hw, &ps);
            return 0;
        }
        case WM_CTLCOLORSTATIC:
        case WM_CTLCOLORBTN: {
            HDC dc = reinterpret_cast<HDC>(wp);
            HWND c = reinterpret_cast<HWND>(lp);
            bool desc = GetWindowLongPtrW(c, GWL_ID) == 0 && GetWindowLongPtrW(c, GWL_STYLE) != 0 && (SendMessageW(c, WM_GETFONT, 0, 0) == reinterpret_cast<LRESULT>(g.font));
            SetTextColor(dc, desc ? kMuted : RGB(0x22, 0x1E, 0x2E));
            SetBkColor(dc, kPaper);
            return reinterpret_cast<LRESULT>(g.paper);
        }
        case WM_COMMAND: {
            int id = LOWORD(wp);
            if (id == IdInstall) {
                if (g.done) { DestroyWindow(hw); return 0; }
                startInstall();
            } else if (id == IdCancel) {
                if (g.running && !g.done) {
                    if (MessageBoxW(hw, L"Setup is still working. Stop and close it? A half-finished install can be repaired by running setup again.", L"Coyote Setup", MB_YESNO | MB_ICONQUESTION) != IDYES) return 0;
                    ExitProcess(2);
                }
                DestroyWindow(hw);
            } else if (id == IdBrowse) browse();
            else if (id >= IdCheckBase && HIWORD(wp) == BN_CLICKED) { syncNeeds(); updateSummary(); }
            return 0;
        }
        case WM_PROGRESS: {
            std::unique_ptr<std::wstring> text(reinterpret_cast<std::wstring*>(lp));
            SendMessageW(g.progress, PBM_SETPOS, wp, 0);
            SetWindowTextW(g.status, text->c_str());
            return 0;
        }
        case WM_FINISHED: {
            std::unique_ptr<std::wstring> text(reinterpret_cast<std::wstring*>(lp));
            g.done = true;
            g.ok = wp != 0;
            SendMessageW(g.progress, PBM_SETPOS, g.ok ? 100 : 0, 0);
            SetWindowTextW(g.status, (g.ok ? *text : L"Setup could not finish.\r\n" + *text).c_str());
            SetWindowTextW(g.install, L"Close");
            EnableWindow(g.install, TRUE);
            ShowWindow(g.cancel, SW_HIDE);
            if (g.worker) { CloseHandle(g.worker); g.worker = nullptr; }
            return 0;
        }
        case WM_CLOSE:
            if (g.running && !g.done) return 0;
            DestroyWindow(hw);
            return 0;
        case WM_DESTROY: PostQuitMessage(0); return 0;
        default: break;
    }
    return DefWindowProcW(hw, msg, wp, lp);
}

std::vector<std::string> commandLine() {
    int n = 0;
    LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &n);
    std::vector<std::string> out;
    for (int i = 1; i < n; ++i) out.push_back(narrow(argv[i]));
    LocalFree(argv);
    return out;
}

void say(const wchar_t* text, UINT icon) { MessageBoxW(nullptr, text, L"Coyote Setup", MB_OK | icon); }

} // namespace

int WINAPI wWinMain(HINSTANCE inst, HINSTANCE, PWSTR, int show) {
    SetProcessDPIAware();
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    Options opt = parseArgs(commandLine());
    if (!opt.error.empty()) { say(widen(opt.error).c_str(), MB_ICONERROR); return 64; }
    if (opt.help) {
        say(L"Coyote Setup\n\n/S  silent install\n/D=<folder>  install location\n/components=core,studio,...  what to install\n/path=0|1  add bin to PATH\n/assoc=0|1  open .coy files with Coyote\n/uninstall  remove Coyote\n/repair  reinstall the installed components",
            MB_ICONINFORMATION);
        return 0;
    }
    if (opt.uninstall) {
        std::wstring msg;
        bool ok = runUninstall(msg);
        if (!opt.silent) say(msg.c_str(), ok ? MB_ICONINFORMATION : MB_ICONERROR);
        return ok ? 0 : 1;
    }
    g.source = exePath().parent_path();
    std::string text, err;
    if (!readFile(g.source / L"components.json", text)) { say(L"components.json was not found next to the setup program.", MB_ICONERROR); return 2; }
    if (!parseManifest(text, g.manifest, err)) { say((L"components.json is not valid: " + widen(err)).c_str(), MB_ICONERROR); return 2; }

    if (opt.silent) {
        std::set<std::string> want = opt.haveComponents ? opt.components : defaultSelection(g.manifest);
        std::vector<const Component*> sel;
        if (!resolveSelection(g.manifest, want, sel, err)) return 64;
        Job job;
        job.manifest = g.manifest;
        for (const Component* c : sel) job.chosen.push_back(*c);
        job.dir = opt.dir.empty() ? defaultDir() : fs::path(widen(opt.dir));
        job.source = g.source;
        job.addPath = opt.addToPath != 0;
        job.assoc = opt.assoc != 0;
        std::wstring msg;
        return runInstall(job, msg) ? 0 : 1;
    }

    INITCOMMONCONTROLSEX icc{sizeof icc, ICC_PROGRESS_CLASS | ICC_STANDARD_CLASSES};
    InitCommonControlsEx(&icc);
    HDC screen = GetDC(nullptr);
    g.dpi = GetDeviceCaps(screen, LOGPIXELSX);
    ReleaseDC(nullptr, screen);

    WNDCLASSEXW wc{};
    wc.cbSize = sizeof wc;
    wc.lpfnWndProc = wndProc;
    wc.hInstance = inst;
    wc.hCursor = LoadCursorW(nullptr, MAKEINTRESOURCEW(32512));
    wc.hbrBackground = nullptr;
    wc.lpszClassName = L"CoyoteSetupWindow";
    wc.hIcon = static_cast<HICON>(LoadImageW(nullptr, (g.source / L"coyote.ico").c_str(), IMAGE_ICON, 0, 0, LR_LOADFROMFILE | LR_DEFAULTSIZE));
    RegisterClassExW(&wc);

    std::wstring title = L"Coyote Setup";
    int h = 112 + 30 + static_cast<int>(g.manifest.components.size()) * 48 + 4 + 26 + static_cast<int>(g.manifest.tasks.size()) * 26 + 10 + 26 + 40 + 30 + 32 + 40;
    RECT rc{0, 0, S(628), S(h)};
    DWORD style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX;
    AdjustWindowRect(&rc, style, FALSE);
    HWND hw = CreateWindowExW(0, wc.lpszClassName, title.c_str(), style, CW_USEDEFAULT, CW_USEDEFAULT, rc.right - rc.left, rc.bottom - rc.top, nullptr, nullptr, inst, nullptr);
    if (!hw) return 3;
    if (!opt.dir.empty()) SetWindowTextW(g.dir, widen(opt.dir).c_str());
    ShowWindow(hw, show);
    UpdateWindow(hw);
    MSG m;
    while (GetMessageW(&m, nullptr, 0, 0) > 0) {
        if (!IsDialogMessageW(hw, &m)) {
            TranslateMessage(&m);
            DispatchMessageW(&m);
        }
    }
    return g.done && !g.ok ? 1 : 0;
}
