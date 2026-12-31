import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createMetadataProvider,
  isValidSessionId,
  MAX_DESCRIPTION_LENGTH,
  MAX_ENTRIES,
  MAX_LABEL_LENGTH,
  MAX_YAML_BYTES,
  METADATA_PATH,
  METADATA_VERSION,
  parseOpenAiYaml,
  skillYamlPath,
} from "../lib/metadata.mjs";
import * as hostModule from "../lib/index.mjs";
import { apply, createMetadataHandler } from "../lib/index.mjs";

const pluginRoot = path.dirname(fileURLToPath(new URL("../package.json", import.meta.url)));

/* ---------------------------------------------------------- YAML parser */

assert.deepEqual(
  parseOpenAiYaml('interface:\n  display_name: "演示: 技能 # 保留"\n  short_description: \'It\'\'s great\'\npolicy:\n  allow_implicit_invocation: false\n'),
  { label: "演示: 技能 # 保留", description: "It's great" },
);
assert.deepEqual(
  parseOpenAiYaml("\uFEFFinterface:\r\n  display_name: Plain Label # comment\r\n  short_description: some description\r\n"),
  { label: "Plain Label", description: "some description" },
);
assert.deepEqual(parseOpenAiYaml('display_name: Top\nshort_description: "Quoted"\n'), { label: "Top", description: "Quoted" });
assert.deepEqual(
  parseOpenAiYaml('interface:\n  display_name: "unterminated\n  short_description: kept\n'),
  { description: "kept" },
);
assert.deepEqual(
  parseOpenAiYaml('interface:\n  other:\n    display_name: "nested too deep"\n  display_name: "Right"\n'),
  { label: "Right" },
);
assert.deepEqual(
  parseOpenAiYaml('display_name: "Line\\nBreak \\\"quoted\\\" \\u4e2d"\n'),
  { label: 'Line Break "quoted" 中' },
);
assert.deepEqual(parseOpenAiYaml('display_name: "bad \\q escape"\nshort_description: still here\n'), { description: "still here" });
assert.deepEqual(parseOpenAiYaml("display_name: |\n  block\nshort_description: plain\n"), { description: "plain" });
assert.deepEqual(parseOpenAiYaml("not: [valid yaml"), {});
assert.deepEqual(parseOpenAiYaml(null), {});
assert.deepEqual(parseOpenAiYaml(""), {});

/* -------------------------------------------------------- path resolution */

assert.equal(skillYamlPath("/skills/demo/SKILL.md"), "/skills/demo/agents/openai.yaml");
assert.equal(skillYamlPath("/skills/flat.md"), null);
assert.equal(skillYamlPath("relative/SKILL.md"), null);
assert.equal(skillYamlPath(undefined), null);

/* --------------------------------------------------------------- provider */

const demoYaml = 'interface:\n  display_name: "Demo"\n  short_description: "Desc"\n';
let statInfo = { mtimeMs: 10, size: demoYaml.length, isFile: () => true };
let reads = 0;
let text = demoYaml;
const provider = createMetadataProvider({
  stat: async (file) => {
    assert.equal(file, "/skills/demo/agents/openai.yaml");
    return statInfo;
  },
  readFile: async (file, encoding) => {
    assert.equal(file, "/skills/demo/agents/openai.yaml");
    assert.equal(encoding, "utf8");
    reads += 1;
    return text;
  },
});
const skills = [{ name: "demo", path: "/skills/demo/SKILL.md" }];
const first = await provider.build(skills);
assert.deepEqual(first.entries, { demo: { label: "Demo", description: "Desc" } });
assert.match(first.revision, /^[0-9a-f]{12}$/);
assert.equal(reads, 1);
assert.ok(!JSON.stringify(first).includes("/skills/"));

await provider.build(skills);
assert.equal(reads, 1, "unchanged mtime+size reuses cache");

text = 'interface:\n  display_name: "Demo 2"\n  short_description: "Desc 2"\n';
statInfo = { mtimeMs: 11, size: text.length, isFile: () => true };
const changed = await provider.build(skills);
assert.equal(reads, 2, "mtime change invalidates cache");
assert.equal(changed.entries.demo.label, "Demo 2");
assert.notEqual(changed.revision, first.revision);

