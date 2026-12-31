---
name: update-scoring-rules
description: Use when changing PokeCatch Scorer scoring formulas, normalization, opponent pools, battle simulation, or investigating score differences from the reference site.
---

# Update Scoring Rules

Scoring is computed offline from the current client and exported as `docs/scores.js`. Read `docs/scoring.md` in both languages, then the affected `lib/` modules, before changing behavior.

## Pipeline map

`scripts/fetch-game.cjs` downloads the public client and language packs into gitignored `dev/local/`.

`lib/client-ast.cjs` reads declarative literals, then:

- `lib/extract-pokemon.cjs` and `lib/extract-world.cjs` produce raw game data;
- `lib/game-data.cjs` assembles `GameData` and `lib/validate.cjs` rejects malformed or drifting values;
- `lib/rules.cjs` resolves shared battle rules and constants;
- The modules in `lib/graduation/` compute matchup results and choose tastes. The original single-match scorers and `lib/teams.cjs` provide estimates for teammate sampling and diagnostics;
- `lib/normalize.cjs` normalizes raw values to the 0–200 scale;
- `scripts/score.cjs` builds all modes, `scripts/export.cjs` writes `docs/scores.js`, and `scripts/validate.cjs` validates the exported payload.

The site in `docs/` only displays the precomputed scores. Never rescore in `docs/app.js`.

## Non-negotiable invariants

- Use `200 * x^k / (x^k + median^k)` with `k = log2(3)`. Compute the median for each matchup over the full, unfiltered candidate roster.
- Filters only select rows or modes. They must never change, renormalize, or recalculate a grade.
- Normalize each matchup first, then aggregate mode scores. Missing or unselected modes are not zero; Overall requires at least one selected mode.
- Use level 100, rank 5, a full regional Shiny Dex for eligible candidates, and neutral weather. Simulated opponents use non-Shiny stats and the relevant mode's multipliers. Keep old single-match diagnostic formulas separate from graduation grades.
- Arceus occupies one ranking and normalization slot. Keep all eligible plates available for battle simulation and form previews. Compare the 20 taste pairs to the neutral control on the same samples. The general taste uses Bosses, Underground, and Tower. Verify changes against the last published pair using the documented two-batch threshold.
- Opponent and roster exclusions are deliberate: no damaging move (Ditto), event-only `unique` entries, runtime Unown letter forms `20101–20127` while base Unown `201` remains, and Porygon `137` excluded from Tower/Underground via the raw evolution graph. Change any of these only when the user explicitly asks, and update tests and both language sections of `docs/scoring.md`.
- Use current-client constants, not legacy curves or a snapshot from the reference site. The reference site is inspiration for features and scoring conventions only; do not copy its source or generated data.

## Workflow

1. State the exact rule or pool being changed and add a focused regression test first in the relevant `tests/` file.
2. Implement the change in the narrowest layer: extraction, `GameData`, shared `rules`, normalization, or the affected scorer. Keep raw values and normalized grades separate.
3. If extracted data or scoring output changed, regenerate `docs/scores.js`:

   ```sh
   npm run update -- --fetch
   ```

   Use `npm run update` only when the cached `dev/local/` inputs are known to match the client under test.
4. Update formula explanations or labels in `docs/app.js`, `docs/i18n.js`, and both Chinese and English sections of `docs/scoring.md` when display behavior changed.
5. Verify the full suite and generated data:

   ```sh
   TZ=Asia/Shanghai npm test
   node --expose-internals scripts/check.cjs
   ```

6. Inspect the diff and sample output. Report which modes or opponent pools changed, dataset counts, build metadata, and both verification results.

## Guardrails

- Never hand-edit `docs/scores.js`.
- Never commit `dev/local/`.
- Do not add a timed workflow or silently change a previously recorded scoring ruling.
- If an extractor, validator, or scorer fails, fix the cause and regenerate; do not patch around it in the UI or tests.
