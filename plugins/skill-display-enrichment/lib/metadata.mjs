/**
 * Host-side skill display metadata helpers.
 *
 * The browser cannot read the local agents/openai.yaml files itself, so the Host
 * discovers user-invocable skills through ctx.sessionSkillCatalog and reads only
 * each filesystem skill's sibling agents/openai.yaml. Nothing in this module
 * needs a DSH import, which keeps the parser and cache unit-testable.
 */
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

export const METADATA_PATH = "/__dsh-skill-display-enrichment/metadata";
export const METADATA_VERSION = 1;
export const MAX_ENTRIES = 500;
export const MAX_SKILL_NAME_LENGTH = 200;
export const MAX_LABEL_LENGTH = 120;
export const MAX_DESCRIPTION_LENGTH = 300;
export const MAX_SESSION_ID_LENGTH = 256;
export const MAX_YAML_BYTES = 64 * 1024;
export const MAX_CACHE_ENTRIES = 2000;

/**
 * A Session id is opaque, so keep only cheap structural bounds here.
 * @param {unknown} value
 * @returns {value is string}
 */
export function isValidSessionId(value) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= MAX_SESSION_ID_LENGTH
    && !/[\u0000-\u001f\u007f]/.test(value);
}

function normalizeText(value) {
  return value.replace(/\s+/g, " ").trim();
}

function clipText(value, max) {
  return Array.from(normalizeText(value)).slice(0, max).join("");
}

function parseDoubleQuoted(input) {
  let output = "";
  for (let i = 1; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === "\"") return normalizeText(output) || null;
    if (ch !== "\\") {
      output += ch;
      continue;
    }
    const escaped = input[i + 1];
    if (escaped === undefined) return null;
    i += 1;
    if (escaped === "n") output += "\n";
    else if (escaped === "r") output += "\r";
    else if (escaped === "t") output += "\t";
    else if (escaped === "\"") output += "\"";
    else if (escaped === "\\") output += "\\";
    else if (escaped === "/") output += "/";
    else if (escaped === "u") {
      const hex = input.slice(i + 1, i + 5);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null;
      output += String.fromCharCode(Number.parseInt(hex, 16));
      i += 4;
    } else {
      return null;
    }
  }
  return null;
}

function parseSingleQuoted(input) {
  let output = "";
  for (let i = 1; i < input.length; i += 1) {
    const ch = input[i];
    if (ch !== "'") {
      output += ch;
      continue;
    }
    if (input[i + 1] === "'") {
      output += "'";
      i += 1;
      continue;
    }
    return normalizeText(output) || null;
  }
  return null;
}

