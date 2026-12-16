import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { test } from "node:test";

const extensionRoot = new URL("../", import.meta.url);

test("pins an extension ID that matches the configured allowlisted origin", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("../manifest.json", import.meta.url), "utf8")
  );
  const digest = createHash("sha256")
    .update(Buffer.from(manifest.key, "base64"))
    .digest()
    .subarray(0, 16);
  const alphabet = "abcdefghijklmnop";
  const extensionId = Array.from(
    digest,
    (byte) => alphabet[byte >> 4] + alphabet[byte & 15]
  ).join("");
  const envExample = await readFile(new URL("../.env.example", import.meta.url), "utf8");

  assert.equal(extensionId, "dfbdheagddjfckjgpjoigkknjiiccgmm");
  assert.match(envExample, new RegExp(`^SCOPE_ALLOWED_ORIGINS=chrome-extension://${extensionId}$`, "m"));
});

async function loadGlobalScript(path, name) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const context = { URL };
  vm.runInNewContext(source, context);
  return context[name];
}

test("keeps the configured API endpoint aligned with the manifest permission", async () => {
  const config = await loadGlobalScript("../api-config.js", "ScopeConfig");
  const manifest = JSON.parse(
    await readFile(new URL("../manifest.json", import.meta.url), "utf8")
  );
  const endpoint = new URL(config.apiEndpoint);

  assert.equal(endpoint.protocol, "https:");
  assert.ok(manifest.host_permissions.includes(`${endpoint.origin}/*`));
  assert.deepEqual(manifest.optional_host_permissions, ["http://*/*", "https://*/*"]);
});

test("requests only the current site's permission for an automatically opened popup", async () => {
  const pageAccess = await loadGlobalScript("../page-access.js", "ScopePageAccess");
  const requests = [];
  const chrome = {
    permissions: {
      request(details) {
        requests.push(details);
        return Promise.resolve(true);
      },
    },
  };
  pageAccess.setPopupContext(
    { id: 4, url: "https://policies.example.com/privacy" },
    true
  );
  const access = pageAccess.requestAccessForPopup(chrome);

  assert.equal(requests.length, 1);
  assert.equal(requests[0].origins[0], "https://policies.example.com/*");
  await access;

  pageAccess.setPopupContext(
    { id: 4, url: "https://policies.example.com/privacy" },
    false
  );
  await pageAccess.requestAccessForPopup(chrome);
  assert.equal(requests.length, 1);
});

test("reports when a user declines automatic-popup site access", async () => {
  const pageAccess = await loadGlobalScript("../page-access.js", "ScopePageAccess");
  pageAccess.setPopupContext(
    { id: 4, url: "https://policies.example.com/privacy" },
    true
  );

  await assert.rejects(
    pageAccess.requestAccessForPopup({
      permissions: { request: async () => false },
    }),
    /needs permission to read this site/
  );
});

test("consumes automatic popup markers once and scopes them to a tab", async () => {
  const pageAccess = await loadGlobalScript("../page-access.js", "ScopePageAccess");
  const values = {};
  const storageSession = {
    async set(items) { Object.assign(values, items); },
    async get(key) { return { [key]: values[key] }; },
    async remove(key) { delete values[key]; },
  };

  await pageAccess.markAutomaticPopup(storageSession, 8);
  assert.equal(
    await pageAccess.consumeAutomaticPopupMarker(storageSession, 9),
    false
  );
  assert.equal(
    await pageAccess.consumeAutomaticPopupMarker(storageSession, 8),
    true
  );
  assert.equal(
    await pageAccess.consumeAutomaticPopupMarker(storageSession, 8),
    false
  );
});

test("classifies policy pages without matching unrelated substrings", async () => {
  const classifier = await loadGlobalScript(
    "../page-classifier.js",
    "ScopePageClassifier"
  );

  assert.equal(
    classifier.classify("https://example.com/legal/privacy_policy"),
    "privacy"
  );
  assert.equal(
    classifier.classify("https://example.com/terms-of-service"),
    "terms"
  );
  assert.equal(classifier.classify("https://example.com/photostudio"), null);
  assert.equal(
    classifier.classify("https://example.com/legal", "Privacy Policy and Terms"),
    "privacy"
  );
});

test("accepts only current per-tab analysis cache records", async () => {
  const cache = await loadGlobalScript(
    "../analysis-cache.js",
    "ScopeAnalysisCache"
  );
  const snapshot = {
    tabId: 7,
    url: "https://example.com/privacy",
    documentStart: 123,
    text: "Policy text",
  };
  const categories = ["pii_collection", "ai_training"];
  const record = cache.createRecord(
    snapshot,
    categories,
    { findings: [] },
    "privacy"
  );

  assert.equal(cache.key(snapshot.tabId, "privacy"), "scope-analysis-7");
  assert.equal(cache.key(snapshot.tabId, "terms"), "scope-terms-analysis-7");
  assert.equal(cache.matches(record, snapshot, categories, "privacy"), true);
  assert.equal(cache.matches(record, snapshot, ["pii_collection"], "privacy"), false);
  assert.equal(cache.matches(record, { ...snapshot, text: "Updated text" }, categories, "privacy"), false);
  assert.equal(cache.matches(record, snapshot, categories, "terms"), false);
});

test("opens the popup only for a matching tab in the focused window", async () => {
  const listeners = {};
  const activeTab = { id: 2 };
  const opened = [];
  const removed = [];
  const sessionValues = {};
  const chrome = {
    action: {
      async openPopup() {
        opened.push(true);
      },
    },
    storage: {
      local: {
        remove(keys) {
          removed.push(keys);
          return Promise.resolve();
        },
      },
      session: {
        async set(values) { Object.assign(sessionValues, values); },
        async get(key) { return { [key]: sessionValues[key] }; },
        async remove(key) { delete sessionValues[key]; },
      },
    },
    tabs: {
      onUpdated: { addListener(callback) { listeners.updated = callback; } },
      onActivated: { addListener(callback) { listeners.activated = callback; } },
      onRemoved: { addListener(callback) { listeners.removed = callback; } },
      async query() { return [activeTab]; },
      async get(tabId) {
        return {
          id: tabId,
          url: "https://example.com/terms-of-service",
          title: "Terms of Service",
        };
      },
    },
  };
  const context = vm.createContext({ chrome, console });
  context.importScripts = (...paths) => {
    for (const path of paths) {
      const source = readFileSync(new URL(path, extensionRoot), "utf8");
      vm.runInContext(source, context);
    }
  };
  const background = await readFile(new URL("../background.js", import.meta.url), "utf8");
  vm.runInContext(background, context);

  await context.openPolicyPopup({
    id: 1,
    url: "https://example.com/terms-of-service",
    title: "Terms of Service",
  });
  assert.equal(opened.length, 0);

  activeTab.id = 1;
  await context.openPolicyPopup({
    id: 1,
    url: "https://example.com/terms-of-service",
    title: "Terms of Service",
  });
  await context.openPolicyPopup({
    id: 1,
    url: "https://example.com/terms-of-service",
    title: "Terms of Service",
  });
  assert.equal(opened.length, 1);
  assert.equal(sessionValues["scope-auto-popup-1"].tabId, 1);

  listeners.removed(1);
  await Promise.resolve();
  assert.deepEqual(
    Array.from(removed[0]),
    ["scope-analysis-1", "scope-terms-analysis-1"]
  );
});
