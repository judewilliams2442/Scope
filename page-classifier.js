(() => {
  function classify(url, title = "") {
    const tokens = `${url ?? ""} ${title}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);

    if (tokens.includes("privacy")) return "privacy";
    if (tokens.includes("terms") || tokens.includes("tos")) return "terms";
    return null;
  }

  globalThis.ScopePageClassifier = Object.freeze({ classify });
})();