statInfo = { mtimeMs: 11, size: text.length + 1, isFile: () => true };
await provider.build(skills);
assert.equal(reads, 3, "size change invalidates cache");

const emptyProvider = createMetadataProvider({
  stat: async () => {
    const error = new Error("missing");
    error.code = "ENOENT";
    throw error;
  },
  readFile: async () => {
    throw new Error("must not read missing file");
  },
});
const empty = await emptyProvider.build(skills);
assert.deepEqual(empty.entries, {});
assert.match(empty.revision, /^[0-9a-f]{12}$/);

let statCalls = 0;
const flatProvider = createMetadataProvider({
  stat: async () => {
    statCalls += 1;
    throw new Error("flat path should not be stat'ed");
  },
  readFile: async () => "",
});
await flatProvider.build([{ name: "flat", path: "/skills/flat.md" }, { name: "no-path" }, null, { name: "" }]);
assert.equal(statCalls, 0);

const files = new Map([
  ["/skills/bad/agents/openai.yaml", "display_name: \"unterminated\n"],
  ["/skills/good/agents/openai.yaml", 'display_name: "Good"\nshort_description: "Works"\n'],
]);
const mixedProvider = createMetadataProvider({
  stat: async (file) => ({ mtimeMs: 1, size: files.get(file).length, isFile: () => true }),
  readFile: async (file) => files.get(file),
});
const mixed = await mixedProvider.build([
  { name: "bad", path: "/skills/bad/SKILL.md" },
  { name: "good", path: "/skills/good/SKILL.md" },
  { name: "good", path: "/skills/good/SKILL.md" },
]);
assert.deepEqual(mixed.entries, { good: { label: "Good", description: "Works" } });
assert.deepEqual(Object.keys(mixed.entries), ["good"]);

const longLabel = "L".repeat(MAX_LABEL_LENGTH + 50);
const longDescription = "D".repeat(MAX_DESCRIPTION_LENGTH + 100);
const longYaml = 'display_name: "' + longLabel + '"\nshort_description: "' + longDescription + '"\n';
const longProvider = createMetadataProvider({
  stat: async () => ({ mtimeMs: 1, size: longYaml.length, isFile: () => true }),
  readFile: async () => longYaml,
});
const longResult = await longProvider.build([{ name: "long", path: "/skills/long/SKILL.md" }]);
assert.equal(longResult.entries.long.label.length, MAX_LABEL_LENGTH);
assert.equal(longResult.entries.long.description.length, MAX_DESCRIPTION_LENGTH);

let oversizedReads = 0;
const oversizedProvider = createMetadataProvider({
  stat: async () => ({ mtimeMs: 1, size: MAX_YAML_BYTES + 1, isFile: () => true }),
  readFile: async () => {
    oversizedReads += 1;
    return "display_name: too big";
  },
});
assert.deepEqual((await oversizedProvider.build([{ name: "big", path: "/skills/big/SKILL.md" }])).entries, {});
assert.equal(oversizedReads, 0);

const manySkills = Array.from({ length: MAX_ENTRIES + 20 }, (_, index) => ({
  name: "skill-" + String(index).padStart(4, "0"),
  path: "/skills/s" + index + "/SKILL.md",
}));
const manyProvider = createMetadataProvider({
  stat: async () => ({ mtimeMs: 1, size: demoYaml.length, isFile: () => true }),
  readFile: async () => demoYaml,
});
const many = await manyProvider.build(manySkills);
assert.equal(Object.keys(many.entries).length, MAX_ENTRIES);
assert.equal(Object.keys(many.entries)[0], "skill-0000");
assert.equal(Object.keys(many.entries).at(-1), "skill-0499");

assert.equal(isValidSessionId("abc-123"), true);
assert.equal(isValidSessionId(""), false);
assert.equal(isValidSessionId(undefined), false);
assert.equal(isValidSessionId("bad\nid"), false);
assert.equal(isValidSessionId("x".repeat(257)), false);

