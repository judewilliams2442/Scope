(() => {
  const VERSION = 1;
  const PREFIXES = Object.freeze({
    privacy: "scope-analysis-",
    terms: "scope-terms-analysis-",
  });

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function key(tabId, documentType) {
    if (!Number.isSafeInteger(tabId) || tabId < 0 ||
        !Object.hasOwn(PREFIXES, documentType)) {
      throw new TypeError("Invalid tab ID or document type for analysis cache.");
    }
    return `${PREFIXES[documentType]}${tabId}`;
  }

  function createRecord(snapshot, categories, analysis, documentType) {
    return {
      version: VERSION,
      documentType,
      url: snapshot.url,
      documentStart: snapshot.documentStart,
      sourceText: snapshot.text,
      categories: [...categories],
      analysis,
    };
  }

  function matches(record, snapshot, categories, documentType) {
    if (!isRecord(record) ||
        record.version !== VERSION ||
        record.documentType !== documentType ||
        record.url !== snapshot.url ||
        record.documentStart !== snapshot.documentStart ||
        record.sourceText !== snapshot.text ||
        !isRecord(record.analysis) ||
        !Array.isArray(record.categories)) {
      return false;
    }

    const expected = new Set(categories);
    return record.categories.length === expected.size &&
      record.categories.every((category) => expected.has(category));
  }

  function keysForTab(tabId) {
    return Object.values(PREFIXES).map((prefix) => `${prefix}${tabId}`);
  }

  globalThis.ScopeAnalysisCache = Object.freeze({
    key,
    createRecord,
    matches,
    keysForTab,
  });
})();
