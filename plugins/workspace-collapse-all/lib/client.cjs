/**
 * Web client half of dsh-workspace-collapse-all.
 *
 * The button is hosted by the public `sidebar.footer.action` slot. Everything
 * else goes through a small host adapter: `createDomWorkspaceAdapter` contains
 * every dependency on DSH's rendered workspace rows (the list-area and row
 * attributes plus row clicks). `selectHostAdapter` prefers an official
 * workspace-group API when a future DSH release exposes one and falls back to
 * that DOM adapter otherwise. All actions stay fail-soft: if the rows are not
 * there the plugin reports why and leaves the host untouched.
 */
window.__ModuleLoader__.load({
  id: "dsh-workspace-collapse-all",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const h = React.createElement;

    const VERSION = "0.1.6";
    const NS = "workspace-collapse-all";
    const STYLE_ID = "dsh-workspace-collapse-all-style";
    /** Nesting bound for tree mode: one pass per level, plus slack. */
    const MAX_EXPAND_PASSES = 8;
    /** How many frames a click gets to reach the row's attributes. */
    const SETTLE_FRAMES = 3;
    /** Attachment retry for a sidebar that mounts after this entry. */
    const ATTACH_ATTEMPTS = 25;
    const ATTACH_INTERVAL_MS = 200;

    // All selectors/attributes that DSH does not currently expose as a public
    // contract live in the DOM adapter below.
    const LIST_AREA_SELECTOR = "[data-sidebar-list-area]";
    const ROW_SELECTOR = "[data-row-key^=\"workspace:\"]";
    const ROW_KEY_ATTRIBUTE = "data-row-key";
    const EXPANDED_ATTRIBUTE = "aria-expanded";
    const DOM_ADAPTER_NAME = "dom-workspace-rows";
    const OFFICIAL_ADAPTER_NAME = "official-ui-workspace";

    const zh = {
      collapse: "收起全部工作区",
      expand: "展开全部工作区",
      empty: "当前没有工作区",
      collapsed: "已收起 {n} 个工作区",
      expanded: "已展开 {n} 个工作区",
      failed: "未能切换工作区，侧栏结构可能已变化",
    };
    const en = {
      collapse: "Collapse workspaces",
      expand: "Expand workspaces",
      empty: "No workspaces here",
      collapsed: "Collapsed {n} workspaces",
      expanded: "Expanded {n} workspaces",
      failed: "Could not toggle workspaces; the sidebar layout may have changed",
    };

    const state = {
      status: "idle",
      lastAction: null,
      lastCount: 0,
      lastError: null,
    };

    function resolveDshVersion(win) {
      const source = win && typeof win === "object" ? win : null;
      const boot = source && source.__DSH_BOOT__;
      if (!boot || typeof boot !== "object") return "unknown";
      const release = boot.release;
      const releaseVersion = release && typeof release === "object" ? release.version : release;
      return String(releaseVersion || boot.version || boot.dshVersion || "unknown");
    }

    function nextFrame() {
      return new Promise((resolve) => {
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => { resolve(); });
        } else {
          setTimeout(resolve, 16);
        }
      });
    }

    function scheduleFrame(callback) {
      if (typeof requestAnimationFrame === "function") return requestAnimationFrame(callback);
      return setTimeout(callback, 16);
    }

    function cancelFrame(handle) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(handle);
      else clearTimeout(handle);
    }

    /**
     * DOM fallback adapter. This is the only place that knows how DSH renders
     * workspace groups: the list-area seat, workspace row keys, aria-expanded,
     * row clicks and the row/tree observers. If a future DSH release changes
     * this markup, update this adapter and the diagnostics stay useful.
     */
    function createDomWorkspaceAdapter(doc) {
      function getDocument() {
        if (doc !== undefined && doc !== null) return doc;
        return typeof document === "undefined" || document === null ? null : document;
      }
      function listArea() {
        const d = getDocument();
        return d === null ? null : d.querySelector(LIST_AREA_SELECTOR);
      }
      function workspaceRows(root) {
        if (!root || typeof root.querySelectorAll !== "function") return [];
        return Array.prototype.slice.call(root.querySelectorAll(ROW_SELECTOR));
      }
      function isExpanded(row) {
        return row.getAttribute(EXPANDED_ATTRIBUTE) === "true";
      }
      function rowKey(row) {
        const key = typeof row.getAttribute === "function" ? row.getAttribute(ROW_KEY_ATTRIBUTE) : null;
        return key === null ? "" : key;
      }
      function summarize() {
        const rows = workspaceRows(listArea());
        let expanded = 0;
        for (const row of rows) if (isExpanded(row)) expanded += 1;
        return { total: rows.length, expanded };
      }
      function click(row) {
        if (row && typeof row.click === "function") row.click();
      }
      async function settle(rows) {
        for (let attempt = 0; attempt < SETTLE_FRAMES; attempt += 1) {
          if (rows.every((row) => isExpanded(row))) return;
          await nextFrame();
        }
      }
      function collapse() {
        const rows = workspaceRows(listArea()).filter(isExpanded);
        for (const row of rows) click(row);
        return rows.length;
      }
      async function expand() {
        const root = listArea();
        const clicked = new Set();
        let count = 0;
        for (let pass = 0; pass < MAX_EXPAND_PASSES; pass += 1) {
          const rows = workspaceRows(root).filter((row) => !isExpanded(row) && !clicked.has(rowKey(row)));
          if (rows.length === 0) break;
          for (const row of rows) {
            clicked.add(rowKey(row));
            click(row);
          }
          count += rows.length;
          await settle(rows);
        }
        return count;
      }
      function observe(onChange) {
        const d = getDocument();
        let root = null;
        let rowObserver = null;
        let bodyObserver = null;
        let retry = null;
        let frame = null;
        let attempts = 0;
        const commit = () => {
          frame = null;
          onChange();
        };
        const schedule = () => {
          if (frame === null) frame = scheduleFrame(commit);
        };
        const attach = () => {
          const next = listArea();
          if (next === root) return root !== null;
          if (rowObserver !== null) {
            rowObserver.disconnect();
            rowObserver = null;
          }
          root = next;
          if (root === null) return false;
          if (typeof MutationObserver === "function") {
            rowObserver = new MutationObserver(schedule);
            rowObserver.observe(root, {
              subtree: true,
              childList: true,
              attributes: true,
              attributeFilter: [EXPANDED_ATTRIBUTE, ROW_KEY_ATTRIBUTE],
            });
          }
          commit();
          return true;
        };
        if (!attach()) {
          retry = setInterval(() => {
            attempts += 1;
            if (attach() || attempts >= ATTACH_ATTEMPTS) {
              clearInterval(retry);
              retry = null;
            }
          }, ATTACH_INTERVAL_MS);
        }
        if (typeof MutationObserver === "function" && d && d.body) {
          bodyObserver = new MutationObserver(() => { attach(); });
          bodyObserver.observe(d.body, { childList: true, subtree: true });
        }
        return () => {
          if (retry !== null) clearInterval(retry);
          if (frame !== null) cancelFrame(frame);
          if (rowObserver !== null) rowObserver.disconnect();
          if (bodyObserver !== null) bodyObserver.disconnect();
        };
      }
      function diagnose() {
        const root = listArea();
        const summary = summarize();
        return {
          name: DOM_ADAPTER_NAME,
          kind: "dom",
          available: root !== null,
          area: root !== null,
          rows: summary.total,
          expanded: summary.expanded,
          selectors: { area: LIST_AREA_SELECTOR, row: ROW_SELECTOR },
        };
      }
      return {
        name: DOM_ADAPTER_NAME,
        kind: "dom",
        hasArea: () => listArea() !== null,
        summarize,
        collapse,
        expand,
        observe,
        diagnose,
      };
    }

    /**
     * Forward-compatible official adapter hook. No such service exists in DSH
     * 0.4.0-rc.2; if a later release publishes workspace-group expansion on
     * `ctx.uiWorkspace` (list + setGroupExpanded), the official path wins and
     * the DOM fallback is not touched.
     */
    function createOfficialWorkspaceAdapter(ctx) {
      // Never read ctx.uiWorkspace directly: Cordis throws on services the
      // plugin has not injected. `ctx.get` is the safe optional lookup.
      let api;
      try {
        api = ctx && typeof ctx.get === "function" ? ctx.get("uiWorkspace") : undefined;
      } catch {
        api = undefined;
      }
      if (!api
        || typeof api.getWorkspaceGroups !== "function"
        || typeof api.setGroupExpanded !== "function") return null;
      function groups() {
        try {
          const list = api.getWorkspaceGroups();
          return Array.isArray(list) ? list : [];
        } catch {
          return [];
        }
      }
      function summarize() {
        const list = groups();
        let expanded = 0;
        for (const group of list) if (group && group.expanded === true) expanded += 1;
        return { total: list.length, expanded };
      }
      async function setAll(expanded) {
        const list = groups().filter((group) => group && group.expanded !== expanded);
        for (const group of list) await api.setGroupExpanded(group.key, expanded);
        return list.length;
      }
      function observe(onChange) {
        if (typeof api.subscribeWorkspaceGroups !== "function") return () => {};
        const dispose = api.subscribeWorkspaceGroups(onChange);
        return typeof dispose === "function" ? dispose : () => {};
      }
      return {
        name: OFFICIAL_ADAPTER_NAME,
        kind: "official",
        hasArea: () => true,
        summarize,
        collapse: () => setAll(false),
        expand: () => setAll(true),
        observe,
        diagnose: () => ({
          name: OFFICIAL_ADAPTER_NAME,
          kind: "official",
          available: true,
          ...summarize(),
        }),
      };
    }

    function selectHostAdapter(ctx, doc) {
      const official = createOfficialWorkspaceAdapter(ctx);
      // Keep the official adapter first; DOM rows are the documented fallback.
      return official !== null ? official : createDomWorkspaceAdapter(doc);
    }

    function makeToggleAll(adapter) {
      return async function toggleAll() {
        if (!adapter.hasArea()) {
          state.lastError = "list-area-missing";
          return null;
        }
        const before = adapter.summarize();
        if (before.total === 0) {
          state.lastError = "no-rows";
          return null;
        }
        state.lastError = null;
        const action = before.expanded > 0 ? "collapse" : "expand";
        const count = action === "collapse" ? await adapter.collapse() : await adapter.expand();
        await nextFrame();
        const after = adapter.summarize();
        // A click that changed nothing means this release no longer routes the
        // row through the expected control; report it instead of looking inert.
        const failed = action === "collapse"
          ? before.expanded > 0 && after.expanded >= before.expanded
          : after.expanded <= before.expanded && after.total <= before.total;
        state.status = "active";
        state.lastAction = action;
        state.lastCount = count;
        if (failed) state.lastError = "no-effect";
        return { action, count, before, after, failed };
      };
    }

    const CSS = [
      // Geometry mirrors the ds-harness-remote footer entry as shipped in 0.6.x:
      // a 36px cell with 4px/2px margins inside a 42px footer row, a 36px hit
      // area and the host radius token. No label: the state lives in the icon,
      // title and aria-label.
      ".dshwca-entry{box-sizing:border-box;position:relative;flex:none;display:flex;align-items:center;justify-content:center;width:36px;min-width:36px;max-width:100%;height:42px;margin:4px 2px}",
      ".dshwca-button{box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:36px;height:36px;min-height:36px;margin:0;padding:0;border:0;border-radius:var(--dsw-radius-md,12px);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer}",
      ".dshwca-button:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".dshwca-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}",
      ".dshwca-button[aria-disabled=\"true\"]{opacity:.45;cursor:default}",
      ".dshwca-button[aria-disabled=\"true\"]:hover{background:transparent}",
      ".dshwca-icon{box-sizing:border-box;flex:0 0 16px;width:16px;height:16px;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary)}",
      ".dshwca-status{position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;white-space:nowrap;clip:rect(0 0 0 0);clip-path:inset(50%)}",
    ].join("");

    /** Insert the entry stylesheet once; the returned disposer removes it. */
    function installStyles() {
      if (typeof document === "undefined" || document === null) return () => {};
      if (document.getElementById(STYLE_ID) !== null) return () => {};
      const element = document.createElement("style");
      element.id = STYLE_ID;
      element.textContent = CSS;
      document.head.appendChild(element);
      return () => {
        if (element.parentNode !== null && element.parentNode !== undefined) {
          element.parentNode.removeChild(element);
        }
      };
    }

    /**
     * Track the visible groups so the label states what the next click does.
     * The adapter owns when to observe/re-attach; this hook only compares
     * counts and re-renders when they change.
     */
    function useWorkspaceSummary(adapter) {
      const [summary, setSummary] = React.useState({ total: 0, expanded: 0 });
      React.useEffect(() => {
        const commit = () => {
          const next = adapter.summarize();
          setSummary((previous) => (
            previous.total === next.total && previous.expanded === next.expanded ? previous : next
          ));
        };
        return adapter.observe(commit);
      }, [adapter]);
      return summary;
    }

    /** Double chevron: up while collapsing, down while expanding. */
    function EntryIcon(props) {
      const up = props.up === true;
      const near = up ? "M4 9.5 8 5.5l4 4" : "M4 2.5 8 6.5l4-4";
      const far = up ? "M4 14 8 10l4 4" : "M4 7 8 11l4-4";
      return h("span", { className: "dshwca-icon", "aria-hidden": "true" },
        h("svg", {
          viewBox: "0 0 16 16", width: 16, height: 16, fill: "none",
          stroke: "currentColor", strokeWidth: 1.4,
          strokeLinecap: "round", strokeLinejoin: "round",
        },
        h("path", { d: near }),
        h("path", { d: far })));
    }

    function makeEntry(adapter, toggleAll) {
      return function Entry(props) {
        // Fail closed: a release that stops passing `wide` must not paint a
        // text button inside the 56px rail.
        const wide = props.wide === true;
        const t = typeof props.t === "function" ? props.t : (key) => key;
        const summary = useWorkspaceSummary(adapter);
        const [busy, setBusy] = React.useState(false);
        const [frozenUp, setFrozenUp] = React.useState(null);
        const [notice, setNotice] = React.useState("");
        if (!wide) return null;
        const empty = summary.total === 0;
        const collapsing = summary.expanded > 0;
        // The live counts flip after the first pass of a multi-level expansion;
        // freeze the chevron so it keeps pointing at the action in flight.
        const up = busy && frozenUp !== null ? frozenUp : collapsing;
        const label = empty ? t("empty") : collapsing ? t("collapse") : t("expand");
        const blocked = empty || busy;
        const activate = () => {
          if (blocked) return;
          setFrozenUp(collapsing);
          setBusy(true);
          setNotice("");
          Promise.resolve(toggleAll()).then((result) => {
            if (result === null || result.failed === true) {
              setNotice(t("failed"));
            } else {
              setNotice(result.action === "collapse"
                ? t("collapsed", { n: result.count })
                : t("expanded", { n: result.count }));
            }
          }).catch(() => {
            setNotice(t("failed"));
          }).finally(() => {
            setBusy(false);
            setFrozenUp(null);
          });
        };
        return h("div", { className: "dshwca-entry" },
          h("button", {
            type: "button",
            className: "dshwca-button",
            title: label,
            "aria-label": label,
            "aria-disabled": blocked ? "true" : undefined,
            onClick: activate,
            "data-dsh-workspace-collapse-all": "",
          },
          h(EntryIcon, { up })),
          h("span", { className: "dshwca-status", role: "status", "aria-live": "polite" }, notice));
      };
    }

    function buildDiagnostics(adapter) {
      let adapterInfo;
      let summary = { total: 0, expanded: 0 };
      try {
        if (adapter) {
          adapterInfo = adapter.diagnose();
          summary = adapter.summarize();
        } else {
          adapterInfo = { name: "none", kind: "none", available: false };
        }
      } catch (error) {
        adapterInfo = {
          name: adapter ? adapter.name : "none",
          kind: adapter ? adapter.kind : "none",
          available: false,
          error: String(error && error.message ? error.message : error),
        };
      }
      return {
        version: VERSION,
        dshVersion: resolveDshVersion(typeof window !== "undefined" && window ? window : null),
        status: state.status,
        adapter: adapterInfo,
        lastAction: state.lastAction,
        lastCount: state.lastCount,
        lastError: state.lastError,
        summary,
      };
    }

    function publish(adapter, toggleAll) {
      window.__DSH_WORKSPACE_COLLAPSE_ALL__ = {
        version: VERSION,
        state,
        toggleAll,
        summarize: () => adapter.summarize(),
        rows: () => adapter.summarize().total,
        report: () => JSON.stringify(buildDiagnostics(adapter), null, 2),
      };
    }

    function apply(ctx) {
      state.status = "starting";
      state.lastError = null;
      if (ctx === undefined || ctx === null || ctx.slots === undefined) {
        state.status = "inactive";
        state.lastError = "slots-unavailable";
        console.warn("workspace-collapse-all: slots service unavailable; plugin inactive");
        return;
      }
      const adapter = selectHostAdapter(ctx, typeof document === "undefined" ? null : document);
      const toggleAll = makeToggleAll(adapter);
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "workspace-collapse-all: dictionaries");
      ctx.effect(installStyles, "workspace-collapse-all: styles");
      ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({
        name: "sidebar.footer.action",
        id: "workspace-collapse-all",
        order: -10,
        locale: NS,
      }, makeEntry(adapter, toggleAll)));
      ctx.effect(() => () => { state.status = "disposed"; }, "workspace-collapse-all: status");
      state.status = "active";
      publish(adapter, toggleAll);
      console.log("workspace-collapse-all v" + VERSION + " loaded (DSH " + resolveDshVersion(typeof window !== "undefined" && window ? window : null) + ", adapter " + adapter.name + "); sidebar.footer.action registered");
    }

    exports.inject = ["slots", "locale"];
    exports.apply = apply;
    return module.exports;
  },
});
