// The bridge between the C runtime of a native program and the shared host modules (ui.*, win.*): one entry point,
// rt_nh_call, finds the registered function by name and runs it. Compiled with -DNH_UI and/or -DNH_WIN.
#include <cstdio>
#include <cstdlib>
#include <cstring>

extern "C" {
struct NhArg { int kind; long long i; const char* s; long long n; };  // kind: 'i' int, 'b' bool, 's' string
struct NhRes { long long i; char* s; long long n; };                  // s is malloc'd
int rt_nh_call(const char* name, int argc, const NhArg* a, NhRes* r, char* err, int errn);
}

namespace {
pvm::HostRegistry& registry() {
    static pvm::HostRegistry* r = [] {
        auto* x = new pvm::HostRegistry();
#ifdef NH_UI
        pvm::registerUiHosts(*x);
#endif
#ifdef NH_WIN
        pvm::registerWindowsHosts(*x);
#endif
#ifdef NH_PROC
        pvm::registerProcessHosts(*x);
#endif
        return x;
    }();
    return *r;
}
void fail(char* err, int errn, const std::string& m) { std::snprintf(err, static_cast<size_t>(errn), "%s", m.c_str()); }
}  // namespace

extern "C" int rt_nh_call(const char* name, int argc, const NhArg* a, NhRes* r, char* err, int errn) {
    const pvm::HostFunction* f = registry().find(name);
    if (!f) { fail(err, errn, std::string("host function '") + name + "' is not linked into this program"); return 1; }
    std::vector<pvm::Value> args;
    for (int k = 0; k < argc; ++k) {
        if (a[k].kind == 's') args.push_back(pvm::Value::ofString(std::string(a[k].s, static_cast<size_t>(a[k].n))));
        else if (a[k].kind == 'b') args.push_back(pvm::Value::ofBool(a[k].i != 0));
        else args.push_back(pvm::Value::ofInt(a[k].i));
    }
    r->i = 0; r->s = nullptr; r->n = 0;
    pvm::HostContext ctx;
    try {
        pvm::Value v = f->fn(args, ctx);
        if (f->sig.ret.kind == pvm::Type::String) {
            r->n = static_cast<long long>(v.s.size());
            r->s = static_cast<char*>(std::malloc(v.s.size() + 1));
            std::memcpy(r->s, v.s.data(), v.s.size());
            r->s[v.s.size()] = 0;
        } else {
            r->i = v.i;
        }
    } catch (const pvm::HostError& e) {
        fail(err, errn, e.message);
        return 1;
    } catch (const std::exception& e) {
        fail(err, errn, e.what());
        return 1;
    }
    return 0;
}
