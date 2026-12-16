// The `ui` host module (permission "ui"): windows and controls for the Vision UI framework (library VisionUI).
//
// Two backends share one model (windows, controls, an event queue):
//   * Win32     - real top-level windows with native controls (STATIC, BUTTON, EDIT). Used on Windows unless the
//                 environment variable COYOTE_UI=headless is set.
//   * headless  - the same model without any screen. Used on every other system (and on Windows with COYOTE_UI=headless).
//                 Nothing is drawn; programs and tests drive it with ui.simClick / ui.simSetText / ui.simClose, and
//                 ui.nextEvent returns "quit" as soon as no event is pending, so a program ends by itself.
//
// Events are plain strings, fields separated by TAB:  click<TAB>control   change<TAB>control   close<TAB>window
//                                                    resize<TAB>window<TAB>width<TAB>height    quit
//                                                    focus<TAB>control   blur<TAB>control   dblclick<TAB>control   key<TAB>control<TAB>virtual-key-code
// All sizes in this API are device-independent pixels (96 dpi); the Win32 backend scales them to the real DPI.
#include <algorithm>
#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <deque>
#include <map>
#include <string>
#include <vector>

#include "host.hpp"

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <windowsx.h>
#include <commctrl.h>
#include <commdlg.h>
#include <shlobj.h>
#include <objidl.h>
#include <propidl.h>
#include <gdiplus.h>
#endif

namespace pvm {

namespace {

using Args = std::vector<Value>;

Sig sig(std::vector<Type> params, Type ret) {
    Sig s;
    s.params = std::move(params);
    s.ret = ret;
    return s;
}

void add(HostRegistry& r, const std::string& name, std::vector<Type> params, Type ret, std::function<Value(const Args&, HostContext&)> fn) {
    r.add(HostFunction{"ui." + name, sig(std::move(params), ret), "ui", std::move(fn)});
}

struct Ctl {
    int id = 0;
    int win = 0;
    std::string kind;  // label button textbox checkbox  memo password radio progress slider combobox listbox separator panel
    std::string text;
    bool visible = true, enabled = true, checked = false, readonly = false;
    int value = 0, minv = 0, maxv = 100;       // progress, slider: position in [minv, maxv]; combobox, listbox: the selected index (-1 = none)
    std::vector<std::string> items;             // combobox, listbox; table (cells separated by a tab); tree (leading tabs = depth); tabs (titles)
    std::vector<std::string> columns;           // table: "title\twidth" per column
    std::vector<void*> nodes;                   // tree (Windows): the HTREEITEM of every item
    std::vector<char> checks;                   // tree with check boxes: 0/1 per item
    std::string tooltip;                         // controlSetTooltip
    bool imageStretch = false;                   // image: stretch to the control instead of fitting inside (controlSetOption "imagestretch")
    bool checkboxes = false, hasContext = false; // controlSetOption: tree check boxes; the program shows its own context menu
    int x = 0, y = 0, w = 0, h = 0;
    // style (controlSetStyle): colors 0xRRGGBB or -1 = from the window theme; align 0 left 1 center 2 right; valign 0 top 1 middle
    int fontSize = 0, fg = -1, bg = -1, align = 0, valign = 0;
    bool bold = false;
#ifdef _WIN32
    HWND hwnd = nullptr;
    HFONT hfont = nullptr;  // own font when fontSize/bold are set (owned by the font cache)
    HBITMAP hbmp = nullptr; // image: the bitmap shown (owned by the control)
#endif
};

struct Win {
    int id = 0;
    std::string title;
    int w = 0, h = 0;      // client size in device-independent pixels
    bool shown = false;
    int bg = -1, fg = -1, accent = -1;  // 0xRRGGBB or -1 = system default
    std::string font;
    int fontSize = 0;
    std::string menu;       // the menu bar as given to windowSetMenu
    bool enabledWin = true; // windowSetEnabled (a modal dialog disables its owner)
#ifdef _WIN32
    HWND hwnd = nullptr;
    HMENU hmenu = nullptr;
    HACCEL haccel = nullptr;
    HFONT hfont = nullptr;
    HBRUSH bgBrush = nullptr;
    bool ownsFont = false;
    HWND tip = nullptr;     // the tooltip window of this window
#endif
};

std::map<int, Win> g_wins;
std::map<int, Ctl> g_ctls;
std::deque<std::string> g_events;
int g_nextWin = 1;
int g_nextCtl = 1000;  // control ids start high so they never clash with IDOK, IDCANCEL ...
[[maybe_unused]] bool g_suppress = false;  // true while the host itself changes a control (no "change" event)

[[maybe_unused]] bool isEdit(const std::string& k) { return k == "textbox" || k == "memo" || k == "password" || k == "number"; }
[[maybe_unused]] bool isCheck(const std::string& k) { return k == "checkbox" || k == "radio" || k == "toggle"; }

bool wantWin32() {
#ifdef _WIN32
    const char* e = std::getenv("COYOTE_UI");
    return !(e && std::string(e) == "headless");
#else
    return false;
#endif
}

Win& win(int id) {
    auto it = g_wins.find(id);
    if (it == g_wins.end()) throw HostError{"ui: there is no window with the handle " + std::to_string(id)};
    return it->second;
}

Ctl& ctl(int id) {
    auto it = g_ctls.find(id);
    if (it == g_ctls.end()) throw HostError{"ui: there is no control with the handle " + std::to_string(id)};
    return it->second;
}

void pushEvent(const std::string& e) { g_events.push_back(e); }

#ifdef _WIN32

std::wstring W(const std::string& s) {
    if (s.empty()) return std::wstring();
    int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
    std::wstring w(static_cast<size_t>(n), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), &w[0], n);
    return w;
}

std::string U8(const std::wstring& w) {
    if (w.empty()) return std::string();
    int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), nullptr, 0, nullptr, nullptr);
    std::string s(static_cast<size_t>(n), '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), &s[0], n, nullptr, nullptr);
    return s;
}

COLORREF rgb(int c) { return RGB((c >> 16) & 0xFF, (c >> 8) & 0xFF, c & 0xFF); }

const wchar_t* kClass = L"CoyoteVisionWindow";
bool g_classReady = false;
double g_scale = 1.0;

int px(int v) { return static_cast<int>(v * g_scale + (v >= 0 ? 0.5 : -0.5)); }
int dp(int v) { return static_cast<int>(v / g_scale + (v >= 0 ? 0.5 : -0.5)); }

std::map<int, HBRUSH> g_brushes;  // solid brushes by color, never freed (a handful per program)
HBRUSH brushFor(int color) {
    auto it = g_brushes.find(color);
    if (it != g_brushes.end()) return it->second;
    HBRUSH b = CreateSolidBrush(rgb(color));
    g_brushes[color] = b;
    return b;
}

Ctl* ctlOf(HWND child) {
    if (!child) return nullptr;
    auto it = g_ctls.find(GetDlgCtrlID(child));
    return it == g_ctls.end() ? nullptr : &it->second;
}

int winIdOf(HWND h) { return static_cast<int>(GetWindowLongPtrW(h, GWLP_USERDATA)); }

std::wstring windowText(HWND h) {
    int n = GetWindowTextLengthW(h);
    std::wstring w(static_cast<size_t>(n) + 1, L'\0');
    int got = GetWindowTextW(h, &w[0], n + 1);
    w.resize(static_cast<size_t>(got < 0 ? 0 : got));
    return w;
}

HFONT makeFont(const Win& w) {
    if (!w.font.empty() && w.fontSize > 0) {
        HDC dc = GetDC(nullptr);
        int dpi = GetDeviceCaps(dc, LOGPIXELSY);
        ReleaseDC(nullptr, dc);
        return CreateFontW(-MulDiv(w.fontSize, dpi, 72), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS,
                           CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH | FF_DONTCARE, W(w.font).c_str());
    }
    NONCLIENTMETRICSW ncm;
    ZeroMemory(&ncm, sizeof(ncm));
    ncm.cbSize = sizeof(ncm);
    if (SystemParametersInfoW(SPI_GETNONCLIENTMETRICS, sizeof(ncm), &ncm, 0)) return CreateFontIndirectW(&ncm.lfMessageFont);
    return static_cast<HFONT>(GetStockObject(DEFAULT_GUI_FONT));
}

std::map<std::string, HFONT> g_fonts;  // styled fonts by face|height|weight, never freed
HFONT styledFont(const Win& w, int sizePt, bool bold) {
    NONCLIENTMETRICSW ncm;
    ZeroMemory(&ncm, sizeof(ncm));
    ncm.cbSize = sizeof(ncm);
    SystemParametersInfoW(SPI_GETNONCLIENTMETRICS, sizeof(ncm), &ncm, 0);
    std::wstring face = w.font.empty() ? std::wstring(ncm.lfMessageFont.lfFaceName) : W(w.font);
    int pt = sizePt > 0 ? sizePt : w.fontSize;
    int height = ncm.lfMessageFont.lfHeight;
    if (pt > 0) {
        HDC dc = GetDC(nullptr);
        height = -MulDiv(pt, GetDeviceCaps(dc, LOGPIXELSY), 72);
        ReleaseDC(nullptr, dc);
    }
    const std::string key = U8(face) + "|" + std::to_string(height) + (bold ? "|b" : "|n");
    auto it = g_fonts.find(key);
    if (it != g_fonts.end()) return it->second;
    HFONT f = CreateFontW(height, 0, 0, 0, bold ? FW_BOLD : FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS,
                          CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH | FF_DONTCARE, face.c_str());
    g_fonts[key] = f;
    return f;
}

void applyFont(Win& w) {
    if (w.ownsFont && w.hfont) DeleteObject(w.hfont);
    w.hfont = makeFont(w);
    w.ownsFont = true;
    for (auto& kv : g_ctls)
        if (kv.second.win == w.id && kv.second.hwnd) {
            Ctl& c = kv.second;
            if (c.fontSize > 0 || c.bold) c.hfont = styledFont(w, c.fontSize, c.bold);
            SendMessageW(c.hwnd, WM_SETFONT, reinterpret_cast<WPARAM>(c.hfont ? c.hfont : w.hfont), TRUE);
        }
}


// ---- menus (Windows): spec lines "depth<TAB>id<TAB>text<TAB>shortcut<TAB>flags" (flags: s separator, d disabled, c checked) ----------
struct MenuLine { int depth = 0, id = 0; std::string text, shortcut, flags; };

