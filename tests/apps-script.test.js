const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../apps-script/Code.gs"), "utf8");
const context = vm.createContext({ console });
vm.runInContext(source, context);

test("treats differently formatted phones as an exact match", () => {
  const result = context.scoreValue_(
    "+375 (29) 123-45-67",
    "phone",
    "8 029 123 45 67",
    "phone",
  );
  assert.equal(result.exact, true);
  assert.equal(result.score, 100);
});

test("treats the same ad link with tracking parameters as exact", () => {
  const result = context.scoreValue_(
    "https://www.kufar.by/item/123?utm_source=test",
    "link",
    "kufar.by/item/123/",
    "link",
  );
  assert.equal(result.exact, true);
});

test("detects transliterated names as exact normalized variants", () => {
  const result = context.scoreValue_("Олег", "name", "Oleg", "name");
  assert.equal(result.exact, true);
});

test("gives a high fuzzy score to a one-character typo", () => {
  const result = context.scoreValue_("Макаревич", "name", "Макаревечь", "name");
  assert.equal(result.exact, false);
  assert.ok(result.score >= 90);
});

test("prevents spreadsheet formula injection", () => {
  assert.equal(context.safeSheetValue_("=IMPORTXML(\"url\")"), "'=IMPORTXML(\"url\")");
  assert.equal(context.safeSheetValue_("Олег"), "Олег");
});
