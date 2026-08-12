/**
 * Kufar CRM — Google Apps Script API для общей базы в Google Sheets.
 *
 * 1. Создайте пустую Google Таблицу.
 * 2. Откройте Расширения → Apps Script и вставьте этот файл.
 * 3. Один раз запустите функцию setup и разрешите доступ.
 * 4. Разверните скрипт как Web App от своего имени с доступом «Все».
 *
 * Полная пошаговая инструкция: SETUP.md в репозитории.
 */

const CRM_CONFIG = Object.freeze({
  SHEET_NAME: "Лиды",
  STAGE_SHEET_NAME: "Этапы",
  SPREADSHEET_PROPERTY: "KUFAR_CRM_SPREADSHEET_ID",
  MAX_RESULTS: 25,
  MAX_CELL_LENGTH: 5000,
});

const CRM_HEADERS = Object.freeze([
  "ID",
  "Имя / название",
  "Ссылка",
  "Телефон",
  "ID / артикул",
  "Дата первого контакта",
  "Статус",
  "Заметка",
  "Менеджер",
  "Создано",
  "Обновлено",
  "Этап ID",
  "Этап",
]);

const LEGACY_CRM_HEADERS = Object.freeze(CRM_HEADERS.slice(0, 11));

const STAGE_HEADERS = Object.freeze([
  "ID",
  "Название",
  "Начат",
  "Завершён",
  "Статус",
]);

const CRM_STATUSES = Object.freeze([
  "Написал",
  "Не ответил",
  "Ответил",
  "Заинтересован",
  "Отказ",
  "Другое",
]);

const FIELD_DEFINITIONS = Object.freeze([
  { key: "name", label: "имени / названии" },
  { key: "link", label: "ссылке" },
  { key: "phone", label: "телефоне" },
  { key: "externalId", label: "ID / артикуле" },
]);

const TRANSLIT_MAP = Object.freeze({
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "i",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "sch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
  і: "i",
  ў: "u",
});

/**
 * Выполните эту функцию вручную один раз перед первым развёртыванием.
 * Она привязывает API к текущей таблице и безопасно создаёт структуру листа.
 */
function setup() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error("Откройте Apps Script из нужной Google Таблицы и повторите setup().");
  }

  PropertiesService.getScriptProperties().setProperty(
    CRM_CONFIG.SPREADSHEET_PROPERTY,
    spreadsheet.getId(),
  );

  const sheet = getOrCreateSheet_(spreadsheet);
  ensureHeaders_(sheet);
  backfillSystemFields_(sheet);
  formatSheet_(sheet);
  const stageSheet = getOrCreateStageSheet_(spreadsheet);
  ensureStageHeaders_(stageSheet);
  formatStageSheet_(stageSheet);

  SpreadsheetApp.flush();
  return {
    ok: true,
    spreadsheetId: spreadsheet.getId(),
    sheetName: sheet.getName(),
    stageSheetName: stageSheet.getName(),
    message: "Kufar CRM готова. Теперь разверните скрипт как Web App.",
  };
}

/**
 * Запустите после ручной вставки старой базы: функция добавит служебные ID и даты,
 * не изменяя заполненные поля контактов.
 */
function repairData() {
  const sheet = getDataSheet_();
  const updatedRows = backfillSystemFields_(sheet);
  formatSheet_(sheet);
  const stageSheet = getStageSheet_();
  formatStageSheet_(stageSheet);
  SpreadsheetApp.flush();
  return { ok: true, updatedRows: updatedRows };
}

/** Открытие URL Web App в браузере — быстрая проверка работоспособности. */
function doGet() {
  return jsonResponse_({
    ok: true,
    service: "Kufar CRM API",
    message: "API работает. Запросы приложения отправляются методом POST.",
  });
}

