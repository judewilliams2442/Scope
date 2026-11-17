function clearTabAnalysis(tabId) {
  chrome.storage.local.remove(`scope-analysis-${tabId}`).catch((error) => {
    console.error("Could not clear the saved analysis for a navigated tab.", error);
  });
}

const policyTabIds = new Set();

function looksLikePolicyPage(url, title = "") {
  const text = `${url ?? ""} ${title}`.toLowerCase();
  const privacyTerms = [
    "privacy-policy",
    "privacy_policy",
    "privacy",
    "terms-of-service",
    "terms_of_service",
    "terms-and-conditions",
    "terms",
    "tos",
  ];
  return privacyTerms.some((term) => text.includes(term));
}

async function openPolicyPopup(tab) {
  if (!tab?.id || !looksLikePolicyPage(tab.url, tab.title)) {
    policyTabIds.delete(tab?.id);
    return;
  }
  if (policyTabIds.has(tab.id)) return;

  policyTabIds.add(tab.id);
  try {
    await chrome.action.openPopup();
  } catch (error) {
    console.debug("Scope could not open its popup automatically.", error);
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    clearTabAnalysis(tabId);
    policyTabIds.delete(tabId);
  }
  if (changeInfo.status === "complete") {
    chrome.tabs.get(tabId).then(openPolicyPopup).catch(() => {});
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs.get(tabId).then(openPolicyPopup).catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTabAnalysis(tabId);
});
