importScripts("analysis-cache.js", "page-classifier.js", "page-access.js");

function clearTabAnalysis(tabId) {
  chrome.storage.local.remove(ScopeAnalysisCache.keysForTab(tabId)).catch((error) => {
    console.error("Could not clear the saved analysis for a navigated tab.", error);
  });
}

const policyTabIds = new Set();

function looksLikePolicyPage(url, title = "") {
  return ScopePageClassifier.classify(url, title) !== null;
}

async function openPolicyPopup(tab) {
  if (!tab?.id || !looksLikePolicyPage(tab.url, tab.title)) {
    policyTabIds.delete(tab?.id);
    return;
  }
  const [activeTab] = await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true,
  });
  if (activeTab?.id !== tab.id) return;
  if (policyTabIds.has(tab.id)) return;

  policyTabIds.add(tab.id);
  try {
    await ScopePageAccess.markAutomaticPopup(chrome.storage.session, tab.id);
    await chrome.action.openPopup();
  } catch (error) {
    try {
      await ScopePageAccess.clearAutomaticPopupMarker(chrome.storage.session, tab.id);
    } catch (cleanupError) {
      console.error("Could not clear the automatic popup marker.", cleanupError);
    }
    console.debug("Scope could not open its popup automatically.", error);
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    clearTabAnalysis(tabId);
    policyTabIds.delete(tabId);
  }
  if (changeInfo.status === "complete") {
    chrome.tabs.get(tabId).then(openPolicyPopup).catch((error) => {
      console.debug("Could not inspect a completed tab for a policy page.", error);
    });
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs.get(tabId).then(openPolicyPopup).catch((error) => {
    console.debug("Could not inspect the active tab for a policy page.", error);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTabAnalysis(tabId);
});