/** Единая точка API для GitHub Pages. */
function doPost(event) {
  try {
    const request = parseRequest_(event);
    const action = cleanString_(request.action, 40).toLowerCase();

    if (action === "ping") {
      const records = readRecords_();
      return jsonResponse_({
        ok: true,
        data: {
          records: records.length,
          stageState: getStageState_(records),
          timestamp: new Date().toISOString(),
        },
      });
    }

    if (action === "stage") {
      return jsonResponse_({ ok: true, data: getStageState_() });
    }

    if (action === "startstage") {
      return jsonResponse_(startStage_());
    }

    if (action === "closestage") {
      return jsonResponse_(closeStage_(request.id));
    }

    if (action === "search") {
      return jsonResponse_({ ok: true, data: searchRecords_(request.query) });
    }

    if (action === "create") {
      return jsonResponse_(createRecord_(request.record || {}));
    }

    if (action === "update") {
      return jsonResponse_(updateRecord_(request.id, request.record || {}));
    }

    return jsonResponse_({
      ok: false,
      error: { code: "UNKNOWN_ACTION", message: "Неизвестное действие API." },
    });
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
    return jsonResponse_({
      ok: false,
      error: {
        code: "SERVER_ERROR",
        message: error && error.message ? error.message : "Внутренняя ошибка Apps Script.",
      },
    });
  }
}

function parseRequest_(event) {
  const contents = event && event.postData && event.postData.contents;
  if (contents) {
    try {
      return JSON.parse(contents);
    } catch (_error) {
      throw new Error("Тело запроса должно быть корректным JSON.");
    }
  }
  return (event && event.parameter) || {};
}

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function openSpreadsheet_() {
  const storedId = PropertiesService.getScriptProperties().getProperty(
    CRM_CONFIG.SPREADSHEET_PROPERTY,
  );

  if (storedId) return SpreadsheetApp.openById(storedId);

  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;

  throw new Error(
    "База не привязана. Откройте Apps Script из Google Таблицы и один раз запустите setup().",
  );
}

function getOrCreateSheet_(spreadsheet) {
  return (
    spreadsheet.getSheetByName(CRM_CONFIG.SHEET_NAME) ||
    spreadsheet.insertSheet(CRM_CONFIG.SHEET_NAME)
  );
}

function getOrCreateStageSheet_(spreadsheet) {
  return (
    spreadsheet.getSheetByName(CRM_CONFIG.STAGE_SHEET_NAME) ||
    spreadsheet.insertSheet(CRM_CONFIG.STAGE_SHEET_NAME)
  );
}

function getDataSheet_() {
  const spreadsheet = openSpreadsheet_();
  const sheet = getOrCreateSheet_(spreadsheet);
  ensureHeaders_(sheet);
  return sheet;
}

function getStageSheet_() {
  const spreadsheet = openSpreadsheet_();
  const sheet = getOrCreateStageSheet_(spreadsheet);
  ensureStageHeaders_(sheet);
  return sheet;
}

function ensureHeaders_(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, CRM_HEADERS.length).setValues([CRM_HEADERS.slice()]);
    return;
  }

  const existing = sheet
    .getRange(1, 1, 1, CRM_HEADERS.length)
    .getDisplayValues()[0]
    .map(String);
  const legacyValid = LEGACY_CRM_HEADERS.every(
    (header, index) => existing[index] === header,
  );
  if (!legacyValid) {
    throw new Error(
      `У листа «${CRM_CONFIG.SHEET_NAME}» неверные колонки. Сверьте первую строку с SETUP.md.`,
    );
  }

  CRM_HEADERS.forEach((header, index) => {
    if (existing[index] === header) return;
    if (index >= LEGACY_CRM_HEADERS.length && !existing[index]) {
      sheet.getRange(1, index + 1).setValue(header);
      return;
    }
    throw new Error(
      `У листа «${CRM_CONFIG.SHEET_NAME}» неверная колонка ${index + 1}. Ожидается «${header}».`,
    );
  });
}

function ensureStageHeaders_(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, STAGE_HEADERS.length).setValues([STAGE_HEADERS.slice()]);
    return;
  }

  const existing = sheet
    .getRange(1, 1, 1, STAGE_HEADERS.length)
    .getDisplayValues()[0]
    .map(String);
  const valid = STAGE_HEADERS.every((header, index) => existing[index] === header);
  if (!valid) {
    throw new Error(
      `У листа «${CRM_CONFIG.STAGE_SHEET_NAME}» неверные колонки. Запустите setup() повторно.`,
    );
  }
}