std::vector<MenuLine> parseMenu(const std::string& spec) {
    std::vector<MenuLine> out;
    size_t from = 0;
    while (from <= spec.size()) {
        size_t nl = spec.find('\n', from);
        std::string line = spec.substr(from, nl == std::string::npos ? std::string::npos : nl - from);
        from = nl == std::string::npos ? spec.size() + 1 : nl + 1;
        if (line.empty()) continue;
        std::vector<std::string> f;
        size_t p = 0;
        for (;;) {
            size_t t = line.find('\t', p);
            f.push_back(line.substr(p, t == std::string::npos ? std::string::npos : t - p));
            if (t == std::string::npos) break;
            p = t + 1;
        }
        f.resize(5);
        MenuLine m;
        m.depth = std::atoi(f[0].c_str());
        m.id = std::atoi(f[1].c_str());
        m.text = f[2]; m.shortcut = f[3]; m.flags = f[4];
        out.push_back(m);
    }
    return out;
}

// "Ctrl+Shift+S", "F5", "Delete" -> ACCEL; false when the text is not a shortcut
bool parseAccel(const std::string& sc, ACCEL& a) {
    a.fVirt = FVIRTKEY; a.key = 0;
    size_t p = 0;
    for (;;) {
        size_t t = sc.find('+', p);
        std::string tok = sc.substr(p, t == std::string::npos ? std::string::npos : t - p);
        for (char& ch : tok) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
        if (t != std::string::npos) {
            if (tok == "ctrl" || tok == "control") a.fVirt |= FCONTROL; else if (tok == "shift") a.fVirt |= FSHIFT; else if (tok == "alt") a.fVirt |= FALT; else return false;
            p = t + 1;
            continue;
        }
        if (tok.size() == 1 && std::isalnum(static_cast<unsigned char>(tok[0]))) a.key = static_cast<WORD>(std::toupper(static_cast<unsigned char>(tok[0])));
        else if (tok.size() >= 2 && tok[0] == 'f' && std::isdigit(static_cast<unsigned char>(tok[1]))) { int n = std::atoi(tok.c_str() + 1); if (n < 1 || n > 24) return false; a.key = static_cast<WORD>(VK_F1 + n - 1); }
        else if (tok == "enter") a.key = VK_RETURN; else if (tok == "delete" || tok == "del") a.key = VK_DELETE; else if (tok == "esc" || tok == "escape") a.key = VK_ESCAPE;
        else if (tok == "insert") a.key = VK_INSERT; else if (tok == "home") a.key = VK_HOME; else if (tok == "end") a.key = VK_END; else if (tok == "space") a.key = VK_SPACE;
        else if (tok == "tab") a.key = VK_TAB; else if (tok == "backspace") a.key = VK_BACK; else if (tok == "pageup") a.key = VK_PRIOR; else if (tok == "pagedown") a.key = VK_NEXT;
        else return false;
        return true;
    }
}

HMENU buildMenuLevel(const std::vector<MenuLine>& m, size_t& i, int depth, std::vector<ACCEL>* acc, bool bar) {
    HMENU menu = bar ? CreateMenu() : CreatePopupMenu();
    while (i < m.size() && m[i].depth >= depth) {
        const MenuLine& it = m[i];
        if (it.depth > depth) { ++i; continue; }
        if (it.flags.find('s') != std::string::npos) { AppendMenuW(menu, MF_SEPARATOR, 0, nullptr); ++i; continue; }
        const bool kids = i + 1 < m.size() && m[i + 1].depth > depth;
        UINT f = MF_STRING;
        if (it.flags.find('d') != std::string::npos) f |= MF_GRAYED;
        if (it.flags.find('c') != std::string::npos) f |= MF_CHECKED;
        std::wstring label = W(it.text);
        if (!it.shortcut.empty()) label += L"\t" + W(it.shortcut);
        ++i;
        if (kids) {
            HMENU sub = buildMenuLevel(m, i, depth + 1, acc, false);
            AppendMenuW(menu, f | MF_POPUP, reinterpret_cast<UINT_PTR>(sub), label.c_str());
        } else {
            AppendMenuW(menu, f, static_cast<UINT_PTR>(40000 + it.id), label.c_str());
            ACCEL a;
            if (acc && !(f & MF_GRAYED) && !it.shortcut.empty() && parseAccel(it.shortcut, a)) { a.cmd = static_cast<WORD>(40000 + it.id); acc->push_back(a); }
        }
    }
    return menu;
}

// Subclass of the input controls: a key press becomes a "key" event (virtual-key code), then the control handles it as usual.
LRESULT CALLBACK keyProc(HWND h, UINT msg, WPARAM wp, LPARAM lp, UINT_PTR, DWORD_PTR) {
    if (msg == WM_KEYDOWN) {
        Ctl* c = ctlOf(h);
        if (c) pushEvent("key\t" + std::to_string(c->id) + "\t" + std::to_string(static_cast<int>(wp)));
    } else if (msg == WM_CONTEXTMENU) {
        Ctl* c = ctlOf(h);
        if (c && c->hasContext) {
            POINT pt = {GET_X_LPARAM(lp), GET_Y_LPARAM(lp)};
            if (lp == -1) GetCursorPos(&pt);
            pushEvent("context\t" + std::to_string(c->id) + "\t" + std::to_string(pt.x) + "\t" + std::to_string(pt.y));
            return 0;
        }
    } else if (msg == WM_NCDESTROY) {
        RemoveWindowSubclass(h, keyProc, 1);
    }
    return DefSubclassProc(h, msg, wp, lp);
}

