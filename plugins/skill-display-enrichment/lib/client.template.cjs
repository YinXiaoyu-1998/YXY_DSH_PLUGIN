window.__ModuleLoader__.load({
  id: "dsh-skill-display-enrichment",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    // Generated from ~/.agents/skills/*/agents/openai.yaml by scripts/sync-metadata.mjs.
    const META = __SKILL_META__;
    const BUILD = __BUILD_INFO__;

    const inject = ["inputTriggers"];
    const SOURCE = { trigger: "/", name: "skill" };
    const MARK = "__dsh_skill_display_enrichment__";

    const state = {
      status: "starting",
      patched: false,
      nativeChecked: false,
      nativeSupport: false,
      sourceSeen: false,
      lastCheck: null,
      error: null
    };

    function dshVersion() {
      const boot = window.__DSH_BOOT__;
      if (!boot || typeof boot !== "object") return "unknown";
      const release = boot.release;
      const version = release && typeof release === "object" ? release.version : undefined;
      return String(version || boot.version || boot.dshVersion || "unknown");
    }

    function isSupportedVersion(version) {
      return /^0\.[234]\./.test(version);
    }

    function log(message) {
      console.info("[skill-display-enrichment] " + message);
    }

    function warn(message) {
      console.warn("[skill-display-enrichment] " + message);
    }

    function counts() {
      return { metadataCount: Object.keys(META).length };
    }

    /**
     * Isolate the one non-public host surface this plugin touches:
     * `ctx.inputTriggers.live.sources` and the existing `/skill` source's
     * `candidates()` method. Everything else in this file talks to this
     * adapter, so a future DSH change (or an official display-metadata API)
     * only requires a new adapter implementation here.
     */
    const HOST_ADAPTER = {
      name: "input-trigger-source-wrap",
      surface: "inputTriggers.live.sources",
      probe(service) {
        const hasService = service !== undefined && service !== null;
        const live = hasService && service.live !== undefined && service.live !== null ? service.live : null;
        const hasSources = live !== null && Array.isArray(live.sources);
        return { service: hasService, live: live !== null, sources: hasSources, available: hasService && hasSources };
      },
      findSkillSource(service) {
        if (!this.probe(service).available) return undefined;
        return service.live.sources.find((item) =>
          item !== null && typeof item === "object" && item.trigger === SOURCE.trigger && item.name === SOURCE.name
        );
      },
      wrapSkillSource(source, hooks) {
        if (source[MARK] === true) return { installed: false, alreadyPatched: true, restore: () => {} };
        if (typeof source.candidates !== "function") {
          return { installed: false, reason: "source-without-candidates", restore: () => {} };
        }
        const original = source.candidates;
        let active = true;
        const patched = async function (session, options) {
          const items = await original.call(this, session, options);
          if (!Array.isArray(items)) return items;
          if (!hooks.nativeChecked() && items.length > 0) {
            hooks.markChecked();
            if (isNative(items)) {
              hooks.onNative();
              restore();
              return items;
            }
          }
          return items.map((item) => {
            const meta = hooks.meta[item.name];
            if (!meta) return item;
            return { ...item, label: meta.label, description: meta.description };
          });
        };
        const restore = () => {
          if (!active) return;
          active = false;
          if (source.candidates === patched) source.candidates = original;
          delete source[MARK];
          hooks.onRestore();
        };
        source.candidates = patched;
        source[MARK] = true;
        return { installed: true, alreadyPatched: false, restore };
      }
    };

    function diagnose(service) {
      const source = HOST_ADAPTER.findSkillSource(service);
      const probe = HOST_ADAPTER.probe(service);
      const c = counts();
      state.lastCheck = new Date().toISOString();
      return {
        plugin: "dsh-skill-display-enrichment",
        version: BUILD.version,
        builtAt: BUILD.builtAt,
        metadataHash: BUILD.metadataHash,
        dshVersion: dshVersion(),
        adapter: HOST_ADAPTER.name,
        adapterSurface: HOST_ADAPTER.surface,
        adapterReady: probe.available,
        status: state.status,
        nativeSupport: state.nativeSupport,
        nativeChecked: state.nativeChecked,
        patched: state.patched,
        sourceSeen: source !== undefined,
        candidates: source ? typeof source.candidates : "missing",
        metadataCount: c.metadataCount,
        error: state.error
      };
    }

    function publish(service) {
      window.__DSH_SKILL_DISPLAY_ENRICHMENT__ = {
        version: BUILD.version,
        build: BUILD,
        get status() { return state.status; },
        diagnose: () => diagnose(service),
        report: () => JSON.stringify(diagnose(service), null, 2)
      };
    }

    function isNative(items) {
      return items.some((item) =>
        typeof item.displayName === "string" ||
        typeof item.shortDescription === "string" ||
        (typeof item.label === "string" && item.label !== item.name)
      );
    }

    /**
     * Add display_name/short_description to the existing slash-menu candidates.
     * The actual skill name stays in item.name, so picking a row still inserts
     * "/<skill-name> " through the original onPick implementation.
     *
     * If a newer DSH already exposes displayName/shortDescription (or maps them
     * to label), this patch detects it on the first non-empty catalog and
     * restores the original method, leaving native behavior alone.
     */
    function apply(ctx) {
      state.status = "starting";
      state.patched = false;
      state.nativeChecked = false;
      state.nativeSupport = false;
      state.sourceSeen = false;
      state.lastCheck = null;
      state.error = null;
      const service = ctx.inputTriggers ?? (ctx.get ? ctx.get("inputTriggers") : undefined);
      const probe = HOST_ADAPTER.probe(service);
      const c = counts();
      const version = dshVersion();
      log(
        "v" + BUILD.version + " loaded (build " + BUILD.builtAt + ", hash " + BUILD.metadataHash + "); " +
        "DSH " + version + "; " + c.metadataCount + " labels"
      );
      if (version !== "unknown" && !isSupportedVersion(version)) {
        log("note: this build targets DSH 0.2.x-0.4.x; running " + version + " - verify the menu shape");
      }
      publish(service);

      if (!probe.available) {
        state.status = "inactive";
        state.error = "inputTriggers service unavailable";
        warn("inputTriggers service is unavailable; plugin inactive");
        return;
      }

      let wrapped = null;
      let timer = null;
      let attempts = 0;

      const patch = (source) => {
        const result = HOST_ADAPTER.wrapSkillSource(source, {
          meta: META,
          nativeChecked: () => state.nativeChecked,
          markChecked: () => { state.nativeChecked = true; },
          onNative: () => {
            state.nativeSupport = true;
            state.status = "native";
            state.error = null;
            log("native displayName/shortDescription detected; plugin idle");
          },
          onRestore: () => { state.patched = false; },
        });
        if (result.alreadyPatched) {
          wrapped = { restore: () => {} };
          state.sourceSeen = true;
          state.patched = true;
          state.status = "active";
          state.error = null;
          return true;
        }
        if (!result.installed) {
          if (result.reason === "source-without-candidates") {
            state.status = "inactive";
            state.error = "skill source has no candidates()";
            warn("skill source has no candidates(); plugin inactive");
          }
          return false;
        }

        wrapped = result;
        state.sourceSeen = true;
        state.patched = true;
        state.status = "active";
        state.error = null;
        log("patched /skill menu source; " + c.metadataCount + " labels available");
        return true;
      };

      const attempt = () => {
        const source = HOST_ADAPTER.findSkillSource(service);
        if (source === undefined) return false;
        state.sourceSeen = true;
        return patch(source);
      };

      if (!attempt()) {
        if (!state.sourceSeen) {
          state.status = "waiting";
          timer = window.setInterval(() => {
            attempts += 1;
            if (attempt()) {
              window.clearInterval(timer);
              timer = null;
            } else if (attempts >= 100) {
              window.clearInterval(timer);
              timer = null;
              state.status = "inactive";
              state.error = "skill source not found after 10s";
              warn("skill source not found; plugin inactive");
            }
          }, 100);
        }
      }

      ctx.effect(() => () => {
        if (timer) window.clearInterval(timer);
        if (wrapped) wrapped.restore();
        state.status = "disposed";
        log("disposed");
      }, "skill-display-enrichment");
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  }
});
