// Portable core of the Coyote setup (no Windows headers): component manifest, selection, SHA-256, command line.
// The Win32 front end (main_win.cpp) is built on top of this; tests/test_core.cpp checks it on any platform.
#pragma once
#include <cstdint>
#include <set>
#include <string>
#include <vector>

namespace setup {

struct Component {
    std::string id, title, description;
    std::string payload;               // zip file next to the setup program (relative)
    std::string url;                   // where to download the zip from when it is not next to the setup (optional)
    std::string sha256;                // lower-case hex of the zip; empty = not checked
    bool required = false;             // cannot be unticked
    bool defaultOn = true;             // ticked at the start
    long long sizeBytes = 0;           // installed size, for the "space needed" line
    std::vector<std::string> needs;    // ids that must be installed too
};

struct Task {
    std::string id, title;
    bool defaultOn = true;
};

struct Manifest {
    std::string product, version;
    std::vector<Component> components;
    std::vector<Task> tasks;
    const Component* find(const std::string& id) const;
};

bool parseManifest(const std::string& json, Manifest& out, std::string& error);

// The components that will be installed for a choice: the chosen ones, every required one and everything they need,
// in manifest order. Fails on an unknown id or a missing dependency.
bool resolveSelection(const Manifest& m, const std::set<std::string>& chosen, std::vector<const Component*>& out, std::string& error);

// Components that are ticked at the start (required or defaultOn).
std::set<std::string> defaultSelection(const Manifest& m);

long long totalBytes(const std::vector<const Component*>& list);
std::string formatSize(long long bytes);

enum class Source { Local, Download, Missing };
// Where a component's files come from: next to the setup program when the zip is there, else its URL, else nowhere.
Source chooseSource(const Component& c, bool zipIsNextToSetup);

// SHA-256 (FIPS 180-4).
std::string sha256Hex(const void* data, size_t len);
class Sha256 {
public:
    Sha256();
    void update(const void* data, size_t len);
    std::string finishHex();
private:
    void block(const unsigned char* p);
    uint32_t h_[8];
    unsigned char buf_[64];
    size_t used_ = 0;
    uint64_t total_ = 0;
};

// PATH editing (a ';' separated list; entries compare case-insensitively, ignoring a trailing '\\').
std::string addPathEntry(const std::string& path, const std::string& dir);
std::string removePathEntry(const std::string& path, const std::string& dir);

struct Options {
    bool silent = false;               // /S  (also /VERYSILENT)
    bool help = false;                 // /?  /help
    bool uninstall = false;            // /uninstall
    bool repair = false;               // /repair
    std::string dir;                   // /D=<dir>  (or /DIR=<dir>)
    bool haveComponents = false;       // /components=core,studio
    std::set<std::string> components;
    int addToPath = -1;                // /path=1|0, -1 = default
    int assoc = -1;                    // /assoc=1|0
    std::string error;                 // set when an argument is not understood
};
Options parseArgs(const std::vector<std::string>& args);

} // namespace setup
