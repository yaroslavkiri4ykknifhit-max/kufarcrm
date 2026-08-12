const test = require("node:test");
const assert = require("node:assert/strict");

const search = require("../search-utils.js");

test("normalizes names regardless of case and extra spaces", () => {
  assert.equal(search.normalizeText("  ИП   Макаревич  "), "ип макаревич");
  assert.equal(search.compact("ИП Макаревич"), "ипмакаревич");
});

test("normalizes Belarusian phone formats to the last nine digits", () => {
  assert.equal(search.normalizePhone("+375 (29) 123-45-67"), "291234567");
  assert.equal(search.normalizePhone("8 029 123 45 67"), "291234567");
});

test("normalizes links without protocol, query, fragment and trailing slash", () => {
  assert.equal(
    search.normalizeUrl("https://www.kufar.by/item/123/?utm_source=test#photo"),
    "kufar.by/item/123",
  );
  assert.equal(search.normalizeUrl("kufar.by/item/123"), "kufar.by/item/123");
});

test("classifies common input types", () => {
  assert.equal(search.classifyInput("Олег"), "name");
  assert.equal(search.classifyInput("+375 29 123-45-67"), "phone");
  assert.equal(search.classifyInput("https://kufar.by/item/123"), "link");
  assert.equal(search.classifyInput("ID: A-123"), "externalId");
});

test("creates transliterated variants for exact cross-alphabet comparison", () => {
  assert.ok(search.normalizedVariants("Олег", "name").includes("oleg"));
  assert.ok(search.normalizedVariants("Oleg", "name").includes("oleg"));
});

test("highlights matching characters while escaping unsafe HTML", () => {
  const highlighted = search.highlightHtml("олег", "Олежек <script>");
  assert.match(highlighted, /<mark>Оле<\/mark>/);
  assert.doesNotMatch(highlighted, /<script>/);
  assert.match(highlighted, /&lt;script&gt;/);
});
