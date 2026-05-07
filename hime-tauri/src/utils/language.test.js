import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getIconFromExtension, getLanguageFromExtension, getLanguageLabelFromExtension, getMonacoLanguageFromExtension } from "./language.js";

describe("language utilities", () => {
  it("maps common file extensions to Monaco language identifiers", () => {
    assert.equal(getLanguageFromExtension("src/main.rs"), "rust");
    assert.equal(getLanguageFromExtension("src/App.jsx"), "javascriptreact");
    assert.equal(getLanguageFromExtension("src/App.tsx"), "typescriptreact");
    assert.equal(getLanguageFromExtension("README.md"), "markdown");
  });

  it("maps VS Code React language ids to Monaco tokenizers", () => {
    assert.equal(getMonacoLanguageFromExtension("src/App.jsx"), "javascriptreact");
    assert.equal(getMonacoLanguageFromExtension("src/App.tsx"), "typescriptreact");
    assert.equal(getLanguageLabelFromExtension("src/App.jsx"), "JavaScript React");
    assert.equal(getLanguageLabelFromExtension("src/App.tsx"), "TypeScript React");
  });

  it("maps C and C++ project files to Monaco language identifiers", () => {
    assert.equal(getLanguageFromExtension("src/main.c"), "c");
    assert.equal(getLanguageFromExtension("src/main.cpp"), "cpp");
    assert.equal(getLanguageFromExtension("include/app.hpp"), "cpp");
    assert.equal(getLanguageFromExtension("CMakeLists.txt"), "cmake");
    assert.equal(getLanguageFromExtension("Makefile"), "makefile");
  });

  it("uses recognizable JavaScript and TypeScript file icons", () => {
    assert.equal(getIconFromExtension("src/main.js"), "JS");
    assert.equal(getIconFromExtension("src/main.jsx"), "⚛️");
    assert.equal(getIconFromExtension("src/main.ts"), "TS");
    assert.equal(getIconFromExtension("src/main.tsx"), "⚛️");
  });

  it("uses C/C++ build file icons", () => {
    assert.equal(getIconFromExtension("CMakeLists.txt"), "🧱");
    assert.equal(getIconFromExtension("Makefile"), "🛠️");
    assert.equal(getIconFromExtension("src/main.cpp"), "⚙️");
  });

  it("falls back safely for unknown extensions", () => {
    assert.equal(getLanguageFromExtension("archive.unknown"), "plaintext");
    assert.equal(getIconFromExtension("archive.unknown"), "📄");
  });
});
