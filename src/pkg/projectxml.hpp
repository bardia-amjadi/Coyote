#pragma once

#include <string>

#include "json.hpp"

namespace coyote::pkg {

// Project files (`<Name>.cyproj`) and solutions (`<Name>.cysln`) are written as XML since 0.15.0:
//
//   <Project schemaVersion="1" name="App" version="1.0.0" type="app" entry="src/main.coy" projectType="windows-app-vui">
//     <Description>text</Description>
//     <Output directory="bin" name="App" kind="native" mode="auto" keepUnused="false" />
//     <Run><Arg>--fast</Arg></Run>
//     <Requires><Library>VisionUI</Library></Requires>
//     <Dependencies><Dependency name="util" path="../util" /></Dependencies>
//     <Workflows><Workflow name="build"><Step>coyote build app.coy</Step><Step ref="other" /></Workflow></Workflows>
//   </Project>
//
//   <Solution schemaVersion="1" name="Suite" startup="App"><Project path="App" /><Project path="libs/Core" /></Solution>
//
// The XML is turned into the same JSON tree the old JSON files give, so one validator serves both. Old JSON files still load.

bool looksLikeXml(const std::string& text);

// Parses a project file or solution text, XML or JSON (chosen by the first character). Throws JsonError.
Json parseProjectText(const std::string& text);
Json parseSolutionText(const std::string& text);

// The XML of a project (or solution) JSON tree. Throws JsonError when the tree does not have the expected shape.
std::string projectToXml(const Json& root);
std::string solutionToXml(const Json& root);

// Converts the text of an old JSON project file or solution to XML (XML input is returned normalized).
std::string convertProjectText(const std::string& text);
std::string convertSolutionText(const std::string& text);

} // namespace coyote::pkg