/* ------------------------------------------------------------ host route */

function fakeResponse() {
  return {
    statusCode: null,
    headers: {},
    body: "",
    headersSent: false,
    writableEnded: false,
    writeHead(statusCode, headers) {
      this.statusCode = statusCode;
      this.headersSent = true;
      for (const [key, value] of Object.entries(headers)) this.headers[key.toLowerCase()] = value;
    },
    end(body) {
      this.body = body || "";
      this.writableEnded = true;
    },
  };
}
const ownerPeer = { principal: { kind: "owner" } };
const guestPeer = { principal: { kind: "guest" } };
const providerStub = {
  build: async () => ({ revision: "abcdefabcdef", entries: { demo: { label: "Demo" } } }),
};

let catalogRequest = null;
let catalogSignal = null;
let catalogCalls = 0;
const handler = createMetadataHandler({
  catalog: {
    list: async (request, signal) => {
      catalogCalls += 1;
      catalogRequest = request;
      catalogSignal = signal;
      return { skills: [{ name: "demo", path: "/private/skills/demo/SKILL.md" }] };
    },
  },
  provider: providerStub,
});
const okRes = fakeResponse();
await handler({ method: "GET", url: METADATA_PATH + "?sessionId=session-1" }, okRes, ownerPeer);
assert.equal(okRes.statusCode, 200);
assert.deepEqual(catalogRequest, { sessionId: "session-1" });
assert.ok(catalogSignal instanceof AbortSignal);
assert.deepEqual(JSON.parse(okRes.body), {
  version: METADATA_VERSION,
  revision: "abcdefabcdef",
  entries: { demo: { label: "Demo" } },
});
assert.equal(okRes.headers["content-type"], "application/json; charset=utf-8");
assert.equal(okRes.headers["cache-control"], "no-store");
assert.ok(!okRes.body.includes("/private/"));
assert.ok(!okRes.body.includes("SKILL.md"));

for (const method of ["POST", "PUT", "DELETE", "HEAD"]) {
  const res = fakeResponse();
  await handler({ method, url: METADATA_PATH + "?sessionId=session-1" }, res, ownerPeer);
  assert.equal(res.statusCode, 405, method);
  assert.equal(res.headers.allow, "GET");
}

for (const peer of [guestPeer, undefined, { principal: { kind: "device" } }]) {
  const res = fakeResponse();
  await handler({ method: "GET", url: METADATA_PATH + "?sessionId=session-1" }, res, peer);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(JSON.parse(res.body), { error: "owner-only" });
}

for (const url of [
  METADATA_PATH,
  METADATA_PATH + "?sessionId=",
  METADATA_PATH + "?sessionId=bad%01id",
  METADATA_PATH + "?sessionId=" + "x".repeat(257),
  METADATA_PATH + "?sessionId=ok&other=1&sessionId=again",
]) {
  // The last URL has one valid id, so only invalid URLs are checked here.
  if (url.includes("sessionId=ok")) continue;
  const res = fakeResponse();
  await handler({ method: "GET", url }, res, ownerPeer);
  assert.equal(res.statusCode, 400, url);
  assert.deepEqual(JSON.parse(res.body), { error: "invalid-session-id" });
}

let unknownCalls = 0;
const notFoundHandler = createMetadataHandler({
  catalog: {
    list: async () => {
      unknownCalls += 1;
      const error = new Error("session nope not found /private/path");
      error.code = "session/not-found";
      throw error;
    },
  },
  provider: providerStub,
});
const notFoundRes = fakeResponse();
await notFoundHandler({ method: "GET", url: METADATA_PATH + "?sessionId=nope" }, notFoundRes, ownerPeer);
assert.equal(notFoundRes.statusCode, 404);
assert.equal(unknownCalls, 1);
assert.deepEqual(JSON.parse(notFoundRes.body), { error: "session-not-found" });
assert.ok(!notFoundRes.body.includes("/private/"));

