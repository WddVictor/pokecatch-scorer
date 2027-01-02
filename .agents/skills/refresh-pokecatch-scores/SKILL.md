---
name: refresh-pokecatch-scores
description: Use when checking whether the live PokeCatch client changed, refreshing docs/scores.js, verifying generated-score freshness, or running the manual scoring data update.
---

# Refresh PokeCatch Scores

`docs/scores.js`, `docs/scores/`, `docs/matchups/`, and `docs/locales/*.names.js` are generated from the current public PokeCatch client and language packs. Keep raw inputs in the gitignored `dev/local/` directory and commit the derived data together.

## Quick start

Run from the repository root:

```sh
node .agents/skills/refresh-pokecatch-scores/scripts/check-live.mjs --json
```

The read-only check compares the live client bundle and the Simplified Chinese, Traditional Chinese, and English client language packs with `window.SCORES.meta` in `docs/scores.js`. Read `status`:

- `up-to-date`: local generated data matches the live inputs. Run `node --expose-internals scripts/check.cjs` to verify the cached inputs still reproduce `docs/scores.js`, then stop unless the user asked for a rebuild.
- `update-available`: the live client or a language pack changed. Run the update workflow below.
- `missing-output` or `unreadable-output`: `docs/scores.js` is absent or has no readable metadata. Run the update workflow below.

The helper downloads public inputs only and never writes `dev/local/` or `docs/scores.js`.

## Update workflow

1. Fetch the current public client and language packs, recompute every mode, validate the payload, and publish `docs/scores.js` after its score, matchup, and locale name assets:

   ```sh
   npm run update -- --fetch
   ```

   This is equivalent to `node --expose-internals scripts/update.cjs --fetch`. It downloads `bundle-app.js`, the three supported `lang-*.js` client packs, and `inputs.json` into `dev/local/`.

2. If you only need to rebuild from already-cached inputs, omit the network fetch:

   ```sh
   npm run update
   ```

3. Run the full suite and the freshness/static-file checker:

   ```sh
   TZ=Asia/Shanghai npm test
   node --expose-internals scripts/check.cjs
   ```

4. Inspect the generated change and metadata:

   ```sh
   git diff --stat -- docs/scores.js docs/scores docs/matchups docs/locales
   git status --short
   ```

   Read `window.SCORES.meta` in `docs/scores.js` for `built`, `version`, `clientVersion`, `clientSha`, and `packs` (the language-pack SHA-256 map). Use the update command's counts output rather than copying stale counts from docs.

### Client predictions

The ranking extractors read literals. Team forecasts additionally execute reviewed prediction modules at build time. A new bundle digest stops generation before that step. Review the selected statement ranges, closure exports, team rules and prediction contracts in `scripts/client-forecast.cjs` before approving a new digest. Compare `npm run --silent forecast -- examples/scenarios.json` against an offline client run and verify the corresponding regression tests. Keep the client, login and storage code out of the published assets.

## Manual GitHub update

`.github/workflows/update-data.yml` runs on manual dispatch. When the client or any language pack changes, it bumps the patch version, runs the update and checks, then commits the version and generated data and publishes that commit.

## Guardrails

- `dev/local/` contains raw client bundles and language packs. It is gitignored and must never be committed.
- Never copy client files from `~/Downloads` or reuse data from the reference site. The public `boot.js` entry point and current client are the source of truth.
- If fetch, extraction, validation, or scoring fails, fix the failing stage. Do not hand-edit `docs/scores.js` or commit a partial output.
- A client update can change types, moves, opponent pools, and every ranking. Report the client version, build metadata, dataset counts, and test/check results so builds can be compared.
- Only commit or push when the user asks; keep `dev/local/` out of every commit.
