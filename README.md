# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/DavidTimoteus/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/DavidTimoteus/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Autonomous Token Launch Radar and Valuation Engine built for [make.fun](https://make.fun/bounty/token-radar-01)'s **token-radar-01** bounty ($1,325 USDC).

It ranks pre-token protocols by expected value if they launch, and separately
judges whether farming each one pays after costs. Those are two different
questions, and the board keeps them separate on purpose: a protocol can rank
near the top on expected value and still be a `SKIP` to farm today.

## Quick start

Requires Node.js 22.18+ (type stripping). No dependencies, no network.

```bash
node --experimental-strip-types main.ts --input input/snapshot.json --output out
```

That writes `out/board.json`, `out/dashboard/` (static, offline),
`out/data.js`, `out/screenshots/`, and `out/dossier.json`.
Open `out/dashboard/index.html` in a browser to read the board.

## How the ranking works

**Implied value = size-curve value × launch odds.** Rank is by implied value,
strictly falling from rank 1.

- **Size curve.** A Huber iteratively-reweighted power law,
  `10^(intercept + slope × log10(TVL) + sector residual)`, fitted on clean
  traded comps only. Sector residuals use empirical-Bayes shrinkage
  (constant 8), so a sector with few comps is pulled toward the curve
  instead of being trusted at face value. A squared 7-day velocity tilt
  adjusts the raw value (age enters through launch odds only; an age tilt
  double-counted it and raised LOOCV fold error). P25–P75 bands come from the leave-one-out
  residual quartiles.
- **Launch odds.** Age-bucket × TVL-tier launched share, smoothed toward the
  global launched share (constant 10), plus a two-parameter logistic
  adjustment for category launch record and winsorized 7-day TVL change
  (clamped to −20%…+50%, so one frenzy cannot zero a row). Fitted by IRLS
  with ridge 1. If the held-out AUC is at most 0.5, the model falls back to
  the flat prior instead of pretending to have signal.
- **Clean comps.** Traded protocols deduped by CoinGecko id, excluding CEX,
  bridges, liquid staking/restaking, restaked BTC, exchange-prefixed names,
  and wrapped/staked names. A protocol counts as pre-token only when its
  CoinGecko id, symbol, and market cap are all absent.

## How the verdict works

The verdict answers a narrower question: does farming this pay, at the
recommended ticket, after 90 days of chain-aware gas and bridge costs?

| Verdict | Gate |
|---|---|
| `FARM` | P25 net EV at least $2 |
| `THIN` | Marginal, or canonical-token overlap to verify first (CDP / Stablecoin Wrapper) |
| `SKIP` | 7-day TVL outflow worse than −10%, TVL under $8M, or P25 net EV under −$2 |

Tickets are TVL-calibrated ($1k / $5k / $20k). Every row carries a farm plan
with per-step cost and time, a minimum deposit, and a break-even FDV.
A high rank with a `SKIP` verdict is not a contradiction: rank measures
expected value if the token launches; the verdict measures whether the farm
itself clears its costs at the P25 estimate. Read both.

## Last verified run

From the v3 board generated against the frozen snapshot (758 protocols):

- 198 board rows, watchlist coverage 40/40
- 83 `FARM` / 25 `THIN` / 90 `SKIP`
- Size-curve LOOCV fold error 3.38x, Spearman ρ 0.340
- Launch-odds held-out AUC 0.7824 (5-fold)

These numbers describe that run. Re-running against a different snapshot
will change them; the generator prints the fresh figures and asserts
watchlist coverage, rank order, positive implied values, launch odds in
(0, 1), and farm-plan length before writing output.

## Known limitations

Stated plainly, because a radar that hides its error bars is decoration:

- The LOOCV fold error (3.38x) is wide. Treat implied values as an ordering
  with bands (P25–P75), not as price targets.
- Launch odds are a fitted proxy from one snapshot, not a calibrated
  probability of a launch date. The engine now reports a held-out Brier
  score, a label-shuffle placebo AUC, and a walk-forward size-curve fold
  error (oldest 70% of comps fitted, newest 30% tested) on every run, in
  `model_stats` and on the dashboard.
- Every row also carries a bootstrap rank interval (400 seeded refits of
  the 93 clean comps) and closed-form flip points: the TVL, 7-day growth,
  or launch odds that would tie the neighbour above or below, and the
  airdrop share at which the farm verdict changes. On the sealed snapshot
  the median watchlist interval is 16 places wide and 189 rows sit within
  25% of TVL of the row above them, so mid-board rank gaps are ties with a
  sort order. Intervals price comp-sample risk only — a floor on
  uncertainty, detailed in `docs/SENSITIVITY.md`.
- Gas and bridge costs are chain-profile estimates, not live quotes.
- Farm plans assume a 5% airdrop share of implied value at the recommended
  ticket. That assumption is printed on every row so it can be challenged.

## Architecture

| Path | Role |
|---|---|
| `main.ts` | Entrypoint: reads the snapshot, asserts the payload, writes board, dashboard, screenshots, dossier |
| `dashboard/model.js` | Shared valuation engine (Node module and browser global `RadarModel`) |
| `dashboard/index.html`, `app.js`, `app.css` | Static offline dashboard: KPI cards, filters, sortable board, per-protocol detail |
| `lib/uncertainty.ts` | Seeded bootstrap rank intervals and flip points, refitting the board's own estimator |
| `tests/uncertainty.check.ts` | Framework-free self-check for the intervals, flips, and determinism |
| `vendor/makefun-board.ts` | Dossier builder |
| `screenshots/` | Board, detail, and filtered views |
| `docs/SENSITIVITY.md` | Criteria, hard constraints, and sensitivity plan |

The dashboard makes no network requests; `main.ts` fails the build if any
dashboard file references a URL.