LRESULT CALLBACK wndProc(HWND h, UINT msg, WPARAM wp, LPARAM lp) {
    int wid = winIdOf(h);
    auto wit = g_wins.find(wid);
    Win* w = wit == g_wins.end() ? nullptr : &wit->second;
    switch (msg) {
        case WM_COMMAND: {
            int cid = LOWORD(wp);
            int code = HIWORD(wp);
            if (!lp && (code == 0 || code == 1) && cid >= 40000) {  // a menu item or its accelerator
                pushEvent("menu\t" + std::to_string(wid) + "\t" + std::to_string(cid - 40000));
                return 0;
            }
            auto cit = g_ctls.find(cid);
            if (!lp || cit == g_ctls.end()) break;
            Ctl& c = cit->second;
            const std::string id = std::to_string(cid);
            // notification codes: focus 0x100/0x200 (EN_), 3/4 (CBN_), 4/5 (LBN_), 6/7 (BN_ with BS_NOTIFY)
            const bool setFocus = isEdit(c.kind) ? code == EN_SETFOCUS
                                  : c.kind == "combobox" ? code == CBN_SETFOCUS : c.kind == "listbox" ? code == LBN_SETFOCUS : code == 6;
            const bool killFocus = isEdit(c.kind) ? code == EN_KILLFOCUS
                                   : c.kind == "combobox" ? code == CBN_KILLFOCUS : c.kind == "listbox" ? code == LBN_KILLFOCUS : code == 7;
            if (c.kind == "label" || c.kind == "panel" || c.kind == "link") {
                if (code == STN_CLICKED) pushEvent("click\t" + id);
                else if (code == STN_DBLCLK) pushEvent("dblclick\t" + id);
            } else if (c.kind == "button" && code == BN_CLICKED) pushEvent("click\t" + id);
            else if ((c.kind == "checkbox" || c.kind == "toggle") && code == BN_CLICKED) {
                c.checked = SendMessageW(c.hwnd, BM_GETCHECK, 0, 0) == BST_CHECKED;
                pushEvent("change\t" + id);
                pushEvent("click\t" + id);
            } else if (c.kind == "radio" && code == BN_CLICKED) {
                pushEvent("change\t" + id);  // VisionUI checks this one and clears the rest of the group
                pushEvent("click\t" + id);
            } else if (isEdit(c.kind) && code == EN_CHANGE && !g_suppress) pushEvent("change\t" + id);
            else if (c.kind == "combobox" && code == CBN_SELCHANGE) {
                c.value = static_cast<int>(SendMessageW(c.hwnd, CB_GETCURSEL, 0, 0));
                pushEvent("change\t" + id);
            } else if (c.kind == "listbox" && code == LBN_SELCHANGE) {
                c.value = static_cast<int>(SendMessageW(c.hwnd, LB_GETCURSEL, 0, 0));
                pushEvent("change\t" + id);
            } else if (c.kind == "listbox" && code == LBN_DBLCLK) pushEvent("dblclick\t" + id);
            else if (c.kind == "button" && code == BN_DOUBLECLICKED) pushEvent("dblclick\t" + id);
            if (setFocus) pushEvent("focus\t" + id);
            if (killFocus) pushEvent("blur\t" + id);
            return 0;
        }
        case WM_CONTEXTMENU: {
            Ctl* cc = ctlOf(reinterpret_cast<HWND>(wp));
            if (cc && cc->hasContext) {
                POINT pt = {GET_X_LPARAM(lp), GET_Y_LPARAM(lp)};
                if (lp == -1) GetCursorPos(&pt);
                pushEvent("context\t" + std::to_string(cc->id) + "\t" + std::to_string(pt.x) + "\t" + std::to_string(pt.y));
                return 0;
            }
            break;
        }
        case WM_APP + 1: {  // a tree check box was clicked: wp = control, lp = item index (posted so the new state can be read)
            pushEvent("treecheck\t" + std::to_string(static_cast<int>(wp)) + "\t" + std::to_string(static_cast<int>(lp)));
            return 0;
        }
        case WM_NOTIFY: {  // a date picker changed
            const NMHDR* nh = reinterpret_cast<const NMHDR*>(lp);
            if (nh && nh->code == DTN_DATETIMECHANGE && !g_suppress) {  // date and time pickers
                auto it = g_ctls.find(static_cast<int>(nh->idFrom));
                if (it != g_ctls.end()) pushEvent("change\t" + std::to_string(it->first));
            } else if (nh) {
                auto it = g_ctls.find(static_cast<int>(nh->idFrom));
                if (it != g_ctls.end()) {
                    Ctl& c = it->second;
                    const std::string id = std::to_string(c.id);
                    if (c.kind == "table" && nh->code == LVN_ITEMCHANGED && !g_suppress) {
                        const NMLISTVIEW* lv = reinterpret_cast<const NMLISTVIEW*>(lp);
                        if ((lv->uChanged & LVIF_STATE) && (lv->uNewState & LVIS_SELECTED) && !(lv->uOldState & LVIS_SELECTED)) {
                            c.value = lv->iItem;
                            pushEvent("change\t" + id);
                        }
                    } else if (c.kind == "tree" && nh->code == TVN_SELCHANGEDW && !g_suppress) {
                        const NMTREEVIEWW* tv = reinterpret_cast<const NMTREEVIEWW*>(lp);
                        for (size_t i = 0; i < c.nodes.size(); ++i)
                            if (c.nodes[i] == tv->itemNew.hItem) { c.value = static_cast<int>(i); pushEvent("change\t" + id); break; }
                    } else if (c.kind == "tabs" && nh->code == TCN_SELCHANGE && !g_suppress) {
                        c.value = static_cast<int>(SendMessageW(c.hwnd, TCM_GETCURSEL, 0, 0));
                        pushEvent("change\t" + id);
                    } else if (c.kind == "tree" && c.checkboxes && nh->code == NM_CLICK) {
                        DWORD pos = GetMessagePos();
                        TVHITTESTINFO hti; ZeroMemory(&hti, sizeof(hti));
                        hti.pt.x = GET_X_LPARAM(pos); hti.pt.y = GET_Y_LPARAM(pos);
                        ScreenToClient(c.hwnd, &hti.pt);
                        SendMessageW(c.hwnd, TVM_HITTEST, 0, reinterpret_cast<LPARAM>(&hti));
                        if (hti.flags & TVHT_ONITEMSTATEICON)
                            for (size_t i = 0; i < c.nodes.size(); ++i)
                                if (c.nodes[i] == hti.hItem) { PostMessageW(h, WM_APP + 1, static_cast<WPARAM>(c.id), static_cast<LPARAM>(i)); break; }
                    } else if (c.kind == "tree" && c.checkboxes && nh->code == TVN_KEYDOWN && reinterpret_cast<const NMTVKEYDOWN*>(lp)->wVKey == VK_SPACE) {
                        HTREEITEM sel = reinterpret_cast<HTREEITEM>(SendMessageW(c.hwnd, TVM_GETNEXTITEM, TVGN_CARET, 0));
                        for (size_t i = 0; i < c.nodes.size(); ++i)
                            if (c.nodes[i] == sel) { PostMessageW(h, WM_APP + 1, static_cast<WPARAM>(c.id), static_cast<LPARAM>(i)); break; }
                    } else if ((c.kind == "table" || c.kind == "tree") && nh->code == NM_DBLCLK) pushEvent("dblclick\t" + id);
                }
            }
            return 0;
        }
        case WM_HSCROLL: {  // a slider moved
            Ctl* c = ctlOf(reinterpret_cast<HWND>(lp));
            if (c && c->kind == "slider") {
                c->value = static_cast<int>(SendMessageW(c->hwnd, TBM_GETPOS, 0, 0));
                pushEvent("change\t" + std::to_string(c->id));
            }
            return 0;
        }
        case WM_CTLCOLORSTATIC:
        case WM_CTLCOLORBTN: {
            HDC dc = reinterpret_cast<HDC>(wp);
            Ctl* c = ctlOf(reinterpret_cast<HWND>(lp));
            int fg = c && c->fg >= 0 ? c->fg : (w ? w->fg : -1);
            int bgc = c && c->bg >= 0 ? c->bg : (w ? w->bg : -1);
            if (fg >= 0) SetTextColor(dc, rgb(fg));
            if (bgc >= 0) {
                SetBkColor(dc, rgb(bgc));
                return reinterpret_cast<LRESULT>(brushFor(bgc));
            }
            break;
        }
        case WM_CTLCOLOREDIT: {
            Ctl* c = ctlOf(reinterpret_cast<HWND>(lp));
            int fg = c && c->fg >= 0 ? c->fg : (w ? w->fg : -1);
            if (fg >= 0) {
                HDC dc = reinterpret_cast<HDC>(wp);
                SetTextColor(dc, rgb(fg));
                SetBkColor(dc, RGB(255, 255, 255));
                return reinterpret_cast<LRESULT>(GetStockObject(WHITE_BRUSH));
            }
            break;
        }
        case WM_ERASEBKGND: {
            if (w && w->bgBrush) {
                RECT rc;
                GetClientRect(h, &rc);
                FillRect(reinterpret_cast<HDC>(wp), &rc, w->bgBrush);
                return 1;
            }
            break;
        }
        case WM_DRAWITEM: {
            const DRAWITEMSTRUCT* d = reinterpret_cast<const DRAWITEMSTRUCT*>(lp);
            if (d && d->CtlType == ODT_BUTTON && w) {
                Ctl* c = ctlOf(d->hwndItem);
                int baseInt = c && c->bg >= 0 ? c->bg : w->accent;
                if (baseInt < 0) break;
                const COLORREF base = rgb(baseInt);
                const bool light = (GetRValue(base) * 299 + GetGValue(base) * 587 + GetBValue(base) * 114) / 1000 > 200;
                COLORREF fill = base;
                COLORREF text = c && c->fg >= 0 ? rgb(c->fg) : (light ? RGB(33, 33, 33) : RGB(255, 255, 255));
                if (d->itemState & ODS_DISABLED) {
                    fill = RGB(226, 226, 226);
                    text = RGB(150, 150, 150);
                } else if (d->itemState & ODS_SELECTED) {
                    const int k = light ? 90 : 75;
                    fill = RGB(GetRValue(base) * k / 100, GetGValue(base) * k / 100, GetBValue(base) * k / 100);
                }
                // the window background shows in the rounded corners
                HBRUSH under = CreateSolidBrush(w->bg >= 0 ? rgb(w->bg) : GetSysColor(COLOR_BTNFACE));
                FillRect(d->hDC, &d->rcItem, under);
                DeleteObject(under);
                HBRUSH br = CreateSolidBrush(fill);
                HPEN pen = CreatePen(PS_SOLID, 1, light ? RGB(205, 205, 215) : fill);
                HGDIOBJ oldBrush = SelectObject(d->hDC, br);
                HGDIOBJ oldPen = SelectObject(d->hDC, pen);
                RoundRect(d->hDC, d->rcItem.left, d->rcItem.top, d->rcItem.right, d->rcItem.bottom, px(10), px(10));
                SelectObject(d->hDC, oldPen);
                SelectObject(d->hDC, oldBrush);
                DeleteObject(pen);
                DeleteObject(br);
                SetBkMode(d->hDC, TRANSPARENT);
                SetTextColor(d->hDC, text);
                HFONT useFont = c && c->hfont ? c->hfont : w->hfont;
                HGDIOBJ oldFont = useFont ? SelectObject(d->hDC, useFont) : nullptr;
                std::wstring t = windowText(d->hwndItem);
                RECT rc = d->rcItem;
                DrawTextW(d->hDC, t.c_str(), static_cast<int>(t.size()), &rc, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
                if (oldFont) SelectObject(d->hDC, oldFont);
                if (d->itemState & ODS_FOCUS) {
                    RECT f = d->rcItem;
                    InflateRect(&f, -4, -4);
                    DrawFocusRect(d->hDC, &f);
                }
                return TRUE;
            }
            break;
        }
        case WM_SIZE: {
            if (w && wp != SIZE_MINIMIZED) {
                w->w = dp(LOWORD(lp));
                w->h = dp(HIWORD(lp));
                // static labels keep their old pixels when they are resized or moved: erase and repaint every child
                RedrawWindow(h, nullptr, nullptr, RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN);
                pushEvent("resize\t" + std::to_string(wid) + "\t" + std::to_string(w->w) + "\t" + std::to_string(w->h));
            }
            return 0;
        }
        case WM_CLOSE:
            pushEvent("close\t" + std::to_string(wid));
            return 0;  // the program decides (ui.windowClose)
        case WM_DESTROY: {
            if (w) {
                for (auto it = g_ctls.begin(); it != g_ctls.end();) it = it->second.win == wid ? g_ctls.erase(it) : std::next(it);
                if (w->bgBrush) DeleteObject(w->bgBrush);
                if (w->ownsFont && w->hfont) DeleteObject(w->hfont);
                g_wins.erase(wid);
            }
            return 0;
        }
        default: break;
    }
    return DefWindowProcW(h, msg, wp, lp);
}

void ensureClass() {
    if (g_classReady) return;
    SetProcessDPIAware();
    HDC dc = GetDC(nullptr);
    g_scale = GetDeviceCaps(dc, LOGPIXELSX) / 96.0;
    ReleaseDC(nullptr, dc);
    INITCOMMONCONTROLSEX icc = {sizeof(icc), ICC_PROGRESS_CLASS | ICC_BAR_CLASSES | ICC_DATE_CLASSES | ICC_LISTVIEW_CLASSES | ICC_TREEVIEW_CLASSES | ICC_TAB_CLASSES};
    InitCommonControlsEx(&icc);
    WNDCLASSEXW wc;
    ZeroMemory(&wc, sizeof(wc));
    wc.cbSize = sizeof(wc);
    wc.style = CS_HREDRAW | CS_VREDRAW;  // a resize repaints the whole client area (otherwise old text stays behind)
    wc.lpfnWndProc = wndProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.hCursor = LoadCursorW(nullptr, MAKEINTRESOURCEW(32512));
    wc.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_WINDOW + 1);
    wc.lpszClassName = kClass;
    if (!RegisterClassExW(&wc)) throw HostError{"ui: RegisterClassEx failed (error " + std::to_string(GetLastError()) + ")"};
    g_classReady = true;
}

void pumpMessages() {
    MSG m;
    while (PeekMessageW(&m, nullptr, 0, 0, PM_REMOVE)) {
        HWND root = m.hwnd ? GetAncestor(m.hwnd, GA_ROOT) : nullptr;
        if (root) {
            auto wi = g_wins.find(winIdOf(root));
            if (wi != g_wins.end() && wi->second.haccel && TranslateAcceleratorW(root, wi->second.haccel, &m)) continue;
        }
        if (root && IsDialogMessageW(root, &m)) continue;
        TranslateMessage(&m);
        DispatchMessageW(&m);
    }
}

#endif  // _WIN32

// ---- host functions -------------------------------------------------------------------------------------------------

Value u_backend(const Args&, HostContext&) { return Value::ofString(wantWin32() ? "win32" : "headless"); }