function formatSheet_(sheet) {
  sheet.setFrozenRows(1);
  sheet
    .getRange(1, 1, 1, CRM_HEADERS.length)
    .setBackground("#276ef1")
    .setFontColor("#ffffff")
    .setFontWeight("bold")
    .setHorizontalAlignment("left");

  const widths = [190, 210, 300, 150, 145, 170, 140, 320, 150, 175, 175, 190, 210];
  widths.forEach((width, index) => sheet.setColumnWidth(index + 1, width));
  sheet.setRowHeight(1, 34);

  const availableRows = Math.max(sheet.getMaxRows() - 1, 1);
  sheet.getRange(2, 6, availableRows, 1).setNumberFormat("dd.mm.yyyy");
  sheet.getRange(2, 10, availableRows, 2).setNumberFormat("dd.mm.yyyy hh:mm");
  sheet.getRange(2, 1, availableRows, CRM_HEADERS.length).setVerticalAlignment("top");
  sheet.getRange(2, 8, availableRows, 1).setWrap(true);

  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(CRM_STATUSES.slice(), true)
    .setAllowInvalid(true)
    .build();
  sheet.getRange(2, 7, availableRows, 1).setDataValidation(statusRule);

  if (!sheet.getFilter()) {
    sheet.getRange(1, 1, sheet.getMaxRows(), CRM_HEADERS.length).createFilter();
  }
}

function formatStageSheet_(sheet) {
  sheet.setFrozenRows(1);
  sheet
    .getRange(1, 1, 1, STAGE_HEADERS.length)
    .setBackground("#16835a")
    .setFontColor("#ffffff")
    .setFontWeight("bold")
    .setHorizontalAlignment("left");

  const widths = [190, 240, 175, 175, 120];
  widths.forEach((width, index) => sheet.setColumnWidth(index + 1, width));
  sheet.setRowHeight(1, 34);

  const availableRows = Math.max(sheet.getMaxRows() - 1, 1);
  sheet.getRange(2, 3, availableRows, 2).setNumberFormat("dd.mm.yyyy hh:mm");
  sheet.getRange(2, 1, availableRows, STAGE_HEADERS.length).setVerticalAlignment("top");
}

function backfillSystemFields_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;

  const range = sheet.getRange(2, 1, lastRow - 1, CRM_HEADERS.length);
  const values = range.getValues();
  const now = new Date();
  let updatedRows = 0;

  values.forEach((row) => {
    const hasContactData = row.slice(1, 9).some((value) => String(value || "").trim());
    if (!hasContactData) return;

    let changed = false;
    if (!String(row[0] || "").trim()) {
      row[0] = Utilities.getUuid();
      changed = true;
    }
    if (!row[9]) {
      row[9] = now;
      changed = true;
    }
    if (!row[10]) {
      row[10] = now;
      changed = true;
    }
    if (changed) updatedRows += 1;
  });

  if (updatedRows) range.setValues(values);
  return updatedRows;
}

function readRecords_() {
  const sheet = getDataSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  return sheet
    .getRange(2, 1, lastRow - 1, CRM_HEADERS.length)
    .getValues()
    .map((row, index) => recordFromRow_(row, index + 2))
    .filter((record) => record.id || record.name || record.link || record.phone || record.externalId);
}

function readStages_() {
  const sheet = getStageSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  return sheet
    .getRange(2, 1, lastRow - 1, STAGE_HEADERS.length)
    .getValues()
    .map((row, index) => stageFromRow_(row, index + 2))
    .filter((stage) => stage.id && stage.name);
}

function stageFromRow_(row, rowNumber) {
  return {
    id: cleanString_(row[0], 200),
    name: cleanString_(row[1], 500),
    startedAt: formatTimestampIso_(row[2]),
    closedAt: formatTimestampIso_(row[3]),
    status: cleanString_(row[4], 100),
    _row: rowNumber,
  };
}

function countRecordsForStage_(records, stageId) {
  if (!stageId) return 0;
  return records.filter((record) => record.stageId === stageId).length;
}

function publicStage_(stage, records) {
  if (!stage) return null;
  return {
    id: stage.id,
    name: stage.name,
    startedAt: stage.startedAt,
    closedAt: stage.closedAt,
    status: stage.status,
    count: countRecordsForStage_(records, stage.id),
  };
}

