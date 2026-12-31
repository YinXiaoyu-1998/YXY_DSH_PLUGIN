window.__ModuleLoader__.load({
  id: "dsh-skill-display-enrichment",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    // Generated from ~/.agents/skills/*/agents/openai.yaml by scripts/sync-metadata.mjs.
    const META = {
  "alexross-illustration": {
    "label": "AlexRoss 插画",
    "description": "写实手绘史诗插画：文字生成、角色外观检索、参考图组合与照片重绘"
  },
  "codex-reset-credits": {
    "label": "Codex Reset Credits",
    "description": "Query Codex banked reset credits and expiration times."
  },
  "diagram-design": {
    "label": "Diagram Design",
    "description": "绘制44类品牌风格图表，涵盖架构、流程、组织关系与数据图，支持导入重绘及HTML/SVG输出。"
  },
  "download-meituan-business-data": {
    "label": "美团营业数据下载",
    "description": "按营业日期下载美团营业数据原始报表，并按需上传 SMEDC"
  },
  "download-meituan-delivery-ledger": {
    "label": "美团收货单下载",
    "description": "按收货日期逐页下载美团收货单原文件，并按需上传 SMEDC"
  },
  "download-meituan-dish-sales": {
    "label": "美团菜品销售下载",
    "description": "按营业日期下载美团菜品销售原始报表，并按需上传 SMEDC"
  },
  "fetch-meituan-complete-dataset": {
    "label": "Fetch Meituan Complete Dataset",
    "description": "Export full Meituan SaaS report datasets to the Desktop."
  },
  "hatch-pet": {
    "label": "Hatch Pet",
    "description": "Hatch style-flexible Codex pets"
  },
  "json-canvas": {
    "label": "Obsidian · 关系画布",
    "description": "创建和编辑节点、连线与分组画布，绘制关系图、事件图和时间线示意。"
  },
  "obsidian-bases": {
    "label": "Obsidian · 资料筛选表",
    "description": "创建可筛选的 Obsidian 资料表，用属性、公式和分组整理笔记信息。"
  },
  "obsidian-markdown": {
    "label": "Obsidian · 笔记与档案",
    "description": "维护 Obsidian 笔记、属性与双向链接，组织角色、地点和事件档案。"
  },
  "pdf": {
    "label": "PDF Skill",
    "description": "Create, edit, and review PDFs"
  },
  "positioning-diagnosis": {
    "label": "Positioning Diagnosis",
    "description": "Diagnose product positioning from materials"
  },
  "reply-meituan-reviews": {
    "label": "美团评价回复",
    "description": "双渠道九列审阅表，保留已有回复、标记本次新稿，仅为未回复有正文评价起草，审核后发布"
  },
  "review-responder": {
    "label": "Review Responder",
    "description": "以自然的店主口吻撰写好评、中评和差评回复，回应具体细节，减少套话并避免公开争辩。"
  },
  "site-selection-report": {
    "label": "商业选址报告",
    "description": "从多类选址材料生成专业中文餐饮门店评估HTML报告"
  },
  "smedc-business-analysis": {
    "label": "SMEDC Business Analysis",
    "description": "SMEDC reports with evidence-backed operating advice"
  },
  "smedc-delivery-ledger": {
    "label": "SMEDC Delivery Ledger",
    "description": "SMEDC daily PDF archives and certificate photos"
  },
  "smedc-mcp": {
    "label": "企业数据中枢 SMEDC MCP",
    "description": "管理员上传文件，员工按权限查询企业资料（通过官方远程 MCP 启动器）"
  },
  "storytelling-belief-systems": {
    "label": "Storytelling · 宗教与信仰设定",
    "description": "为虚构世界设计宗教、神话、仪式与信仰组织，连接社会结构和人物动机。"
  },
  "storytelling-character-arc": {
    "label": "Storytelling · 人物成长与转变",
    "description": "设计人物成长、堕落或坚守信念的过程，让动机与性格转变更有说服力。"
  },
  "storytelling-dialogue": {
    "label": "Storytelling · 对白与潜台词",
    "description": "改善生硬或人物声音雷同的对白，增加潜台词、关系张力与角色辨识度。"
  },
  "storytelling-outline-collaborator": {
    "label": "Storytelling · 大纲与章节结构",
    "description": "一起设计故事大纲、章节结构与情节节点，梳理人物线并调整叙事节奏。"
  },
  "storytelling-prose-style": {
    "label": "Storytelling · 语言与文风打磨",
    "description": "打磨用词、句式、段落节奏与叙述声音，解决语言平淡和文风不一致的问题。"
  },
  "storytelling-revision": {
    "label": "Storytelling · 初稿修改",
    "description": "从结构、人物和节奏到句子与一致性，分层修改小说初稿并确定修改重点。"
  },
  "storytelling-scene-sequencing": {
    "label": "Storytelling · 场景安排与节奏",
    "description": "梳理场景目标、冲突与后果，调整场景衔接和快慢节奏，增强阅读动力。"
  },
  "storytelling-settlement-design": {
    "label": "Storytelling · 城市与城镇设定",
    "description": "为虚构世界设计城市、城镇与街区，让地理布局、发展历史和生活逻辑可信。"
  },
  "storytelling-shared-world": {
    "label": "Storytelling · 故事设定库管理",
    "description": "维护人物、地点、历史与设定档案，区分正式设定和提议，记录来源并提示冲突。"
  },
  "storytelling-story-collaborator": {
    "label": "Storytelling · 正文创作与续写",
    "description": "一起创作小说正文、对白和场景，续写已有片段并探索不同的剧情方案。"
  },
  "storytelling-story-sense": {
    "label": "Storytelling · 故事问题诊断",
    "description": "诊断故事卡住或情节失效的原因，判断当前最需要解决的问题并提出改法。"
  },
  "storytelling-systemic-worldbuilding": {
    "label": "Storytelling · 世界观构建",
    "description": "从科技、魔法或历史变化出发，推演对经济、文化与社会制度的连锁影响。"
  },
  "storytelling-worldbuilding": {
    "label": "Storytelling · 世界观问题诊断",
    "description": "检查虚构世界的制度、经济、文化与设定逻辑，找出单薄或不合理之处。"
  }
};
    const BUILD = {
  "plugin": "dsh-skill-display-enrichment",
  "version": "0.4.4",
  "builtAt": "2026-10-20T05:05:10.207Z",
  "metadataHash": "4439d703fabd",
  "metadataCount": 32
};

    const inject = ["inputTriggers"];
    const SOURCE = { trigger: "/", name: "skill" };
    const MARK = "__dsh_skill_display_enrichment__";
    const HOST_METADATA_ROUTE = "__dsh-skill-display-enrichment/metadata";
    const HOST_METADATA_TTL_MS = 500;
    const MAX_HOST_ENTRIES = 500;
    const MAX_HOST_LABEL_LENGTH = 120;
    const MAX_HOST_DESCRIPTION_LENGTH = 300;

    const state = {
      status: "starting",
      patched: false,
      nativeChecked: false,
      nativeSupport: false,
      sourceSeen: false,
      lastCheck: null,
      error: null,
      metadataSource: "embedded",
      hostMetadataCount: 0,
      metadataRevision: null,
      lastMetadataError: null
    };

    let hostMetadata = {};
    let hostMetadataAvailable = false;
    let hostMetadataAt = 0;
    let hostMetadataSessionId = null;
    let hostMetadataPending = null;
    let hostMetadataPendingSessionId = null;
    let hostMetadataGeneration = 0;
    let hostMetadataRequestSeq = 0;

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

    function resetHostMetadata() {
      hostMetadataGeneration += 1;
      hostMetadataRequestSeq += 1;
      hostMetadata = {};
      hostMetadataAvailable = false;
      hostMetadataAt = 0;
      hostMetadataSessionId = null;
      hostMetadataPending = null;
      hostMetadataPendingSessionId = null;
      state.metadataSource = "embedded";
      state.hostMetadataCount = 0;
      state.metadataRevision = null;
      state.lastMetadataError = null;
    }

    function effectiveMetadata() {
      const merged = {};
      for (const name of Object.keys(META)) merged[name] = { ...META[name] };
      if (hostMetadataAvailable) {
        for (const name of Object.keys(hostMetadata)) {
          merged[name] = { ...(merged[name] || {}), ...hostMetadata[name] };
        }
      }
      return merged;
    }

    function clipHostText(value, max) {
      if (typeof value !== "string") return undefined;
      const normalized = value.replace(/\s+/g, " ").trim();
      if (normalized === "") return undefined;
      return Array.from(normalized).slice(0, max).join("");
    }

    function normalizeHostPayload(payload) {
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw new Error("invalid metadata payload");
      }
      if (payload.version !== 1) throw new Error("unsupported metadata version");
      if (typeof payload.revision !== "string" || payload.revision === "") {
        throw new Error("missing metadata revision");
      }
      const rawEntries = payload.entries;
      if (!rawEntries || typeof rawEntries !== "object" || Array.isArray(rawEntries)) {
        throw new Error("invalid metadata entries");
      }
      const entries = {};
      let count = 0;
      for (const name of Object.keys(rawEntries)) {
        if (count >= MAX_HOST_ENTRIES) break;
        if (typeof name !== "string" || name === "" || name.length > 200) continue;
        const raw = rawEntries[name];
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const entry = {};
        const label = clipHostText(raw.label, MAX_HOST_LABEL_LENGTH);
        const description = clipHostText(raw.description, MAX_HOST_DESCRIPTION_LENGTH);
        if (label !== undefined) entry.label = label;
        if (description !== undefined) entry.description = description;
        if (entry.label === undefined && entry.description === undefined) continue;
        entries[name] = entry;
        count += 1;
      }
      return { entries, revision: payload.revision };
    }

    function requestHostMetadata(sessionId) {
      const doc = typeof document !== "undefined" && document
        ? document
        : (window && window.document ? window.document : null);
      const baseURI = doc && typeof doc.baseURI === "string" ? doc.baseURI : "";
      if (baseURI === "") return Promise.reject(new Error("document baseURI unavailable"));
      const fetcher = typeof window !== "undefined" && window && typeof window.fetch === "function"
        ? window.fetch.bind(window)
        : (typeof fetch === "function" ? fetch : null);
      if (fetcher === null) return Promise.reject(new Error("fetch unavailable"));
      let url;
      try {
        url = new URL(HOST_METADATA_ROUTE + "?sessionId=" + encodeURIComponent(sessionId), baseURI).toString();
      } catch {
        return Promise.reject(new Error("invalid document baseURI"));
      }
      const init = {
        headers: { accept: "application/json" },
        credentials: "same-origin",
        cache: "no-store"
      };
      if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
        init.signal = AbortSignal.timeout(1200);
      }
      return Promise.resolve(fetcher(url, init)).then((response) => {
        if (!response || typeof response.ok !== "boolean" || !response.ok) {
          const status = response && typeof response.status === "number" ? response.status : "unknown";
          throw new Error("metadata request failed (HTTP " + status + ")");
        }
        return response.json();
      }).then(normalizeHostPayload);
    }

    function refreshHostMetadata(sessionId) {
      if (typeof sessionId !== "string" || sessionId === "") {
        hostMetadataAvailable = false;
        hostMetadata = {};
        hostMetadataAt = 0;
        hostMetadataSessionId = null;
        state.metadataSource = "embedded";
        state.hostMetadataCount = 0;
        state.metadataRevision = null;
        state.lastMetadataError = "session id unavailable";
        return Promise.resolve();
      }
      const now = Date.now();
      if (hostMetadataSessionId === sessionId && hostMetadataAt !== 0 && now - hostMetadataAt < HOST_METADATA_TTL_MS) {
        return Promise.resolve();
      }
      if (hostMetadataPending !== null && hostMetadataPendingSessionId === sessionId) {
        return hostMetadataPending;
      }
      const generation = hostMetadataGeneration;
      const seq = ++hostMetadataRequestSeq;
      let request = null;
      request = requestHostMetadata(sessionId).then((payload) => {
        if (generation !== hostMetadataGeneration || seq !== hostMetadataRequestSeq) return;
        hostMetadata = payload.entries;
        hostMetadataAvailable = true;
        hostMetadataSessionId = sessionId;
        hostMetadataAt = Date.now();
        state.metadataSource = "host";
        state.hostMetadataCount = Object.keys(hostMetadata).length;
        state.metadataRevision = payload.revision;
        state.lastMetadataError = null;
      }, (error) => {
        if (generation !== hostMetadataGeneration || seq !== hostMetadataRequestSeq) return;
        hostMetadata = {};
        hostMetadataAvailable = false;
        hostMetadataSessionId = sessionId;
        hostMetadataAt = Date.now();
        state.metadataSource = "embedded";
        state.hostMetadataCount = 0;
        state.metadataRevision = null;
        state.lastMetadataError = error && typeof error.message === "string" ? error.message : "metadata unavailable";
      }).finally(() => {
        if (generation === hostMetadataGeneration && hostMetadataPending === request) {
          hostMetadataPending = null;
          hostMetadataPendingSessionId = null;
        }
      });
      hostMetadataPending = request;
      hostMetadataPendingSessionId = sessionId;
      return request;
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
          if (items.length === 0) return items;
          if (!hooks.nativeChecked() && items.length > 0) {
            hooks.markChecked();
            if (isNative(items)) {
              hooks.onNative();
              restore();
              return items;
            }
          }
          const sessionId = session && typeof session.sessionId === "string" ? session.sessionId : null;
          try {
            await hooks.refreshMetadata(sessionId);
          } catch {
            // Keep the embedded snapshot usable even if a metadata refresh misbehaves.
          }
          const merged = hooks.metadata();
          return items.map((item) => {
            const meta = merged[item.name];
            if (!meta) return item;
            const next = { ...item };
            if (typeof meta.label === "string") next.label = meta.label;
            if (typeof meta.description === "string") next.description = meta.description;
            return next;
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
      const merged = effectiveMetadata();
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
        metadataSource: state.metadataSource,
        hostMetadataCount: state.hostMetadataCount,
        embeddedMetadataCount: c.metadataCount,
        effectiveMetadataCount: Object.keys(merged).length,
        metadataRevision: state.metadataRevision,
        lastMetadataError: state.lastMetadataError,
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
      resetHostMetadata();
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
          metadata: effectiveMetadata,
          refreshMetadata: refreshHostMetadata,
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
        hostMetadataGeneration += 1;
        hostMetadataRequestSeq += 1;
        state.status = "disposed";
        log("disposed");
      }, "skill-display-enrichment");
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  }
});
