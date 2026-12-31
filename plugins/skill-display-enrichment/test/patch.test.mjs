import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const clientPath = fileURLToPath(new URL("../lib/client.cjs", import.meta.url));
const code = readFileSync(clientPath, "utf8");

let loaded;
globalThis.window = {
  __DSH_BOOT__: { version: "0.2.1-rc.2" },
  __ModuleLoader__: {
    load(module) {
      loaded = module;
    }
  },
  setInterval,
  clearInterval
};
vm.runInThisContext(code, { filename: clientPath });
assert.ok(loaded, "client module did not register");
const exports = loaded.factory(() => {
  throw new Error("unexpected require");
});

assert.equal(exports.inject[0], "inputTriggers");
assert.equal(typeof exports.apply, "function");

function freshExports() {
  return loaded.factory(() => {
    throw new Error("unexpected require");
  });
}

function context(sources, extra = {}) {
  const disposers = [];
  return {
    disposers,
    ctx: {
      inputTriggers: { live: { sources } },
      effect(fn) {
        disposers.push(fn());
      },
      ...extra
    }
  };
}

function diagnostics() {
  return globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.diagnose();
}

const originalItems = [
  { name: "storytelling-dialogue", description: "English description" },
  { name: "unknown-skill", description: "Leave me alone" }
];
const source = {
  trigger: "/",
  name: "skill",
  candidates: async () => originalItems
};
const first = context([source]);
exports.apply(first.ctx);
assert.equal(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.status, "active");
const diagnostic = diagnostics();
assert.equal(diagnostic.dshVersion, "0.2.1-rc.2");
assert.equal(diagnostic.adapter, "input-trigger-source-wrap");
assert.equal(diagnostic.adapterSurface, "inputTriggers.live.sources");
assert.equal(diagnostic.adapterReady, true);
assert.equal(diagnostic.sourceSeen, true);
assert.equal(diagnostic.candidates, "function");
assert.ok(diagnostic.metadataCount >= 13);

const items = await source.candidates({}, { query: "story" });
assert.equal(items[0].label, "Storytelling · 对白与潜台词");
assert.equal(items[0].name, "storytelling-dialogue");
assert.match(items[0].description, /潜台词/);
assert.equal(items[1].label, undefined);
assert.equal(items[1].description, "Leave me alone");

for (const dispose of first.disposers) dispose();
const restored = await source.candidates({}, { query: "story" });
assert.equal(restored[0].label, undefined);
assert.equal(restored[0].description, "English description");

// A newer DSH that already maps display metadata should make this plugin idle.
const nativeSource = {
  trigger: "/",
  name: "skill",
  candidates: async () => [
    { name: "storytelling-dialogue", label: "Native label", description: "Native description" }
  ]
};
const second = context([nativeSource]);
exports.apply(second.ctx);
const nativeItems = await nativeSource.candidates({}, { query: "story" });
assert.equal(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.status, "native");
assert.equal(diagnostics().nativeSupport, true);
assert.equal(diagnostics().patched, false);
assert.equal(nativeItems[0].label, "Native label");
assert.equal(nativeItems[0].description, "Native description");
for (const dispose of second.disposers) dispose();

// A late-arriving source should be patched by the bounded retry loop.
const third = context([]);
exports.apply(third.ctx);
assert.equal(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.status, "waiting");
const lateSource = {
  trigger: "/",
  name: "skill",
  candidates: async () => originalItems
};
third.ctx.inputTriggers.live.sources.push(lateSource);
await new Promise((resolve) => setTimeout(resolve, 150));
assert.equal(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.status, "active");
for (const dispose of third.disposers) dispose();

// DSH 0.4 carries the release version at boot.release.version.
globalThis.window.__DSH_BOOT__ = {
  rev: "boot-rev",
  release: { version: "0.4.0-rc.2", commit: "abc123" },
  entries: [],
  batches: []
};
const four = freshExports();
const fourSource = {
  trigger: "/",
  name: "skill",
  candidates: async () => originalItems
};
const fourth = context([fourSource]);
four.apply(fourth.ctx);
const fourDiagnostic = diagnostics();
assert.equal(fourDiagnostic.dshVersion, "0.4.0-rc.2");
assert.equal(fourDiagnostic.version, "0.4.4");
assert.equal(fourDiagnostic.adapter, "input-trigger-source-wrap");
assert.equal(fourDiagnostic.adapterReady, true);
assert.equal(fourDiagnostic.status, "active");
assert.match(JSON.parse(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.report()).dshVersion, /0\.4\.0-rc\.2/);
const fourItems = await fourSource.candidates({}, { query: "story" });
assert.equal(fourItems[0].label, "Storytelling · 对白与潜台词");
for (const dispose of fourth.disposers) dispose();
assert.equal(diagnostics().status, "disposed");
const restoredFour = await fourSource.candidates({}, { query: "story" });
assert.equal(restoredFour[0].label, undefined);