function getStageState_(prefetchedRecords, prefetchedStages) {
  const records = prefetchedRecords || readRecords_();
  const stages = prefetchedStages || readStages_();
  const active = stages
    .slice()
    .reverse()
    .find((stage) => stage.status === "Активен");
  const lastClosed = stages
    .slice()
    .reverse()
    .find((stage) => stage.status === "Закрыт");

  return {
    active: publicStage_(active, records),
    lastClosed: publicStage_(lastClosed, records),
  };
}

function defaultStageName_(date, stages) {
  const months = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
  ];
  const timezone = Session.getScriptTimeZone();
  const day = Number(Utilities.formatDate(date, timezone, "d"));
  const month = Number(Utilities.formatDate(date, timezone, "M"));
  const year = Utilities.formatDate(date, timezone, "yyyy");
  const dateKey = Utilities.formatDate(date, timezone, "yyyy-MM-dd");
  const stagesToday = stages.filter((stage) => {
    if (!stage.startedAt) return false;
    return Utilities.formatDate(new Date(stage.startedAt), timezone, "yyyy-MM-dd") === dateKey;
  }).length;
  const suffix = stagesToday ? ` · ${stagesToday + 1}` : "";
  return `Рассылка · ${day} ${months[month - 1]} ${year}${suffix}`;
}

function startStage_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const stages = readStages_();
    const existing = stages.find((stage) => stage.status === "Активен");
    const records = readRecords_();
    if (existing) {
      return {
        ok: false,
        error: {
          code: "STAGE_ACTIVE",
          message: "Этап уже начат.",
          stageState: getStageState_(records, stages),
        },
      };
    }

    const now = new Date();
    const stage = {
      id: Utilities.getUuid(),
      name: defaultStageName_(now, stages),
      startedAt: now,
      closedAt: "",
      status: "Активен",
    };
    const sheet = getStageSheet_();
    sheet.appendRow([
      safeSheetValue_(stage.id),
      safeSheetValue_(stage.name),
      stage.startedAt,
      "",
      stage.status,
    ]);
    SpreadsheetApp.flush();

    stages.push(stage);
    return { ok: true, data: getStageState_(records, stages) };
  } finally {
    lock.releaseLock();
  }
}

function closeStage_(rawId) {
  const id = cleanString_(rawId, 200);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const stages = readStages_();
    const active = stages
      .slice()
      .reverse()
      .find((stage) => stage.status === "Активен");
    if (!active) {
      return {
        ok: false,
        error: { code: "NO_ACTIVE_STAGE", message: "Активного этапа уже нет." },
      };
    }
    if (id && active.id !== id) {
      return {
        ok: false,
        error: {
          code: "STAGE_CHANGED",
          message: "Текущий этап изменился. Обновите страницу и повторите действие.",
        },
      };
    }

    const closedAt = new Date();
    const sheet = getStageSheet_();
    sheet.getRange(active._row, 4, 1, 2).setValues([[closedAt, "Закрыт"]]);
    SpreadsheetApp.flush();

    active.closedAt = closedAt.toISOString();
    active.status = "Закрыт";
    const records = readRecords_();
    return {
      ok: true,
      data: {
        closed: publicStage_(active, records),
        stageState: getStageState_(records, stages),
      },
    };
  } finally {
    lock.releaseLock();
  }
}

function recordFromRow_(row, rowNumber) {
  return {
    id: cleanString_(row[0], 200),
    name: cleanString_(row[1], 500),
    link: cleanString_(row[2], 1500),
    phone: cleanString_(row[3], 150),
    externalId: cleanString_(row[4], 300),
    firstContact: formatDateIso_(row[5]),
    status: cleanString_(row[6], 100),
    note: cleanString_(row[7], CRM_CONFIG.MAX_CELL_LENGTH),
    manager: cleanString_(row[8], 300),
    createdAt: formatTimestampIso_(row[9]),
    updatedAt: formatTimestampIso_(row[10]),
    stageId: cleanString_(row[11], 200),
    stageName: cleanString_(row[12], 500),
    _row: rowNumber,
  };
}

