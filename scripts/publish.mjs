#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const REGISTRY = "https://registry.npmjs.org";
const pluginsDir = fileURLToPath(new URL("../plugins", import.meta.url));

export function parsePublishedVersions(output) {
  const text = output.trim();
  if (!text) return [];
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Could not parse npm versions output: " + text.slice(0, 200));
  }
  if (typeof parsed === "string") return [parsed];
  if (Array.isArray(parsed) && parsed.every((value) => typeof value === "string")) return parsed;
  throw new Error("Unexpected npm versions output: " + text.slice(0, 200));
}

export function needsPublish(version, publishedVersions) {
  return !publishedVersions.includes(version);
}

export function discoverPluginPackages(root = pluginsDir) {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      dir: path.join(root, entry.name),
      manifest: path.join(root, entry.name, "package.json"),
    }))
    .filter(({ manifest }) => existsSync(manifest))
    .map(({ dir, manifest }) => ({
      dir,
      pkg: JSON.parse(readFileSync(manifest, "utf8")),
    }))
    .sort((a, b) => a.pkg.name.localeCompare(b.pkg.name) || a.dir.localeCompare(b.dir));
}

function validatePackage(pkg, dir) {
  if (typeof pkg.name !== "string" || !pkg.name) {
    throw new Error(dir + ": package.json has no name");
  }
  if (typeof pkg.version !== "string" || !pkg.version) {
    throw new Error(pkg.name + ": package.json has no version");
  }
  const registry = typeof pkg.publishConfig?.registry === "string"
    ? pkg.publishConfig.registry.replace(/\/+$/, "")
    : "";
  if (registry !== REGISTRY) {
    throw new Error(pkg.name + ": publishConfig.registry must be " + REGISTRY);
  }
}

function getPublishedVersions(name) {
  const result = spawnSync(
    "npm",
    ["view", name, "versions", "--json", "--registry", REGISTRY],
    { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const output = [result.stdout, result.stderr].filter(Boolean).join("\n");
    if (/\bE404\b/.test(output)) return [];
    throw new Error("npm view failed for " + name + ":\n" + output.trim());
  }
  return parsePublishedVersions(result.stdout);
}

function publishPackage(pkg, dir) {
  console.log("Publishing " + pkg.name + "@" + pkg.version);
  const result = spawnSync(
    "npm",
    ["publish", "--access", "public", "--registry", REGISTRY],
    { cwd: dir, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error("npm publish failed for " + pkg.name + "@" + pkg.version + " (exit " + result.status + ")");
  }
}

export function run(argv = [], env = process.env) {
  const unknown = argv.filter((arg) => arg !== "--dry-run");
  if (unknown.length > 0) {
    throw new Error("Unknown argument(s): " + unknown.join(" "));
  }
  const dryRun = argv.includes("--dry-run");
  if (!dryRun && env.GITHUB_ACTIONS !== "true") {
    throw new Error("Publishing is restricted to GitHub Actions Trusted Publishing. Use --dry-run locally.");
  }

  const packages = discoverPluginPackages();
  let published = 0;
  let skipped = 0;
  let planned = 0;
  let failed = 0;

  for (const { dir, pkg } of packages) {
    try {
      if (pkg.private === true) {
        console.log("Skipping private package " + pkg.name);
        skipped += 1;
        continue;
      }
      validatePackage(pkg, dir);
      const versions = getPublishedVersions(pkg.name);
      if (!needsPublish(pkg.version, versions)) {
        console.log("Skipping " + pkg.name + "@" + pkg.version + " (already published)");
        skipped += 1;
        continue;
      }
      if (dryRun) {
        console.log("Would publish " + pkg.name + "@" + pkg.version);
        planned += 1;
        continue;
      }
      publishPackage(pkg, dir);
      published += 1;
    } catch (error) {
      failed += 1;
      console.error(error instanceof Error ? error.message : String(error));
    }
  }

  console.log(
    "Summary: " + (dryRun ? planned + " would publish" : published + " published") +
    ", " + skipped + " skipped, " + failed + " failed",
  );
  if (failed > 0) throw new Error(failed + " plugin package(s) failed to publish");
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  try {
    run(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