// Legacy boot.version and boot.dshVersion remain readable.
globalThis.window.__DSH_BOOT__ = { dshVersion: "0.2.2" };
const legacy = freshExports();
const legacyContext = context([{ trigger: "/", name: "skill", candidates: async () => [] }]);
legacy.apply(legacyContext.ctx);
assert.equal(diagnostics().dshVersion, "0.2.2");
for (const dispose of legacyContext.disposers) dispose();

// Missing service: inactive, fail soft, diagnostics still identify the adapter.
globalThis.window.__DSH_BOOT__ = { release: { version: "0.4.0-rc.2" } };
const missing = freshExports();
const missingDisposers = [];
missing.apply({
  effect(fn) {
    missingDisposers.push(fn());
  }
});
const missingDiagnostic = diagnostics();
assert.equal(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.status, "inactive");
assert.equal(missingDiagnostic.error, "inputTriggers service unavailable");
assert.equal(missingDiagnostic.adapter, "input-trigger-source-wrap");
assert.equal(missingDiagnostic.adapterReady, false);
assert.equal(missingDiagnostic.dshVersion, "0.4.0-rc.2");
assert.equal(JSON.parse(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.report()).adapter, "input-trigger-source-wrap");
for (const dispose of missingDisposers) dispose();

// Malformed service shape: inactive, no throw.
const malformed = freshExports();
const malformedDisposers = [];
malformed.apply({
  inputTriggers: { live: { sources: "not-an-array" } },
  effect(fn) {
    malformedDisposers.push(fn());
  }
});
assert.equal(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.status, "inactive");
assert.equal(diagnostics().adapterReady, false);
assert.equal(diagnostics().error, "inputTriggers service unavailable");
for (const dispose of malformedDisposers) dispose();

// Source without candidates(): inactive immediately, not stuck in waiting.
const noCandidates = freshExports();
const noCandidatesDisposers = [];
noCandidates.apply({
  inputTriggers: { live: { sources: [{ trigger: "/", name: "skill" }] } },
  effect(fn) {
    noCandidatesDisposers.push(fn());
  }
});
assert.equal(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.status, "inactive");
assert.equal(diagnostics().error, "skill source has no candidates()");
assert.equal(diagnostics().sourceSeen, true);
assert.equal(diagnostics().adapterReady, true);
assert.equal(diagnostics().candidates, "undefined");
for (const dispose of noCandidatesDisposers) dispose();

// The ctx.get('inputTriggers') fallback still resolves the service.
globalThis.window.__DSH_BOOT__ = { release: { version: "0.4.0-rc.2" } };
const viaGet = freshExports();
const viaGetSource = { trigger: "/", name: "skill", candidates: async () => originalItems };
const viaGetDisposers = [];
viaGet.apply({
  get(name) {
    return name === "inputTriggers" ? { live: { sources: [viaGetSource] } } : undefined;
  },
  effect(fn) {
    viaGetDisposers.push(fn());
  }
});
assert.equal(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.status, "active");
assert.match((await viaGetSource.candidates({}, { query: "story" }))[0].label, /对白与潜台词/);
for (const dispose of viaGetDisposers) dispose();

// A non-array candidates() result is passed through unchanged.
const nonArray = freshExports();
const nonArraySource = { trigger: "/", name: "skill", candidates: async () => null };
const nonArrayContext = context([nonArraySource]);
nonArray.apply(nonArrayContext.ctx);
assert.equal(await nonArraySource.candidates({}, {}), null);
for (const dispose of nonArrayContext.disposers) dispose();

delete globalThis.window.__DSH_BOOT__;
const unknown = freshExports();
const unknownContext = context([]);
unknown.apply(unknownContext.ctx);
assert.equal(diagnostics().dshVersion, "unknown");
assert.equal(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.status, "waiting");
for (const dispose of unknownContext.disposers) dispose();