function publicRecord_(record) {
  return {
    id: record.id,
    name: record.name,
    link: record.link,
    phone: record.phone,
    externalId: record.externalId,
    firstContact: record.firstContact,
    status: record.status,
    note: record.note,
    manager: record.manager,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    stageId: record.stageId,
    stageName: record.stageName,
  };
}

function searchRecords_(rawQuery) {
  const query = cleanString_(rawQuery, 1500);
  if (!query) throw new Error("Введите данные для поиска.");

  const records = readRecords_();
  const queryType = classifyInput_(query);
  const thresholdByType = { name: 48, link: 44, phone: 58, externalId: 54 };
  const threshold = thresholdByType[queryType] || 48;

  const matches = records
    .map((record) => scoreRecord_(query, queryType, record))
    .filter((record) => record.exact || record.score >= threshold)
    .sort((left, right) => {
      if (left.exact !== right.exact) return left.exact ? -1 : 1;
      if (right.score !== left.score) return right.score - left.score;
      return String(right.updatedAt || "").localeCompare(String(left.updatedAt || ""));
    });

  return {
    query: query,
    queryType: queryType,
    scanned: records.length,
    exact: matches.filter((record) => record.exact).slice(0, CRM_CONFIG.MAX_RESULTS),
    similar: matches.filter((record) => !record.exact).slice(0, CRM_CONFIG.MAX_RESULTS),
  };
}

function scoreRecord_(query, queryType, record) {
  let best = {
    score: 0,
    exact: false,
    field: "name",
    value: record.name || record.link || record.phone || record.externalId || "",
    reason: "Похожая запись",
  };

  FIELD_DEFINITIONS.forEach((field) => {
    const value = record[field.key];
    if (!value) return;

    const result = scoreValue_(query, queryType, value, field.key);
    if (
      result.score > best.score ||
      (result.score === best.score && result.exact && !best.exact)
    ) {
      best = {
        score: result.score,
        exact: result.exact,
        field: field.key,
        value: value,
        reason: result.exact
          ? `Точное совпадение по ${field.label}`
          : `${result.reason} по ${field.label}`,
      };
    }
  });

  const output = publicRecord_(record);
  output.score = best.score;
  output.exact = best.exact;
  output.matchField = best.field;
  output.matchValue = best.value;
  output.reason = best.reason;
  return output;
}

function scoreValue_(query, queryType, candidate, fieldType) {
  const queryVariants = normalizedVariants_(query, queryType);
  const candidateVariants = normalizedVariants_(candidate, fieldType);

  if (setsIntersect_(queryVariants, candidateVariants)) {
    return { score: 100, exact: true, reason: "Точное совпадение" };
  }

  let best = 0;
  let reason = "Схожее значение";

  queryVariants.forEach((queryValue) => {
    candidateVariants.forEach((candidateValue) => {
      if (!queryValue || !candidateValue) return;

      const shorter = Math.min(queryValue.length, candidateValue.length);
      const longer = Math.max(queryValue.length, candidateValue.length);
      const contains =
        shorter >= 4 &&
        (queryValue.indexOf(candidateValue) >= 0 || candidateValue.indexOf(queryValue) >= 0);

      if (contains) {
        const containsScore = Math.min(97, 90 + Math.round((shorter / longer) * 7));
        if (containsScore > best) {
          best = containsScore;
          reason = "Частичное совпадение";
        }
      }

      const jaro = jaroWinkler_(queryValue, candidateValue) * 100;
      const edit = levenshteinSimilarity_(queryValue, candidateValue) * 100;
      const dice = diceCoefficient_(queryValue, candidateValue) * 100;
      const tokens = tokenSimilarity_(queryValue, candidateValue) * 100;
      const combined = Math.round(Math.max(jaro, edit, dice, tokens));

      if (combined > best) {
        best = combined;
        reason = "Похожее написание";
      }
    });
  });

  const compactQuery = normalizeText_(query).replace(/\s/g, "");
  if (compactQuery.length <= 3 && best < 90) best = Math.min(best, 55);

  if (queryType === fieldType && best >= 35) best = Math.min(99, best + 2);
  return { score: Math.max(0, Math.min(99, Math.round(best))), exact: false, reason: reason };
}