Value u_windowCreate(const Args& a, HostContext&) {
    Win w;
    w.id = g_nextWin++;
    w.title = a[0].s;
    w.w = static_cast<int>(a[1].i);
    w.h = static_cast<int>(a[2].i);
    if (w.w < 1 || w.h < 1) throw HostError{"ui.windowCreate: the size must be positive"};
#ifdef _WIN32
    if (wantWin32()) {
        ensureClass();
        RECT rc = {0, 0, px(w.w), px(w.h)};
        AdjustWindowRectEx(&rc, WS_OVERLAPPEDWINDOW, FALSE, WS_EX_CONTROLPARENT);
        HWND h = CreateWindowExW(WS_EX_CONTROLPARENT, kClass, W(w.title).c_str(), WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT,
                                 rc.right - rc.left, rc.bottom - rc.top, nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
        if (!h) throw HostError{"ui.windowCreate: CreateWindowEx failed (error " + std::to_string(GetLastError()) + ")"};
        SetWindowLongPtrW(h, GWLP_USERDATA, static_cast<LONG_PTR>(w.id));
        w.hwnd = h;
        g_wins[w.id] = w;
        applyFont(g_wins[w.id]);
        return Value::ofInt(w.id);
    }
#endif
    int id = w.id;
    g_wins[id] = w;
    return Value::ofInt(id);
}

Value u_windowShow(const Args& a, HostContext&) {
    Win& w = win(static_cast<int>(a[0].i));
    w.shown = true;
#ifdef _WIN32
    if (w.hwnd) {
        ShowWindow(w.hwnd, SW_SHOW);
        UpdateWindow(w.hwnd);
    }
#endif
    return Value::none();
}

Value u_windowClose(const Args& a, HostContext&) {
    int id = static_cast<int>(a[0].i);
    Win& w = win(id);
#ifdef _WIN32
    if (w.hwnd) {
        DestroyWindow(w.hwnd);  // WM_DESTROY removes the window and its controls from the model
        return Value::none();
    }
#endif
    (void)w;
    for (auto it = g_ctls.begin(); it != g_ctls.end();) it = it->second.win == id ? g_ctls.erase(it) : std::next(it);
    g_wins.erase(id);
    return Value::none();
}

Value u_windowSetTitle(const Args& a, HostContext&) {
    Win& w = win(static_cast<int>(a[0].i));
    w.title = a[1].s;
#ifdef _WIN32
    if (w.hwnd) SetWindowTextW(w.hwnd, W(w.title).c_str());
#endif
    return Value::none();
}

// windowSetTheme(win, background, foreground, accent, fontName, fontSize): colors are 0xRRGGBB or -1 (system default).
// Call it before creating the controls: buttons become owner-drawn (flat, accent colored) only when an accent is set.
Value u_windowSetTheme(const Args& a, HostContext&) {
    Win& w = win(static_cast<int>(a[0].i));
    w.bg = static_cast<int>(a[1].i);
    w.fg = static_cast<int>(a[2].i);
    w.accent = static_cast<int>(a[3].i);
    w.font = a[4].s;
    w.fontSize = static_cast<int>(a[5].i);
#ifdef _WIN32
    if (w.hwnd) {
        if (w.bgBrush) { DeleteObject(w.bgBrush); w.bgBrush = nullptr; }
        if (w.bg >= 0) w.bgBrush = CreateSolidBrush(rgb(w.bg));
        applyFont(w);
        InvalidateRect(w.hwnd, nullptr, TRUE);
    }
#endif
    return Value::none();
}

Value u_windowClientSize(const Args& a, HostContext&) {
    Win& w = win(static_cast<int>(a[0].i));
    return Value::ofString(std::to_string(w.w) + " " + std::to_string(w.h));
}

#ifdef _WIN32
// image: loads the file named by the control's text (GDI+), scales it into the control (fit inside, or stretched) and shows it.
void refreshImage(Ctl& c) {
    if (!c.hwnd || c.kind != "image") return;
    static ULONG_PTR token = 0;
    if (!token) { Gdiplus::GdiplusStartupInput in; Gdiplus::GdiplusStartup(&token, &in, nullptr); }
    HBITMAP result = nullptr;
    if (!c.text.empty() && c.w > 0 && c.h > 0) {
        Gdiplus::Bitmap src(W(c.text).c_str());
        if (src.GetLastStatus() == Gdiplus::Ok && src.GetWidth() > 0 && src.GetHeight() > 0) {
            const int bw = px(c.w), bh = px(c.h);
            Gdiplus::Bitmap dst(bw, bh, PixelFormat32bppARGB);
            Gdiplus::Graphics g(&dst);
            g.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBicubic);
            int dw = bw, dh = bh, dx = 0, dy = 0;
            if (!c.imageStretch) {
                const double sc = std::min(static_cast<double>(bw) / src.GetWidth(), static_cast<double>(bh) / src.GetHeight());
                dw = std::max(1, static_cast<int>(src.GetWidth() * sc));
                dh = std::max(1, static_cast<int>(src.GetHeight() * sc));
                dx = (bw - dw) / 2;
                dy = (bh - dh) / 2;
            }
            g.DrawImage(&src, dx, dy, dw, dh);
            dst.GetHBITMAP(Gdiplus::Color(255, 255, 255, 255), &result);
        }
    }
    SendMessageW(c.hwnd, STM_SETIMAGE, IMAGE_BITMAP, reinterpret_cast<LPARAM>(result));
    if (c.hbmp) DeleteObject(c.hbmp);
    c.hbmp = result;
}
#endif

Value u_controlCreate(const Args& a, HostContext&) {
    Win& w = win(static_cast<int>(a[0].i));
    const std::string kind = a[1].s;
    static const char* kKinds[] = {"label", "button", "textbox", "checkbox", "memo", "password", "radio", "progress", "slider", "combobox", "listbox", "separator", "panel", "groupbox", "link", "toggle", "number", "datepicker", "timepicker", "table", "tree", "tabs", "image"};
    if (std::find_if(std::begin(kKinds), std::end(kKinds), [&](const char* k) { return kind == k; }) == std::end(kKinds))
        throw HostError{"ui.controlCreate: unknown control kind '" + kind + "' (label, button, textbox, checkbox, memo, password, radio, progress, slider, combobox, listbox, separator, panel, groupbox, link, toggle, number, datepicker, timepicker, table, tree, tabs, image)"};
    Ctl c;
    c.id = g_nextCtl++;
    c.win = w.id;
    c.kind = kind;
    c.text = a[2].s;
#ifdef _WIN32
    if (w.hwnd) {
        const wchar_t* cls = L"STATIC";
        DWORD style = WS_CHILD | WS_VISIBLE;
        if (kind == "label") style |= SS_LEFT | SS_NOPREFIX | SS_NOTIFY;  // SS_NOTIFY: labels can be clicked
        else if (kind == "panel") style |= SS_LEFT;
        else if (kind == "separator") style |= SS_ETCHEDHORZ;
        else if (kind == "link") style |= SS_LEFT | SS_NOPREFIX | SS_NOTIFY;
        else if (kind == "groupbox") { cls = L"BUTTON"; style |= BS_GROUPBOX; }
        else if (kind == "toggle") { cls = L"BUTTON"; style |= WS_TABSTOP | BS_AUTOCHECKBOX | BS_PUSHLIKE | BS_NOTIFY; }
        else if (kind == "number") { cls = L"EDIT"; style |= WS_TABSTOP | WS_BORDER | ES_AUTOHSCROLL | ES_NUMBER; }
        else if (kind == "datepicker") { cls = DATETIMEPICK_CLASSW; style |= WS_TABSTOP | DTS_SHORTDATEFORMAT; }
        else if (kind == "timepicker") { cls = DATETIMEPICK_CLASSW; style |= WS_TABSTOP | DTS_TIMEFORMAT | DTS_UPDOWN; }
        else if (kind == "button") { cls = L"BUTTON"; style |= WS_TABSTOP | BS_NOTIFY | (w.accent >= 0 ? BS_OWNERDRAW : BS_PUSHBUTTON); }
        else if (kind == "checkbox") { cls = L"BUTTON"; style |= WS_TABSTOP | BS_AUTOCHECKBOX | BS_NOTIFY; }
        else if (kind == "radio") { cls = L"BUTTON"; style |= WS_TABSTOP | BS_RADIOBUTTON | BS_NOTIFY; }  // the group is kept by VisionUI
        else if (kind == "progress") { cls = PROGRESS_CLASSW; style |= PBS_SMOOTH; }
        else if (kind == "slider") { cls = TRACKBAR_CLASSW; style |= WS_TABSTOP | TBS_HORZ | TBS_NOTICKS; }
        else if (kind == "combobox") { cls = L"COMBOBOX"; style |= WS_TABSTOP | WS_VSCROLL | CBS_DROPDOWNLIST; }
        else if (kind == "listbox") { cls = L"LISTBOX"; style |= WS_TABSTOP | WS_BORDER | WS_VSCROLL | LBS_NOTIFY | LBS_NOINTEGRALHEIGHT; }
        else if (kind == "table") { cls = WC_LISTVIEWW; style |= WS_TABSTOP | WS_BORDER | LVS_REPORT | LVS_SINGLESEL | LVS_SHOWSELALWAYS; }
        else if (kind == "tree") { cls = WC_TREEVIEWW; style |= WS_TABSTOP | WS_BORDER | TVS_HASBUTTONS | TVS_HASLINES | TVS_LINESATROOT | TVS_SHOWSELALWAYS; }
        else if (kind == "tabs") { cls = WC_TABCONTROLW; style |= WS_TABSTOP | WS_CLIPSIBLINGS; }
        else if (kind == "image") { style |= SS_BITMAP | SS_NOTIFY; }
        else if (kind == "memo") { cls = L"EDIT"; style |= WS_TABSTOP | WS_BORDER | WS_VSCROLL | ES_MULTILINE | ES_WANTRETURN | ES_AUTOVSCROLL; }
        else if (kind == "password") { cls = L"EDIT"; style |= WS_TABSTOP | WS_BORDER | ES_AUTOHSCROLL | ES_PASSWORD; }
        else { cls = L"EDIT"; style |= WS_TABSTOP | WS_BORDER | ES_AUTOHSCROLL; }
        HWND h = CreateWindowExW(0, cls, W(c.text).c_str(), style, 0, 0, 10, 10, w.hwnd, reinterpret_cast<HMENU>(static_cast<INT_PTR>(c.id)),
                                 GetModuleHandleW(nullptr), nullptr);
        if (!h) throw HostError{"ui.controlCreate: CreateWindowEx failed (error " + std::to_string(GetLastError()) + ")"};
        if (w.hfont) SendMessageW(h, WM_SETFONT, reinterpret_cast<WPARAM>(w.hfont), TRUE);
        c.hwnd = h;
        if (kind == "progress") SendMessageW(h, PBM_SETRANGE32, 0, 100);
        if (kind == "slider") SendMessageW(h, TBM_SETRANGE, TRUE, MAKELONG(0, 100));
        if (kind == "table") SendMessageW(h, LVM_SETEXTENDEDLISTVIEWSTYLE, 0, LVS_EX_FULLROWSELECT | LVS_EX_GRIDLINES | LVS_EX_DOUBLEBUFFER);
        if (kind == "datepicker") SendMessageW(h, DTM_SETFORMATW, 0, reinterpret_cast<LPARAM>(L"yyyy-MM-dd"));
        if (kind == "timepicker") SendMessageW(h, DTM_SETFORMATW, 0, reinterpret_cast<LPARAM>(L"HH:mm"));
        if (isEdit(kind) || kind == "combobox" || kind == "listbox" || kind == "button" || kind == "checkbox" || kind == "radio" || kind == "slider" || kind == "toggle" || kind == "number")
            SetWindowSubclass(h, keyProc, 1, 0);  // key events
    }
#endif
    g_ctls[c.id] = c;
    return Value::ofInt(c.id);
}

