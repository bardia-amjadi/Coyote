// Tests for setup_core: build and run with  installer/bootstrapper/tests/run.sh  (any platform, any C++17 compiler).
#include "../setup_core.hpp"

#include <cstdio>
#include <string>

using namespace setup;
static int failed = 0;
#define CHECK(c) do { if (!(c)) { std::printf("FAIL line %d: %s\n", __LINE__, #c); ++failed; } } while (0)

static const char* kManifest = R"({
  "product": "Coyote", "version": "0.12.0",
  "components": [
    { "id": "core", "title": "Coyote tools", "required": true, "payload": "core.zip", "sizeBytes": 52428800 },
    { "id": "native", "title": "Native compiler", "default": true, "payload": "native.zip", "sizeBytes": 314572800, "needs": ["core"] },
    { "id": "studio", "title": "Coyote Studio", "payload": "studio.zip", "sizeBytes": 2048, "needs": ["core"] },
    { "id": "vision", "title": "Vision UI", "default": false, "payload": "vision.zip", "url": "https://example.com/vision.zip",
      "sha256": "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD", "needs": ["core"], "description": "caf\u00e9 \"quoted\"" }
  ],
  "tasks": [ { "id": "addtopath", "title": "Add to PATH" }, { "id": "assoc", "title": ".coy files", "default": false } ]
})";

int main() {
    // SHA-256 known answers
    CHECK(sha256Hex("", 0) == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    CHECK(sha256Hex("abc", 3) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    std::string million(1000000, 'a');
    CHECK(sha256Hex(million.data(), million.size()) == "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
    Sha256 inc;  // incremental == one shot, across the 64-byte block boundary
    for (int i = 0; i < 100; ++i) inc.update("abcdefghij", 10);
    std::string thousand; for (int i = 0; i < 100; ++i) thousand += "abcdefghij";
    CHECK(inc.finishHex() == sha256Hex(thousand.data(), thousand.size()));

    Manifest m; std::string err;
    CHECK(parseManifest(kManifest, m, err));
    CHECK(m.product == "Coyote" && m.version == "0.12.0" && m.components.size() == 4 && m.tasks.size() == 2);
    CHECK(m.find("core")->required && m.find("core")->defaultOn);
    CHECK(!m.find("vision")->defaultOn && m.find("vision")->sha256.size() == 64 && m.find("vision")->sha256[0] == 'b');
    CHECK(m.find("vision")->description == "caf\xC3\xA9 \"quoted\"");
    CHECK(m.tasks[1].defaultOn == false && m.tasks[0].defaultOn);

    auto def = defaultSelection(m);
    CHECK(def.count("core") && def.count("native") && def.count("studio") && !def.count("vision"));

    std::vector<const Component*> sel;
    CHECK(resolveSelection(m, {"vision"}, sel, err));            // required core is added, order follows the manifest
    CHECK(sel.size() == 2 && sel[0]->id == "core" && sel[1]->id == "vision");
    CHECK(resolveSelection(m, def, sel, err) && sel.size() == 3);
    CHECK(totalBytes(sel) == 52428800LL + 314572800LL + 2048);
    CHECK(!resolveSelection(m, {"nope"}, sel, err) && err.find("nope") != std::string::npos);

    CHECK(formatSize(512) == "512 B" && formatSize(2048) == "2 KB" && formatSize(52428800) == "50.0 MB" && formatSize(3221225472LL) == "3.0 GB");

    CHECK(chooseSource(*m.find("core"), true) == Source::Local);
    CHECK(chooseSource(*m.find("core"), false) == Source::Missing);
    CHECK(chooseSource(*m.find("vision"), false) == Source::Download);
    CHECK(chooseSource(*m.find("vision"), true) == Source::Local);

    // bad manifests
    Manifest b;
    CHECK(!parseManifest("{", b, err));
    CHECK(!parseManifest("[]", b, err));
    CHECK(!parseManifest("{\"components\":[]}", b, err));
    CHECK(!parseManifest("{\"components\":[{\"id\":\"a\"},{\"id\":\"a\"}]}", b, err) && err.find("twice") != std::string::npos);
    CHECK(!parseManifest("{\"components\":[{\"id\":\"a\",\"needs\":[\"zzz\"]}]}", b, err) && err.find("zzz") != std::string::npos);
    CHECK(!parseManifest("{\"components\":[{\"id\":\"a\",\"sha256\":\"12\"}]}", b, err));
    CHECK(!parseManifest("{\"components\":[{\"id\":\"a\"}]} extra", b, err));

    // PATH
    CHECK(addPathEntry("C:\\a;C:\\b", "C:\\Coyote\\bin") == "C:\\a;C:\\b;C:\\Coyote\\bin");
    CHECK(addPathEntry("C:\\a;c:\\coyote\\BIN\\", "C:\\Coyote\\bin") == "C:\\a;c:\\coyote\\BIN\\");
    CHECK(addPathEntry("", "C:\\x") == "C:\\x");
    CHECK(removePathEntry("C:\\a;C:\\Coyote\\bin;C:\\b", "c:\\coyote\\bin") == "C:\\a;C:\\b");
    CHECK(removePathEntry("C:\\a", "C:\\zzz") == "C:\\a");

    // command line
    Options o = parseArgs({"/S", "/D=C:\\Coyote", "/components=core,vision", "/path=0", "/assoc=1"});
    CHECK(o.error.empty() && o.silent && o.dir == "C:\\Coyote" && o.haveComponents && o.components.size() == 2 && o.addToPath == 0 && o.assoc == 1);
    o = parseArgs({"--silent", "--uninstall"});
    CHECK(o.silent && o.uninstall);
    CHECK(!parseArgs({"/bogus"}).error.empty());
    CHECK(!parseArgs({"file.txt"}).error.empty());
    CHECK(!parseArgs({"/D"}).error.empty());
    CHECK(parseArgs({"/?"}).help);

    if (failed) { std::printf("%d check(s) failed\n", failed); return 1; }
    std::printf("setup_core: all checks passed\n");
    return 0;
}
