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

test("counts only records attached to the selected mailing stage", () => {
  const records = [
    { stageId: "stage-a" },
    { stageId: "stage-b" },
    { stageId: "stage-a" },
    { stageId: "" },
  ];
  assert.equal(context.countRecordsForStage_(records, "stage-a"), 2);
  assert.equal(context.countRecordsForStage_(records, "stage-b"), 1);
});

test("builds a public stage summary with a live contact count", () => {
  const stage = {
    id: "stage-a",
    name: "Рассылка · 12 августа 2026",
    startedAt: "2026-08-12T09:00:00.000Z",
    closedAt: "",
    status: "Активен",
  };
  const summary = context.publicStage_(stage, [
    { stageId: "stage-a" },
    { stageId: "stage-a" },
    { stageId: "stage-b" },
  ]);
  assert.equal(summary.count, 2);
  assert.equal(summary.status, "Активен");
});

test("returns active and most recent closed stage from prefetched data", () => {
  const records = [{ stageId: "closed" }, { stageId: "active" }];
  const stages = [
    { id: "closed", name: "Вчера", status: "Закрыт" },
    { id: "active", name: "Сегодня", status: "Активен" },
  ];
  const result = context.getStageState_(records, stages);
  assert.equal(result.active.name, "Сегодня");
  assert.equal(result.active.count, 1);
  assert.equal(result.lastClosed.name, "Вчера");
});

test("stores stage linkage in the two trailing lead columns", () => {
  const row = context.recordToRow_({
    id: "lead-1",
    name: "Олег",
    link: "",
    phone: "",
    externalId: "",
    firstContact: "2026-08-12",
    status: "Написал",
    note: "",
    manager: "Ярослав",
    createdAt: new Date("2026-08-12T09:00:00.000Z"),
    updatedAt: new Date("2026-08-12T09:00:00.000Z"),
    stageId: "stage-1",
    stageName: "Рассылка · 12 августа 2026",
  });
  assert.equal(row.length, 13);
  assert.equal(row[11], "stage-1");
  assert.equal(row[12], "Рассылка · 12 августа 2026");
});