// controlSetStyle(ctl, fontSizePt, bold, foreground, background, align, valign): fontSize 0 = the window's font; colors 0xRRGGBB or
// -1 = the window's theme; align 0 left / 1 center / 2 right (label text); valign 1 = vertically centered (label). A button's
// background replaces the design's accent color (needs a window theme with an accent: only then are buttons owner-drawn).
Value u_controlSetStyle(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    c.fontSize = static_cast<int>(a[1].i);
    c.bold = a[2].i != 0;
    c.fg = static_cast<int>(a[3].i);
    c.bg = static_cast<int>(a[4].i);
    c.align = static_cast<int>(a[5].i);
    c.valign = static_cast<int>(a[6].i);
#ifdef _WIN32
    if (c.hwnd) {
        Win& w = win(c.win);
        if (c.fontSize > 0 || c.bold) c.hfont = styledFont(w, c.fontSize, c.bold);
        SendMessageW(c.hwnd, WM_SETFONT, reinterpret_cast<WPARAM>(c.hfont ? c.hfont : w.hfont), TRUE);
        if (c.kind == "label") {
            LONG_PTR st = GetWindowLongPtrW(c.hwnd, GWL_STYLE);
            st &= ~static_cast<LONG_PTR>(0x1F | SS_CENTERIMAGE);  // 0x1F = SS_TYPEMASK
            st |= c.align == 1 ? SS_CENTER : (c.align == 2 ? SS_RIGHT : SS_LEFT);
            if (c.valign == 1) st |= SS_CENTERIMAGE;
            SetWindowLongPtrW(c.hwnd, GWL_STYLE, st);
            SetWindowPos(c.hwnd, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED);
        }
        InvalidateRect(c.hwnd, nullptr, TRUE);
    }
#endif
    return Value::none();
}

// The style last given to a control: "fontSize bold foreground background align valign" (for tests).
Value u_controlStyle(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    return Value::ofString(std::to_string(c.fontSize) + " " + (c.bold ? "1" : "0") + " " + std::to_string(c.fg) + " " + std::to_string(c.bg) + " " +
                           std::to_string(c.align) + " " + std::to_string(c.valign));
}

Value u_controlSetText(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    c.text = a[1].s;
#ifdef _WIN32
    if (c.hwnd) {
        g_suppress = true;
        int yy = 0, mm = 0, dd = 0;
        if (c.kind == "datepicker") {
            if (std::sscanf(c.text.c_str(), "%d-%d-%d", &yy, &mm, &dd) == 3) {
                SYSTEMTIME st{};
                st.wYear = static_cast<WORD>(yy); st.wMonth = static_cast<WORD>(mm); st.wDay = static_cast<WORD>(dd);
                SendMessageW(c.hwnd, DTM_SETSYSTEMTIME, GDT_VALID, reinterpret_cast<LPARAM>(&st));
            }
        } else if (c.kind == "timepicker") {
            int hh = 0, mi = 0;
            if (std::sscanf(c.text.c_str(), "%d:%d", &hh, &mi) == 2) {
                SYSTEMTIME st{};
                GetLocalTime(&st);
                st.wHour = static_cast<WORD>(hh); st.wMinute = static_cast<WORD>(mi); st.wSecond = 0; st.wMilliseconds = 0;
                SendMessageW(c.hwnd, DTM_SETSYSTEMTIME, GDT_VALID, reinterpret_cast<LPARAM>(&st));
            }
        } else if (c.kind == "image") refreshImage(c);
        else SetWindowTextW(c.hwnd, W(c.text).c_str());
        g_suppress = false;
    }
#endif
    return Value::none();
}

Value u_controlGetText(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
#ifdef _WIN32
    if (c.hwnd) c.text = U8(windowText(c.hwnd));
#endif
    return Value::ofString(c.text);
}

Value u_controlSetVisible(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    c.visible = a[1].i != 0;
#ifdef _WIN32
    if (c.hwnd) ShowWindow(c.hwnd, c.visible ? SW_SHOW : SW_HIDE);
#endif
    return Value::none();
}

Value u_controlGetVisible(const Args& a, HostContext&) { return Value::ofBool(ctl(static_cast<int>(a[0].i)).visible); }

Value u_controlSetEnabled(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    c.enabled = a[1].i != 0;
#ifdef _WIN32
    if (c.hwnd) EnableWindow(c.hwnd, c.enabled ? TRUE : FALSE);
#endif
    return Value::none();
}

Value u_controlGetEnabled(const Args& a, HostContext&) { return Value::ofBool(ctl(static_cast<int>(a[0].i)).enabled); }

Value u_controlSetChecked(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    c.checked = a[1].i != 0;
#ifdef _WIN32
    if (c.hwnd && isCheck(c.kind)) SendMessageW(c.hwnd, BM_SETCHECK, c.checked ? BST_CHECKED : BST_UNCHECKED, 0);
#endif
    return Value::none();
}

Value u_controlGetChecked(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
#ifdef _WIN32
    if (c.hwnd && isCheck(c.kind)) c.checked = SendMessageW(c.hwnd, BM_GETCHECK, 0, 0) == BST_CHECKED;
#endif
    return Value::ofBool(c.checked);
}

Value u_controlSetBounds(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    c.x = static_cast<int>(a[1].i);
    c.y = static_cast<int>(a[2].i);
    c.w = static_cast<int>(a[3].i);
    c.h = static_cast<int>(a[4].i);
#ifdef _WIN32
    if (c.hwnd) {
        // the old area belongs to the parent again and the control must redraw all of itself (a centered label moves its text)
        HWND parent = GetParent(c.hwnd);
        RECT old;
        GetWindowRect(c.hwnd, &old);
        MapWindowPoints(nullptr, parent, reinterpret_cast<POINT*>(&old), 2);
        // a combo box's height includes its drop-down list
        MoveWindow(c.hwnd, px(c.x), px(c.y), px(c.w), px(c.h) + (c.kind == "combobox" ? px(220) : 0), TRUE);
        InvalidateRect(parent, &old, TRUE);
        RedrawWindow(c.hwnd, nullptr, nullptr, RDW_INVALIDATE | RDW_ERASE | RDW_FRAME);
        if (c.kind == "image") refreshImage(c);
    }
#endif
    return Value::none();
}

// The bounds last given to a control: "x y width height" (for tests and layout checks).
Value u_controlBounds(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    return Value::ofString(std::to_string(c.x) + " " + std::to_string(c.y) + " " + std::to_string(c.w) + " " + std::to_string(c.h));
}

// nextEvent(waitMs): the next event, or "" when none arrived within waitMs (-1 = wait forever); "quit" when no window is open
// (headless: when no event is pending).
Value u_nextEvent(const Args& a, HostContext&) {
    long long waitMs = a[0].i;
#ifdef _WIN32
    if (wantWin32()) {
        ULONGLONG deadline = waitMs > 0 ? GetTickCount64() + static_cast<ULONGLONG>(waitMs) : 0;
        for (;;) {
            pumpMessages();
            if (!g_events.empty()) {
                std::string e = g_events.front();
                g_events.pop_front();
                return Value::ofString(e);
            }
            if (g_wins.empty()) return Value::ofString("quit");
            if (waitMs == 0) return Value::ofString("");
            DWORD t = INFINITE;
            if (waitMs > 0) {
                ULONGLONG now = GetTickCount64();
                if (now >= deadline) return Value::ofString("");
                t = static_cast<DWORD>(deadline - now);
            }
            MsgWaitForMultipleObjects(0, nullptr, FALSE, t, QS_ALLINPUT);
        }
    }
#endif
    (void)waitMs;
    if (g_events.empty()) return Value::ofString("quit");
    std::string e = g_events.front();
    g_events.pop_front();
    return Value::ofString(e);
}


// ---- value / range / items (progress, slider, combobox, listbox), read-only, more simulation ------------------------------------

Value u_controlSetRange(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    c.minv = static_cast<int>(a[1].i);
    c.maxv = static_cast<int>(a[2].i);
    if (c.maxv < c.minv) c.maxv = c.minv;
    c.value = std::max(c.minv, std::min(c.maxv, c.value));
#ifdef _WIN32
    if (c.hwnd && c.kind == "progress") SendMessageW(c.hwnd, PBM_SETRANGE32, c.minv, c.maxv);
    if (c.hwnd && c.kind == "slider") SendMessageW(c.hwnd, TBM_SETRANGE, TRUE, MAKELONG(c.minv, c.maxv));
#endif
    return Value::none();
}

// progress, slider: the position (clamped to the range); combobox, listbox: the selected index (-1 = none)
Value u_controlSetValue(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    int v = static_cast<int>(a[1].i);
    if (c.kind == "progress" || c.kind == "slider") v = std::max(c.minv, std::min(c.maxv, v));
    else v = std::max(-1, std::min(static_cast<int>(c.items.size()) - 1, v));
    c.value = v;
#ifdef _WIN32
    if (c.hwnd) {
        if (c.kind == "progress") SendMessageW(c.hwnd, PBM_SETPOS, v, 0);
        else if (c.kind == "slider") SendMessageW(c.hwnd, TBM_SETPOS, TRUE, v);
        else if (c.kind == "combobox") SendMessageW(c.hwnd, CB_SETCURSEL, v, 0);
        else if (c.kind == "listbox") SendMessageW(c.hwnd, LB_SETCURSEL, v, 0);
        else if (c.kind == "tabs") { g_suppress = true; SendMessageW(c.hwnd, TCM_SETCURSEL, v, 0); g_suppress = false; }
        else if (c.kind == "table") {
            g_suppress = true;
            LVITEMW it; ZeroMemory(&it, sizeof(it));
            it.stateMask = LVIS_SELECTED | LVIS_FOCUSED; it.state = 0;
            SendMessageW(c.hwnd, LVM_SETITEMSTATE, static_cast<WPARAM>(-1), reinterpret_cast<LPARAM>(&it));
            if (v >= 0) { it.state = LVIS_SELECTED | LVIS_FOCUSED; SendMessageW(c.hwnd, LVM_SETITEMSTATE, v, reinterpret_cast<LPARAM>(&it)); }
            g_suppress = false;
        } else if (c.kind == "tree") {
            g_suppress = true;
            if (v >= 0 && v < static_cast<int>(c.nodes.size())) SendMessageW(c.hwnd, TVM_SELECTITEM, TVGN_CARET, reinterpret_cast<LPARAM>(c.nodes[static_cast<size_t>(v)]));
            g_suppress = false;
        }
    }
#endif
    return Value::none();
}

