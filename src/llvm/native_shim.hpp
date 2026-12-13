// Stand-in for pvm/host.hpp inside native programs: just enough of the host registry for host_ui.cpp and host_win.cpp,
// which are compiled unchanged into every native program that uses ui.* or win.* (see tools/embed_native_hosts.py).
#include <functional>
#include <iostream>
#include <set>

namespace pvm {

struct HostError { std::string message; };
struct HostExit { int code; };
struct HostContext { std::ostream* out = nullptr; };  // ui.* and win.* never use it

using HostFn = std::function<Value(const std::vector<Value>& args, HostContext& ctx)>;

struct HostFunction {
    std::string name;
    Sig sig;
    std::string permission;
    HostFn fn;
};

class HostRegistry {
public:
    void add(HostFunction f) { std::string key = f.name; funcs_.emplace(std::move(key), std::move(f)); }
    const HostFunction* find(const std::string& name) const {
        auto it = funcs_.find(name);
        return it == funcs_.end() ? nullptr : &it->second;
    }
private:
    std::map<std::string, HostFunction> funcs_;
};

void registerWindowsHosts(HostRegistry& registry);
void registerUiHosts(HostRegistry& registry);
void registerProcessHosts(HostRegistry& registry);

}  // namespace pvm
