# Compatibility self-check and version log

This document describes the diagnostics contract used by dsh-skill-display-enrichment and recommends the same pattern for other DSH client plugins that patch a host surface.

## Goals

- Make it obvious which plugin version and build is running.
- Make it obvious whether the plugin is active, waiting, native, or inactive.
- Detect when the host already provides the feature and stop patching.
- Fail soft: a shape change should leave the native UI usable.
- Give users one command to produce a copyable report.

## Status model

- starting: apply() has started; no source check yet.
- waiting: the host service exists but the target menu source has not registered yet. The plugin retries for 10 seconds.
- active: the menu source was found and patched.
- native: the host already exposes displayName / shortDescription (or an already-mapped label); the plugin restored the original method and is idle.
- inactive: the service is missing, the source has no candidates(), or the source never appeared. The menu is left unchanged.
- disposed: the plugin was unloaded and its patch was restored.

Only active changes visible behavior. native and inactive are intentional no-ops.

## Version log

One line at startup:

    [skill-display-enrichment] v0.4.4 loaded (build 2026-10-20T05:05:10.207Z, hash 4439d703fabd); DSH 0.4.0-rc.2; 32 labels

The fields are:

- plugin version
- build timestamp (UTC ISO)
- metadata hash (first 12 hex chars of SHA-256 over the generated metadata JSON)
- DSH boot version from window.__DSH_BOOT__.release.version, falling back to the legacy boot.version / boot.dshVersion, or unknown
- number of embedded labels
- number of labels

A second line reports the outcome:

    [skill-display-enrichment] patched /skill menu source; 32 labels available
    [skill-display-enrichment] native displayName/shortDescription detected; plugin idle
    [skill-display-enrichment] skill source not found; plugin inactive
    [skill-display-enrichment] disposed

Warnings use console.warn; normal lifecycle messages use console.info.

## Report object

The plugin exposes:

    window.__DSH_SKILL_DISPLAY_ENRICHMENT__.report()

It returns a JSON string with:

    {
      "plugin": "dsh-skill-display-enrichment",
      "version": "0.4.4",
      "builtAt": "2026-10-20T05:05:10.207Z",
      "metadataHash": "4439d703fabd",
      "dshVersion": "0.4.0-rc.2",
      "adapter": "input-trigger-source-wrap",
      "adapterSurface": "inputTriggers.live.sources",
      "adapterReady": true,
      "status": "active",
      "nativeSupport": false,
      "nativeChecked": true,
      "patched": true,
      "sourceSeen": true,
      "candidates": "function",
      "metadataCount": 32,
      "metadataSource": "host",
      "hostMetadataCount": 2,
      "embeddedMetadataCount": 32,
      "effectiveMetadataCount": 34,
      "metadataRevision": "abcdefabcdef",
      "lastMetadataError": null,
      "error": null
    }

diagnose() returns the same data as an object; build returns the generated build-info object. `metadataCount` remains the embedded snapshot count for compatibility; `effectiveMetadataCount` is what the menu actually merges.

## Dynamic skill metadata

The Host entry (`lib/index.mjs`) attaches its helpers inside `apply()` with `ctx.inject(['webServer', 'sessionSkillCatalog'], ...)`, so profiles without a Web server (headless, ACP) still load the plugin. It registers exactly one route and revalidates files per request:

- Exact GET `/__dsh-skill-display-enrichment/metadata?sessionId=<encoded>` with `auth: 'required'`; the handler additionally requires `peer.principal.kind === 'owner'` (otherwise 403 `owner-only`).
- `405 method-not-allowed` for non-GET; `400 invalid-session-id`; `404 session-not-found`; `500 metadata-unavailable` on other failures. Error bodies contain only a short code, never paths or file contents.
- `200` body: `{ version: 1, revision: <12-hex>, entries: { <skillName>: { label?, description? } } }`. Entry count is capped at 500, labels at 120 characters, descriptions at 300 characters.
- Only each `SkillEntry.path` ending in `SKILL.md` is used, to read its sibling `agents/openai.yaml`. Parsed fields are `display_name` / `short_description`, accepted at top level or directly under `interface:`; missing or malformed files are skipped without affecting other skills.
- A per-path cache keyed by `mtimeMs` + file `size` re-reads only changed YAML. This is deliberate: `skills/change` does not fire for edits to `agents/openai.yaml`.
- The browser fetches the route relative to `document.baseURI` (`__dsh-skill-display-enrichment/metadata?...`) with `accept: application/json`, `credentials: same-origin`, and `cache: no-store`; it never hardcodes a host or port. Host entries override embedded entries field by field; within the 500 ms cache window the previous result is reused, and after that TTL the next menu open/query revalidates. Missing route, old Host, malformed payload, or fetch/network errors fall back to the embedded snapshot; `metadataSource` reports `host` or `embedded`.

## Host adapter

The single non-public host surface this plugin uses is `ctx.inputTriggers.live.sources` and the existing `/skill` source's `candidates()` method. It is isolated in `HOST_ADAPTER` (name `input-trigger-source-wrap`):

- `probe(service)` checks that the service, `live`, and the `sources` array exist, without assuming anything else.
- `findSkillSource(service)` locates the source with `trigger: "/"` and `name: "skill"`.
- `wrapSkillSource(source, hooks)` installs the candidates wrapper, maps embedded metadata, detects native display metadata, and returns an idempotent `restore()`.
- A source without `candidates()` leaves the plugin inactive instead of retrying forever.
- The report exposes `adapter`, `adapterSurface`, and `adapterReady` so a host-shape change is visible in one call.

If a future DSH exposes official display metadata or a candidate-decorator API, add an adapter implementation for it and prefer it in `apply()`; keep the current adapter as the fallback for older hosts.

## Native support detection

On the first non-empty catalog response, the plugin checks whether any item already has:

- displayName, or
- shortDescription, or
- a label that differs from name.

If so, it assumes the host or another plugin already provides presentation metadata, restores the original candidates method, sets status to native, and leaves the items untouched.

This is deliberately feature detection, not a version check. A version number can tell you what the host claims; the catalog tells you what it actually does.

## Failure handling

- Missing inputTriggers service: log a warning, status inactive, no patch.
- Missing skill source after 10 seconds: log a warning, status inactive, no patch.
- Source without candidates(): log a warning, status inactive, no patch.
- Native fields detected: restore and status native.
- Plugin disposed: clear the timer, restore the patch, status disposed.

In all failure paths, the menu continues to work with the host's own name/description.

## Recommended pattern for other plugins

1. Log plugin version, build, hash, and host version at startup.
2. Feature-detect the exact host surface you need.
3. Keep a state machine with explicit active/native/inactive states.
4. Bound retries; do not poll forever.
5. Expose one diagnostic entry point on window.
6. Restore the original method on dispose or native detection.
7. Never throw from a compatibility patch; warn and fall back.

## Verification

- `node test/patch.test.mjs` covers active, native, late-source, dispose, DSH 0.4/legacy boot shapes, missing/malformed service shapes, host metadata merge/fallback, TTL refetch, and diagnostics.
- `node test/metadata.test.mjs` covers YAML parsing, cache revalidation by mtime/size, missing/malformed files, size/count/string limits, route status codes and owner-only access, no-path/no-body output, Cordis route registration, and template/generated client parity.
- In a live Web profile, open DevTools and run:
      window.__DSH_SKILL_DISPLAY_ENRICHMENT__.report()
- Confirm the startup line and the status match the visible menu behavior, and `metadataSource` is `host` when the Host route is reachable (otherwise `embedded` with `lastMetadataError`).
