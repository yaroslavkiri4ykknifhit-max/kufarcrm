(function initializeKufarCrm() {
  "use strict";

  const config = window.KUFAR_CRM_CONFIG || {};
  const searchUtils = window.KufarSearch;
  const apiUrl = String(config.API_URL || "").trim();
  const isConfigured = (() => {
    if (!apiUrl || apiUrl.includes("PASTE_")) return false;
    try {
      const parsed = new URL(apiUrl);
      const localHost = ["127.0.0.1", "localhost", "::1"].includes(parsed.hostname);
      return parsed.protocol === "https:" || (parsed.protocol === "http:" && localHost);
    } catch (_error) {
      return false;
    }
  })();

  const state = {
    lastQuery: "",
    lastResponse: null,
    editingRecord: null,
    stageState: null,
    stageBusy: false,
    busy: false,
  };

  const elements = {
    addPanel: document.querySelector("#addPanel"),
    addPanelText: document.querySelector("#addPanelText"),
    addPanelTitle: document.querySelector("#addPanelTitle"),
    cancelModalButton: document.querySelector("#cancelModalButton"),
    cancelCloseStageButton: document.querySelector("#cancelCloseStageButton"),
    clearSearchButton: document.querySelector("#clearSearchButton"),
    closeStageButton: document.querySelector("#closeStageButton"),
    closeStageCount: document.querySelector("#closeStageCount"),
    closeStageCountLabel: document.querySelector("#closeStageCountLabel"),
    closeStageError: document.querySelector("#closeStageError"),
    closeStageModal: document.querySelector("#closeStageModal"),
    closeModalButton: document.querySelector("#closeModalButton"),
    confirmCloseStageButton: document.querySelector("#confirmCloseStageButton"),
    connectionPill: document.querySelector("#connectionPill"),
    connectionText: document.querySelector("#connectionText"),
    errorMessage: document.querySelector("#errorMessage"),
    errorState: document.querySelector("#errorState"),
    errorTitle: document.querySelector("#errorTitle"),
    exactCount: document.querySelector("#exactCount"),
    exactResults: document.querySelector("#exactResults"),
    exactSection: document.querySelector("#exactSection"),
    formError: document.querySelector("#formError"),
    loadingState: document.querySelector("#loadingState"),
    dismissCloseStageButton: document.querySelector("#dismissCloseStageButton"),
    modalEyebrow: document.querySelector("#modalEyebrow"),
    modalTitle: document.querySelector("#modalTitle"),
    noResults: document.querySelector("#noResults"),
    openCreateButton: document.querySelector("#openCreateButton"),
    recordExternalId: document.querySelector("#recordExternalId"),
    recordFirstContact: document.querySelector("#recordFirstContact"),
    recordForm: document.querySelector("#recordForm"),
    recordId: document.querySelector("#recordId"),
    recordLink: document.querySelector("#recordLink"),
    recordManager: document.querySelector("#recordManager"),
    recordModal: document.querySelector("#recordModal"),
    recordName: document.querySelector("#recordName"),
    recordNote: document.querySelector("#recordNote"),
    recordPhone: document.querySelector("#recordPhone"),
    recordStatus: document.querySelector("#recordStatus"),
    recordCardTemplate: document.querySelector("#recordCardTemplate"),
    resultSummary: document.querySelector("#resultSummary"),
    resultsState: document.querySelector("#resultsState"),
    retryButton: document.querySelector("#retryButton"),
    saveRecordButton: document.querySelector("#saveRecordButton"),
    saveRecordText: document.querySelector("#saveRecordText"),
    searchButton: document.querySelector("#searchButton"),
    searchForm: document.querySelector("#searchForm"),
    searchInput: document.querySelector("#searchInput"),
    similarCount: document.querySelector("#similarCount"),
    similarResults: document.querySelector("#similarResults"),
    similarSection: document.querySelector("#similarSection"),
    stageCount: document.querySelector("#stageCount"),
    stageCountLabel: document.querySelector("#stageCountLabel"),
    stageDescription: document.querySelector("#stageDescription"),
    stageLabel: document.querySelector("#stageLabel"),
    stageName: document.querySelector("#stageName"),
    stageTracker: document.querySelector("#stageTracker"),
    startStageButton: document.querySelector("#startStageButton"),
    startStageText: document.querySelector("#startStageText"),
    toastRegion: document.querySelector("#toastRegion"),
    welcomeState: document.querySelector("#welcomeState"),
  };

  function todayIso() {
    const today = new Date();
    const offset = today.getTimezoneOffset() * 60_000;
    return new Date(today.getTime() - offset).toISOString().slice(0, 10);
  }

  function setConnection(stateName, text) {
    elements.connectionPill.dataset.state = stateName;
    elements.connectionText.textContent = text;
  }

  function setView(view) {
    elements.welcomeState.hidden = view !== "welcome";
    elements.loadingState.hidden = view !== "loading";
    elements.resultsState.hidden = view !== "results";
    elements.errorState.hidden = view !== "error";
  }

  function setBusy(isBusy) {
    state.busy = isBusy;
    elements.searchButton.disabled = isBusy;
    elements.saveRecordButton.disabled = isBusy;
  }

  function setStageBusy(isBusy) {
    state.stageBusy = isBusy;
    elements.startStageButton.disabled = isBusy;
    elements.closeStageButton.disabled = isBusy;
    elements.confirmCloseStageButton.disabled = isBusy;
  }

  function showError(title, message) {
    elements.errorTitle.textContent = title;
    elements.errorMessage.textContent = message;
    setView("error");
  }

  function humanizeError(error) {
    if (error?.name === "AbortError") {
      return "Google Sheets отвечает слишком долго. Проверьте интернет и повторите попытку.";
    }

    if (/Failed to fetch|NetworkError|Load failed/i.test(error?.message || "")) {
      return "Нет связи с Google Apps Script. Проверьте URL API и доступ к Web App для всех пользователей.";
    }

    return error?.message || "Неизвестная ошибка. Попробуйте ещё раз.";
  }

  async function apiRequest(payload) {
    if (!isConfigured) {
      throw new Error(
        "API ещё не настроен. Вставьте URL Google Apps Script Web App в файл config.js.",
      );
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(
      () => controller.abort(),
      Number(config.REQUEST_TIMEOUT_MS) || 20000,
    );

    try {
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
        redirect: "follow",
        cache: "no-store",
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`API вернул ошибку ${response.status}.`);
      }

      let result;
      try {
        result = await response.json();
      } catch (_error) {
        throw new Error(
          "Apps Script вернул не JSON. Проверьте, что Web App развёрнут из файла Code.gs.",
        );
      }

      return result;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function pluralize(count, forms) {
    const absolute = Math.abs(Number(count)) % 100;
    const last = absolute % 10;
    if (absolute > 10 && absolute < 20) return forms[2];
    if (last > 1 && last < 5) return forms[1];
    if (last === 1) return forms[0];
    return forms[2];
  }

  function formatDate(value) {
    if (!value) return "Дата не указана";
    const parts = String(value).slice(0, 10).split("-").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return String(value);
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    return new Intl.DateTimeFormat("ru-RU", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  }

  function formatDateTime(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("ru-RU", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }

  function contactWord(count) {
    return pluralize(count, ["контакт", "контакта", "контактов"]);
  }

  function renderStageUnavailable(message) {
    state.stageState = null;
    elements.stageTracker.dataset.state = "unavailable";
    elements.stageLabel.textContent = "Этап рассылки";
    elements.stageName.textContent = "Этапы пока недоступны";
    elements.stageDescription.textContent = message || "Обновите Google Apps Script до новой версии";
    elements.stageCount.textContent = "—";
    elements.stageCountLabel.textContent = "нет данных";
    elements.startStageButton.hidden = true;
    elements.closeStageButton.hidden = true;
  }

  function renderStageState(stageState) {
    if (!stageState || typeof stageState !== "object") {
      renderStageUnavailable();
      return;
    }

    state.stageState = stageState;
    const active = stageState.active;
    const lastClosed = stageState.lastClosed;

    if (active) {
      const count = Number(active.count) || 0;
      elements.stageTracker.dataset.state = "active";
      elements.stageLabel.textContent = "Текущий этап";
      elements.stageName.textContent = active.name || "Рассылка";
      elements.stageDescription.textContent = active.startedAt
        ? `Начат ${formatDateTime(active.startedAt)}`
        : "Этап идёт";
      elements.stageCount.textContent = count;
      elements.stageCountLabel.textContent = `${contactWord(count)} за этап`;
      elements.startStageButton.hidden = true;
      elements.closeStageButton.hidden = false;
      return;
    }

    elements.stageTracker.dataset.state = "idle";
    elements.stageLabel.textContent = "Рассылки";
    elements.startStageButton.hidden = false;
    elements.closeStageButton.hidden = true;

    if (lastClosed) {
      const count = Number(lastClosed.count) || 0;
      elements.stageName.textContent = "Последний этап закрыт";
      elements.stageDescription.textContent = `${lastClosed.name} · итог сохранён`;
      elements.stageCount.textContent = count;
      elements.stageCountLabel.textContent = `${contactWord(count)} в итоге`;
    } else {
      elements.stageName.textContent = "Этап не начат";
      elements.stageDescription.textContent = "Начните новый день рассылок, чтобы считать контакты";
      elements.stageCount.textContent = "0";
      elements.stageCountLabel.textContent = "контактов за этап";
    }
  }

  async function refreshStageState(options = {}) {
    if (!isConfigured || state.stageBusy) return;
    try {
      const response = await apiRequest({ action: "stage" });
      if (!response?.ok) throw new Error(response?.error?.message || "Этап не загружен.");
      renderStageState(response.data);
    } catch (error) {
      if (!options.silent) renderStageUnavailable(humanizeError(error));
    }
  }

  async function startStage() {
    setStageBusy(true);
    elements.startStageText.textContent = "Начинаем…";
    try {
      const response = await apiRequest({ action: "startStage" });
      if (!response?.ok) {
        if (response?.error?.stageState) renderStageState(response.error.stageState);
        throw new Error(response?.error?.message || "Не удалось начать этап.");
      }
      renderStageState(response.data);
      showToast("Новый этап рассылки начат. Счётчик обнулён.", "success");
    } catch (error) {
      showToast(humanizeError(error), "error");
    } finally {
      elements.startStageText.textContent = "Начать новый этап";
      setStageBusy(false);
    }
  }

  function openCloseStageModal() {
    const active = state.stageState?.active;
    if (!active) {
      showToast("Активного этапа уже нет.", "error");
      refreshStageState();
      return;
    }
    const count = Number(active.count) || 0;
    elements.closeStageCount.textContent = count;
    elements.closeStageCountLabel.textContent = `${contactWord(count)} добавлено`;
    elements.closeStageError.hidden = true;
    elements.closeStageError.textContent = "";
    elements.closeStageModal.showModal();
  }

  function dismissCloseStageModal() {
    if (elements.closeStageModal.open && !state.stageBusy) elements.closeStageModal.close();
  }

  async function closeStage() {
    const active = state.stageState?.active;
    if (!active) {
      elements.closeStageError.textContent = "Активного этапа уже нет.";
      elements.closeStageError.hidden = false;
      return;
    }

    setStageBusy(true);
    elements.confirmCloseStageButton.textContent = "Закрываем…";
    elements.closeStageError.hidden = true;
    try {
      const response = await apiRequest({ action: "closeStage", id: active.id });
      if (!response?.ok) {
        throw new Error(response?.error?.message || "Не удалось закрыть этап.");
      }
      elements.closeStageModal.close();
      renderStageState(response.data?.stageState);
      const closedCount = Number(response.data?.closed?.count) || 0;
      showToast(
        `Этап закрыт: ${closedCount} ${contactWord(closedCount)}. Итог сохранён.`,
        "success",
      );
    } catch (error) {
      elements.closeStageError.textContent = humanizeError(error);
      elements.closeStageError.hidden = false;
    } finally {
      elements.confirmCloseStageButton.textContent = "Закрыть этап";
      setStageBusy(false);
    }
  }

  function safeLink(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    const prepared = /^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const url = new URL(prepared);
      return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch (_error) {
      return "";
    }
  }

  function getInitials(record) {
    const source = String(record.name || record.matchValue || "?").trim();
    const words = source.split(/\s+/).filter(Boolean);
    return words
      .slice(0, 2)
      .map((word) => Array.from(word)[0] || "")
      .join("") || "?";
  }

  function addDataItem(container, label, value, fieldName, result) {
    if (!value) return;

    const item = document.createElement("div");
    item.className = "data-item";
    const labelElement = document.createElement("span");
    labelElement.textContent = label;
    item.append(labelElement);

    const shouldHighlight = fieldName === result.matchField;
    if (fieldName === "link" && safeLink(value)) {
      const link = document.createElement("a");
      link.href = safeLink(value);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.innerHTML = shouldHighlight
        ? searchUtils.highlightHtml(state.lastQuery, value)
        : searchUtils.escapeHtml(value);
      item.append(link);
    } else {
      const content = document.createElement("strong");
      content.innerHTML = shouldHighlight
        ? searchUtils.highlightHtml(state.lastQuery, value)
        : searchUtils.escapeHtml(value);
      item.append(content);
    }

    container.append(item);
  }

  function createMetaChip(text, modifier) {
    const chip = document.createElement("span");
    chip.className = `meta-chip${modifier ? ` meta-chip--${modifier}` : ""}`;
    chip.textContent = text;
    return chip;
  }

  function renderRecordCard(result) {
    const fragment = elements.recordCardTemplate.content.cloneNode(true);
    const card = fragment.querySelector(".record-card");
    const title = fragment.querySelector(".record-card__title");
    const titleValue = result.name || result.matchValue || "Без названия";

    if (result.exact) card.classList.add("record-card--exact");

    fragment.querySelector(".record-avatar").textContent = getInitials(result);
    title.innerHTML =
      result.matchField === "name"
        ? searchUtils.highlightHtml(state.lastQuery, titleValue)
        : searchUtils.escapeHtml(titleValue);
    fragment.querySelector(".record-card__match").textContent = result.reason;
    fragment.querySelector(".score-badge strong").textContent = `${result.score}%`;

    const data = fragment.querySelector(".record-card__data");
    addDataItem(data, "Имя / название", result.name, "name", result);
    addDataItem(data, "Ссылка", result.link, "link", result);
    addDataItem(data, "Телефон", result.phone, "phone", result);
    addDataItem(data, "ID / артикул", result.externalId, "externalId", result);

    const meta = fragment.querySelector(".record-card__meta");
    if (result.status) meta.append(createMetaChip(result.status, "status"));
    if (result.firstContact) {
      meta.append(createMetaChip(`Первый контакт: ${formatDate(result.firstContact)}`));
    }
    if (result.manager) meta.append(createMetaChip(`Менеджер: ${result.manager}`));
    if (result.stageName) meta.append(createMetaChip(`Этап: ${result.stageName}`));

    const note = fragment.querySelector(".record-card__note");
    if (result.note) {
      note.hidden = false;
      note.textContent = result.note;
    }

    fragment.querySelector(".edit-record-button").addEventListener("click", () => {
      openEditModal(result);
    });

    return fragment;
  }

  function renderResults(payload) {
    const exact = Array.isArray(payload.exact) ? payload.exact : [];
    const similar = Array.isArray(payload.similar) ? payload.similar : [];
    const scanned = Number(payload.scanned) || 0;

    state.lastResponse = payload;
    elements.exactResults.replaceChildren(...exact.map(renderRecordCard));
    elements.similarResults.replaceChildren(...similar.map(renderRecordCard));
    elements.exactSection.hidden = exact.length === 0;
    elements.similarSection.hidden = similar.length === 0;
    elements.noResults.hidden = exact.length > 0 || similar.length > 0;
    elements.exactCount.textContent = exact.length;
    elements.similarCount.textContent = similar.length;

    elements.resultSummary.textContent = `Проверено ${scanned} ${pluralize(scanned, [
      "запись",
      "записи",
      "записей",
    ])}`;

    if (exact.length > 0) {
      elements.addPanel.hidden = true;
    } else {
      elements.addPanel.hidden = false;
      if (similar.length > 0) {
        elements.addPanelTitle.textContent = "Уверены, что это новый контакт?";
        elements.addPanelText.textContent =
          "Просмотрите похожие записи. Финальная проверка дубля всё равно сработает при сохранении.";
      } else {
        elements.addPanelTitle.textContent = "Новый контакт";
        elements.addPanelText.textContent =
          "Зафиксируйте сообщение, чтобы команда не написала этому человеку повторно.";
      }
    }

    setView("results");
  }

  async function performSearch(queryOverride) {
    const query = String(queryOverride ?? elements.searchInput.value).trim();
    elements.searchInput.value = query;
    elements.clearSearchButton.hidden = !query;

    if (!query) {
      elements.searchInput.focus();
      showToast("Введите имя, ссылку, телефон или ID.", "error");
      return;
    }

    state.lastQuery = query;
    setView("loading");
    setBusy(true);

    try {
      const response = await apiRequest({ action: "search", query });
      if (!response?.ok) {
        throw new Error(response?.error?.message || "Поиск не выполнен.");
      }
      setConnection("online", "База подключена");
      renderResults(response.data || {});
    } catch (error) {
      setConnection("offline", isConfigured ? "Нет связи" : "Нужна настройка");
      showError("Не удалось выполнить поиск", humanizeError(error));
    } finally {
      setBusy(false);
    }
  }

  function resetRecordForm() {
    elements.recordForm.reset();
    elements.recordId.value = "";
    elements.recordFirstContact.value = todayIso();
    elements.recordStatus.value = "Написал";
    elements.formError.hidden = true;
    elements.formError.textContent = "";
    state.editingRecord = null;

    try {
      elements.recordManager.value = localStorage.getItem("kufar-crm-manager") || "";
    } catch (_error) {
      // Local storage may be disabled; the field still works normally.
    }
  }

  function prefillFromQuery(query) {
    const type = searchUtils.classifyInput(query);
    const targetByType = {
      name: elements.recordName,
      link: elements.recordLink,
      phone: elements.recordPhone,
      externalId: elements.recordExternalId,
    };
    targetByType[type].value = query;
  }

  function openCreateModal() {
    if (!state.stageState?.active) {
      showToast("Сначала начните новый этап рассылки.", "error");
      elements.stageTracker.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    resetRecordForm();
    prefillFromQuery(state.lastQuery || elements.searchInput.value);
    elements.modalEyebrow.textContent = "Новая запись";
    elements.modalTitle.textContent = "Добавить контакт";
    elements.saveRecordText.textContent = "Добавить как написанного";
    elements.recordModal.showModal();
    window.setTimeout(() => {
      const firstEmpty = [
        elements.recordName,
        elements.recordLink,
        elements.recordPhone,
        elements.recordExternalId,
      ].find((input) => !input.value);
      firstEmpty?.focus();
    }, 0);
  }

  function openEditModal(record) {
    resetRecordForm();
    state.editingRecord = record;
    elements.recordId.value = record.id || "";
    elements.recordName.value = record.name || "";
    elements.recordLink.value = record.link || "";
    elements.recordPhone.value = record.phone || "";
    elements.recordExternalId.value = record.externalId || "";
    elements.recordFirstContact.value = record.firstContact || todayIso();
    elements.recordStatus.value = record.status || "Написал";
    elements.recordManager.value = record.manager || "";
    elements.recordNote.value = record.note || "";
    elements.modalEyebrow.textContent = "Запись в базе";
    elements.modalTitle.textContent = "Изменить контакт";
    elements.saveRecordText.textContent = "Сохранить изменения";
    elements.recordModal.showModal();
  }

  function closeRecordModal() {
    if (elements.recordModal.open && !state.busy) elements.recordModal.close();
  }

  function getFormRecord() {
    return {
      name: elements.recordName.value.trim(),
      link: elements.recordLink.value.trim(),
      phone: elements.recordPhone.value.trim(),
      externalId: elements.recordExternalId.value.trim(),
      firstContact: elements.recordFirstContact.value,
      status: elements.recordStatus.value,
      manager: elements.recordManager.value.trim(),
      note: elements.recordNote.value.trim(),
    };
  }

  function validateRecord(record) {
    if (![record.name, record.link, record.phone, record.externalId].some(Boolean)) {
      return "Заполните хотя бы имя, ссылку, телефон или ID.";
    }
    if (!record.firstContact) return "Укажите дату первого контакта.";
    return "";
  }

  async function saveRecord(event) {
    event.preventDefault();
    const record = getFormRecord();
    const validationMessage = validateRecord(record);
    if (validationMessage) {
      elements.formError.textContent = validationMessage;
      elements.formError.hidden = false;
      return;
    }

    elements.formError.hidden = true;
    setBusy(true);
    elements.saveRecordText.textContent = state.editingRecord ? "Сохраняем…" : "Добавляем…";

    try {
      const response = await apiRequest({
        action: state.editingRecord ? "update" : "create",
        id: elements.recordId.value,
        record,
      });

      if (!response?.ok) {
        if (response?.error?.code === "DUPLICATE") {
          const duplicateCount = response.error.duplicates?.length || 1;
          throw new Error(
            `Запись не сохранена: найдено ${duplicateCount} ${pluralize(duplicateCount, [
              "точное совпадение",
              "точных совпадения",
              "точных совпадений",
            ])}. Закройте форму и проверьте результаты поиска.`,
          );
        }
        if (response?.error?.code === "NO_ACTIVE_STAGE") {
          renderStageState({ active: null, lastClosed: state.stageState?.lastClosed || null });
        }
        throw new Error(response?.error?.message || "Не удалось сохранить запись.");
      }

      if (response.data?.stageState) renderStageState(response.data.stageState);

      try {
        if (record.manager) localStorage.setItem("kufar-crm-manager", record.manager);
      } catch (_error) {
        // Remembering the manager is a convenience only.
      }

      elements.recordModal.close();
      showToast(state.editingRecord ? "Изменения сохранены." : "Контакт добавлен в базу.", "success");
      await performSearch(state.lastQuery || record.link || record.phone || record.externalId || record.name);
    } catch (error) {
      elements.formError.textContent = humanizeError(error);
      elements.formError.hidden = false;
    } finally {
      setBusy(false);
      elements.saveRecordText.textContent = state.editingRecord
        ? "Сохранить изменения"
        : "Добавить как написанного";
    }
  }

  function showToast(message, type) {
    const toast = document.createElement("div");
    toast.className = `toast${type ? ` toast--${type}` : ""}`;
    toast.textContent = message;
    elements.toastRegion.append(toast);
    window.setTimeout(() => toast.remove(), 4200);
  }

  async function checkConnection() {
    if (!isConfigured) {
      setConnection("offline", "Нужна настройка");
      return;
    }

    try {
      const response = await apiRequest({ action: "ping" });
      if (!response?.ok) throw new Error("API unavailable");
      setConnection("online", "База подключена");
      if (response.data?.stageState) {
        renderStageState(response.data.stageState);
      } else {
        renderStageUnavailable("Нужно обновить развёртывание Google Apps Script");
      }
    } catch (_error) {
      setConnection("offline", "Нет связи");
      renderStageUnavailable("Нет связи с общей базой");
    }
  }

  elements.searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    performSearch();
  });

  elements.searchInput.addEventListener("input", () => {
    elements.clearSearchButton.hidden = !elements.searchInput.value;
  });

  elements.clearSearchButton.addEventListener("click", () => {
    elements.searchInput.value = "";
    elements.clearSearchButton.hidden = true;
    state.lastQuery = "";
    state.lastResponse = null;
    setView("welcome");
    elements.searchInput.focus();
  });

  elements.retryButton.addEventListener("click", () => performSearch(state.lastQuery));
  elements.startStageButton.addEventListener("click", startStage);
  elements.closeStageButton.addEventListener("click", openCloseStageModal);
  elements.dismissCloseStageButton.addEventListener("click", dismissCloseStageModal);
  elements.cancelCloseStageButton.addEventListener("click", dismissCloseStageModal);
  elements.confirmCloseStageButton.addEventListener("click", closeStage);
  elements.openCreateButton.addEventListener("click", openCreateModal);
  elements.closeModalButton.addEventListener("click", closeRecordModal);
  elements.cancelModalButton.addEventListener("click", closeRecordModal);
  elements.recordForm.addEventListener("submit", saveRecord);

  elements.recordModal.addEventListener("click", (event) => {
    if (event.target === elements.recordModal) closeRecordModal();
  });

  elements.recordModal.addEventListener("cancel", (event) => {
    if (state.busy) event.preventDefault();
  });

  elements.closeStageModal.addEventListener("click", (event) => {
    if (event.target === elements.closeStageModal) dismissCloseStageModal();
  });

  elements.closeStageModal.addEventListener("cancel", (event) => {
    if (state.stageBusy) event.preventDefault();
  });

  window.addEventListener("focus", () => refreshStageState({ silent: true }));
  window.setInterval(() => {
    if (!document.hidden) refreshStageState({ silent: true });
  }, 30000);

  resetRecordForm();
  setView("welcome");
  checkConnection();
})();
