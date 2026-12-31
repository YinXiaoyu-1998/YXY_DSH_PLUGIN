import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const clientPath = fileURLToPath(new URL("../lib/client.cjs", import.meta.url));
const code = readFileSync(clientPath, "utf8");

/* ---------------------------------------------------------------- fake DOM */

function makeRow(key, expanded) {
  return {
    attrs: new Map([
      ["data-row-key", "workspace:" + key],
      ["aria-expanded", String(expanded)],
    ]),
    clicks: 0,
    afterClick: null,
    getAttribute(name) {
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    },
    click() {
      this.clicks += 1;
      const open = this.attrs.get("aria-expanded") === "true";
      this.attrs.set("aria-expanded", open ? "false" : "true");
      if (this.afterClick) this.afterClick(this);
    },
  };
}

/** A row that ignores clicks: models a release that no longer toggles on click. */
function makeInertRow(key, expanded) {
  return {
    attrs: new Map([
      ["data-row-key", "workspace:" + key],
      ["aria-expanded", String(expanded)],
    ]),
    clicks: 0,
    getAttribute(name) {
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    },
    click() {
      this.clicks += 1;
    },
  };
}

function makeArea(rows) {
  return {
    rows,
    querySelectorAll() {
      return this.rows.slice();
    },
  };
}

const styles = [];
let area = null;

const document = {
  querySelector(selector) {
    assert.equal(selector, "[data-sidebar-list-area]");
    return area;
  },
  getElementById(id) {
    return styles.some((style) => style.id === id) ? styles[0] : null;
  },
  createElement(tag) {
    assert.equal(tag, "style");
    const element = { id: "", textContent: "", parentNode: null };
    element.parentNode = {
      appendChild(node) {
        styles.push(node);
      },
      removeChild(node) {
        const index = styles.indexOf(node);
        if (index >= 0) styles.splice(index, 1);
      },
    };
    return element;
  },
  head: {
    appendChild(node) {
      styles.push(node);
    },
  },
};

function makeReact(summaryState) {
  let firstUseState = true;
  return {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children };
    },
    useState(initial) {
      if (firstUseState && summaryState !== undefined) {
        firstUseState = false;
        return [summaryState, () => {}];
      }
      firstUseState = false;
      return [initial, () => {}];
    },
    useEffect() {},
  };
}

let loaded;
globalThis.window = {
  __ModuleLoader__: {
    load(module) {
      loaded = module;
    },
  },
};
globalThis.document = document;

vm.runInThisContext(code, { filename: clientPath });

/* ------------------------------------------------------------- registration */

assert.ok(loaded, "client module did not register");
assert.equal(loaded.id, "dsh-workspace-collapse-all");

function load(react) {
  return loaded.factory((name) => {
    assert.equal(name, "react");
    return react;
  });
}

function mount(exports, overrides = {}) {
  const effects = [];
  const registrations = [];
  const injected = [];
  const dictionaries = new Map();
  const ctx = {
    locale: {
      register(namespace, dicts) {
        dictionaries.set(namespace, dicts);
        return () => {};
      },
    },
    slots: {
      inject(key, callback) {
        injected.push(key);
        return callback();
      },
      register(options, component) {
        registrations.push({ options, component });
        return () => {};
      },
    },
    effect(callback, label) {
      assert.equal(typeof label, "string");
      effects.push(callback());
    },
    get(name) {
      return overrides[name];
    },
  };
  exports.apply(ctx);
  return { ctx, effects, registrations, injected, dictionaries };
}

const exports = load(makeReact());
assert.deepEqual(Array.from(exports.inject), ["slots", "locale"]);
assert.equal(typeof exports.apply, "function");

