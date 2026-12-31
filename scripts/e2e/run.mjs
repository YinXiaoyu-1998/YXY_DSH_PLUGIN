#!/usr/bin/env node
/**
 * Real-UI smoke test for the two workspace plugins against a real DSH web profile.
 *
 * Design goals:
 * - Isolated: every run uses a temporary DSH_HOME and a throwaway probe-e2e-* profile; the
 *   user's desktop profile and data are never read or written. Chrome uses a temp profile.
 * - Deterministic: workspace groups and fixture skills are seeded into that temp DSH_HOME,
 *   so the test does not depend on login, model credentials, or the user's real skills.
 * - Real surfaces: drives the actual DSH Web UI through headless Chrome (raw CDP, zero npm
 *   dependencies on Node 24's built-in fetch/WebSocket) and asserts rendered DOM plus the
 *   plugins' public diagnostics objects.
 *
 * Usage: node scripts/e2e/run.mjs  (or npm run test:e2e)
 * Env: DSH_BIN, CHROME_PATH, E2E_KEEP=1, E2E_SKIP_IF_UNAVAILABLE=1
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';
import { redactSecrets, resolveChromeBin, resolveDshBin, runDsh, sleep, startDshServer } from './processes.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const pluginDirs = [
  join(repoRoot, 'plugins', 'workspace-collapse-all'),
  join(repoRoot, 'plugins', 'skill-display-enrichment'),
];
const CONTINUE_LABELS = ['Continue', '继续', '続ける', 'Continuar', 'Continuer', 'Weiter', 'Продолжить'];
const PROFILE_NAME = `probe-e2e-${process.pid}-${Date.now()}`;
const META_SKILL = 'pdf';
const META_LABEL = 'PDF Skill';
const META_DESCRIPTION = 'Create, edit, and review PDFs';
const DEMO_SKILL = 'e2e-display-demo';
const DEMO_LABEL = '动态技能示例';
const DEMO_DESCRIPTION = '来自 openai.yaml 的中文说明';
const DEMO_LABEL_UPDATED = '动态技能示例·已更新';
const DEMO_DESCRIPTION_UPDATED = '更新后的 openai.yaml 中文说明';
const METADATA_ROUTE = '/__dsh-skill-display-enrichment/metadata';

function writeSkill(projectDir, name, description, yaml) {
  const skillDir = join(projectDir, '.agents', 'skills', name);
  mkdirSync(join(skillDir, 'agents'), { recursive: true });
  writeFileSync(join(skillDir, 'SKILL.md'), [
    '---',
    `name: ${name}`,
    `description: ${description}`,
    '---',
    '',
    `# ${name}`,
    '',
    'Fixture skill for the isolated DSH e2e harness.',
    '',
  ].join('\n'));
  if (yaml) writeFileSync(join(skillDir, 'agents', 'openai.yaml'), yaml);
}

function writeDemoYaml(workspaceDirs, label, description) {
  for (const dir of workspaceDirs) {
    const yamlPath = join(dir, '.agents', 'skills', DEMO_SKILL, 'agents', 'openai.yaml');
    writeFileSync(yamlPath, [
      `display_name: "${label}"`,
      `short_description: "${description}"`,
      '',
    ].join('\n'));
  }
}

function seedWorkspaceHome(home, workspaceDirs) {
  mkdirSync(join(home, 'storages'), { recursive: true });
  const now = new Date().toISOString();
  const workspaceIds = [];
  const tables = { workspaces: {}, environments: {} };
  workspaceDirs.forEach((dir, index) => {
    mkdirSync(join(dir, '.git'), { recursive: true });
    // The embedded metadata snapshot knows `pdf`; its fixture openai.yaml matches it so the
    // same assertion stays valid before and after dynamic host metadata is introduced.
    writeSkill(dir, META_SKILL, 'Fixture PDF skill', [
      `display_name: "${META_LABEL}"`,
      `short_description: "${META_DESCRIPTION}"`,
      '',
    ].join('\n'));
    writeSkill(dir, DEMO_SKILL, 'Fixture dynamic metadata skill', [
      `display_name: "${DEMO_LABEL}"`,
      `short_description: "${DEMO_DESCRIPTION}"`,
      '',
    ].join('\n'));
    const workspaceId = randomUUID();
    const environmentId = randomUUID();
    workspaceIds.push(workspaceId);
    tables.workspaces[workspaceId] = {
      title: index === 0 ? 'e2e-one' : 'e2e-two',
      defaultEnvironmentId: environmentId,
      sessionIds: [],
      createdAt: now,
      updatedAt: now,
    };
    tables.environments[environmentId] = {
      resources: [{ kind: 'dir', path: dir }],
      createdAt: now,
      updatedAt: now,
    };
  });
  const store = {
    unit: { name: 'workspace', version: 3 },
    global: {
      initialized: true,
      workspaceIds,
      archivedSessionIds: [],
      pinnedSessionIds: [],
      defaultWorkspaceId: workspaceIds[0],
    },
    tables,
  };
  // Seed the migration-3 workspace store directly: adding a workspace through the UI
  // requires an account/model credential, which a login-free CI smoke test must avoid.
  writeFileSync(join(home, 'storages', 'workspace.json'), JSON.stringify(store, null, 2) + '\n');
  return { workspaceIds };
}

async function dismissPreviewNotice(browser) {
  // The welcome preview renders shortly after boot and blocks the composer; wait for its
  // localized Continue button (all shipped locales), then click it.
  const buttonFound = await browser.waitFor(`(() => {
    const labels = new Set(${JSON.stringify(CONTINUE_LABELS)});
    return Array.from(document.querySelectorAll('button')).some((candidate) => {
      const rect = candidate.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && labels.has((candidate.textContent || '').trim());
    });
  })()`, { timeoutMs: 10000, label: 'welcome preview notice' }).then(() => true, () => false);
  if (!buttonFound) return false;
  const clicked = await browser.evaluate(`(() => {
    const labels = new Set(${JSON.stringify(CONTINUE_LABELS)});
    const button = Array.from(document.querySelectorAll('button')).find((candidate) => labels.has((candidate.textContent || '').trim()));
    if (!button) return false;
    button.click();
    return true;
  })()`);
  if (clicked) await sleep(700);
  return clicked;
}

const readRows = () => `(() => Array.from(document.querySelectorAll('[data-row-key^="workspace:"]')).map((row) => ({ key: row.getAttribute('data-row-key'), expanded: row.getAttribute('aria-expanded') === 'true', text: (row.innerText || '').trim().slice(0, 80) })))()`;

async function focusComposer(browser) {
  return browser.evaluate(`(() => {
    const inputs = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    const input = inputs[inputs.length - 1];
    if (!input) return false;
    input.focus();
    return true;
  })()`);
}

async function typeSkillQuery(browser, name) {
  assert.equal(await focusComposer(browser), true, 'could not focus the composer contenteditable');
  await browser.pressKey('/', 'Slash', 191, { text: '/' });
  // Let React commit the trigger character before inserting the query; sending both CDP input
  // events back-to-back can race on Linux/CI and drop the slash before the menu opens.
  try {
    await browser.waitFor(`(() => {
      const inputs = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((el) => el.getBoundingClientRect().width > 0);
      return inputs.some((el) => (el.innerText || '').trim() === '/');
    })()`, { timeoutMs: 3000, label: 'slash trigger in composer' });
  } catch {
    await focusComposer(browser);
    await browser.insertText('/');
    await browser.waitFor(`(() => {
      const inputs = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((el) => el.getBoundingClientRect().width > 0);
      return inputs.some((el) => (el.innerText || '').trim() === '/');
    })()`, { timeoutMs: 5000, label: 'slash trigger inserted into composer' });
  }
  await browser.insertText(name);
  await browser.waitFor(`(() => {
    const inputs = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((el) => el.getBoundingClientRect().width > 0);
    const text = inputs.map((el) => el.innerText || '').join('').trim();
    return text === '/' + ${JSON.stringify(name)} ? text : '';
  })()`, { timeoutMs: 5000, label: 'skill query text in composer' });
}

async function readSkillDiagnose(browser) {
  return browser.evaluate(`(() => { const api = window.__DSH_SKILL_DISPLAY_ENRICHMENT__; if (!api) return null; try { return api.diagnose(); } catch (error) { return { diagnoseError: String((error && error.message) || error) }; } })()`);
}

async function clearComposer(browser) {
  assert.equal(await focusComposer(browser), true, 'could not focus the composer contenteditable for clearing');
  const modifiers = process.platform === 'darwin' ? 4 : 2; // Meta on macOS, Control elsewhere
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65, modifiers });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65, modifiers });
  await browser.pressKey('Backspace', 'Backspace', 8);
  await browser.waitFor(`(() => {
    const inputs = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((el) => el.getBoundingClientRect().width > 0);
    return inputs.map((el) => el.innerText || '').join('').trim() === '';
  })()`, { timeoutMs: 5000, label: 'empty composer after clearing' });
}

function readSeededSessionId(home, workspaceId) {
  try {
    const store = JSON.parse(readFileSync(join(home, 'storages', 'workspace.json'), 'utf8'));
    const ids = store && store.tables && store.tables.workspaces && store.tables.workspaces[workspaceId] && store.tables.workspaces[workspaceId].sessionIds;
    return Array.isArray(ids) && typeof ids[0] === 'string' && ids[0].length > 0 ? ids[0] : null;
  } catch { return null; }
}

async function waitForSeededSessionId(home, workspaceId, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const id = readSeededSessionId(home, workspaceId);
    if (id) return id;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for the seeded workspace to record a session id in ${join(home, 'storages', 'workspace.json')}`);
    await sleep(100);
  }
}

async function run() {
  let dshBin;
  let chromeBin;
  try {
    dshBin = resolveDshBin();
    chromeBin = resolveChromeBin();
  } catch (error) {
    if (process.env.E2E_SKIP_IF_UNAVAILABLE === '1') {
      console.log(`[e2e] SKIP: ${error.message}`);
      return;
    }
    throw error;
  }
  for (const dir of pluginDirs) {
    if (!existsSync(join(dir, 'package.json'))) throw new Error(`Plugin directory is incomplete: ${dir}`);
  }
  const tempDir = mkdtempSync(join(tmpdir(), 'dsh-e2e-'));
  const home = join(tempDir, 'dsh-home');
  const workspaceDirs = [join(tempDir, 'workspaces', 'e2e-one'), join(tempDir, 'workspaces', 'e2e-two')];
  const childEnv = { ...process.env, DSH_HOME: home };
  for (const key of ['DSH_PROFILE', 'DSH_PROFILE_DIR', 'DSH_WEB_URL']) delete childEnv[key];
  let server = null;
  let browser = null;
  let failed = false;
  const started = Date.now();
  console.log(`[e2e] isolated DSH_HOME=${home}`);
  console.log(`[e2e] DSH_BIN=${dshBin}`);
  console.log(`[e2e] CHROME_PATH=${chromeBin}`);
  try {
    const { workspaceIds } = seedWorkspaceHome(home, workspaceDirs);
    await runDsh(dshBin, ['--profile', PROFILE_NAME, '--from-default-profile', 'web', '--dump-config'], {
      env: childEnv, cwd: tempDir, timeoutMs: 90000, label: 'create isolated web profile',
    });
    const profileDir = join(home, 'profiles', PROFILE_NAME);
    if (!existsSync(join(profileDir, 'package.json'))) {
      throw new Error(`Isolation check failed: DSH did not create the probe profile inside ${home}`);
    }
    for (const dir of pluginDirs) {
      await runDsh(dshBin, ['plugin', '--profile', PROFILE_NAME, 'add', `file:${dir}`], {
        env: childEnv, cwd: tempDir, timeoutMs: 180000, label: `install ${basename(dir)}`,
      });
      console.log(`[e2e] installed ${basename(dir)} from local checkout`);
    }
    server = await startDshServer(dshBin, { profileName: PROFILE_NAME, env: childEnv, cwd: tempDir });
    console.log('[e2e] DSH web server is ready; opening headless Chrome');
    browser = await launchBrowser({ executablePath: chromeBin, userDataDir: join(tempDir, 'chrome-profile') });
    await browser.navigate(server.url);
    await browser.waitFor('Boolean(window.__DSH_BOOT__)', { timeoutMs: 30000, label: 'DSH boot payload' });
    await browser.waitFor('Boolean(window.__DSH_WORKSPACE_COLLAPSE_ALL__)', { timeoutMs: 15000, label: 'workspace-collapse-all client module loaded' });
    await browser.waitFor('Boolean(window.__DSH_SKILL_DISPLAY_ENRICHMENT__)', { timeoutMs: 15000, label: 'skill-display-enrichment client module loaded' });
    const bootVersion = await browser.evaluate('window.__DSH_BOOT__.release && window.__DSH_BOOT__.release.version || null');
    console.log(`[e2e] DSH boot release.version=${bootVersion}`);
    await dismissPreviewNotice(browser);
    await browser.waitFor(`Array.from(document.querySelectorAll('[contenteditable="true"]')).some((el) => { const rect = el.getBoundingClientRect(); return rect.width > 0 && rect.height > 0; })`, { timeoutMs: 15000, label: 'composer after onboarding preview' });
    await browser.waitFor(`${readRows()}.length >= 2`, { timeoutMs: 20000, label: 'seeded workspace rows' });
    const initialRows = await browser.evaluate(readRows());
    assert.ok(initialRows.length >= 2, `expected >=2 workspace rows, got ${initialRows.length}`);
    assert.ok(initialRows.some((row) => row.expanded), 'expected at least one expanded workspace row initially');
    console.log(`[e2e] workspace rows initially: total=${initialRows.length} expanded=${initialRows.filter((row) => row.expanded).length}`);
    const sessionId = await waitForSeededSessionId(home, workspaceIds[0]);
    console.log(`[e2e] seeded session id: ${sessionId}`);

    const buttonInfo = await browser.evaluate(`(() => {
      const button = document.querySelector('[data-dsh-workspace-collapse-all]');
      if (!button) return null;
      const slot = button.closest('[data-slot]');
      const rect = button.getBoundingClientRect();
      return {
        ariaLabel: button.getAttribute('aria-label'),
        inFooterSlot: Boolean(slot && slot.getAttribute('data-slot') === 'sidebar.footer.action'),
        width: rect.width,
        height: rect.height,
      };
    })()`);
    assert.ok(buttonInfo, 'workspace-collapse-all button missing');
    assert.equal(buttonInfo.inFooterSlot, true, 'button must render through the public sidebar.footer.action slot');
    assert.ok(buttonInfo.ariaLabel, 'button must have an accessible name');
    assert.ok(buttonInfo.width > 0 && buttonInfo.height > 0, 'button must be visible');
    console.log(`[e2e] footer entry: slot=sidebar.footer.action size=${buttonInfo.width}x${buttonInfo.height} label=${buttonInfo.ariaLabel}`);

    const workspaceDiag = await browser.evaluate(`(() => {
      const api = window.__DSH_WORKSPACE_COLLAPSE_ALL__;
      let report = null;
      let reportError = null;
      try { report = JSON.parse(api.report()); } catch (error) { reportError = String((error && error.message) || error); }
      return { version: api.version, stateStatus: api.state && api.state.status, report, reportError };
    })()`);
    assert.ok(workspaceDiag && typeof workspaceDiag.version === 'string', 'workspace-collapse-all diagnostics handle missing');
    assert.equal(workspaceDiag.stateStatus, 'active', 'workspace-collapse-all must be active (not blocked by compatibility)');
    assert.equal(workspaceDiag.reportError, null, `workspace-collapse-all report() failed: ${workspaceDiag.reportError}`);
    assert.ok(workspaceDiag.report, 'workspace-collapse-all report() returned nothing');
    assert.ok(workspaceDiag.report.adapter, 'workspace-collapse-all diagnostics must name the host adapter');
    assert.equal(workspaceDiag.report.dshVersion, bootVersion, 'workspace-collapse-all must report the running DSH version');

    const skillDiag = await browser.evaluate(`(() => {
      const api = window.__DSH_SKILL_DISPLAY_ENRICHMENT__;
      let diagnose = null;
      let error = null;
      try { diagnose = api.diagnose(); } catch (caught) { error = String((caught && caught.message) || caught); }
      return { version: api.version, diagnose, error };
    })()`);
    assert.ok(skillDiag && skillDiag.version, 'skill-display-enrichment diagnostics handle missing');
    assert.equal(skillDiag.error, null, `skill-display-enrichment diagnose() failed: ${skillDiag.error}`);
    assert.equal(skillDiag.diagnose.status, 'active', 'skill-display-enrichment must be active on DSH 0.4');
    assert.equal(skillDiag.diagnose.patched, true, 'skill-display-enrichment must be patching the /skill source');
    assert.ok(skillDiag.diagnose.adapter, 'skill-display-enrichment diagnostics must name the host adapter');
    assert.equal(skillDiag.diagnose.dshVersion, bootVersion, 'skill-display-enrichment must report the running DSH version');
    console.log(`[e2e] plugin versions: workspace-collapse-all=${workspaceDiag.version} skill-display-enrichment=${skillDiag.version} dsh=${workspaceDiag.report.dshVersion}`);

    // ---- workspace-collapse-all: real collapse and expand through the footer button ----
    const clickCollapseButton = () => browser.evaluate(`(() => { const button = document.querySelector('[data-dsh-workspace-collapse-all]'); if (!button) return false; button.click(); return true; })()`);
    assert.equal(await clickCollapseButton(), true, 'could not click workspace-collapse-all button');
    const collapsedCount = await browser.waitFor(`(() => {
      const api = window.__DSH_WORKSPACE_COLLAPSE_ALL__;
      const rows = ${readRows()};
      return api && api.state.lastAction === 'collapse' && rows.length >= 2 && rows.every((row) => row.expanded === false) ? rows.length : 0;
    })()`, { timeoutMs: 8000, label: 'all real workspace rows collapsed' });
    const collapsedRows = await browser.evaluate(readRows());
    assert.ok(collapsedCount >= 2 && collapsedRows.every((row) => !row.expanded), 'collapse must close every visible workspace row');
    const collapsedReport = await browser.evaluate(`(() => { const api = window.__DSH_WORKSPACE_COLLAPSE_ALL__; return { report: JSON.parse(api.report()), state: { lastAction: api.state.lastAction, lastError: api.state.lastError } }; })()`);
    assert.equal(collapsedReport.state.lastAction, 'collapse');
    assert.equal(collapsedReport.state.lastError, null);
    assert.equal(collapsedReport.report.summary.expanded, 0, 'diagnostics summary.expanded must be 0 after collapse');
    const collapsedLabel = await browser.evaluate('document.querySelector("[data-dsh-workspace-collapse-all]").getAttribute("aria-label")');
    assert.notEqual(collapsedLabel, buttonInfo.ariaLabel, 'button aria-label must switch to the expand action after collapse');
    console.log(`[e2e] collapse -> ${collapsedCount} rows closed; summary=${JSON.stringify(collapsedReport.report.summary)}`);

    assert.equal(await clickCollapseButton(), true, 'could not click workspace-collapse-all button again');
    const expandedCount = await browser.waitFor(`(() => {
      const api = window.__DSH_WORKSPACE_COLLAPSE_ALL__;
      const rows = ${readRows()};
      return api && api.state.lastAction === 'expand' && rows.length >= 2 && rows.every((row) => row.expanded === true) ? rows.length : 0;
    })()`, { timeoutMs: 12000, label: 'all real workspace rows expanded' });
    const expandedReport = await browser.evaluate(`(() => { const api = window.__DSH_WORKSPACE_COLLAPSE_ALL__; return { report: JSON.parse(api.report()), state: { lastAction: api.state.lastAction, lastError: api.state.lastError } }; })()`);
    assert.ok(expandedCount >= 2);
    assert.equal(expandedReport.state.lastAction, 'expand');
    assert.equal(expandedReport.state.lastError, null);
    assert.ok(expandedReport.report.summary.expanded >= 2, 'diagnostics summary.expanded must reflect expanded rows');
    console.log(`[e2e] expand -> ${expandedCount} rows open; summary=${JSON.stringify(expandedReport.report.summary)}`);

    // ---- skill-display-enrichment: host route, dynamic metadata, real / menu ----
    const routeUrl = METADATA_ROUTE + '?sessionId=' + encodeURIComponent(sessionId);
    const metadataResponse = await browser.evaluate(`(async () => {
      const response = await fetch(${JSON.stringify(routeUrl)}, { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } });
      const rawText = await response.text();
      let json = null;
      try { json = JSON.parse(rawText); } catch {}
      return { status: response.status, contentType: response.headers.get('content-type') || '', rawText, json };
    })()`);
    assert.equal(metadataResponse.status, 200, `metadata route returned HTTP ${metadataResponse.status}: ${String(metadataResponse.rawText).slice(0, 300)}`);
    assert.match(metadataResponse.contentType, /^application\/json\b/i, 'metadata route must return application/json');
    const metadataJson = metadataResponse.json;
    assert.ok(metadataJson && typeof metadataJson === 'object' && !Array.isArray(metadataJson), 'metadata route body must be a JSON object');
    assert.deepEqual(Object.keys(metadataJson).sort(), ['entries', 'revision', 'version'], 'metadata JSON must expose only version/revision/entries');
    assert.equal(metadataJson.version, 1);
    assert.match(metadataJson.revision, /^[0-9a-f]{12}$/, 'metadata revision must be 12 lowercase hex characters');
    assert.ok(metadataJson.entries && typeof metadataJson.entries === 'object' && !Array.isArray(metadataJson.entries), 'metadata entries must be an object');
    assert.equal(metadataJson.entries[META_SKILL] && metadataJson.entries[META_SKILL].label, META_LABEL);
    assert.equal(metadataJson.entries[META_SKILL] && metadataJson.entries[META_SKILL].description, META_DESCRIPTION);
    assert.equal(metadataJson.entries[DEMO_SKILL] && metadataJson.entries[DEMO_SKILL].label, DEMO_LABEL);
    assert.equal(metadataJson.entries[DEMO_SKILL] && metadataJson.entries[DEMO_SKILL].description, DEMO_DESCRIPTION);
    for (const [name, entry] of Object.entries(metadataJson.entries)) {
      assert.ok(entry && typeof entry === 'object' && !Array.isArray(entry), `metadata entry ${name} must be an object`);
      for (const key of Object.keys(entry)) assert.ok(key === 'label' || key === 'description', `metadata entry ${name} exposes unexpected key ${key}`);
      for (const value of Object.values(entry)) assert.equal(typeof value, 'string', `metadata entry ${name} value must be a string`);
    }
    // Keys are already constrained to version/revision/entries + label/description, so no path/body/secret
    // fields can ride along. Also check raw text for file-path/body markers (skill descriptions themselves are allowed prose).
    for (const forbidden of ['SKILL.md', 'interface:', workspaceDirs[0], workspaceDirs[1]]) {
      assert.ok(!metadataResponse.rawText.includes(forbidden), `metadata response must not expose ${forbidden}`);
    }
    console.log(`[e2e] metadata route HTTP 200: ${Object.keys(metadataJson.entries).length} host entries, revision=${metadataJson.revision}`);

    // `pdf` has an embedded snapshot entry and a matching fixture yaml: this checks parity and /pdf insertion.
    await typeSkillQuery(browser, META_SKILL);
    const options = await browser.waitFor(`(() => {
      const items = Array.from(document.querySelectorAll('[role="option"]')).map((el) => String(el.innerText || '').replace(/\\s+/g, ' ').trim());
      return items.some((text) => text.includes(${JSON.stringify(META_LABEL)}) && text.includes(${JSON.stringify(META_DESCRIPTION)})) ? items : null;
    })()`, { timeoutMs: 10000, label: 'localized /pdf skill option' });
    assert.ok(options.some((text) => text.includes(META_LABEL) && text.includes(META_DESCRIPTION)), 'slash menu must show the localized label and description');
    const menuDiag = await browser.evaluate(`(() => { const d = window.__DSH_SKILL_DISPLAY_ENRICHMENT__.diagnose(); return { status: d.status, nativeChecked: d.nativeChecked, sourceSeen: d.sourceSeen, candidates: d.candidates, metadataSource: d.metadataSource, hostMetadataCount: d.hostMetadataCount, metadataRevision: d.metadataRevision, lastMetadataError: d.lastMetadataError }; })()`);
    assert.equal(menuDiag.status, 'active');
    assert.equal(menuDiag.nativeChecked, true, 'native-display detection must run on the first non-empty catalog');
    assert.equal(menuDiag.sourceSeen, true);
    assert.equal(menuDiag.metadataSource, 'host', 'client must merge metadata from the host route');
    assert.ok(menuDiag.hostMetadataCount >= 2, 'host metadata must include at least the two fixture skills');
    assert.match(menuDiag.metadataRevision, /^[0-9a-f]{12}$/);
    assert.equal(menuDiag.lastMetadataError, null);
    console.log(`[e2e] slash menu option: ${options.find((text) => text.includes(META_LABEL))}`);
    await browser.pressKey('Enter', 'Enter', 13);
    let composerText = await browser.waitFor(`(() => {
      const inputs = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((el) => el.getBoundingClientRect().width > 0);
      const text = inputs.map((el) => el.innerText || '').join(' ').trim();
      return text === '/' + ${JSON.stringify(META_SKILL)} ? text : null;
    })()`, { timeoutMs: 5000, label: 'composer containing /pdf after picking the skill' });
    assert.equal(composerText, '/' + META_SKILL, 'picking the skill must insert its real /skill-id command, not the localized label');
    console.log('[e2e] skill pick inserted /' + META_SKILL);

    // e2e-display-demo is not in the embedded 32-entry snapshot; its label/description can only come from the host yaml.
    await clearComposer(browser);
    await typeSkillQuery(browser, DEMO_SKILL);
    const demoOptions = await browser.waitFor(`(() => {
      const items = Array.from(document.querySelectorAll('[role="option"]')).map((el) => String(el.innerText || '').replace(/\\s+/g, ' ').trim());
      return items.some((text) => text.includes(${JSON.stringify(DEMO_LABEL)}) && text.includes(${JSON.stringify(DEMO_DESCRIPTION)})) ? items : null;
    })()`, { timeoutMs: 10000, label: 'dynamic e2e-display-demo option from host metadata' });
    assert.ok(demoOptions.some((text) => text.includes(DEMO_LABEL) && text.includes(DEMO_DESCRIPTION)), 'dynamic fixture must show its localized name/description in the real / menu');
    const dynamicDiag = await readSkillDiagnose(browser);
    assert.ok(dynamicDiag && !dynamicDiag.diagnoseError, `diagnose failed: ${dynamicDiag && dynamicDiag.diagnoseError}`);
    assert.equal(dynamicDiag.metadataSource, 'host');
    assert.ok(dynamicDiag.hostMetadataCount >= 2);
    assert.ok(dynamicDiag.metadataRevision && /^[0-9a-f]{12}$/.test(dynamicDiag.metadataRevision));
    assert.ok(dynamicDiag.effectiveMetadataCount > dynamicDiag.metadataCount, 'host-only fixture must extend the embedded metadata set');
    assert.equal(dynamicDiag.lastMetadataError, null);
    console.log(`[e2e] dynamic / menu option: ${demoOptions.find((text) => text.includes(DEMO_LABEL))}`);
    await browser.pressKey('Enter', 'Enter', 13);
    composerText = await browser.waitFor(`(() => {
      const inputs = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((el) => el.getBoundingClientRect().width > 0);
      const text = inputs.map((el) => el.innerText || '').join(' ').trim();
      return text === '/' + ${JSON.stringify(DEMO_SKILL)} ? text : null;
    })()`, { timeoutMs: 5000, label: 'composer containing /e2e-display-demo after picking the dynamic skill' });
    assert.equal(composerText, '/' + DEMO_SKILL, 'picking the dynamic skill must insert its real /skill-id command');
    console.log('[e2e] skill pick inserted /' + DEMO_SKILL);

    // Runtime edit: change the fixture yaml, wait past the client's host-metadata TTL, clear and reopen the menu.
    assert.equal(await browser.evaluate('window.__DSH_E2E_NO_RELOAD__ = "before-edit"; window.__DSH_E2E_NO_RELOAD__'), 'before-edit');
    const beforeEditDiag = await readSkillDiagnose(browser);
    const beforeRevision = beforeEditDiag && beforeEditDiag.metadataRevision;
    const demoYamlPath = join(workspaceDirs[0], '.agents', 'skills', DEMO_SKILL, 'agents', 'openai.yaml');
    const beforeStat = statSync(demoYamlPath);
    writeDemoYaml(workspaceDirs, DEMO_LABEL_UPDATED, DEMO_DESCRIPTION_UPDATED);
    const afterStat = statSync(demoYamlPath);
    assert.ok(afterStat.size !== beforeStat.size || afterStat.mtimeMs !== beforeStat.mtimeMs, 'fixture openai.yaml must change size or mtime');
    await sleep(1200); // client TTL is 500ms; also gives the host mtime check time to see the edit
    await clearComposer(browser);
    await typeSkillQuery(browser, DEMO_SKILL);
    const updatedOptions = await browser.waitFor(`(() => {
      const items = Array.from(document.querySelectorAll('[role="option"]')).map((el) => String(el.innerText || '').replace(/\\s+/g, ' ').trim());
      return items.some((text) => text.includes(${JSON.stringify(DEMO_LABEL_UPDATED)}) && text.includes(${JSON.stringify(DEMO_DESCRIPTION_UPDATED)})) ? items : null;
    })()`, { timeoutMs: 10000, label: 'updated e2e-display-demo metadata after editing agents/openai.yaml' });
    assert.ok(updatedOptions.some((text) => text.includes(DEMO_LABEL_UPDATED) && text.includes(DEMO_DESCRIPTION_UPDATED)), 'edited yaml label/description must appear in the reopened menu');
    assert.equal(await browser.evaluate('window.__DSH_E2E_NO_RELOAD__'), 'before-edit', 'metadata update must not reload the page');
    const afterEditDiag = await readSkillDiagnose(browser);
    assert.equal(afterEditDiag && afterEditDiag.metadataSource, 'host');
    assert.ok(afterEditDiag.hostMetadataCount >= 2);
    assert.match(afterEditDiag.metadataRevision, /^[0-9a-f]{12}$/);
    assert.notEqual(afterEditDiag.metadataRevision, beforeRevision, 'metadata revision must change after editing openai.yaml');
    assert.equal(afterEditDiag.lastMetadataError, null);
    console.log(`[e2e] runtime yaml edit reflected without reload: ${updatedOptions.find((text) => text.includes(DEMO_LABEL_UPDATED))}`);
    await browser.pressKey('Enter', 'Enter', 13);
    composerText = await browser.waitFor(`(() => {
      const inputs = Array.from(document.querySelectorAll('[contenteditable="true"]')).filter((el) => el.getBoundingClientRect().width > 0);
      const text = inputs.map((el) => el.innerText || '').join(' ').trim();
      return text === '/' + ${JSON.stringify(DEMO_SKILL)} ? text : null;
    })()`, { timeoutMs: 5000, label: 'composer containing /e2e-display-demo after picking the updated skill' });
    assert.equal(composerText, '/' + DEMO_SKILL);
    console.log('[e2e] updated skill pick still inserts /' + DEMO_SKILL);

    // ---- plugin console health ----
    const pluginLogs = browser.logs.filter((entry) => /workspace-collapse-all|skill-display-enrichment/.test(entry.text));
    assert.ok(pluginLogs.some((entry) => /workspace-collapse-all v\d/.test(entry.text)), 'workspace-collapse-all load log missing');
    assert.ok(pluginLogs.some((entry) => /skill-display-enrichment\] v\d/.test(entry.text)), 'skill-display-enrichment load log missing');
    const pluginProblems = browser.logs.filter((entry) => entry.kind === 'exception' || ((entry.type === 'error' || entry.type === 'warning') && /workspace-collapse-all|skill-display-enrichment/.test(entry.text)));
    assert.equal(pluginProblems.length, 0, `plugin console problems: ${pluginProblems.map((entry) => entry.text).join(' | ')}`);
    const exceptions = browser.logs.filter((entry) => entry.kind === 'exception');
    assert.equal(exceptions.length, 0, `uncaught page exceptions: ${exceptions.map((entry) => entry.text).join(' | ')}`);
    const otherErrors = browser.logs.filter((entry) => entry.type === 'error' && !/favicon\.ico/.test(entry.text) && !/workspace-collapse-all|skill-display-enrichment/.test(entry.text));
    if (otherErrors.length > 0) console.log(`[e2e] note: ${otherErrors.length} unrelated console error(s): ${otherErrors.slice(0, 3).map((entry) => entry.text).join(' | ')}`);
    console.log(`[e2e] PASS in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } catch (error) {
    failed = true;
    console.error(`[e2e] FAILED: ${error.message}`);
    if (browser) {
      try {
        const page = await browser.evaluate(`({ url: location.href.replace(/token=[^&]+/, 'token=<redacted>'), body: String(document.body ? document.body.innerText : '').slice(0, 1200) })`);
        if (page) console.error(`[e2e] page at failure: ${JSON.stringify(page)}`);
      } catch (probeError) { console.error(`[e2e] could not read page at failure: ${probeError.message}`); }
      try {
        const shotPath = join(tmpdir(), `dsh-e2e-failure-${Date.now()}.png`);
        await browser.screenshot(shotPath);
        console.error(`[e2e] screenshot: ${shotPath}`);
      } catch {}
      const problems = browser.logs.filter((entry) => entry.kind === 'exception' || entry.type === 'error' || /workspace-collapse-all|skill-display-enrichment/.test(entry.text)).slice(-12);
      for (const entry of problems) console.error(`[e2e] browser log: ${entry.kind}/${entry.type}: ${entry.text}`);
      if (problems.length === 0) console.error('[e2e] browser console had no error/plugin entries');
    }
    if (server) console.error(`[e2e] DSH server output (tail): ${redactSecrets(server.output().slice(-1500))}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) await server.stop().catch(() => {});
    if (process.env.E2E_KEEP === '1') console.log(`[e2e] kept temp dir: ${tempDir}`);
    else { try { rmSync(tempDir, { recursive: true, force: true }); } catch {} }
  }
  if (failed) process.exitCode = 1;
}

run().catch((error) => { console.error(`[e2e] FATAL: ${error.stack || error.message}`); process.exitCode = 1; });
