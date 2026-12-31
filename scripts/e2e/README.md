# Real-UI e2e smoke test

`node scripts/e2e/run.mjs` (`npm run test:e2e`) starts a **real DSH Web profile** and drives it with headless Chrome to verify both workspace plugins end to end.

## What it does

1. Creates a temporary `DSH_HOME` and a throwaway `probe-e2e-*` profile from the shipped `web` profile. It never reads or writes the user's `desktop` profile or real `~/.dsh`.
2. Seeds two workspace groups (`e2e-one`, `e2e-two`) in the temp home's `storages/workspace.json` (workspace store migration 3). The fixture workspaces contain `.agents/skills/pdf` (matches the embedded metadata label) and `.agents/skills/e2e-display-demo` (a skill only `agents/openai.yaml` knows) for the `/` menu checks.
3. Installs both plugins from the checked-out directories with `dsh plugin add file:<dir>`.
4. Starts `dsh --profile <probe> --no-open --port 0`, parses the printed token URL (the token is never written to the report), and opens it in headless Chrome over raw CDP (Node 22+ built-ins only; no npm dependencies).
5. Asserts:
   - `workspace-collapse-all` renders through the public `sidebar.footer.action` slot and its diagnostics report the running DSH version/adapter.
   - Clicking the footer button collapses all real `workspace:` rows (`aria-expanded=false`), then expands them all again; the plugin's own `report()` agrees.
   - `skill-display-enrichment` reports active/patching and the `/pdf` menu shows the localized label + description; picking it inserts `/pdf` (not the display label).
   - No plugin console warnings/errors and no uncaught page exceptions.
6. Cleans up the server, Chrome, temp profile and temp home in `finally`.

## Requirements

- Node 22+ (global `fetch`/`WebSocket`; CI uses Node 24.22.3 because DSH npm requires it).
- `dsh` CLI matching DSH 0.4.x on `PATH` (override with `DSH_BIN`).
- Google Chrome or Chromium installed (override with `CHROME_PATH`).
- `pnpm` on `PATH` (used by `dsh plugin add`).

## Environment

| Variable | Meaning |
| --- | --- |
| `DSH_BIN` | DSH CLI executable; defaults to `dsh` on `PATH`. |
| `CHROME_PATH` | Chrome/Chromium executable; defaults to well-known macOS/Linux paths and `PATH`. |
| `E2E_KEEP=1` | Keep the temp DSH home/Chrome profile and print its path for debugging. |
| `E2E_SKIP_IF_UNAVAILABLE=1` | Print `SKIP` and exit 0 when `dsh` or Chrome is missing (CI leaves this unset so failures are loud). |

## Limits

- The test pins DSH 0.4.0-rc.2's workspace store fixture and DOM/ARIA surface. If a future DSH changes those internals, the test is expected to fail loudly and the harness/fixtures should be updated.
- It loads the plugins from the working checkout, so run it after pending plugin edits are complete; it exercises the real plugin code (not a packed release).
- On local macOS the test uses the installed DSH desktop CLI; in CI it installs `@deepseek-ai/dsh@0.4.0-rc.2` from npm and uses the runner's Chrome.
