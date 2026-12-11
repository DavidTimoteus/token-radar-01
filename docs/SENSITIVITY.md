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
- Bootstrap rank ranges and flip points are computed; see below.
- The watchlist exception to the board filter has not been re-verified
  against a snapshot in this workspace.

Each gap closes only by running the model on the snapshot and publishing
the resulting numbers, including the unflattering ones.

## Bootstrap rank ranges and flip points — computed 2026-12-11

Questions 5 and 6 above now have numbers, produced by
`lib/uncertainty.ts` on every run and published per row in `board.json`
(`uncertainty`, `flip_points`), with the rank interval and the TVL flip
point also shown in the dashboard detail view.

Method, in one paragraph: resample the 93 clean traded comps with
replacement on a seeded generator, refit the board's own Huber size
curve and empirical-Bayes sector table, reprice all 198 rows holding
launch odds, TVL, and 7-day growth fixed, and re-rank. 400 refits, seed
20261211, so two runs write identical bytes. Flip points are closed
form: TVL enters as TVL^slope, growth through the squared clamped
velocity tilt alone, odds linearly with the 0.95 cap. A flip the clamp
or the cap makes unreachable is reported as null, never extrapolated.

What the sealed snapshot actually says, unflattering parts first:

- The slope itself is soft. Published 0.4334; bootstrap median 0.4321,
  but P10–P90 runs 0.3034 to 0.5834. Ninety-three comps do not pin a
  power law down, and every large-TVL valuation inherits that.
- Watchlist rank intervals are wide: median P10–P90 width 16 places,
  widest 60. A single published rank for those rows is an ordering
  convenience, not a finding, and the board now says so per row.
- Neighbours are close. 189 of the 197 rows with a row above them would
  catch it with under 25% more TVL, and the closest pair sits about
  0.002% of implied value apart. Rank differences in the middle of the
  board should be read as ties with a sort order.
- The top is firmer than the middle, not firm. Rank 1 holds a top-10
  place in 93.8% of refits and its exact published rank in 50.2%;
  rank 4 is top-10 in 97.5% of refits but exactly fourth in 14.5%.
  Membership of the top group is a claim the data supports; the order
  inside it mostly is not.
- Verdicts rest on the 5% airdrop-share assumption more than on the
  curve. Each row now carries the share at which its verdict flips
  (`airdrop_share_flip_pct`): the top rows flip between roughly 0.9%
  and 2.0%, so they survive a much stingier airdrop than assumed,
  while hard-gated rows report no share because outflow or a shallow
  pool decided them, not money.

Limits, stated plainly: holding odds and each protocol's own inputs
fixed prices comp-sample risk only, so these intervals are a floor on
uncertainty. Growth flip points ignore the small odds movement a growth
change would also cause, which makes them conservative. Questions 1
(weight flips across shrinkage and smoothing constants) and the
watchlist-filter re-verification remain open.