Value u_controlGetValue(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
#ifdef _WIN32
    if (c.hwnd) {
        if (c.kind == "slider") c.value = static_cast<int>(SendMessageW(c.hwnd, TBM_GETPOS, 0, 0));
        else if (c.kind == "combobox") c.value = static_cast<int>(SendMessageW(c.hwnd, CB_GETCURSEL, 0, 0));
        else if (c.kind == "listbox") c.value = static_cast<int>(SendMessageW(c.hwnd, LB_GETCURSEL, 0, 0));
        else if (c.kind == "tabs") c.value = static_cast<int>(SendMessageW(c.hwnd, TCM_GETCURSEL, 0, 0));
        else if (c.kind == "table") c.value = static_cast<int>(SendMessageW(c.hwnd, LVM_GETNEXTITEM, static_cast<WPARAM>(-1), LVNI_SELECTED));
    }
#endif
    return Value::ofInt(c.value);
}

// controlSetItems(ctl, "a\nb\nc"): replaces the entries of a combobox or listbox; the selection is cleared.
Value u_controlSetItems(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    c.items.clear();
    const std::string& s = a[1].s;
    if (!s.empty()) {
        size_t from = 0;
        for (;;) {
            size_t nl = s.find('\n', from);
            c.items.push_back(s.substr(from, nl == std::string::npos ? std::string::npos : nl - from));
            if (nl == std::string::npos) break;
            from = nl + 1;
        }
    }
    c.value = -1;
#ifdef _WIN32
    if (c.hwnd) {
        const UINT reset = c.kind == "combobox" ? CB_RESETCONTENT : LB_RESETCONTENT, addStr = c.kind == "combobox" ? CB_ADDSTRING : LB_ADDSTRING;
        if (c.kind == "combobox" || c.kind == "listbox") {
            SendMessageW(c.hwnd, reset, 0, 0);
            for (const std::string& it : c.items) SendMessageW(c.hwnd, addStr, 0, reinterpret_cast<LPARAM>(W(it).c_str()));
        } else if (c.kind == "tabs") {
            g_suppress = true;
            SendMessageW(c.hwnd, TCM_DELETEALLITEMS, 0, 0);
            for (size_t i = 0; i < c.items.size(); ++i) {
                std::wstring t = W(c.items[i]);
                TCITEMW ti; ZeroMemory(&ti, sizeof(ti));
                ti.mask = TCIF_TEXT; ti.pszText = const_cast<wchar_t*>(t.c_str());
                SendMessageW(c.hwnd, TCM_INSERTITEMW, i, reinterpret_cast<LPARAM>(&ti));
            }
            if (!c.items.empty()) { SendMessageW(c.hwnd, TCM_SETCURSEL, 0, 0); c.value = 0; }
            g_suppress = false;
        } else if (c.kind == "table") {
            g_suppress = true;
            SendMessageW(c.hwnd, LVM_DELETEALLITEMS, 0, 0);
            for (size_t r = 0; r < c.items.size(); ++r) {
                size_t from = 0, col = 0;
                const std::string& row = c.items[r];
                for (;;) {
                    size_t tb = row.find('\t', from);
                    std::wstring cell = W(row.substr(from, tb == std::string::npos ? std::string::npos : tb - from));
                    LVITEMW li; ZeroMemory(&li, sizeof(li));
                    li.mask = LVIF_TEXT; li.iItem = static_cast<int>(r); li.iSubItem = static_cast<int>(col); li.pszText = const_cast<wchar_t*>(cell.c_str());
                    if (col == 0) SendMessageW(c.hwnd, LVM_INSERTITEMW, 0, reinterpret_cast<LPARAM>(&li));
                    else SendMessageW(c.hwnd, LVM_SETITEMW, 0, reinterpret_cast<LPARAM>(&li));
                    if (tb == std::string::npos) break;
                    from = tb + 1; ++col;
                }
            }
            g_suppress = false;
        } else if (c.kind == "tree") {
            g_suppress = true;
            SendMessageW(c.hwnd, TVM_DELETEITEM, 0, reinterpret_cast<LPARAM>(TVI_ROOT));
            c.nodes.clear();
            c.checks.assign(c.items.size(), 0);
            std::vector<void*> stack;  // the last node of every depth
            for (const std::string& raw : c.items) {
                size_t depth = 0;
                while (depth < raw.size() && raw[depth] == '\t') ++depth;
                if (depth > stack.size()) depth = stack.size();
                stack.resize(depth);
                std::wstring t = W(raw.substr(raw.find_first_not_of('\t') == std::string::npos ? raw.size() : raw.find_first_not_of('\t')));
                TVINSERTSTRUCTW ins; ZeroMemory(&ins, sizeof(ins));
                ins.hParent = depth == 0 ? TVI_ROOT : reinterpret_cast<HTREEITEM>(stack[depth - 1]);
                ins.hInsertAfter = TVI_LAST;
                ins.item.mask = TVIF_TEXT; ins.item.pszText = const_cast<wchar_t*>(t.c_str());
                HTREEITEM hi = reinterpret_cast<HTREEITEM>(SendMessageW(c.hwnd, TVM_INSERTITEMW, 0, reinterpret_cast<LPARAM>(&ins)));
                stack.push_back(hi);
                c.nodes.push_back(hi);
            }
            for (void* n : c.nodes) SendMessageW(c.hwnd, TVM_EXPAND, TVE_EXPAND, reinterpret_cast<LPARAM>(n));
            g_suppress = false;
        }
    }
#endif
    return Value::none();
}

// controlSetColumns(ctl, "Name\t120\nAge\t60"): the columns of a table (title, width in pixels per line)
Value u_controlSetColumns(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    c.columns.clear();
    const std::string& s = a[1].s;
    if (!s.empty()) {
        size_t from = 0;
        for (;;) {
            size_t nl = s.find('\n', from);
            c.columns.push_back(s.substr(from, nl == std::string::npos ? std::string::npos : nl - from));
            if (nl == std::string::npos) break;
            from = nl + 1;
        }
    }
#ifdef _WIN32
    if (c.hwnd && c.kind == "table") {
        while (SendMessageW(c.hwnd, LVM_DELETECOLUMN, 0, 0)) {}
        for (size_t i = 0; i < c.columns.size(); ++i) {
            const std::string& d = c.columns[i];
            size_t tb = d.find('\t');
            std::wstring title = W(d.substr(0, tb));
            LVCOLUMNW lc; ZeroMemory(&lc, sizeof(lc));
            lc.mask = LVCF_TEXT | LVCF_WIDTH; lc.pszText = const_cast<wchar_t*>(title.c_str());
            lc.cx = tb == std::string::npos ? 100 : px(std::atoi(d.c_str() + tb + 1));
            SendMessageW(c.hwnd, LVM_INSERTCOLUMNW, i, reinterpret_cast<LPARAM>(&lc));
        }
    }
#endif
    return Value::none();
}

Value u_controlColumnCount(const Args& a, HostContext&) { return Value::ofInt(static_cast<long long>(ctl(static_cast<int>(a[0].i)).columns.size())); }

Value u_controlItemCount(const Args& a, HostContext&) { return Value::ofInt(static_cast<long long>(ctl(static_cast<int>(a[0].i)).items.size())); }

Value u_controlItem(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    const long long i = a[1].i;
    return Value::ofString(i >= 0 && i < static_cast<long long>(c.items.size()) ? c.items[static_cast<size_t>(i)] : std::string());
}

Value u_controlSetReadOnly(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    c.readonly = a[1].i != 0;
#ifdef _WIN32
    if (c.hwnd && isEdit(c.kind)) SendMessageW(c.hwnd, EM_SETREADONLY, c.readonly ? TRUE : FALSE, 0);
#endif
    return Value::none();
}

Value u_controlFocus(const Args& a, HostContext&) {
#ifdef _WIN32
    Ctl& c = ctl(static_cast<int>(a[0].i));
    if (c.hwnd) SetFocus(c.hwnd);
#else
    (void)a;
#endif
    return Value::none();
}

// simSelect(ctl, value): as if the user moved a slider or picked an entry
Value u_simSelect(const Args& a, HostContext& ctx) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    if (!c.enabled || !c.visible) return Value::none();
    u_controlSetValue(a, ctx);
    pushEvent("change\t" + std::to_string(c.id));
    return Value::none();
}

// simEvent(ctl, kind, arg): focus, blur, dblclick, key (arg = virtual-key code, e.g. 13 = Enter)
Value u_simEvent(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    const std::string& k = a[1].s;
    if (k != "focus" && k != "blur" && k != "dblclick" && k != "key") throw HostError{"ui.simEvent: unknown event '" + k + "' (focus, blur, dblclick, key)"};
    if (!c.enabled || !c.visible) return Value::none();
    pushEvent(k + "\t" + std::to_string(c.id) + (k == "key" ? "\t" + std::to_string(a[2].i) : std::string()));
    return Value::none();
}



// ---- menus, context menus, modal windows, tree check boxes (1.15) ----------------------------------------------------------------

std::deque<int> g_menuAnswers;  // headless: the entries menuPopup returns (-1 = dismissed when empty)

