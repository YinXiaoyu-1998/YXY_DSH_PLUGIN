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
assert.equal(fourDiagnostic.version, "0.4.3");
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

console.log("patch test passed");