function createRecord_(input) {
  const candidate = validateAndCleanRecord_(input);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const records = readRecords_();
    const stages = readStages_();
    const activeStage = stages
      .slice()
      .reverse()
      .find((stage) => stage.status === "Активен");
    if (!activeStage) {
      return {
        ok: false,
        error: {
          code: "NO_ACTIVE_STAGE",
          message: "Сначала начните новый этап рассылки.",
        },
      };
    }

    const duplicates = findExactDuplicates_(candidate, "", records);
    if (duplicates.length) return duplicateResponse_(duplicates);

    const now = new Date();
    const record = {
      id: Utilities.getUuid(),
      name: candidate.name,
      link: candidate.link,
      phone: candidate.phone,
      externalId: candidate.externalId,
      firstContact: candidate.firstContact,
      status: candidate.status,
      note: candidate.note,
      manager: candidate.manager,
      createdAt: now,
      updatedAt: now,
      stageId: activeStage.id,
      stageName: activeStage.name,
    };

    const sheet = getDataSheet_();
    const rowNumber = sheet.getLastRow() + 1;
    sheet.getRange(rowNumber, 1, 1, CRM_HEADERS.length).setValues([recordToRow_(record)]);
    SpreadsheetApp.flush();

    records.push(record);
    return {
      ok: true,
      data: {
        record: publicRecord_(record),
        stageState: getStageState_(records, stages),
      },
    };
  } finally {
    lock.releaseLock();
  }
}

function updateRecord_(rawId, input) {
  const id = cleanString_(rawId, 200);
  if (!id) {
    return {
      ok: false,
      error: { code: "MISSING_ID", message: "Не указан ID изменяемой записи." },
    };
  }

  const candidate = validateAndCleanRecord_(input);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const records = readRecords_();
    const existing = records.find((record) => record.id === id);
    if (!existing) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "Запись уже удалена или не существует." },
      };
    }

    const duplicates = findExactDuplicates_(candidate, id, records);
    if (duplicates.length) return duplicateResponse_(duplicates);

    const record = {
      id: existing.id,
      name: candidate.name,
      link: candidate.link,
      phone: candidate.phone,
      externalId: candidate.externalId,
      firstContact: candidate.firstContact,
      status: candidate.status,
      note: candidate.note,
      manager: candidate.manager,
      createdAt: existing.createdAt ? new Date(existing.createdAt) : new Date(),
      updatedAt: new Date(),
      stageId: existing.stageId,
      stageName: existing.stageName,
    };

    const sheet = getDataSheet_();
    sheet
      .getRange(existing._row, 1, 1, CRM_HEADERS.length)
      .setValues([recordToRow_(record)]);
    SpreadsheetApp.flush();

    return { ok: true, data: { record: publicRecord_(record) } };
  } finally {
    lock.releaseLock();
  }
}

function validateAndCleanRecord_(input) {
  const record = {
    name: cleanString_(input.name, 500),
    link: cleanString_(input.link, 1500),
    phone: cleanString_(input.phone, 150),
    externalId: cleanString_(input.externalId, 300),
    firstContact: cleanString_(input.firstContact, 20),
    status: cleanString_(input.status, 100) || "Написал",
    note: cleanString_(input.note, CRM_CONFIG.MAX_CELL_LENGTH),
    manager: cleanString_(input.manager, 300),
  };

  if (!record.name && !record.link && !record.phone && !record.externalId) {
    throw new Error("Заполните хотя бы имя, ссылку, телефон или ID.");
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(record.firstContact)) {
    throw new Error("Дата первого контакта должна быть в формате ГГГГ-ММ-ДД.");
  }

  if (record.link && !normalizeUrl_(record.link)) {
    throw new Error("Проверьте ссылку на профиль или объявление.");
  }

  return record;
}

