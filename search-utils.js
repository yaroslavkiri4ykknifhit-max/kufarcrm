(function attachKufarSearch(root, factory) {
  const api = factory();

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }

  root.KufarSearch = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function createKufarSearch() {
  "use strict";

  const TRANSLIT = Object.freeze({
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
  });

  function asString(value) {
    return value == null ? "" : String(value);
  }

  function fold(value) {
    return asString(value)
      .trim()
      .toLocaleLowerCase("ru")
      .replace(/ё/g, "е")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function normalizeText(value) {
    return fold(value)
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .replace(/\s+/g, " ");
  }

  function compact(value) {
    return normalizeText(value).replace(/\s/g, "");
  }

  function transliterate(value) {
    return Array.from(normalizeText(value))
      .map((character) => TRANSLIT[character] ?? character)
      .join("")
      .replace(/[^a-z0-9]+/g, "");
  }

  function digitsOnly(value) {
    return asString(value).replace(/\D/g, "");
  }

  function normalizePhone(value) {
    const digits = digitsOnly(value);
    if (!digits) return "";
    return digits.length > 9 ? digits.slice(-9) : digits;
  }

  function normalizeUrl(value) {
    let source = asString(value).trim();
    if (!source) return "";

    if (!/^[a-z][a-z\d+.-]*:\/\//i.test(source)) {
      source = `https://${source}`;
    }

    try {
      const parsed = new URL(source);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      const path = decodeURIComponent(parsed.pathname)
        .toLocaleLowerCase("ru")
        .replace(/\/+$/, "");
      return `${host}${path}`;
    } catch (_error) {
      return fold(value)
        .replace(/^[a-z][a-z\d+.-]*:\/\//, "")
        .replace(/^www\./, "")
        .replace(/[?#].*$/, "")
        .replace(/\/+$/, "")
        .replace(/\s+/g, "");
    }
  }

  function classifyInput(value) {
    const raw = asString(value).trim();
    const digits = digitsOnly(raw);

    if (
      /^(?:https?:\/\/|www\.)/i.test(raw) ||
      /(?:^|\.)kufar\.by(?:\/|$)/i.test(raw) ||
      (/^[\w.-]+\.[a-z]{2,}(?:\/|$)/i.test(raw) && !/\s/.test(raw))
    ) {
      return "link";
    }

    if (digits.length >= 7 && /^[+\d\s().-]+$/.test(raw)) {
      return "phone";
    }

    if (/^(?:id|арт(?:икул)?)[\s:#-]*[\w-]+$/i.test(raw)) {
      return "externalId";
    }

    return "name";
  }

  function normalizedVariants(value, type) {
    const result = new Set();
    const text = normalizeText(value);
    const compactText = compact(value);
    const transliterated = transliterate(value);

    if (text) result.add(text);
    if (compactText) result.add(compactText);
    if (transliterated) result.add(transliterated);

    if (type === "phone" || classifyInput(value) === "phone") {
      const phone = normalizePhone(value);
      if (phone) result.add(phone);
    }

    if (type === "link" || classifyInput(value) === "link") {
      const url = normalizeUrl(value);
      if (url) result.add(url);
    }

    return Array.from(result);
  }

  function escapeHtml(value) {
    return asString(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function normalizeWithMap(value) {
    const chars = [];
    const sourceIndices = [];

    Array.from(asString(value)).forEach((character, index) => {
      const folded = fold(character);
      Array.from(folded).forEach((normalizedCharacter) => {
        if (/^[\p{L}\p{N}]$/u.test(normalizedCharacter)) {
          chars.push(normalizedCharacter);
          sourceIndices.push(index);
        }
      });
    });

    return { chars, sourceIndices };
  }

  function tokenizeWithMap(value) {
    const tokens = [];
    let currentToken = null;

    Array.from(asString(value)).forEach((character, index) => {
      const normalizedCharacters = Array.from(fold(character)).filter((item) =>
        /^[\p{L}\p{N}]$/u.test(item),
      );

      if (!normalizedCharacters.length) {
        if (currentToken) tokens.push(currentToken);
        currentToken = null;
        return;
      }

      if (!currentToken) currentToken = { chars: [], sourceIndices: [] };
      normalizedCharacters.forEach((normalizedCharacter) => {
        currentToken.chars.push(normalizedCharacter);
        currentToken.sourceIndices.push(index);
      });
    });

    if (currentToken) tokens.push(currentToken);
    return tokens;
  }

  function commonPrefixLength(left, right) {
    const limit = Math.min(left.length, right.length);
    let length = 0;
    while (length < limit && left[length] === right[length]) length += 1;
    return length;
  }

  function isUsefulPrefix(prefixLength, queryLength, candidateLength) {
    const shorterLength = Math.min(queryLength, candidateLength);
    const requiredLength = shorterLength <= 3 ? Math.min(2, shorterLength) : 3;
    return prefixLength >= requiredLength;
  }

  function getPrefixSourceIndices(
    query,
    candidate,
    normalizedQuery,
    normalizedCandidate,
  ) {
    const matched = new Set();
    const wholePrefixLength = commonPrefixLength(
      normalizedQuery.chars,
      normalizedCandidate.chars,
    );

    if (
      isUsefulPrefix(
        wholePrefixLength,
        normalizedQuery.chars.length,
        normalizedCandidate.chars.length,
      )
    ) {
      normalizedCandidate.sourceIndices
        .slice(0, wholePrefixLength)
        .forEach((index) => matched.add(index));
    }

    const queryTokens = tokenizeWithMap(query);
    const candidateTokens = tokenizeWithMap(candidate);
    let candidateCursor = 0;

    queryTokens.forEach((queryToken) => {
      let bestCandidateIndex = -1;
      let bestPrefixLength = 0;
      let bestRatio = 0;

      for (let index = candidateCursor; index < candidateTokens.length; index += 1) {
        const candidateToken = candidateTokens[index];
        const prefixLength = commonPrefixLength(queryToken.chars, candidateToken.chars);
        if (
          !isUsefulPrefix(prefixLength, queryToken.chars.length, candidateToken.chars.length)
        ) {
          continue;
        }

        const ratio =
          prefixLength / Math.min(queryToken.chars.length, candidateToken.chars.length);
        if (ratio > bestRatio || (ratio === bestRatio && prefixLength > bestPrefixLength)) {
          bestCandidateIndex = index;
          bestPrefixLength = prefixLength;
          bestRatio = ratio;
        }
      }

      if (bestCandidateIndex < 0) return;
      candidateTokens[bestCandidateIndex].sourceIndices
        .slice(0, bestPrefixLength)
        .forEach((index) => matched.add(index));
      candidateCursor = bestCandidateIndex + 1;
    });

    return matched;
  }

  function matchingSourceIndices(query, candidate) {
    const normalizedQuery = normalizeWithMap(query);
    const normalizedCandidate = normalizeWithMap(candidate);

    if (!normalizedQuery.chars.length || !normalizedCandidate.chars.length) {
      return new Set();
    }

    const queryFlat = normalizedQuery.chars.join("");
    const candidateFlat = normalizedCandidate.chars.join("");
    const directStart = candidateFlat.indexOf(queryFlat);

    if (directStart >= 0) {
      return new Set(
        normalizedCandidate.sourceIndices.slice(directStart, directStart + queryFlat.length),
      );
    }

    const queryTranslit = transliterate(query);
    const candidateTranslit = transliterate(candidate);
    if (queryTranslit && queryTranslit === candidateTranslit) {
      return new Set(normalizedCandidate.sourceIndices);
    }

    return getPrefixSourceIndices(
      query,
      candidate,
      normalizedQuery,
      normalizedCandidate,
    );
  }

  function highlightHtml(query, candidate) {
    const source = asString(candidate);
    const matched = matchingSourceIndices(query, source);
    if (!matched.size) return escapeHtml(source);

    let html = "";
    let marking = false;

    Array.from(source).forEach((character, index) => {
      const shouldMark = matched.has(index);
      if (shouldMark && !marking) {
        html += "<mark>";
        marking = true;
      } else if (!shouldMark && marking) {
        html += "</mark>";
        marking = false;
      }
      html += escapeHtml(character);
    });

    if (marking) html += "</mark>";
    return html;
  }

  return Object.freeze({
    asString,
    classifyInput,
    compact,
    digitsOnly,
    escapeHtml,
    fold,
    highlightHtml,
    matchingSourceIndices,
    normalizePhone,
    normalizeText,
    normalizeUrl,
    normalizedVariants,
    transliterate,
  });
});
