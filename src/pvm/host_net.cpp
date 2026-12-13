// net.* host functions: TCP clients and listeners and UDP sockets (permission "net").
// Everything is blocking with explicit timeouts (milliseconds), so a program never hangs by accident.
// A socket is an int handle (0 = failure). net.status() and net.error() describe the last call:
//   status 0 = ok, 1 = timeout, 2 = the other side closed the connection, 3 = error (net.error() says why).
// The native runtime (src/llvm/main.cpp) implements the same functions with the same results.
#include "host.hpp"
#include "heap.hpp"

#include <cstring>
#include <memory>
#include <string>
#include <vector>

#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
typedef SOCKET sock_t;
#define NET_INVALID INVALID_SOCKET
#define NET_CLOSE closesocket
static int netErrno() { return WSAGetLastError(); }
#else
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <poll.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <unistd.h>
typedef int sock_t;
#define NET_INVALID (-1)
#define NET_CLOSE ::close
static int netErrno() { return errno; }
#endif

namespace pvm {
namespace {

using Args = std::vector<Value>;

struct Sock { sock_t s = NET_INVALID; int kind = 0; std::string peer; };  // kind: 0 tcp, 1 listener, 2 udp
std::vector<Sock> g_socks(1);   // index 0 is unused: handle 0 means "no socket"
int g_status = 0;
std::string g_error;
std::string g_from;

void add(HostRegistry& r, const std::string& name, std::vector<Type> params, Type ret, std::function<Value(const Args&, HostContext&)> fn) {
    Sig s; s.params = std::move(params); s.ret = ret;
    r.add(HostFunction{name, s, "net", std::move(fn)});
}

Value bytesOf(HostContext& c, const std::string& data) {
    if (!c.heap || !c.roots) throw HostError{"this host function needs a running program (no heap available)"};
    static const std::shared_ptr<const Type> t = std::make_shared<const Type>(Type::arrayOf(Type(Type::Byte)));
    Obj* o = c.heap->allocateBytes(t, data.size(), *c.roots);
    o->bytes = data;
    return Value::ofArray(o);
}

void startup() {
#ifdef _WIN32
    static bool done = false;
    if (!done) { WSADATA d; WSAStartup(MAKEWORD(2, 2), &d); done = true; }
#endif
}

std::string errText(int e) {
#ifdef _WIN32
    return "socket error " + std::to_string(e);
#else
    return std::strerror(e);
#endif
}

int fail(const std::string& msg) { g_status = 3; g_error = msg; return 0; }
void ok() { g_status = 0; g_error.clear(); }

// Waits until the socket is readable (or writable); 1 = ready, 0 = timeout, -1 = error.
int waitFor(sock_t s, bool write, int timeoutMs) {
#ifdef _WIN32
    fd_set set; FD_ZERO(&set); FD_SET(s, &set);
    timeval tv; tv.tv_sec = timeoutMs / 1000; tv.tv_usec = (timeoutMs % 1000) * 1000;
    int n = select(0, write ? nullptr : &set, write ? &set : nullptr, nullptr, &tv);
#else
    pollfd p; p.fd = s; p.events = write ? POLLOUT : POLLIN; p.revents = 0;
    int n = poll(&p, 1, timeoutMs);
#endif
    return n < 0 ? -1 : (n == 0 ? 0 : 1);
}

void setBlocking(sock_t s, bool blocking) {
#ifdef _WIN32
    u_long m = blocking ? 0 : 1; ioctlsocket(s, FIONBIO, &m);
#else
    int f = fcntl(s, F_GETFL, 0); fcntl(s, F_SETFL, blocking ? (f & ~O_NONBLOCK) : (f | O_NONBLOCK));
#endif
}

std::string addrText(const sockaddr* sa) {
    char host[128] = {0};
    int port = 0;
    if (sa->sa_family == AF_INET) {
        const sockaddr_in* a = reinterpret_cast<const sockaddr_in*>(sa);
        inet_ntop(AF_INET, &a->sin_addr, host, sizeof host); port = ntohs(a->sin_port);
    } else if (sa->sa_family == AF_INET6) {
        const sockaddr_in6* a = reinterpret_cast<const sockaddr_in6*>(sa);
        inet_ntop(AF_INET6, &a->sin6_addr, host, sizeof host); port = ntohs(a->sin6_port);
    }
    return std::string(host) + ":" + std::to_string(port);
}

int store(sock_t s, int kind, const std::string& peer) {
    for (size_t i = 1; i < g_socks.size(); ++i) if (g_socks[i].s == NET_INVALID) { g_socks[i] = Sock{s, kind, peer}; return static_cast<int>(i); }
    g_socks.push_back(Sock{s, kind, peer});
    return static_cast<int>(g_socks.size() - 1);
}

Sock* get(long long h, int kind) {
    if (h <= 0 || static_cast<size_t>(h) >= g_socks.size() || g_socks[static_cast<size_t>(h)].s == NET_INVALID) throw HostError{"not an open socket handle"};
    Sock* s = &g_socks[static_cast<size_t>(h)];
    if (kind >= 0 && ((kind == 2) != (s->kind == 2) || (kind == 1 && s->kind != 1))) throw HostError{"this socket is the wrong kind for the call"};
    return s;
}

void checkTimeout(long long t) { if (t < 0 || t > 600000) throw HostError{"the timeout must be 0 to 600000 milliseconds"}; }
void checkPort(long long p, bool allowZero) { if (p < (allowZero ? 0 : 1) || p > 65535) throw HostError{"the port must be " + std::string(allowZero ? "0" : "1") + " to 65535"}; }

// Resolves host:port; the result must be freed with freeaddrinfo.
addrinfo* resolve(const std::string& host, int port, int socktype, bool passive) {
    addrinfo hints; std::memset(&hints, 0, sizeof hints);
    hints.ai_family = AF_UNSPEC; hints.ai_socktype = socktype; if (passive) hints.ai_flags = AI_PASSIVE;
    addrinfo* res = nullptr;
    int rc = getaddrinfo(host.empty() ? nullptr : host.c_str(), std::to_string(port).c_str(), &hints, &res);
    if (rc != 0 || !res) { fail("cannot resolve '" + host + "'"); return nullptr; }
    return res;
}

} // namespace

void registerNetHosts(HostRegistry& r) {
    add(r, "net.status", {}, Type::Int, [](const Args&, HostContext&) { return Value::ofInt(g_status); });
    add(r, "net.error", {}, Type::String, [](const Args&, HostContext&) { return Value::ofString(g_error); });

    add(r, "net.tcpConnect", {Type::String, Type::Int, Type::Int}, Type::Int, [](const Args& a, HostContext& c) {
        c.out.flush(); startup(); checkPort(a[1].i, false); checkTimeout(a[2].i);
        addrinfo* res = resolve(a[0].s, static_cast<int>(a[1].i), SOCK_STREAM, false);
        if (!res) return Value::ofInt(0);
        std::string lastErr = "cannot connect to " + a[0].s + ":" + std::to_string(a[1].i);
        int timeout = static_cast<int>(a[2].i == 0 ? 1 : a[2].i);
        for (addrinfo* p = res; p; p = p->ai_next) {
            sock_t s = ::socket(p->ai_family, p->ai_socktype, p->ai_protocol);
            if (s == NET_INVALID) continue;
            setBlocking(s, false);
            int rc = ::connect(s, p->ai_addr, static_cast<int>(p->ai_addrlen));
            bool connected = rc == 0;
            if (!connected) {
                int w = waitFor(s, true, timeout);
                if (w == 1) {
                    int err = 0; socklen_t l = sizeof err;
                    getsockopt(s, SOL_SOCKET, SO_ERROR, reinterpret_cast<char*>(&err), &l);
                    connected = err == 0;
                    if (!connected) lastErr = "cannot connect to " + a[0].s + ":" + std::to_string(a[1].i) + ": " + errText(err);
                } else if (w == 0) { lastErr = "connecting to " + a[0].s + ":" + std::to_string(a[1].i) + " timed out"; }
            }
            if (connected) {
                setBlocking(s, true);
                std::string peer = addrText(p->ai_addr);
                freeaddrinfo(res);
                ok();
                return Value::ofInt(store(s, 0, peer));
            }
            NET_CLOSE(s);
        }
        freeaddrinfo(res);
        fail(lastErr);
        return Value::ofInt(0);
    });

    add(r, "net.tcpListen", {Type::String, Type::Int, Type::Int}, Type::Int, [](const Args& a, HostContext&) {
        startup(); checkPort(a[1].i, true);
        addrinfo* res = resolve(a[0].s, static_cast<int>(a[1].i), SOCK_STREAM, true);
        if (!res) return Value::ofInt(0);
        std::string lastErr = "cannot listen on port " + std::to_string(a[1].i);
        for (addrinfo* p = res; p; p = p->ai_next) {
            sock_t s = ::socket(p->ai_family, p->ai_socktype, p->ai_protocol);
            if (s == NET_INVALID) continue;
            int yes = 1;
            setsockopt(s, SOL_SOCKET, SO_REUSEADDR, reinterpret_cast<const char*>(&yes), sizeof yes);
            if (::bind(s, p->ai_addr, static_cast<int>(p->ai_addrlen)) == 0 && ::listen(s, a[2].i < 1 ? 16 : static_cast<int>(a[2].i)) == 0) {
                freeaddrinfo(res); ok();
                return Value::ofInt(store(s, 1, ""));
            }
            lastErr = "cannot listen on port " + std::to_string(a[1].i) + ": " + errText(netErrno());
            NET_CLOSE(s);
        }
        freeaddrinfo(res);
        fail(lastErr);
        return Value::ofInt(0);
    });

    add(r, "net.accept", {Type::Int, Type::Int}, Type::Int, [](const Args& a, HostContext& c) {
        c.out.flush(); checkTimeout(a[1].i);
        Sock* l = get(a[0].i, 1);
        int w = waitFor(l->s, false, static_cast<int>(a[1].i));
        if (w == 0) { g_status = 1; g_error = "no connection arrived in time"; return Value::ofInt(0); }
        if (w < 0) return Value::ofInt(fail("accept failed: " + errText(netErrno())));
        sockaddr_storage ss; socklen_t len = sizeof ss;
        sock_t s = ::accept(l->s, reinterpret_cast<sockaddr*>(&ss), &len);
        if (s == NET_INVALID) return Value::ofInt(fail("accept failed: " + errText(netErrno())));
        ok();
        return Value::ofInt(store(s, 0, addrText(reinterpret_cast<sockaddr*>(&ss))));
    });

    add(r, "net.localPort", {Type::Int}, Type::Int, [](const Args& a, HostContext&) {
        Sock* s = get(a[0].i, -1);
        sockaddr_storage ss; socklen_t len = sizeof ss;
        if (getsockname(s->s, reinterpret_cast<sockaddr*>(&ss), &len) != 0) return Value::ofInt(0);
        std::string t = addrText(reinterpret_cast<sockaddr*>(&ss));
        return Value::ofInt(std::atoi(t.substr(t.rfind(':') + 1).c_str()));
    });
    add(r, "net.peer", {Type::Int}, Type::String, [](const Args& a, HostContext&) { return Value::ofString(get(a[0].i, -1)->peer); });

    add(r, "net.send", {Type::Int, Type::arrayOf(Type::Byte)}, Type::Int, [](const Args& a, HostContext&) {
        Sock* s = get(a[0].i, 0);
        if (s->kind == 1) throw HostError{"cannot send on a listener"};
        const std::string& d = a[1].ref->bytes;
        size_t sent = 0;
        while (sent < d.size()) {
#ifdef MSG_NOSIGNAL
            int n = static_cast<int>(::send(s->s, d.data() + sent, d.size() - sent, MSG_NOSIGNAL));
#else
            int n = static_cast<int>(::send(s->s, d.data() + sent, static_cast<int>(d.size() - sent), 0));
#endif
            if (n <= 0) { fail("send failed: " + errText(netErrno())); return Value::ofInt(-1); }
            sent += static_cast<size_t>(n);
        }
        ok();
        return Value::ofInt(static_cast<long long>(sent));
    });

    add(r, "net.recv", {Type::Int, Type::Int, Type::Int}, Type::arrayOf(Type::Byte), [](const Args& a, HostContext& c) {
        checkTimeout(a[2].i);
        if (a[1].i < 1 || a[1].i > 1048576) throw HostError{"the maximum size must be 1 to 1048576 bytes"};
        Sock* s = get(a[0].i, 0);
        if (s->kind == 1) throw HostError{"cannot receive on a listener"};
        int w = waitFor(s->s, false, static_cast<int>(a[2].i));
        if (w == 0) { g_status = 1; g_error = "timed out"; return bytesOf(c, ""); }
        if (w < 0) { fail("receive failed: " + errText(netErrno())); return bytesOf(c, ""); }
        std::string buf(static_cast<size_t>(a[1].i), '\0');
        int n = static_cast<int>(::recv(s->s, &buf[0], static_cast<int>(buf.size()), 0));
        if (n == 0) { g_status = 2; g_error = "the connection was closed"; return bytesOf(c, ""); }
        if (n < 0) { fail("receive failed: " + errText(netErrno())); return bytesOf(c, ""); }
        buf.resize(static_cast<size_t>(n));
        ok();
        return bytesOf(c, buf);
    });

    add(r, "net.udpOpen", {Type::String, Type::Int}, Type::Int, [](const Args& a, HostContext&) {
        startup(); checkPort(a[1].i, true);
        addrinfo* res = resolve(a[0].s, static_cast<int>(a[1].i), SOCK_DGRAM, true);
        if (!res) return Value::ofInt(0);
        std::string lastErr = "cannot open a UDP socket on port " + std::to_string(a[1].i);
        for (addrinfo* p = res; p; p = p->ai_next) {
            sock_t s = ::socket(p->ai_family, p->ai_socktype, p->ai_protocol);
            if (s == NET_INVALID) continue;
            int yes = 1;
            setsockopt(s, SOL_SOCKET, SO_REUSEADDR, reinterpret_cast<const char*>(&yes), sizeof yes);
            if (::bind(s, p->ai_addr, static_cast<int>(p->ai_addrlen)) == 0) { freeaddrinfo(res); ok(); return Value::ofInt(store(s, 2, "")); }
            lastErr += ": " + errText(netErrno());
            NET_CLOSE(s);
        }
        freeaddrinfo(res);
        fail(lastErr);
        return Value::ofInt(0);
    });

    add(r, "net.udpSend", {Type::Int, Type::String, Type::Int, Type::arrayOf(Type::Byte)}, Type::Int, [](const Args& a, HostContext&) {
        checkPort(a[2].i, false);
        Sock* s = get(a[0].i, 2);
        if (a[3].ref->bytes.size() > 65507) throw HostError{"a UDP datagram holds at most 65507 bytes"};
        addrinfo* res = resolve(a[1].s, static_cast<int>(a[2].i), SOCK_DGRAM, false);
        if (!res) return Value::ofInt(-1);
        const std::string& d = a[3].ref->bytes;
        int n = static_cast<int>(::sendto(s->s, d.data(), static_cast<int>(d.size()), 0, res->ai_addr, static_cast<int>(res->ai_addrlen)));
        freeaddrinfo(res);
        if (n < 0) { fail("send failed: " + errText(netErrno())); return Value::ofInt(-1); }
        ok();
        return Value::ofInt(n);
    });

    add(r, "net.udpRecv", {Type::Int, Type::Int, Type::Int}, Type::arrayOf(Type::Byte), [](const Args& a, HostContext& c) {
        checkTimeout(a[2].i);
        if (a[1].i < 1 || a[1].i > 65536) throw HostError{"the maximum size must be 1 to 65536 bytes"};
        Sock* s = get(a[0].i, 2);
        int w = waitFor(s->s, false, static_cast<int>(a[2].i));
        if (w == 0) { g_status = 1; g_error = "timed out"; return bytesOf(c, ""); }
        if (w < 0) { fail("receive failed: " + errText(netErrno())); return bytesOf(c, ""); }
        std::string buf(static_cast<size_t>(a[1].i), '\0');
        sockaddr_storage ss; socklen_t len = sizeof ss;
        int n = static_cast<int>(::recvfrom(s->s, &buf[0], static_cast<int>(buf.size()), 0, reinterpret_cast<sockaddr*>(&ss), &len));
        if (n < 0) { fail("receive failed: " + errText(netErrno())); return bytesOf(c, ""); }
        g_from = addrText(reinterpret_cast<sockaddr*>(&ss));
        buf.resize(static_cast<size_t>(n));
        ok();
        return bytesOf(c, buf);
    });
    add(r, "net.udpFrom", {}, Type::String, [](const Args&, HostContext&) { return Value::ofString(g_from); });

    add(r, "net.close", {Type::Int}, Type::Void, [](const Args& a, HostContext&) {
        if (a[0].i <= 0 || static_cast<size_t>(a[0].i) >= g_socks.size() || g_socks[static_cast<size_t>(a[0].i)].s == NET_INVALID) return Value::none();
        NET_CLOSE(g_socks[static_cast<size_t>(a[0].i)].s);
        g_socks[static_cast<size_t>(a[0].i)] = Sock{};
        return Value::none();
    });
}

} // namespace pvm
