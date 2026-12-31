# Releasing plugins

Plugin releases are published to npm by GitHub Actions using [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers) (OIDC). Releases do not use an `NPM_TOKEN` secret or a saved local npm login.

## Release flow

1. Change the plugin code or manifest and bump its `version` in `package.json`.
2. Run `npm test` at the repository root and `npm pack --dry-run` in each changed plugin directory.
3. Open a PR and merge it into `main`.
4. `.github/workflows/publish.yml` runs for pushes to `main` that touch plugin manifests, the publish script, or the workflow. It runs `npm test`, then `node scripts/publish.mjs`.
5. `scripts/publish.mjs` compares each plugin version with the official npm registry. Versions that already exist are skipped; missing versions are published from their plugin directory. Published versions are never overwritten.

Maintainers can also run the workflow manually from `main`:

```sh
gh workflow run publish.yml --ref main
```

The publish script will refuse to run outside GitHub Actions, so it cannot accidentally publish from a laptop. Preview its plan locally with:

```sh
node scripts/publish.mjs --dry-run
```

## GitHub Actions setup

- Workflow: `.github/workflows/publish.yml`, job `publish`, on `ubuntu-latest`.
- Permissions: `contents: read` plus `id-token: write` (required for OIDC).
- Runner: Node 24 (its bundled npm is new enough for Trusted Publishing; npm 11.5.1+ and Node 22.14+ are the minimums) with `registry-url: https://registry.npmjs.org`.
- Provenance and publish attestations are generated automatically because this is a public repository publishing public packages through Trusted Publishing.
- The job is restricted to `refs/heads/main` and serialized by the `npm-publish` concurrency group.
- No npm token is configured in the workflow or in GitHub Secrets.

## One-time npm Trusted Publisher setup

The package must already exist on npm. This repository's two packages are already published, so each one only needs its trusted publisher configured once. A maintainer with write access and 2FA enabled can use npm CLI 11.15.0 or later:

```sh
npm trust github dsh-workspace-collapse-all \
  --repo YinXiaoyu-1998/YXY_DSH_PLUGIN \
  --file publish.yml \
  --allow-publish \
  --registry https://registry.npmjs.org

npm trust github dsh-skill-display-enrichment \
  --repo YinXiaoyu-1998/YXY_DSH_PLUGIN \
  --file publish.yml \
  --allow-publish \
  --registry https://registry.npmjs.org
```

Alternatively, use npmjs.com → the package → **Settings → Trusted publishing → GitHub Actions** with these fields:

| Field | Value |
| --- | --- |
| Organization or user | `YinXiaoyu-1998` |
| Repository | `YXY_DSH_PLUGIN` |
| Workflow filename | `publish.yml` |
| Environment name | leave blank |
| Allowed actions | allow `npm publish` (stage publishing optional) |

Verify the configuration with:

```sh
npm trust list dsh-workspace-collapse-all --registry https://registry.npmjs.org
npm trust list dsh-skill-display-enrichment --registry https://registry.npmjs.org
```

Important constraints:

- **Validate within two days.** A new trusted publisher configuration must complete its first successful publish within two days of creation, or it expires and must be deleted and recreated. Do not configure it long before the first release is ready to merge.
- **Match the workflow filename exactly.** Enter `publish.yml`, not a path. Do not add a GitHub environment unless the workflow also declares the same environment.
- **New packages need a bootstrap release.** A trusted publisher cannot be added until the package exists on npm. Publish the first version interactively with 2FA, add the trusted publisher immediately, then complete the first trusted-publishing release within two days.
- **Do not use a bypass-2FA granular access token for `npm trust`.** The npm CLI does not accept those tokens for trust management; use an interactive session or the npm website with 2FA.
- **Keep `repository` in `package.json` accurate.** It must point at `YinXiaoyu-1998/YXY_DSH_PLUGIN` (with the plugin's `directory`) so npm can match the package to this repository and generate provenance.

After the first trusted-publishing release succeeds, the package can optionally be tightened further under npm **Settings → Publishing access** by selecting **Require two-factor authentication and disallow tokens**. Trusted publishers continue to work with that setting; legacy tokens do not.

## Verify a release

1. Open the repository's **Actions → publish** run and confirm both the test and publish steps passed.
2. Confirm the version exists on the official registry:

```sh
npm view dsh-workspace-collapse-all@<version> version --registry=https://registry.npmjs.org
npm view dsh-skill-display-enrichment@<version> version --registry=https://registry.npmjs.org
```

3. Open the package on npm and confirm the provenance attestation is present.
4. Install the published *package name* in a throwaway `probe-...` DSH profile, verify it loads, then delete the probe profile. Never touch the `desktop` profile for this check.

If a publish fails, read the workflow log first. A version mismatch, missing trusted-publisher configuration, expired trust configuration, or a workflow-filename mismatch will all stop the job without marking the release successful.
