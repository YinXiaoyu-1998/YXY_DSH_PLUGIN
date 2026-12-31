import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { discoverPluginPackages, needsPublish, parsePublishedVersions, run } from "./publish.mjs";

test("parsePublishedVersions handles arrays, a lone version, and no versions", () => {
  assert.deepEqual(parsePublishedVersions('["0.1.4","0.1.5"]'), ["0.1.4", "0.1.5"]);
  assert.deepEqual(parsePublishedVersions('"0.1.0"'), ["0.1.0"]);
  assert.deepEqual(parsePublishedVersions("\n"), []);
});

test("parsePublishedVersions rejects unexpected output", () => {
  assert.throws(() => parsePublishedVersions("not json"), /Could not parse/);
  assert.throws(() => parsePublishedVersions('{"version":"1.0.0"}'), /Unexpected npm versions/);
});

test("needsPublish only accepts versions missing from the registry", () => {
  assert.equal(needsPublish("0.1.5", ["0.1.4"]), true);
  assert.equal(needsPublish("0.1.4", ["0.1.4", "0.1.5"]), false);
});

test("discoverPluginPackages finds direct plugin manifests in stable order", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "dsh-publish-test-"));
  try {
    for (const [dir, name] of [["z-dir", "dsh-a"], ["a-dir", "dsh-z"]]) {
      mkdirSync(path.join(root, dir));
      writeFileSync(path.join(root, dir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
    }
    mkdirSync(path.join(root, "not-a-plugin"));
    const packages = discoverPluginPackages(root);
    assert.deepEqual(packages.map(({ pkg }) => pkg.name), ["dsh-a", "dsh-z"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("run refuses to publish outside GitHub Actions", () => {
  assert.throws(() => run([], {}), /restricted to GitHub Actions/);
});

test("run rejects unknown arguments before touching the registry", () => {
  assert.throws(() => run(["--force"], {}), /Unknown argument/);
});