function findExactDuplicates_(candidate, excludedId, prefetchedRecords) {
  const records = prefetchedRecords || readRecords_();
  return records
    .filter((record) => record.id !== excludedId)
    .map((record) => {
      const field = firstDuplicateField_(candidate, record);
      if (!field) return null;
      const result = publicRecord_(record);
      result.score = 100;
      result.exact = true;
      result.matchField = field.key;
      result.matchValue = record[field.key];
      result.reason = `Точное совпадение по ${field.label}`;
      return result;
    })
    .filter(Boolean)
    .slice(0, CRM_CONFIG.MAX_RESULTS);
}

function firstDuplicateField_(candidate, existing) {
  return (
    FIELD_DEFINITIONS.find((field) => {
      if (!candidate[field.key] || !existing[field.key]) return false;
      return setsIntersect_(
        normalizedVariants_(candidate[field.key], field.key),
        normalizedVariants_(existing[field.key], field.key),
      );
    }) || null
  );
}

function duplicateResponse_(duplicates) {
  return {
    ok: false,
    error: {
      code: "DUPLICATE",
      message: "Запись не добавлена: в базе уже есть точное совпадение.",
      duplicates: duplicates,
    },
  };
}

function recordToRow_(record) {
  return [
    safeSheetValue_(record.id),
    safeSheetValue_(record.name),
    safeSheetValue_(record.link),
    safeSheetValue_(record.phone),
    safeSheetValue_(record.externalId),
    dateFromIso_(record.firstContact),
    safeSheetValue_(record.status),
    safeSheetValue_(record.note),
    safeSheetValue_(record.manager),
    record.createdAt instanceof Date ? record.createdAt : new Date(record.createdAt),
    record.updatedAt instanceof Date ? record.updatedAt : new Date(record.updatedAt),
    safeSheetValue_(record.stageId),
    safeSheetValue_(record.stageName),
  ];
}

