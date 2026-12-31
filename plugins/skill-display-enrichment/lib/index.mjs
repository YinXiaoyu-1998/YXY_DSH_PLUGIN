/**
 * Host half of dsh-skill-display-enrichment.
 *
 * The visible menu work happens in the Web Client module (lib/client.cjs).
 * This Host entry reads each available skill's agents/openai.yaml and serves
 * the display metadata over one authenticated owner-only route. Services are
 * attached through ctx.inject inside apply(), so profiles without a Web
 * server or session skill catalog (headless, ACP) keep loading this plugin.
 */
import {
  createMetadataProvider,
  isValidSessionId,
  METADATA_PATH,
  METADATA_VERSION,
} from "./metadata.mjs";

export const name = "skill-display-enrichment";

function writeJson(res, statusCode, body, headers = {}) {
  if (!res || res.writableEnded === true || res.headersSent === true) return;
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-length": String(Buffer.byteLength(payload)),
    ...headers,
  });
  res.end(payload);
}

/**
 * Build the route handler separately so Node tests can drive it with a fake
 * catalog, provider, request, response, and Peer.
 * @param {{ catalog: { list: Function }, provider?: { build: Function }, timeoutMs?: number, onError?: Function }} options
 */
export function createMetadataHandler(options = {}) {
  const { catalog, provider = createMetadataProvider(), timeoutMs = 5000, onError } = options;
  if (!catalog || typeof catalog.list !== "function") {
    throw new TypeError("skill-display-enrichment: catalog.list is required");
  }
  if (!provider || typeof provider.build !== "function") {
    throw new TypeError("skill-display-enrichment: provider.build is required");
  }
  const reportError = (error) => {
    if (typeof onError !== "function") return;
    try {
      onError(error);
    } catch {
      // A diagnostic callback must never turn a safe error response into a throw.
    }
  };

  return async function handleMetadata(req, res, peer) {
    try {
      if (req === null || typeof req !== "object" || String(req.method ?? "").toUpperCase() !== "GET") {
        writeJson(res, 405, { error: "method-not-allowed" }, { allow: "GET" });
        return;
      }
      if (peer === null || typeof peer !== "object" || peer.principal?.kind !== "owner") {
        writeJson(res, 403, { error: "owner-only" });
        return;
      }

      let sessionId = null;
      try {
        const url = new URL(req.url || "/", "http://localhost");
        sessionId = url.searchParams.get("sessionId");
      } catch {
        sessionId = null;
      }
      if (!isValidSessionId(sessionId)) {
        writeJson(res, 400, { error: "invalid-session-id" });
        return;
      }

      const signal = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(timeoutMs)
        : undefined;
      let result;
      try {
        result = await catalog.list({ sessionId }, signal);
      } catch (error) {
        const code = error !== null && typeof error === "object" ? error.code : undefined;
        if (code === "session/not-found" || code === "SESSION_QUERY_SESSION_NOT_FOUND") {
          writeJson(res, 404, { error: "session-not-found" });
          return;
        }
        reportError(error);
        writeJson(res, 500, { error: "metadata-unavailable" });
        return;
      }
      if (result === null || typeof result !== "object" || !Array.isArray(result.skills)) {
        reportError(new Error("invalid skill catalog response"));
        writeJson(res, 500, { error: "metadata-unavailable" });
        return;
      }

      const built = await provider.build(result.skills);
      if (built === null || typeof built !== "object" || typeof built.entries !== "object") {
        reportError(new Error("invalid metadata provider response"));
        writeJson(res, 500, { error: "metadata-unavailable" });
        return;
      }
      writeJson(res, 200, {
        version: METADATA_VERSION,
        revision: built.revision,
        entries: built.entries,
      });
    } catch (error) {
      reportError(error);
      writeJson(res, 500, { error: "request-failed" });
    }
  };
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx) {
  ctx.inject(["webServer", "sessionSkillCatalog"], (inner) => {
    const provider = createMetadataProvider();
    const handler = createMetadataHandler({
      catalog: {
        list: (request, signal) => inner.sessionSkillCatalog.list(request, signal),
      },
      provider,
    });
    inner.effect(
      () => inner.webServer.register({
        kind: "exact",
        path: METADATA_PATH,
        auth: "required",
        handler,
      }),
      "skill-display-enrichment: metadata route",
    );
  });
}
