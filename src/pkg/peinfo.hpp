// Application information of a Windows executable: icon, version information (Details tab of the file properties).
// Built from the project's `application` section (Studio: Project > Application). Everything except the final write into the .exe
// is portable and tested on every system; the write itself uses the Win32 resource API and so works on Windows only.
#pragma once
#include <cstdint>
#include <string>
#include <vector>

#include "manifest.hpp"

namespace coyote::pkg {

// "1", "1.2", "1.2.3" or "1.2.3.4" (each part 0-65535) -> four numbers. False when it is not of that form.
bool parseFileVersion(const std::string& text, uint16_t out[4]);

// The VS_VERSIONINFO resource (RT_VERSION, id 1, language 0x0409) for these values. `exeName` becomes OriginalFilename.
// Empty fields are left out; ProductVersion/FileVersion fall back to the project's version.
std::vector<uint8_t> buildVersionResource(const AppInfo& app, const std::string& projectVersion, const std::string& exeName);

struct IconImages {
    std::vector<uint8_t> group;                  // RT_GROUP_ICON data (GRPICONDIR): images have the ids 1..n
    std::vector<std::vector<uint8_t>> images;    // RT_ICON data, one per size
    std::vector<std::string> sizes;              // "16x16", "256x256" ... for messages
};
// Reads a .ico file, or wraps a .png file (any size up to 256x256) into an icon. Throws std::runtime_error with a readable message.
IconImages loadIcon(const std::string& path);

// Writes icon and version information into `exe` (keeps a bundled program that trails the exe). Returns an error text, empty on success.
// On systems other than Windows it does nothing and returns "skipped".
std::string stampExecutable(const std::string& exe, const AppInfo& app, const std::string& projectVersion, const std::string& iconPath);

}  // namespace coyote::pkg