function safeSheetValue_(value) {
  const text = cleanString_(value, CRM_CONFIG.MAX_CELL_LENGTH);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function dateFromIso_(isoDate) {
  const parts = String(isoDate).split("-").map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
}

function formatDateIso_(value) {
  if (!value) return "";
  if (Object.prototype.toString.call(value) === "[object Date]" && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd");
  }
  const stringValue = cleanString_(value, 30);
  const match = stringValue.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : stringValue;
}

function formatTimestampIso_(value) {
  if (!value) return "";
  if (Object.prototype.toString.call(value) === "[object Date]" && !isNaN(value.getTime())) {
    return value.toISOString();
  }
  return cleanString_(value, 50);
}

function cleanString_(value, maximumLength) {
  const limit = maximumLength || CRM_CONFIG.MAX_CELL_LENGTH;
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim()
    .slice(0, limit);
}

function fold_(value) {
  return cleanString_(value, CRM_CONFIG.MAX_CELL_LENGTH)
    .toLowerCase()
    .replace(/ё/g, "е")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

function normalizeText_(value) {
  return fold_(value)
    .replace(/[^a-z0-9\u0400-\u04ff]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function transliterate_(value) {
  return Array.from(normalizeText_(value))
    .map((character) =>
      Object.prototype.hasOwnProperty.call(TRANSLIT_MAP, character)
        ? TRANSLIT_MAP[character]
        : character,
    )
    .join("")
    .replace(/[^a-z0-9]+/g, "");
}

function normalizePhone_(value) {
  const digits = cleanString_(value, 200).replace(/\D/g, "");
  if (!digits) return "";
  return digits.length > 9 ? digits.slice(-9) : digits;
}

function normalizeUrl_(value) {
  let source = cleanString_(value, 1500).toLowerCase();
  if (!source) return "";

  try {
    source = decodeURIComponent(source);
  } catch (_error) {
    // Keep the original text when percent encoding is incomplete.
  }

  return source
    .replace(/^[a-z][a-z\d+.-]*:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .replace(/\s+/g, "");
}

function classifyInput_(value) {
  const raw = cleanString_(value, 1500);
  const digits = raw.replace(/\D/g, "");

  if (
    /^(?:https?:\/\/|www\.)/i.test(raw) ||
    /(?:^|\.)kufar\.by(?:\/|$)/i.test(raw) ||
    (/^[\w.-]+\.[a-z]{2,}(?:\/|$)/i.test(raw) && !/\s/.test(raw))
  ) {
    return "link";
  }

  if (digits.length >= 7 && /^[+\d\s().-]+$/.test(raw)) return "phone";
  if (/^(?:id|арт(?:икул)?)[\s:#-]*[\w-]+$/i.test(raw)) return "externalId";
  return "name";
}

function normalizedVariants_(value, type) {
  const variants = [];
  const text = normalizeText_(value);
  const compactText = text.replace(/\s/g, "");
  const transliterated = transliterate_(value);

  if (text) variants.push(text);
  if (compactText) variants.push(compactText);
  if (transliterated) variants.push(transliterated);

  if (type === "phone" || classifyInput_(value) === "phone") {
    const phone = normalizePhone_(value);
    if (phone) variants.push(phone);
  }

  if (type === "link" || classifyInput_(value) === "link") {
    const url = normalizeUrl_(value);
    if (url) variants.push(url);
  }

  return Array.from(new Set(variants));
}

function setsIntersect_(left, right) {
  const rightSet = new Set(right);
  return left.some((value) => rightSet.has(value));
}

function tokenSimilarity_(left, right) {
  const leftTokens = new Set(String(left).split(/\s+/).filter(Boolean));
  const rightTokens = new Set(String(right).split(/\s+/).filter(Boolean));
  if (!leftTokens.size || !rightTokens.size) return 0;

  let intersection = 0;
  leftTokens.forEach((token) => {
    if (rightTokens.has(token)) intersection += 1;
  });
  return (2 * intersection) / (leftTokens.size + rightTokens.size);
}

function diceCoefficient_(left, right) {
  if (left === right) return 1;
  if (left.length < 2 || right.length < 2) return 0;

  const pairs = new Map();
  for (let index = 0; index < left.length - 1; index += 1) {
    const pair = left.slice(index, index + 2);
    pairs.set(pair, (pairs.get(pair) || 0) + 1);
  }

  let overlap = 0;
  for (let index = 0; index < right.length - 1; index += 1) {
    const pair = right.slice(index, index + 2);
    const count = pairs.get(pair) || 0;
    if (count > 0) {
      overlap += 1;
      pairs.set(pair, count - 1);
    }
  }

  return (2 * overlap) / (left.length + right.length - 2);
}

function levenshteinSimilarity_(left, right) {
  if (left === right) return 1;
  if (!left.length || !right.length) return 0;

  const a = left.slice(0, 240);
  const b = right.slice(0, 240);
  let previous = Array.from({ length: b.length + 1 }, (_value, index) => index);

  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost,
      );
    }
    previous = current;
  }

  return 1 - previous[b.length] / Math.max(a.length, b.length);
}

function jaroWinkler_(left, right) {
  if (left === right) return 1;
  if (!left.length || !right.length) return 0;

  const matchDistance = Math.max(Math.floor(Math.max(left.length, right.length) / 2) - 1, 0);
  const leftMatches = new Array(left.length).fill(false);
  const rightMatches = new Array(right.length).fill(false);
  let matches = 0;

  for (let i = 0; i < left.length; i += 1) {
    const start = Math.max(0, i - matchDistance);
    const end = Math.min(i + matchDistance + 1, right.length);
    for (let j = start; j < end; j += 1) {
      if (rightMatches[j] || left[i] !== right[j]) continue;
      leftMatches[i] = true;
      rightMatches[j] = true;
      matches += 1;
      break;
    }
  }

  if (!matches) return 0;

  const matchedLeft = [];
  const matchedRight = [];
  leftMatches.forEach((matched, index) => {
    if (matched) matchedLeft.push(left[index]);
  });
  rightMatches.forEach((matched, index) => {
    if (matched) matchedRight.push(right[index]);
  });

  let transpositions = 0;
  for (let index = 0; index < matchedLeft.length; index += 1) {
    if (matchedLeft[index] !== matchedRight[index]) transpositions += 1;
  }

  const jaro =
    (matches / left.length +
      matches / right.length +
      (matches - transpositions / 2) / matches) /
    3;

  let prefix = 0;
  while (prefix < Math.min(4, left.length, right.length) && left[prefix] === right[prefix]) {
    prefix += 1;
  }

  return jaro + prefix * 0.1 * (1 - jaro);
}