// windowSetMenu(win, spec): the menu bar. Spec lines: depth TAB id TAB text TAB shortcut TAB flags. "" removes the menu.
Value u_windowSetMenu(const Args& a, HostContext&) {
    Win& w = win(static_cast<int>(a[0].i));
    w.menu = a[1].s;
#ifdef _WIN32
    if (w.hwnd) {
        if (w.haccel) { DestroyAcceleratorTable(w.haccel); w.haccel = nullptr; }
        HMENU old = w.hmenu;
        w.hmenu = nullptr;
        if (!w.menu.empty()) {
            std::vector<MenuLine> m = parseMenu(w.menu);
            std::vector<ACCEL> acc;
            size_t i = 0;
            w.hmenu = buildMenuLevel(m, i, 0, &acc, true);
            if (!acc.empty()) w.haccel = CreateAcceleratorTableW(acc.data(), static_cast<int>(acc.size()));
        }
        SetMenu(w.hwnd, w.hmenu);
        if (old) DestroyMenu(old);
        if ((old == nullptr) != (w.hmenu == nullptr)) {  // the menu bar takes client height: grow or shrink the window to keep the client size
            RECT rc = {0, 0, px(w.w), px(w.h)};
            AdjustWindowRectEx(&rc, WS_OVERLAPPEDWINDOW, w.hmenu != nullptr, WS_EX_CONTROLPARENT);
            SetWindowPos(w.hwnd, nullptr, 0, 0, rc.right - rc.left, rc.bottom - rc.top, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
        }
        DrawMenuBar(w.hwnd);
    }
#endif
    return Value::none();
}

// menuPopup(win, spec, x, y): shows a context menu at the screen position (x < 0: at the mouse) and returns the chosen id, or -1.
Value u_menuPopup(const Args& a, HostContext&) {
    Win& w = win(static_cast<int>(a[0].i));
#ifdef _WIN32
    if (w.hwnd) {
        std::vector<MenuLine> m = parseMenu(a[1].s);
        size_t i = 0;
        HMENU pm = buildMenuLevel(m, i, 0, nullptr, false);
        POINT pt = {static_cast<LONG>(a[2].i), static_cast<LONG>(a[3].i)};
        if (a[2].i < 0) GetCursorPos(&pt);
        SetForegroundWindow(w.hwnd);
        int cmd = static_cast<int>(TrackPopupMenu(pm, TPM_RETURNCMD | TPM_RIGHTBUTTON, pt.x, pt.y, 0, w.hwnd, nullptr));
        DestroyMenu(pm);
        return Value::ofInt(cmd >= 40000 ? cmd - 40000 : -1);
    }
#endif
    (void)w;
    if (g_menuAnswers.empty()) return Value::ofInt(-1);
    int id = g_menuAnswers.front();
    g_menuAnswers.pop_front();
    return Value::ofInt(id);
}

// windowSetEnabled(win, enabled): a modal dialog disables its owner while it is open.
Value u_windowSetEnabled(const Args& a, HostContext&) {
    Win& w = win(static_cast<int>(a[0].i));
    w.enabledWin = a[1].i != 0;
#ifdef _WIN32
    if (w.hwnd) {
        EnableWindow(w.hwnd, w.enabledWin ? TRUE : FALSE);
        if (w.enabledWin) SetForegroundWindow(w.hwnd);
    }
#endif
    return Value::none();
}

// controlSetTooltip(ctl, text): the text shown when the mouse rests on the control ("" removes it).
Value u_controlSetTooltip(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    c.tooltip = a[1].s;
#ifdef _WIN32
    if (c.hwnd) {
        Win& w = win(c.win);
        if (!w.tip) {
            w.tip = CreateWindowExW(WS_EX_TOPMOST, TOOLTIPS_CLASSW, nullptr, WS_POPUP | TTS_ALWAYSTIP | TTS_NOPREFIX, CW_USEDEFAULT, CW_USEDEFAULT,
                                    CW_USEDEFAULT, CW_USEDEFAULT, w.hwnd, nullptr, GetModuleHandleW(nullptr), nullptr);
        }
        if (w.tip) {
            std::wstring ws = W(c.tooltip);
            TOOLINFOW ti{};
            ti.cbSize = sizeof(ti);
            ti.uFlags = TTF_IDISHWND | TTF_SUBCLASS;
            ti.hwnd = w.hwnd;
            ti.uId = reinterpret_cast<UINT_PTR>(c.hwnd);
            ti.lpszText = ws.data();
            SendMessageW(w.tip, TTM_DELTOOLW, 0, reinterpret_cast<LPARAM>(&ti));
            if (!ws.empty()) SendMessageW(w.tip, TTM_ADDTOOLW, 0, reinterpret_cast<LPARAM>(&ti));
        }
    }
#endif
    return Value::none();
}

Value u_controlTooltip(const Args& a, HostContext&) { return Value::ofString(ctl(static_cast<int>(a[0].i)).tooltip); }

// windowReset(win): removes every control and the menu of a window (hot reload builds the controls again).
Value u_windowReset(const Args& a, HostContext& ctx) {
    const int id = static_cast<int>(a[0].i);
    Win& w = win(id);
    std::vector<int> ids;
    for (auto& kv : g_ctls) if (kv.second.win == id) ids.push_back(kv.first);
    for (int i : ids) {
#ifdef _WIN32
        Ctl& c = g_ctls[i];
        if (c.hwnd) DestroyWindow(c.hwnd);
        if (c.hbmp) DeleteObject(c.hbmp);
#endif
        g_ctls.erase(i);
    }
#ifdef _WIN32
    if (w.tip) { DestroyWindow(w.tip); w.tip = nullptr; }
#endif
    Args none{a[0], Value::ofString("")};
    u_windowSetMenu(none, ctx);
    (void)w;
    return Value::none();
}

// controlSetOption(ctl, name, value): "checkboxes" (tree: a check box on every node), "context" (the control reports a "context" event
// instead of showing its own menu).
Value u_controlSetOption(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    const std::string& name = a[1].s;
    const bool on = a[2].i != 0;
    if (name == "checkboxes") {
        if (c.kind != "tree") throw HostError{"ui.controlSetOption: check boxes belong to a tree"};
        c.checkboxes = on;
#ifdef _WIN32
        if (c.hwnd) {
            LONG_PTR st = GetWindowLongPtrW(c.hwnd, GWL_STYLE);
            SetWindowLongPtrW(c.hwnd, GWL_STYLE, st & ~static_cast<LONG_PTR>(TVS_CHECKBOXES));  // off and on again: the state images are only set up then
            if (on) SetWindowLongPtrW(c.hwnd, GWL_STYLE, st | TVS_CHECKBOXES);
        }
#endif
    } else if (name == "context") {
        c.hasContext = on;
    } else if (name == "imagestretch") {
        c.imageStretch = on;
#ifdef _WIN32
        refreshImage(c);
#endif
    } else {
        throw HostError{"ui.controlSetOption: unknown option '" + name + "' (checkboxes, context, imagestretch)"};
    }
    return Value::none();
}

Value u_treeChecked(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    size_t i = static_cast<size_t>(a[1].i);
    if (a[1].i < 0 || i >= c.items.size()) return Value::ofBool(false);
#ifdef _WIN32
    if (c.hwnd && i < c.nodes.size() && c.checkboxes) {
        TVITEMW it; ZeroMemory(&it, sizeof(it));
        it.mask = TVIF_STATE | TVIF_HANDLE; it.hItem = reinterpret_cast<HTREEITEM>(c.nodes[i]); it.stateMask = TVIS_STATEIMAGEMASK;
        SendMessageW(c.hwnd, TVM_GETITEMW, 0, reinterpret_cast<LPARAM>(&it));
        c.checks[i] = ((it.state >> 12) == 2) ? 1 : 0;
    }
#endif
    return Value::ofBool(i < c.checks.size() && c.checks[i] != 0);
}

Value u_treeSetChecked(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    size_t i = static_cast<size_t>(a[1].i);
    if (a[1].i < 0 || i >= c.items.size()) return Value::none();
    if (c.checks.size() < c.items.size()) c.checks.resize(c.items.size(), 0);
    c.checks[i] = a[2].i != 0 ? 1 : 0;
#ifdef _WIN32
    if (c.hwnd && i < c.nodes.size() && c.checkboxes) {
        TVITEMW it; ZeroMemory(&it, sizeof(it));
        it.mask = TVIF_STATE | TVIF_HANDLE; it.hItem = reinterpret_cast<HTREEITEM>(c.nodes[i]); it.stateMask = TVIS_STATEIMAGEMASK;
        it.state = INDEXTOSTATEIMAGEMASK(c.checks[i] ? 2 : 1);
        g_suppress = true;
        SendMessageW(c.hwnd, TVM_SETITEMW, 0, reinterpret_cast<LPARAM>(&it));
        g_suppress = false;
    }
#endif
    return Value::none();
}

// Simulation: act as if the user had picked a menu entry / answered the next context menu / right-clicked / ticked a tree node.
Value u_simMenu(const Args& a, HostContext&) {
    win(static_cast<int>(a[0].i));
    pushEvent("menu\t" + std::to_string(a[0].i) + "\t" + std::to_string(a[1].i));
    return Value::none();
}
Value u_simMenuAnswer(const Args& a, HostContext&) {
    g_menuAnswers.push_back(static_cast<int>(a[0].i));
    return Value::none();
}
Value u_simContext(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    if (!c.enabled || !c.visible) return Value::none();
    pushEvent("context\t" + std::to_string(c.id) + "\t0\t0");
    return Value::none();
}
Value u_simTreeCheck(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    size_t i = static_cast<size_t>(a[1].i);
    if (!c.checkboxes || a[1].i < 0 || i >= c.items.size()) return Value::none();
    if (c.checks.size() < c.items.size()) c.checks.resize(c.items.size(), 0);
    c.checks[i] = c.checks[i] ? 0 : 1;
#ifdef _WIN32
    if (c.hwnd && i < c.nodes.size()) {
        TVITEMW it; ZeroMemory(&it, sizeof(it));
        it.mask = TVIF_STATE | TVIF_HANDLE; it.hItem = reinterpret_cast<HTREEITEM>(c.nodes[i]); it.stateMask = TVIS_STATEIMAGEMASK;
        it.state = INDEXTOSTATEIMAGEMASK(c.checks[i] ? 2 : 1);
        SendMessageW(c.hwnd, TVM_SETITEMW, 0, reinterpret_cast<LPARAM>(&it));
    }
#endif
    pushEvent("treecheck\t" + std::to_string(c.id) + "\t" + std::to_string(i));
    return Value::none();
}

// ---- dialogs: owned by a window; the headless backend answers from a queue filled with simDialog (empty queue = cancelled) ------------

std::deque<std::string> g_dialogAnswers;

Value dialogAnswer() {
    if (g_dialogAnswers.empty()) return Value::ofString("");
    std::string s = g_dialogAnswers.front();
    g_dialogAnswers.pop_front();
    return Value::ofString(s);
}

#ifdef _WIN32
// "Text (*.txt)|*.txt|All files|*.*" -> the double-NUL list of OPENFILENAME
std::wstring dlgFilter(const std::string& f) {
    std::wstring w = W(f.empty() ? "All files (*.*)|*.*" : f);
    for (auto& ch : w) if (ch == L'|') ch = L'\0';
    w.push_back(L'\0');
    w.push_back(L'\0');
    return w;
}
Value dialogFile(const Args& a, bool save) {
    HWND owner = nullptr;
    auto wit = g_wins.find(static_cast<int>(a[0].i));
    if (wit != g_wins.end()) owner = wit->second.hwnd;
    std::wstring title = W(a[1].s), filter = dlgFilter(a[2].s), dir = W(a[3].s);
    std::vector<wchar_t> file(32768, L'\0');
    if (save && a.size() > 4) {
        std::wstring def = W(a[4].s);
        if (def.size() < file.size() - 1) std::copy(def.begin(), def.end(), file.begin());
    }
    OPENFILENAMEW ofn{};
    ofn.lStructSize = sizeof ofn;
    ofn.hwndOwner = owner;
    ofn.lpstrFilter = filter.c_str();
    ofn.lpstrFile = file.data();
    ofn.nMaxFile = static_cast<DWORD>(file.size());
    ofn.lpstrTitle = title.empty() ? nullptr : title.c_str();
    ofn.lpstrInitialDir = dir.empty() ? nullptr : dir.c_str();
    ofn.Flags = OFN_NOCHANGEDIR | OFN_PATHMUSTEXIST | (save ? OFN_OVERWRITEPROMPT : OFN_FILEMUSTEXIST);
    const BOOL ok = save ? GetSaveFileNameW(&ofn) : GetOpenFileNameW(&ofn);
    if (!ok) return Value::ofString("");
    return Value::ofString(U8(file.data()));
}
#endif

// dialogOpen(win, title, filter, startDirectory): the chosen path, "" = cancelled. filter: "Text (*.txt)|*.txt|All files|*.*"
Value u_dialogOpen([[maybe_unused]] const Args& a, HostContext&) {
#ifdef _WIN32
    if (wantWin32()) return dialogFile(a, false);
#endif
    return dialogAnswer();
}
Value u_dialogSave([[maybe_unused]] const Args& a, HostContext&) {
#ifdef _WIN32
    if (wantWin32()) return dialogFile(a, true);
#endif
    return dialogAnswer();
}
Value u_dialogFolder([[maybe_unused]] const Args& a, HostContext&) {
#ifdef _WIN32
    if (wantWin32()) {
        HWND owner = nullptr;
        auto wit = g_wins.find(static_cast<int>(a[0].i));
        if (wit != g_wins.end()) owner = wit->second.hwnd;
        const HRESULT co = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
        std::wstring title = W(a[1].s);
        wchar_t name[MAX_PATH] = {0};
        BROWSEINFOW bi{};
        bi.hwndOwner = owner;
        bi.lpszTitle = title.c_str();
        bi.pszDisplayName = name;
        bi.ulFlags = BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE;
        PIDLIST_ABSOLUTE pidl = SHBrowseForFolderW(&bi);
        std::string result;
        if (pidl) {
            wchar_t path[MAX_PATH] = {0};
            if (SHGetPathFromIDListW(pidl, path)) result = U8(path);
            CoTaskMemFree(pidl);
        }
        if (SUCCEEDED(co)) CoUninitialize();
        return Value::ofString(result);
    }
#endif
    return dialogAnswer();
}
// dialogMessage(win, text, title, buttons, icon): the button pressed (Windows result codes: 1 Ok, 2 Cancel, 6 Yes, 7 No); headless answers from the queue (default = first button)
Value u_dialogMessage([[maybe_unused]] const Args& a, HostContext&) {
#ifdef _WIN32
    if (wantWin32()) {
        HWND owner = nullptr;
        auto wit = g_wins.find(static_cast<int>(a[0].i));
        if (wit != g_wins.end()) owner = wit->second.hwnd;
        return Value::ofInt(MessageBoxW(owner, W(a[1].s).c_str(), W(a[2].s).c_str(), static_cast<UINT>(a[3].i) | static_cast<UINT>(a[4].i)));
    }
#endif
    if (g_dialogAnswers.empty()) return Value::ofInt(1);
    const int v = std::atoi(g_dialogAnswers.front().c_str());
    g_dialogAnswers.pop_front();
    return Value::ofInt(v);
}
// simPending(): how many headless dialog answers are queued; simTake(): the next one ("" when none). Used by the popups in VisionUI.
Value u_simPending(const Args&, HostContext&) { return Value::ofInt(static_cast<long long>(g_dialogAnswers.size())); }
Value u_simTake(const Args&, HostContext&) { return dialogAnswer(); }
// simDialog(answer): the headless answer of the next dialog (a path, or a result code for a message box)
Value u_simDialog(const Args& a, HostContext&) {
    g_dialogAnswers.push_back(a[0].s);
    return Value::none();
}

// Simulation (both backends): act as if the user had clicked / typed / closed.
Value u_simClick(const Args& a, HostContext&) {
    Ctl& c = ctl(static_cast<int>(a[0].i));
    if (!c.enabled || !c.visible) return Value::none();
    if (c.kind == "radio") {
        pushEvent("change\t" + std::to_string(c.id));  // like the real control; VisionUI does the checking
    } else if ((c.kind == "checkbox" || c.kind == "toggle")) {
        c.checked = !c.checked;
#ifdef _WIN32
        if (c.hwnd) SendMessageW(c.hwnd, BM_SETCHECK, c.checked ? BST_CHECKED : BST_UNCHECKED, 0);
#endif
        pushEvent("change\t" + std::to_string(c.id));
    }
    pushEvent("click\t" + std::to_string(c.id));
    return Value::none();
}

Value u_simSetText(const Args& a, HostContext& ctx) {
    u_controlSetText(a, ctx);
    pushEvent("change\t" + std::to_string(a[0].i));
    return Value::none();
}

Value u_simClose(const Args& a, HostContext&) {
    win(static_cast<int>(a[0].i));
    pushEvent("close\t" + std::to_string(a[0].i));
    return Value::none();
}

}  // namespace