// Dynamic host metadata: fetch relative to document.baseURI, merge over the
// embedded snapshot, refetch after the short TTL, and fall back on errors.
globalThis.window.__DSH_BOOT__ = { release: { version: "0.4.0-rc.2" } };
const realNow = Date.now;
const realDocument = globalThis.document;
const realWindowFetch = globalThis.window.fetch;
let fakeNow = 1000;
Date.now = () => fakeNow;
try {
  globalThis.document = { baseURI: "dsh-app://app/" };
  let fetchCalls = 0;
  let lastUrl = null;
  let lastInit = null;
  let payload = {
    version: 1,
    revision: "abc123abc123",
    entries: {
      "storytelling-dialogue": { label: "宿主标签", description: "宿主描述" },
      "e2e-display-demo": { label: "演示技能", description: "宿主新技能" }
    }
  };
  globalThis.window.fetch = async (url, init) => {
    fetchCalls += 1;
    lastUrl = String(url);
    lastInit = init;
    return { ok: true, status: 200, json: async () => payload };
  };

  const hostExports = freshExports();
  const hostSource = {
    trigger: "/",
    name: "skill",
    candidates: async () => [
      { name: "storytelling-dialogue", description: "original English" },
      { name: "e2e-display-demo", description: "original host skill" },
      { name: "unknown-skill", description: "Leave me alone" }
    ]
  };
  const hostCtx = context([hostSource]);
  hostExports.apply(hostCtx.ctx);
  const beforeHost = diagnostics();
  assert.equal(beforeHost.metadataSource, "embedded");
  assert.equal(beforeHost.hostMetadataCount, 0);
  assert.equal(beforeHost.embeddedMetadataCount, 32);
  assert.equal(beforeHost.effectiveMetadataCount, 32);
  assert.equal(beforeHost.metadataRevision, null);
  assert.equal(beforeHost.lastMetadataError, null);

  const hostItems = await hostSource.candidates({ sessionId: "session/with space" }, { query: "story" });
  assert.equal(fetchCalls, 1);
  assert.equal(
    lastUrl,
    new URL("__dsh-skill-display-enrichment/metadata?sessionId=session%2Fwith%20space", "dsh-app://app/").toString()
  );
  assert.equal(lastInit.credentials, "same-origin");
  assert.equal(lastInit.cache, "no-store");
  assert.equal(lastInit.headers.accept, "application/json");
  assert.equal(hostItems[0].label, "宿主标签");
  assert.equal(hostItems[0].description, "宿主描述");
  assert.equal(hostItems[1].label, "演示技能");
  assert.equal(hostItems[1].description, "宿主新技能");
  assert.equal(hostItems[2].label, undefined);
  assert.equal(hostItems[2].description, "Leave me alone");
  const afterHost = diagnostics();
  assert.equal(afterHost.metadataSource, "host");
  assert.equal(afterHost.hostMetadataCount, 2);
  assert.equal(afterHost.embeddedMetadataCount, 32);
  assert.equal(afterHost.effectiveMetadataCount, 33);
  assert.equal(afterHost.metadataRevision, "abc123abc123");
  assert.equal(afterHost.lastMetadataError, null);
  assert.equal(afterHost.metadataCount, 32, "metadataCount remains the embedded count");

  await hostSource.candidates({ sessionId: "session/with space" }, { query: "story" });
  assert.equal(fetchCalls, 1, "within TTL uses the cached host metadata");

  fakeNow += 501;
  payload = {
    version: 1,
    revision: "def456def456",
    entries: {
      "storytelling-dialogue": { description: "只更新描述" },
      "e2e-display-demo": { label: "新演示", description: "新描述" }
    }
  };
  const updatedItems = await hostSource.candidates({ sessionId: "session/with space" }, { query: "story" });
  assert.equal(fetchCalls, 2, "after TTL revalidates the host metadata");
  assert.equal(updatedItems[0].label, "Storytelling · 对白与潜台词", "host partial entry keeps embedded label");
  assert.equal(updatedItems[0].description, "只更新描述");
  assert.equal(updatedItems[1].label, "新演示");
  assert.equal(diagnostics().metadataRevision, "def456def456");

  await hostSource.candidates({ sessionId: "another-session" }, { query: "story" });
  assert.equal(fetchCalls, 3, "a different session fetches immediately");
  assert.match(lastUrl, /another-session/);

  fakeNow += 501;
  globalThis.window.fetch = async () => {
    fetchCalls += 1;
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const fallbackItems = await hostSource.candidates({ sessionId: "another-session" }, { query: "story" });
  assert.equal(fetchCalls, 4);
  assert.equal(fallbackItems[0].label, "Storytelling · 对白与潜台词");
  assert.match(fallbackItems[0].description, /改善生硬/);
  assert.equal(fallbackItems[1].label, undefined);
  assert.equal(fallbackItems[1].description, "original host skill");
  const failedHost = diagnostics();
  assert.equal(failedHost.metadataSource, "embedded");
  assert.equal(failedHost.hostMetadataCount, 0);
  assert.equal(failedHost.effectiveMetadataCount, 32);
  assert.equal(failedHost.metadataRevision, null);
  assert.match(failedHost.lastMetadataError, /HTTP 404/);

  fakeNow += 501;
  globalThis.window.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ version: 1, revision: "bad", entries: [] })
  });
  const malformedItems = await hostSource.candidates({ sessionId: "another-session" }, { query: "story" });
  assert.equal(malformedItems[0].label, "Storytelling · 对白与潜台词");
  assert.equal(diagnostics().metadataSource, "embedded");
  assert.match(diagnostics().lastMetadataError, /invalid metadata entries/);

  // Missing session id: no request, embedded labels still work.
  let noSessionCalls = 0;
  globalThis.window.fetch = async () => {
    noSessionCalls += 1;
    return { ok: true, status: 200, json: async () => payload };
  };
  const noSession = freshExports();
  const noSessionSource = {
    trigger: "/",
    name: "skill",
    candidates: async () => [{ name: "storytelling-dialogue", description: "original" }]
  };
  const noSessionCtx = context([noSessionSource]);
  noSession.apply(noSessionCtx.ctx);
  const noSessionItems = await noSessionSource.candidates({}, {});
  assert.equal(noSessionCalls, 0);
  assert.equal(noSessionItems[0].label, "Storytelling · 对白与潜台词");
  assert.equal(diagnostics().metadataSource, "embedded");
  assert.match(diagnostics().lastMetadataError, /session id unavailable/);
  for (const dispose of noSessionCtx.disposers) dispose();

  // Absent document: fail soft to the embedded snapshot.
  delete globalThis.document;
  delete globalThis.window.document;
  globalThis.window.fetch = async () => {
    throw new Error("fetch must not run without document.baseURI");
  };
  const noDocument = freshExports();
  const noDocumentSource = {
    trigger: "/",
    name: "skill",
    candidates: async () => [{ name: "storytelling-dialogue", description: "original" }]
  };
  const noDocumentCtx = context([noDocumentSource]);
  noDocument.apply(noDocumentCtx.ctx);
  const noDocumentItems = await noDocumentSource.candidates({ sessionId: "s1" }, {});
  assert.equal(noDocumentItems[0].label, "Storytelling · 对白与潜台词");
  assert.equal(diagnostics().metadataSource, "embedded");
  assert.match(diagnostics().lastMetadataError, /document baseURI unavailable/);
  for (const dispose of noDocumentCtx.disposers) dispose();

  // Absent fetch: fail soft without throwing.
  globalThis.document = { baseURI: "dsh-app://app/" };
  const savedFetch = globalThis.fetch;
  try {
    delete globalThis.fetch;
    delete globalThis.window.fetch;
    const noFetch = freshExports();
    const noFetchSource = {
      trigger: "/",
      name: "skill",
      candidates: async () => [{ name: "storytelling-dialogue", description: "original" }]
    };
    const noFetchCtx = context([noFetchSource]);
    noFetch.apply(noFetchCtx.ctx);
    const noFetchItems = await noFetchSource.candidates({ sessionId: "s1" }, {});
    assert.equal(noFetchItems[0].label, "Storytelling · 对白与潜台词");
    assert.equal(diagnostics().metadataSource, "embedded");
    assert.match(diagnostics().lastMetadataError, /fetch unavailable/);
    for (const dispose of noFetchCtx.disposers) dispose();
  } finally {
    if (savedFetch !== undefined) globalThis.fetch = savedFetch;
  }

  // Native menu metadata: no host request is made and the original items stay.
  let nativeFetchCalls = 0;
  globalThis.window.fetch = async () => {
    nativeFetchCalls += 1;
    return { ok: true, status: 200, json: async () => payload };
  };
  const nativeExports = freshExports();
  const nativeMetaSource = {
    trigger: "/",
    name: "skill",
    candidates: async () => [{ name: "storytelling-dialogue", label: "Native label", description: "Native description" }]
  };
  const nativeMetaCtx = context([nativeMetaSource]);
  nativeExports.apply(nativeMetaCtx.ctx);
  const nativeMetaItems = await nativeMetaSource.candidates({ sessionId: "s1" }, {});
  assert.equal(nativeFetchCalls, 0);
  assert.equal(globalThis.window.__DSH_SKILL_DISPLAY_ENRICHMENT__.status, "native");
  assert.equal(nativeMetaItems[0].label, "Native label");
  for (const dispose of nativeMetaCtx.disposers) dispose();

  for (const dispose of hostCtx.disposers) dispose();
} finally {
  Date.now = realNow;
  if (realDocument === undefined) delete globalThis.document;
  else globalThis.document = realDocument;
  if (realWindowFetch === undefined) delete globalThis.window.fetch;
  else globalThis.window.fetch = realWindowFetch;
  delete globalThis.window.document;
}

console.log("patch test passed");