const first = mount(exports);
assert.deepEqual(first.injected, ["sidebar.footer.action"]);
assert.equal(first.registrations.length, 1);
assert.equal(first.registrations[0].options.name, "sidebar.footer.action");
assert.equal(first.registrations[0].options.id, "workspace-collapse-all");
assert.equal(first.registrations[0].options.locale, "workspace-collapse-all");
assert.equal(typeof first.registrations[0].component, "function");

const dicts = first.dictionaries.get("workspace-collapse-all");
assert.ok(dicts.zh && dicts.en, "both dictionaries registered");
for (const key of ["collapse", "expand", "empty", "collapsed", "expanded", "failed"]) {
  assert.equal(typeof dicts.zh[key], "string");
  assert.equal(typeof dicts.en[key], "string");
}
assert.match(dicts.zh.collapsed, /\{n\}/, "result copy interpolates the count");

/* ------------------------------------------------------------------- styles */

assert.equal(styles.length, 1, "one stylesheet inserted");
assert.match(styles[0].textContent, /--dsw-alias-label-primary/);
assert.match(styles[0].textContent, /--dsw-alias-interactive-bg-hover/);
assert.match(styles[0].textContent, /:focus-visible/);
assert.doesNotMatch(styles[0].textContent, /#[0-9a-fA-F]{3,8}\b/, "no literal colors");
// The entry keeps the ds-harness-remote footer rhythm and ships no label element.
assert.match(styles[0].textContent, /\.dshwca-button\{[^}]*width:36px/, "36px hit area");
assert.match(styles[0].textContent, /\.dshwca-button\{[^}]*border-radius:var\(--dsw-radius-md,12px\)/, "host radius token");
assert.match(styles[0].textContent, /\.dshwca-entry\{[^}]*height:42px/, "42px footer row");
assert.match(styles[0].textContent, /\.dshwca-entry\{[^}]*margin:4px 2px/, "4px/2px spacing like the reference entry");
assert.doesNotMatch(styles[0].textContent, /dshwca-label/, "no label style left");

/* ----------------------------------------------------------------- toggle */

const api = globalThis.window.__DSH_WORKSPACE_COLLAPSE_ALL__;
assert.ok(api, "diagnostics handle published");
assert.equal(api.state.status, "active");

area = null;
assert.equal(await api.toggleAll(), null);
assert.equal(api.state.lastError, "list-area-missing");
const missingArea = JSON.parse(api.report());
assert.equal(missingArea.adapter.name, "dom-workspace-rows");
assert.equal(missingArea.adapter.kind, "dom");
assert.equal(missingArea.adapter.available, false);
assert.equal(missingArea.adapter.area, false);
assert.equal(missingArea.adapter.rows, 0);

area = makeArea([]);
assert.equal(await api.toggleAll(), null);
assert.equal(api.state.lastError, "no-rows");

// Two open groups collapse; nothing expanded means expand instead.
const a = makeRow("a", true);
const b = makeRow("b", true);
area = makeArea([a, b]);
const collapsed = await api.toggleAll();
assert.equal(collapsed.action, "collapse");
assert.equal(collapsed.failed, false);
assert.equal(collapsed.count, 2);
assert.equal(a.clicks, 1);
assert.equal(b.clicks, 1);
assert.equal(a.getAttribute("aria-expanded"), "false");

// Nested folders: a closed group reveals a child row that is still closed.
const parent = makeRow("parent", false);
const child = makeRow("child", false);
parent.afterClick = () => {
  if (!area.rows.includes(child)) area.rows.push(child);
};
area = makeArea([parent]);
const expanded = await api.toggleAll();
assert.equal(expanded.action, "expand");
assert.equal(expanded.failed, false);
assert.equal(parent.clicks, 1);
assert.equal(child.clicks, 1, "nested row opened on the follow-up pass");
assert.equal(child.getAttribute("aria-expanded"), "true");
assert.equal(api.state.lastAction, "expand");
assert.equal(api.state.lastCount, 2);

// A host that writes aria-expanded late must not get its row clicked twice.
const lateFlip = makeRow("late", false);
lateFlip.afterClick = null;
lateFlip.click = () => {
  lateFlip.clicks += 1; // count the click only; the attribute lands later
  setTimeout(() => { lateFlip.attrs.set("aria-expanded", "true"); }, 32);
};
area = makeArea([lateFlip]);
const late = await api.toggleAll();
assert.equal(late.action, "expand");
assert.equal(lateFlip.clicks, 1, "late attribute write does not re-click the row");
assert.equal(lateFlip.getAttribute("aria-expanded"), "true");

// A click that changes nothing is reported instead of looking inert.
const inert = makeInertRow("inert", true);
area = makeArea([inert]);
const noEffect = await api.toggleAll();
assert.equal(noEffect.action, "collapse");
assert.equal(noEffect.failed, true);
assert.equal(api.state.lastError, "no-effect");
assert.equal(inert.clicks, 1);

assert.deepEqual(api.summarize(), { total: 1, expanded: 1 });

const report = JSON.parse(api.report());
assert.equal(report.version, "0.1.6");
assert.equal(report.lastError, "no-effect");
assert.equal(report.dshVersion, "unknown");
assert.equal(report.adapter.name, "dom-workspace-rows");
assert.equal(report.adapter.kind, "dom");
assert.equal(report.adapter.available, true);
assert.equal(report.adapter.rows, 1);
assert.equal(report.adapter.expanded, 1);
assert.equal(report.adapter.selectors.area, "[data-sidebar-list-area]");
assert.equal(report.adapter.selectors.row, '[data-row-key^="workspace:"]');

// Host version diagnostics understand the 0.4 boot graph and legacy fields.
globalThis.window.__DSH_BOOT__ = {
  rev: "test-rev",
  release: { version: "0.4.0-rc.2", commit: "abc123" },
  entries: [],
  batches: [],
};
assert.equal(JSON.parse(api.report()).dshVersion, "0.4.0-rc.2");
globalThis.window.__DSH_BOOT__ = { version: "0.2.1-rc.2" };
assert.equal(JSON.parse(api.report()).dshVersion, "0.2.1-rc.2");
globalThis.window.__DSH_BOOT__ = { dshVersion: "0.1.9" };
assert.equal(JSON.parse(api.report()).dshVersion, "0.1.9");
delete globalThis.window.__DSH_BOOT__;
assert.equal(JSON.parse(api.report()).dshVersion, "unknown");

const styleDisposer = first.effects[1];
styleDisposer();
assert.equal(styles.length, 0);

/* ------------------------------------------------------------- component */

function render(summaryState, props) {
  const instance = load(makeReact(summaryState));
  const mounted = mount(instance);
  const t = (key, params) => {
    const text = dicts.zh[key];
    if (params === undefined) return text;
    return text.replace("{n}", String(params.n));
  };
  return mounted.registrations[0].component({ ...props, t });
}

// Rail mode renders nothing, so a missing `wide` must not paint a control.
assert.equal(render(undefined, { wide: false }), null);
assert.equal(render(undefined, {}), null);

// Empty view: no visible text, the reason travels in title/aria-label, and the
// control stays focusable through aria-disabled.
const emptyTree = render({ total: 0, expanded: 0 }, { wide: true });
const emptyButton = emptyTree.children[0];
assert.equal(emptyButton.children.length, 1, "icon only, no visible label");
assert.equal(emptyButton.props["aria-label"], dicts.zh.empty);
assert.equal(emptyButton.props.title, dicts.zh.empty);
assert.equal(emptyButton.props["aria-disabled"], "true");
assert.equal(emptyButton.props.disabled, undefined, "native disabled would drop focus");
assert.equal(emptyTree.children[1].props.role, "status");

// Some groups open: the chevron points up and the accessible name says collapse.
const openTree = render({ total: 3, expanded: 2 }, { wide: true });
const openButton = openTree.children[0];
assert.equal(openButton.children.length, 1, "icon only");
assert.equal(openButton.props["aria-label"], dicts.zh.collapse);
assert.equal(openButton.props.title, dicts.zh.collapse);
assert.equal(openButton.props["aria-disabled"], undefined);

// All groups closed: the same control now expands.
const closedTree = render({ total: 3, expanded: 0 }, { wide: true });
assert.equal(closedTree.children[0].props["aria-label"], dicts.zh.expand);
assert.equal(closedTree.children[0].props.title, dicts.zh.expand);

/* ------------------------------------------------------- official adapter */

// A future official uiWorkspace API takes priority over DOM rows. The test
// fake matches the adapter contract and records every mutation.
const officialExports = load(makeReact());
const officialGroups = [
  { key: "one", expanded: true },
  { key: "two", expanded: false },
];
const setCalls = [];
let unsubscribeCalls = 0;
const officialMount = mount(officialExports, {
  uiWorkspace: {
    getWorkspaceGroups: () => officialGroups,
    setGroupExpanded: (key, expanded) => {
      setCalls.push([key, expanded]);
      const group = officialGroups.find((item) => item.key === key);
      if (group) group.expanded = expanded;
      return Promise.resolve();
    },
    subscribeWorkspaceGroups: () => () => { unsubscribeCalls += 1; },
  },
});
const officialApi = globalThis.window.__DSH_WORKSPACE_COLLAPSE_ALL__;
const officialReport = JSON.parse(officialApi.report());
assert.equal(officialReport.version, "0.1.6");
assert.equal(officialReport.adapter.name, "official-ui-workspace");
assert.equal(officialReport.adapter.kind, "official");
assert.equal(officialReport.adapter.available, true);
assert.equal(officialReport.adapter.total, 2);
assert.equal(officialReport.adapter.expanded, 1);
const officialCollapsed = await officialApi.toggleAll();
assert.equal(officialCollapsed.action, "collapse");
assert.equal(officialCollapsed.count, 1);
assert.deepEqual(setCalls, [["one", false]]);
assert.deepEqual(officialApi.summarize(), { total: 2, expanded: 0 });
const officialExpanded = await officialApi.toggleAll();
assert.equal(officialExpanded.action, "expand");
assert.equal(officialExpanded.count, 2);
assert.deepEqual(officialApi.summarize(), { total: 2, expanded: 2 });
assert.equal(unsubscribeCalls, 0);
assert.ok(officialMount.registrations.length === 1);

/* --------------------------------------------- strict Cordis-like proxy ctx */

// Cordis throws when a plugin reads an undeclared service directly. The
// adapter probe must use ctx.get instead, and a missing service must fall
// back to the DOM adapter without throwing during apply.
const strictExports = load(makeReact());
const strictRegistrations = [];
const strictCtx = new Proxy({
  locale: { register: () => () => {} },
  slots: {
    inject: (_key, callback) => callback(),
    register: (options, component) => {
      strictRegistrations.push({ options, component });
      return () => {};
    },
  },
  effect: (callback) => { callback(); },
  get: (name) => {
    assert.equal(name, "uiWorkspace");
    return undefined;
  },
}, {
  get(target, prop, receiver) {
    if (prop === "then") return undefined;
    if (!(prop in target)) {
      throw new Error("cannot get property \"" + String(prop) + "\" without inject");
    }
    return Reflect.get(target, prop, receiver);
  },
});
strictExports.apply(strictCtx);
const strictApi = globalThis.window.__DSH_WORKSPACE_COLLAPSE_ALL__;
const strictReport = JSON.parse(strictApi.report());
assert.equal(strictReport.status, "active");
assert.equal(strictReport.adapter.name, "dom-workspace-rows");
assert.equal(strictReport.adapter.kind, "dom");
assert.equal(strictRegistrations.length, 1);


console.log("workspace-collapse-all: client tests passed");
