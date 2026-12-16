cmake_minimum_required(VERSION 3.20)
# The single source of the version number is the VERSION file (MAJOR.MINOR.PATCH). Bump it for every delivery:
# the installer, the tools and Coyote Studio all derive their version from it.
file(STRINGS "${CMAKE_CURRENT_SOURCE_DIR}/VERSION" COYOTE_VERSION_STRING LIMIT_COUNT 1)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/VERSION")
project(Coyote VERSION ${COYOTE_VERSION_STRING} DESCRIPTION "Coyote programming language and toolchain" LANGUAGES CXX)

# Windows: every executable embeds src/win/coyote.manifest (Common Controls 6 for the modern look of dialogs, per-monitor DPI awareness).
set(COYOTE_WIN_RC "")
if(WIN32)
  enable_language(RC)
  set(COYOTE_MANIFEST_PATH "${CMAKE_CURRENT_SOURCE_DIR}/src/win/coyote.manifest")
  configure_file(src/win/coyote.rc.in "${CMAKE_CURRENT_BINARY_DIR}/coyote.rc" @ONLY)
  set(COYOTE_WIN_RC "${CMAKE_CURRENT_BINARY_DIR}/coyote.rc")
  set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/src/win/coyote.manifest")
endif()

# Windows: link the C/C++ runtime statically so the tools run without the Visual C++ redistributable.
if(MSVC)
  set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
  # We embed our own manifest through coyote.rc; without this MSVC's linker also generates one -> CVT1100 "duplicate resource MANIFEST".
  add_link_options(/MANIFEST:NO)
elseif(MINGW)
  add_link_options(-static)
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

option(COYOTE_BUILD_TESTS "Build and register the test suite" ON)
option(COYOTE_WARNINGS_AS_ERRORS "Treat compiler warnings as errors" OFF)

function(coyote_target_defaults target)
  target_compile_definitions(${target} PRIVATE COYOTE_VERSION="${PROJECT_VERSION}")
  if(MSVC)
    target_compile_options(${target} PRIVATE /W4 /permissive- /utf-8)
    target_compile_definitions(${target} PRIVATE _CRT_SECURE_NO_WARNINGS NOMINMAX)
    if(COYOTE_WARNINGS_AS_ERRORS)
      target_compile_options(${target} PRIVATE /WX)
    endif()
  else()
    target_compile_options(${target} PRIVATE -Wall -Wextra -Wpedantic)
    if(COYOTE_WARNINGS_AS_ERRORS)
      target_compile_options(${target} PRIVATE -Werror)
    endif()
  endif()
endfunction()

# Compiler: .coy -> ML. Shares nothing with the PVM except the textual ML format.
add_library(coyote_compiler STATIC
  src/compiler/lexer.cpp
  src/compiler/parser.cpp
  src/compiler/sema.cpp
  src/compiler/generics.cpp
  src/compiler/mlgen.cpp
  src/compiler/modules.cpp
  src/compiler/libpack.cpp)
target_include_directories(coyote_compiler PUBLIC src/compiler)
coyote_target_defaults(coyote_compiler)

add_executable(coyote src/compiler/main.cpp ${COYOTE_WIN_RC})
coyote_target_defaults(coyote)

# Pixel Virtual Machine: loads, verifies and runs ML. No dependency on the compiler (or LLVM).
add_library(pvm_core STATIC
  src/pvm/loader.cpp
  src/pvm/verifier.cpp
  src/pvm/interpreter.cpp
  src/pvm/heap.cpp
  src/pvm/ops.cpp
  src/pvm/host.cpp
  src/pvm/host_sys.cpp
  src/pvm/host_win.cpp
  src/pvm/host_ui.cpp
  src/pvm/host_proc.cpp
  src/pvm/host_net.cpp
  src/pvm/debugger.cpp)
target_include_directories(pvm_core PUBLIC src/pvm)
if(WIN32)
  target_link_libraries(pvm_core PUBLIC winhttp ws2_32 user32 gdi32 gdiplus comdlg32 shell32 advapi32 ole32 comctl32)
endif()
coyote_target_defaults(pvm_core)

add_executable(pvm src/pvm/main.cpp ${COYOTE_WIN_RC})
target_link_libraries(pvm PRIVATE pvm_core)
coyote_target_defaults(pvm)

# Native backend: emits LLVM IR text and drives clang; shares only the ML loader/verifier with the PVM.
add_executable(coyote-llvm src/llvm/main.cpp ${COYOTE_WIN_RC})
target_link_libraries(coyote-llvm PRIVATE pvm_core)
coyote_target_defaults(coyote-llvm)

# Project tools: packages.json handling and process running (no dependency on the compiler or PVM).
add_library(coyote_pkg STATIC
  src/pkg/json.cpp
  src/pkg/manifest.cpp
  src/pkg/sha256.cpp
  src/pkg/resolver.cpp
  src/pkg/lib.cpp
  src/pkg/process.cpp
  src/pkg/solution.cpp
  src/pkg/template.cpp
  src/pkg/projectxml.cpp
  src/pkg/peinfo.cpp
  src/pkg/builtin_templates.cpp)
target_include_directories(coyote_pkg PUBLIC src/pkg)
coyote_target_defaults(coyote_pkg)

target_link_libraries(coyote_compiler PUBLIC coyote_pkg)
target_link_libraries(coyote PRIVATE coyote_compiler coyote_pkg)

add_executable(cpx src/cpx/main.cpp ${COYOTE_WIN_RC})
target_link_libraries(cpx PRIVATE coyote_pkg)
coyote_target_defaults(cpx)

add_executable(cpm src/cpm/main.cpp ${COYOTE_WIN_RC})
target_link_libraries(cpm PRIVATE coyote_pkg)
coyote_target_defaults(cpm)

