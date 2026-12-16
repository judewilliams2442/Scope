(() => {
  const MARKER_PREFIX = "scope-auto-popup-";
  const MARKER_MAX_AGE_MS = 30_000;
  const ACCESS_DENIED_MESSAGE =
    "Scope needs permission to read this site. Grant access and try analyzing again.";
  let popupTab;
  let popupWasOpenedAutomatically = false;

  function markerKey(tabId) {
    if (!Number.isSafeInteger(tabId) || tabId < 0) {
      throw new TypeError("Invalid tab ID for automatic popup marker.");
    }
    return `${MARKER_PREFIX}${tabId}`;
  }

  async function markAutomaticPopup(storageSession, tabId) {
    await storageSession.set({
      [markerKey(tabId)]: { tabId, openedAt: Date.now() },
    });
  }

  async function clearAutomaticPopupMarker(storageSession, tabId) {
    await storageSession.remove(markerKey(tabId));
  }

  async function consumeAutomaticPopupMarker(storageSession, tabId) {
    const key = markerKey(tabId);
    const stored = await storageSession.get(key);
    await storageSession.remove(key);
    const marker = stored[key];
    return marker !== null &&
      typeof marker === "object" &&
      marker.tabId === tabId &&
      typeof marker.openedAt === "number" &&
      Date.now() - marker.openedAt <= MARKER_MAX_AGE_MS;
  }

  function setPopupContext(tab, wasOpenedAutomatically) {
    popupTab = tab;
    popupWasOpenedAutomatically = wasOpenedAutomatically;
  }

  function requestAccessForPopup(chromeApi) {
    if (!popupWasOpenedAutomatically) return Promise.resolve();

    let url;
    try {
      url = new URL(popupTab?.url);
    } catch {
      return Promise.reject(new Error(
        "Scope cannot request access for this page. Open Scope from the toolbar and try again."
      ));
    }
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname) {
      return Promise.reject(new Error(
        "Scope cannot request access for this page. Open Scope from the toolbar and try again."
      ));
    }

    const originPattern = `${url.protocol}//${url.hostname}/*`;
    return chromeApi.permissions.request({ origins: [originPattern] }).then(
      (granted) => {
        if (!granted) throw new Error(ACCESS_DENIED_MESSAGE);
      },
      () => {
        throw new Error(
          "Chrome could not request access to this site. Open Scope from the toolbar and try again."
        );
      }
    );
  }

  globalThis.ScopePageAccess = Object.freeze({
    markerKey,
    markAutomaticPopup,
    clearAutomaticPopupMarker,
    consumeAutomaticPopupMarker,
    setPopupContext,
    requestAccessForPopup,
  });
})();
