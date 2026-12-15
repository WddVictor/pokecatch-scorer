---
name: maintain-scorer-site
description: Use when editing the PokeCatch Scorer static site, multilingual copy, shareable hash filters, themes, ranking details, or GitHub Pages deployment.
---

# Maintain PokeCatch Scorer Site

The public site is the dependency-free static directory `docs/`. It loads local application files, works from GitHub Pages at `/pokecatch-scorer/` and directly over `file://`, and reads rankings exclusively from `window.SCORES` in `docs/scores.js`. Locale UI and localized game names are same-origin relative scripts loaded on demand. When `docs/index.html` sets a valid `goatcounter-site` meta value, `docs/analytics.js` loads the external GoatCounter page-view script; this is the only permitted external runtime request and must never be required for rendering or scoring.

## File map

- `docs/index.html`: page shell, accessibility landmarks, script order.
- `docs/state.js`: pure hash, filter, and display-score helpers exported as `PokeCatchScorerState`.
- `docs/app.js`: rendering, dialogs, theme/i18n wiring, hash updates, and event handling.
- `docs/i18n.js`: the three supported locale codes, native labels, language detection, and legacy preference normalization.
- `docs/locales/<code>.ui.js`: hand-authored UI dictionaries for Simplified Chinese, Traditional Chinese, and English.
- `docs/locales/<code>.names.js`: generated localized Pokémon, move, biome, trainer, and region names loaded on demand.
- `docs/styles.css`: themes, responsive layout, focus states, and sprite fallback.
- `docs/analytics.js`: optional GoatCounter page-view loader; disabled unless configured on a public origin.
- `docs/scoring.md`: Chinese/English scoring guide.
- `docs/scores.js` and `docs/matchups/`: generated rankings and on-demand matchup details. Regenerate both through the update script.

## Site invariants

- Keep the site pure static: no build step, backend, save access, account integration, or runtime dependency. The only permitted external runtime request is the optional GoatCounter page-view script via `docs/analytics.js`; keep it disabled for an empty `goatcounter-site` meta value, `file://`, and local hosts, and never let analytics failures affect rendering or scoring.
- Keep locale assets lazy-loaded by current language. Do not embed all client languages' names into `docs/scores.js` or ship every language eagerly.
- Keep the three `docs/locales/<code>.ui.js` dictionaries at identical key sets and placeholder parity.
- Use relative asset paths so GitHub Pages project URLs and `file://` both work.
- Preserve the reference-compatible hash keys: `tab`, `region`, `rarity`, `types`, `q`, and `fields`. Mega defaults to on and is serialized as `mega=0` only when off. Type values are lowercase, `fields` uses canonical mode order, `region` applies only to Bosses/League, and commas remain unescaped in the URL.
- Internal hash updates use `history.replaceState` with a `location.hash` fallback; external `hashchange` events re-render. The `#main` fragment is reserved for the skip link and must not reset view state.
- Every literal `t("key")` must exist in all three UI dictionaries. Keep scoring language, labels, and formula explanations in parity across all three languages.
- Escape rendered HTML. Sprite URLs use the form ID (`pokemon.id`), while the missing-sprite fallback label uses the Pokédex number (`pokemon.dex`).
- Offensive type charts show one attacking type at a time. Never multiply both attacker types together.
- Filters only narrow visible rows or Overall mode selection; never recompute grades in the browser. The Mega toggle is display-only and must never trigger score or roster recomputation.

## Workflow

1. Make the smallest change in the relevant `docs/` file. If scoring data or rules are affected, use the `update-scoring-rules` or `refresh-pokecatch-scores` skill instead of editing generated data.
2. Keep all three locale dictionaries aligned when adding or changing UI keys; update the Chinese/English documentation when behavior changes.
3. Run the full tests and static/data checks:

   ```sh
   TZ=Asia/Shanghai npm test
   node --expose-internals scripts/check.cjs
   ```

4. Preview locally:

   ```sh
   node scripts/serve.cjs
   ```

   Open `http://127.0.0.1:4173` and verify the changed interaction, the reference share-link hash, all three language choices (with only the active locale scripts requested), theme toggle, the detail dialog, and mobile width. Also check `docs/index.html` over `file://`, form sprites, missing-sprite fallback, and zero console errors. Confirm no GoatCounter request is made while `goatcounter-site` is empty or the page is opened over `file://` or localhost.

5. GitHub Actions publishes `docs/` from `main` using `.github/workflows/deploy-pages.yml`. Follow the version rules in `AGENTS.md`. Only push or change deployment settings when the user asks.

## Guardrails

- Do not add a build step or third-party runtime library beyond the optional GoatCounter page-view script.
- Do not commit `dev/local/` or generated raw client files.
- Do not hard-code build dates, client hashes, or dataset snapshot counts in documentation; point readers to `window.SCORES.meta` and the page header.
- Do not change the public URL hash format or remove the no-save/no-backend boundary without explicit approval.