add_executable(cdt src/cdt/main.cpp src/cdt/format.cpp ${COYOTE_WIN_RC})
target_include_directories(cdt PRIVATE src/cdt)
target_link_libraries(cdt PRIVATE coyote_compiler coyote_pkg)
coyote_target_defaults(cdt)

# Files removed from the source tree in a release cannot be removed by a "changed files" zip. Delete the ones we know
# are stale (0.17.0 moved VisionUI's own Json/Xml into Standard.Text.Json/Xml; leftovers make "class conflicts" errors).
foreach(stale vision/VisionUI/src/json.coy vision/VisionUI/src/xml.coy)
  if(EXISTS ${CMAKE_SOURCE_DIR}/${stale})
    message(STATUS "removing stale file ${stale} (moved to the Standard libraries in 0.17.0)")
    file(REMOVE ${CMAKE_SOURCE_DIR}/${stale})
  endif()
endforeach()

# The standard library: every project under stdlib/ is packed with the compiler we just built into <tools>/libs
# (standard.io.lib, standard.text.lib, ..., and the umbrella standard.lib that requires them all).
set(COYOTE_STDLIB_PROJECTS Standard.IO Standard.Text Standard.Text.Json Standard.Text.Xml Standard.Math Standard.Time Standard.System Standard.Http Standard.Net Standard.Collections Standard.Testing Standard.Windows Standard.Encoding Standard.Process Standard.Runtime Standard.Resources Standard.Configuration Standard.Coyote.InteropServices Standard.Windows.InteropServices Standard Community.Text Community.Timer Community)
file(GLOB_RECURSE COYOTE_STDLIB_SOURCES CONFIGURE_DEPENDS ${CMAKE_SOURCE_DIR}/stdlib/*.coy ${CMAKE_SOURCE_DIR}/stdlib/*/packages.json)
if(CMAKE_CROSSCOMPILING)
  message(STATUS "cross-compiling: the standard libraries are not packed (the compiler cannot run on this machine); copy them into <tools>/libs")
else()
  set(COYOTE_STDLIB_COMMANDS COMMAND ${CMAKE_COMMAND} -E make_directory $<TARGET_FILE_DIR:coyote>/libs)
  set(COYOTE_STDLIB_FILES "")
  foreach(p ${COYOTE_STDLIB_PROJECTS})
    string(TOLOWER "${p}" lower)
    list(APPEND COYOTE_STDLIB_COMMANDS COMMAND coyote lib pack ${CMAKE_SOURCE_DIR}/stdlib/${p} -o $<TARGET_FILE_DIR:coyote>/libs/${lower}.lib)
    list(APPEND COYOTE_STDLIB_FILES $<TARGET_FILE_DIR:coyote>/libs/${lower}.lib)
  endforeach()
  # Vision UI (Gen One): an optional component, packed next to the standard libraries (the installer offers it separately).
  list(APPEND COYOTE_STDLIB_COMMANDS COMMAND coyote lib pack ${CMAKE_SOURCE_DIR}/vision/VisionUI -o $<TARGET_FILE_DIR:coyote>/libs/visionui.lib)
  list(APPEND COYOTE_STDLIB_FILES $<TARGET_FILE_DIR:coyote>/libs/visionui.lib)
  file(GLOB_RECURSE COYOTE_VISION_SOURCES CONFIGURE_DEPENDS ${CMAKE_SOURCE_DIR}/vision/*.coy ${CMAKE_SOURCE_DIR}/vision/*/packages.json)
  add_custom_target(stdlib ALL ${COYOTE_STDLIB_COMMANDS}
    DEPENDS coyote ${COYOTE_STDLIB_SOURCES} ${COYOTE_VISION_SOURCES}
    COMMENT "Packing the Standard libraries"
    VERBATIM)
endif()

install(TARGETS coyote pvm coyote-llvm cpx cpm cdt RUNTIME DESTINATION bin)
if(NOT CMAKE_CROSSCOMPILING)
  install(FILES ${COYOTE_STDLIB_FILES} DESTINATION libs)
endif()
install(FILES README.md LICENSE DESTINATION share/coyote OPTIONAL)
install(DIRECTORY docs samples DESTINATION share/coyote)
install(DIRECTORY assets/brand DESTINATION share/coyote/assets)

# Tests are kept out of the tree on purpose (see FORAI.md). If a tests/ folder is added back for a task, it is picked up here.
if(COYOTE_BUILD_TESTS AND EXISTS ${CMAKE_CURRENT_SOURCE_DIR}/tests/CMakeLists.txt)
  enable_testing()
  add_subdirectory(tests)
endif()

# The Win32 setup program (installer/bootstrapper). Off by default: the CI installer is still installer/coyote.iss.
option(COYOTE_BUILD_SETUP "Build Coyote-Setup.exe, the C++ Win32 bootstrapper (Windows only)" OFF)
if(WIN32 AND COYOTE_BUILD_SETUP)
  add_executable(coyote-setup WIN32 installer/bootstrapper/main_win.cpp installer/bootstrapper/setup_core.cpp)
  set_target_properties(coyote-setup PROPERTIES OUTPUT_NAME "Coyote-Setup" CXX_STANDARD 17 CXX_STANDARD_REQUIRED ON)
  if(MSVC)
    target_compile_options(coyote-setup PRIVATE /W4 /utf-8 /permissive-)
    target_link_options(coyote-setup PRIVATE /MANIFEST:EMBED /SUBSYSTEM:WINDOWS)
  else()
    target_link_options(coyote-setup PRIVATE -municode)
  endif()
  target_link_libraries(coyote-setup PRIVATE comctl32 shell32 shlwapi urlmon ole32 advapi32 user32 gdi32)
endif()