const reported = [];
const failingHandler = createMetadataHandler({
  catalog: {
    list: async () => {
      throw new Error("boom /private/secret");
    },
  },
  provider: providerStub,
  onError: (error) => reported.push(error.message),
});
const failingRes = fakeResponse();
await failingHandler({ method: "GET", url: METADATA_PATH + "?sessionId=session-1" }, failingRes, ownerPeer);
assert.equal(failingRes.statusCode, 500);
assert.deepEqual(JSON.parse(failingRes.body), { error: "metadata-unavailable" });
assert.ok(!failingRes.body.includes("/private/"));
assert.equal(reported.length, 1);

const badCatalogHandler = createMetadataHandler({
  catalog: { list: async () => ({ skills: "not-an-array" }) },
  provider: providerStub,
});
const badCatalogRes = fakeResponse();
await badCatalogHandler({ method: "GET", url: METADATA_PATH + "?sessionId=session-1" }, badCatalogRes, ownerPeer);
assert.equal(badCatalogRes.statusCode, 500);

const emptyHandler = createMetadataHandler({
  catalog: { list: async () => ({ skills: [] }) },
  provider: createMetadataProvider(),
});
const emptyRes = fakeResponse();
await emptyHandler({ method: "GET", url: METADATA_PATH + "?sessionId=session-1" }, emptyRes, ownerPeer);
assert.equal(emptyRes.statusCode, 200);
const emptyBody = JSON.parse(emptyRes.body);
assert.equal(emptyBody.version, 1);
assert.deepEqual(emptyBody.entries, {});
assert.match(emptyBody.revision, /^[0-9a-f]{12}$/);

/* ------------------------------------------------------ Cordis registration */

assert.equal(hostModule.name, "skill-display-enrichment");
assert.equal("inject" in hostModule, false, "no top-level inject; services are attached inside apply()");
let injectNames = null;
let route = null;
let disposed = 0;
let effectLabel = null;
apply({
  inject(names, callback) {
    injectNames = names;
    callback({
      webServer: {
        register(value) {
          route = value;
          return () => {
            disposed += 1;
          };
        },
      },
      sessionSkillCatalog: { list: async () => ({ skills: [] }) },
      effect(fn, label) {
        effectLabel = label;
        const dispose = fn();
        assert.equal(typeof dispose, "function");
        dispose();
      },
    });
  },
});
assert.deepEqual(injectNames, ["webServer", "sessionSkillCatalog"]);
assert.equal(route.kind, "exact");
assert.equal(route.path, "/__dsh-skill-display-enrichment/metadata");
assert.equal(route.auth, "required");
assert.equal(typeof route.handler, "function");
assert.match(effectLabel, /metadata route/);
assert.equal(disposed, 1);

/* ---------------------------------------------- manifest + generated parity */

const pkg = JSON.parse(readFileSync(path.join(pluginRoot, "package.json"), "utf8"));
const buildInfo = JSON.parse(readFileSync(path.join(pluginRoot, "lib", "build-info.json"), "utf8"));
const metadata = JSON.parse(readFileSync(path.join(pluginRoot, "lib", "metadata.json"), "utf8"));
assert.equal(pkg.version, "0.4.4");
assert.equal(buildInfo.version, "0.4.4");
assert.equal(buildInfo.metadataHash, "4439d703fabd");
assert.equal(Object.keys(metadata).length, 32);
assert.deepEqual(pkg.dsh.client.inject, [
  "@deepseek-ai/dsh-client-ui-input-trigger",
  "@deepseek-ai/dsh-client-ui-skill",
]);

const template = readFileSync(path.join(pluginRoot, "lib", "client.template.cjs"), "utf8");
const generated = readFileSync(path.join(pluginRoot, "lib", "client.cjs"), "utf8");
const expectedClient = template
  .replace("__SKILL_META__", JSON.stringify(metadata, null, 2))
  .replace("__BUILD_INFO__", JSON.stringify(buildInfo, null, 2));
assert.equal(generated, expectedClient, "filled template must equal generated client.cjs");

console.log("metadata test passed");
