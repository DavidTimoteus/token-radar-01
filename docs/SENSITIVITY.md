# Sensitivity and constraint analysis — plan and current gaps

Written following a trade-study discipline: criteria and weights first,
hard constraints disqualify instead of merely scoring low, sensitivity
analysis always, and gaps reported rather than filled with guessed numbers.

## What decides a row

Two separate decisions, never merged into one score:

1. **Rank** — implied value = size-curve value × launch odds.
2. **Verdict** — whether farming pays after 90-day costs at the P25 estimate.

## Criteria behind the rank

| Criterion | Direction | Where it enters |
|---|---|---|
| TVL (log10) | Higher TVL, higher size-curve value | Power-law size curve |
| Sector residual | Higher residual, higher value | Empirical-Bayes shrunk (k=8) category lift |
| 7-day TVL change | Higher change, higher velocity tilt and odds | Velocity multiplier; winsorized −20%…+50% in odds |
| Age | Older, slightly higher tilt and odds cell | Age multiplier; age-bucket × TVL-tier odds |
| Category launch record | Higher launched share, higher odds | Logistic adjustment, smoothed toward prior (k=10) |

## Hard constraints (disqualify, do not score low)

- Traded comps: CEX, bridges, liquid staking/restaking, restaked BTC,
  exchange-prefixed names, and wrapped/staked names are excluded from the
  fit, not down-weighted.
- Board rows: the same exclusions apply, plus version-tail names — with one
  deliberate exception: watchlist slugs are always kept, because watchlist
  coverage is a deliverable requirement. That exception is a known
  integrity risk to re-verify against each snapshot: a watchlist row that
  would fail the board filter must be visible as such, not silently normal.
- Verdict gates: 7-day outflow worse than −10%, TVL under $8M, or P25 net
  EV under −$2 forces `SKIP` regardless of rank.

## Sensitivity questions to answer with the snapshot in hand

These need the frozen snapshot to compute. Until then they are open
questions, not results — no number below is imputed.

1. **Weight flips.** Vary the sector shrinkage (k=8), odds smoothing (k=10),
   velocity tilt strength, and age tilt across plausible ranges. Report
   where the top 10 changes membership, and which single parameter the
   ranking actually rests on.
2. **Calibration.** Report a Brier score for launch odds alongside AUC
   (last verified AUC 0.7824), so "odds" can be read as a probability or
   explicitly not.
3. **Walk-forward.** Split comps by listing date instead of random folds;
   report fold error against the LOOCV figure (last verified 3.52x).
4. **Placebo.** Shuffle launch labels and confirm AUC collapses to ~0.5;
   shuffle sector labels and confirm the sector lift stops helping.
5. **Bootstrap rank ranges.** Resample comps, refit, and report a rank
   interval per top-25 row instead of a single brittle rank.
6. **Verdict stability.** For each `FARM` row, report how far P25 net EV can
   fall before it flips to `THIN`/`SKIP`, and which cost assumption
   (gas profile, 5% airdrop share, ticket size) flips it first.

## Current gaps

- Brier, placebo AUC, and walk-forward fold error are now computed by
  `dashboard/model.js` on every run and shown on the dashboard. Their
  values on the real snapshot are still unknown until the kit snapshot is
  available; they were verified end-to-end on a synthetic fixture only.
- No bootstrap rank ranges yet.
- Sensitivity flip points have not been computed.
- The watchlist exception to the board filter has not been re-verified
  against a snapshot in this workspace.

Each gap closes only by running the model on the snapshot and publishing
the resulting numbers, including the unflattering ones.