void registerUiHosts(HostRegistry& r) {
    const Type S = Type::String, I = Type::Int, B = Type::Bool, V = Type::Void;
    add(r, "backend", {}, S, u_backend);
    add(r, "windowCreate", {S, I, I}, I, u_windowCreate);
    add(r, "windowShow", {I}, V, u_windowShow);
    add(r, "windowClose", {I}, V, u_windowClose);
    add(r, "windowSetTitle", {I, S}, V, u_windowSetTitle);
    add(r, "windowSetTheme", {I, I, I, I, S, I}, V, u_windowSetTheme);
    add(r, "windowClientSize", {I}, S, u_windowClientSize);
    add(r, "controlCreate", {I, S, S}, I, u_controlCreate);
    add(r, "controlSetText", {I, S}, V, u_controlSetText);
    add(r, "controlGetText", {I}, S, u_controlGetText);
    add(r, "controlSetVisible", {I, B}, V, u_controlSetVisible);
    add(r, "controlGetVisible", {I}, B, u_controlGetVisible);
    add(r, "controlSetEnabled", {I, B}, V, u_controlSetEnabled);
    add(r, "controlGetEnabled", {I}, B, u_controlGetEnabled);
    add(r, "controlSetChecked", {I, B}, V, u_controlSetChecked);
    add(r, "controlGetChecked", {I}, B, u_controlGetChecked);
    add(r, "controlSetBounds", {I, I, I, I, I}, V, u_controlSetBounds);
    add(r, "controlSetStyle", {I, I, B, I, I, I, I}, V, u_controlSetStyle);
    add(r, "controlStyle", {I}, S, u_controlStyle);
    add(r, "controlBounds", {I}, S, u_controlBounds);
    add(r, "nextEvent", {I}, S, u_nextEvent);
    add(r, "simClick", {I}, V, u_simClick);
    add(r, "simSetText", {I, S}, V, u_simSetText);
    add(r, "simClose", {I}, V, u_simClose);
    add(r, "controlSetRange", {I, I, I}, V, u_controlSetRange);
    add(r, "controlSetValue", {I, I}, V, u_controlSetValue);
    add(r, "controlGetValue", {I}, I, u_controlGetValue);
    add(r, "controlSetItems", {I, S}, V, u_controlSetItems);
    add(r, "controlSetColumns", {I, S}, V, u_controlSetColumns);
    add(r, "controlColumnCount", {I}, I, u_controlColumnCount);
    add(r, "controlItemCount", {I}, I, u_controlItemCount);
    add(r, "controlItem", {I, I}, S, u_controlItem);
    add(r, "controlSetReadOnly", {I, B}, V, u_controlSetReadOnly);
    add(r, "controlFocus", {I}, V, u_controlFocus);
    add(r, "simSelect", {I, I}, V, u_simSelect);
    add(r, "simEvent", {I, S, I}, V, u_simEvent);
    add(r, "dialogOpen", {I, S, S, S}, S, u_dialogOpen);
    add(r, "dialogSave", {I, S, S, S, S}, S, u_dialogSave);
    add(r, "dialogFolder", {I, S}, S, u_dialogFolder);
    add(r, "dialogMessage", {I, S, S, I, I}, I, u_dialogMessage);
    add(r, "simDialog", {S}, V, u_simDialog);
    add(r, "windowSetMenu", {I, S}, V, u_windowSetMenu);
    add(r, "menuPopup", {I, S, I, I}, I, u_menuPopup);
    add(r, "windowSetEnabled", {I, B}, V, u_windowSetEnabled);
    add(r, "controlSetOption", {I, S, B}, V, u_controlSetOption);
    add(r, "controlSetTooltip", {I, S}, V, u_controlSetTooltip);
    add(r, "controlTooltip", {I}, S, u_controlTooltip);
    add(r, "windowReset", {I}, V, u_windowReset);
    add(r, "treeChecked", {I, I}, B, u_treeChecked);
    add(r, "treeSetChecked", {I, I, B}, V, u_treeSetChecked);
    add(r, "simMenu", {I, I}, V, u_simMenu);
    add(r, "simMenuAnswer", {I}, V, u_simMenuAnswer);
    add(r, "simContext", {I}, V, u_simContext);
    add(r, "simTreeCheck", {I, I}, V, u_simTreeCheck);
    add(r, "simPending", {}, I, u_simPending);
    add(r, "simTake", {}, S, u_simTake);
}

}  // namespace pvm
