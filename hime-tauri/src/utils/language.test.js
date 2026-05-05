import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getIconFromExtension, getLanguageFromExtension } from "./language.js";

describe("language utilities", () => {
  it("maps common file extensions to Monaco language identifiers", () => {
    assert.equal(getLanguageFromExtension("src/main.rs"), "rust");
    assert.equal(getLanguageFromExtension("src/App.jsx"), "javascript");
    assert.equal(getLanguageFromExtension("README.md"), "markdown");
  });

  it("falls back safely for unknown extensions", () => {
    assert.equal(getLanguageFromExtension("archive.unknown"), "plaintext");
    assert.equal(getIconFromExtension("archive.unknown"), "📄");
  });
});