function parsePlainScalar(input) {
  const value = input.trim();
  const comment = value.search(/(^|\s)#/);
  const plain = (comment === -1 ? value : value.slice(0, comment)).trim();
  if (plain === "" || plain === "~" || /^(null|Null|NULL)$/.test(plain)) return null;
  return normalizeText(plain) || null;
}

function parseYamlScalar(raw) {
  const value = raw.trim();
  if (value === "") return null;
  if (value.startsWith("\"")) return parseDoubleQuoted(value);
  if (value.startsWith("'")) return parseSingleQuoted(value);
  if (value.startsWith("|") || value.startsWith(">")) return null;
  return parsePlainScalar(value);
}

/**
 * Read just display_name and short_description from the small Codex-style
 * agents/openai.yaml shape. Supports top-level keys and direct children of an
 * `interface:` block, with double-quoted, single-quoted, or plain scalars.
 * Other YAML features are deliberately ignored rather than guessed at.
 * @param {string} source raw file text
 * @returns {{ label?: string, description?: string }}
 */
export function parseOpenAiYaml(source) {
  if (typeof source !== "string") return {};
  const result = {};
  let interfaceIndent = null;
  let interfaceChildIndent = null;
  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, "");
    if (line.trim() === "" || /^\s*#/.test(line)) continue;
    const indent = /^(\s*)/.exec(line)[1].length;
    const match = /^(\s*)([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(line);
    if (interfaceIndent !== null && indent <= interfaceIndent) {
      interfaceIndent = null;
      interfaceChildIndent = null;
    }
    if (!match) continue;
    const key = match[2];
    const rest = match[3];
    if (indent === 0 && key === "interface" && /^\s*(#.*)?$/.test(rest)) {
      interfaceIndent = 0;
      interfaceChildIndent = null;
      continue;
    }
    if (key !== "display_name" && key !== "short_description") {
      if (interfaceIndent !== null && indent > interfaceIndent && interfaceChildIndent === null) {
        interfaceChildIndent = indent;
      }
      continue;
    }
    let accepted = false;
    if (indent === 0) {
      accepted = true;
    } else if (interfaceIndent !== null && indent > interfaceIndent) {
      if (interfaceChildIndent === null) interfaceChildIndent = indent;
      accepted = indent === interfaceChildIndent;
    }
    if (!accepted) continue;
    const value = parseYamlScalar(rest);
    if (value === null) continue;
    const outKey = key === "display_name" ? "label" : "description";
    if (result[outKey] === undefined) result[outKey] = value;
  }
  return result;
}

/**
 * Resolve the one file this plugin may read for a filesystem skill: the
 * agents/openai.yaml next to its SKILL.md. Flat Markdown skills have no such
 * sibling and are left to the embedded fallback.
 * @param {unknown} skillPath
 * @returns {string | null}
 */
export function skillYamlPath(skillPath) {
  if (typeof skillPath !== "string" || !skillPath || !path.isAbsolute(skillPath)) return null;
  if (path.basename(skillPath) !== "SKILL.md") return null;
  return path.join(path.dirname(skillPath), "agents", "openai.yaml");
}

/**
 * Hash the exact metadata map the browser receives.
 * @param {Record<string, { label?: string, description?: string }>} entries
 * @returns {string} first 12 lowercase hex chars of SHA-256
 */
export function metadataRevision(entries) {
  const sorted = {};
  for (const name of Object.keys(entries).sort()) sorted[name] = entries[name];
  return createHash("sha256")
    .update(JSON.stringify({ version: METADATA_VERSION, entries: sorted }))
    .digest("hex")
    .slice(0, 12);
}

/**
 * Create a metadata provider with a path-keyed parse cache. Each call stats
 * the YAML file and re-reads only when mtimeMs or size changed; skills/change
 * events do not cover agents/openai.yaml edits, so revalidation is per request.
 * @param {{ stat?: Function, readFile?: Function, maxCacheEntries?: number }} [options]
 */
export function createMetadataProvider(options = {}) {
  const statFile = options.stat ?? stat;
  const readText = options.readFile ?? ((file, encoding) => readFile(file, encoding));
  const maxCacheEntries = options.maxCacheEntries ?? MAX_CACHE_ENTRIES;
  const cache = new Map();

  async function readPath(yamlPath) {
    try {
      const info = await statFile(yamlPath);
      if (!info || (typeof info.isFile === "function" && !info.isFile()) || info.size > MAX_YAML_BYTES) {
        cache.delete(yamlPath);
        return {};
      }
      const cached = cache.get(yamlPath);
      if (cached !== undefined && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
        return cached.metadata;
      }
      const text = await readText(yamlPath, "utf8");
      const metadata = parseOpenAiYaml(text);
      cache.delete(yamlPath);
      cache.set(yamlPath, { mtimeMs: info.mtimeMs, size: info.size, metadata });
      if (cache.size > maxCacheEntries) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      return metadata;
    } catch {
      cache.delete(yamlPath);
      return {};
    }
  }

  /**
   * @param {readonly { name?: string, path?: string }[]} skills
   * @returns {Promise<{ entries: Record<string, { label?: string, description?: string }>, revision: string }>}
   */
  async function build(skills) {
    const entries = {};
    const seen = new Set();
    let count = 0;
    for (const skill of Array.isArray(skills) ? skills : []) {
      if (count >= MAX_ENTRIES) break;
      if (skill === null || typeof skill !== "object") continue;
      const name = typeof skill.name === "string" ? skill.name : "";
      if (name === "" || name.length > MAX_SKILL_NAME_LENGTH || /[\u0000-\u001f\u007f]/.test(name) || seen.has(name)) continue;
      const yamlPath = skillYamlPath(skill.path);
      if (yamlPath === null) continue;
      const metadata = await readPath(yamlPath);
      const entry = {};
      if (typeof metadata.label === "string") {
        const label = clipText(metadata.label, MAX_LABEL_LENGTH);
        if (label !== "") entry.label = label;
      }
      if (typeof metadata.description === "string") {
        const description = clipText(metadata.description, MAX_DESCRIPTION_LENGTH);
        if (description !== "") entry.description = description;
      }
      if (entry.label === undefined && entry.description === undefined) continue;
      seen.add(name);
      entries[name] = entry;
      count += 1;
    }
    const sorted = {};
    for (const name of Object.keys(entries).sort()) sorted[name] = entries[name];
    return { entries: sorted, revision: metadataRevision(sorted) };
  }

  return { build, cache };
}
