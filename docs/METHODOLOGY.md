# Methodology

This document explains how the Token Launch Radar turns a frozen
snapshot of protocols into a ranked board, how the farm verdict is
decided, which checks were run against the real snapshot, and where
the model is known to be weak.

It is written so a reader can challenge every step.
Nothing here is a price target.
Nothing here is financial advice.
The board is an ordering with error bands, produced by a small,
inspectable model that runs offline with no dependencies.

## The two questions the board answers

The board deliberately separates two questions that are often blurred.

The first question is about value:

> If this protocol launches a token, what might that token be worth,
> weighted by how likely a launch looks from the snapshot?

The answer is the implied value, and rows are ranked by it.

The second question is about action:

> At a sensible ticket size, does farming this protocol today clear
> its own costs under a pessimistic estimate?

The answer is the verdict: `FARM`, `THIN`, or `SKIP`.

Keeping the two apart matters.
A protocol can rank near the top on expected value and still be a
`SKIP` to farm today, because the farm itself may not pay after gas,
bridge costs, and a conservative value estimate.
That is not a contradiction in the board.
It is the board refusing to let a large hypothetical number hide a
negative expected return on the actual activity.

## Inputs

The engine reads one frozen snapshot file.
The snapshot contains protocol records with, among other fields,
total value locked (TVL), category, chain presence, age signals,
recent TVL change, and whatever token identifiers are known.
It also contains a watchlist of protocols that must appear on the
board.

The run is offline.
The generator makes no network requests.
The dashboard makes no network requests either, and the build fails
if any dashboard file references a URL.
That constraint is intentional: the same snapshot must always produce
the same board, and a reader must be able to reproduce the run
without trusting a live data source that may have moved.

## Who counts as pre-token

A protocol counts as pre-token only when all three token signals are
absent:

- no CoinGecko identifier,
- no token symbol,
- no market capitalisation.

Requiring all three avoids classifying a protocol as pre-token just
because one field happens to be missing in the snapshot.
The cost of that strictness is that some genuinely pre-token
protocols with partial metadata are excluded.
That trade is accepted: a radar that quietly includes already-traded
protocols would corrupt both the ranking and the comparison set.

## Clean comparison protocols

The size curve is fitted on clean traded comparisons, called comps.
A comp is a traded protocol that survives a set of exclusions:

- duplicates by CoinGecko identifier are removed,
- centralised exchanges are excluded,
- bridges are excluded,
- liquid staking and restaking protocols are excluded,
- restaked BTC wrappers are excluded,
- exchange-prefixed names are excluded,
- wrapped and staked token names are excluded.

These exclusions exist because those categories price differently
from ordinary protocols.
A bridge or a staking wrapper can carry enormous TVL that says
little about what a governance or utility token would be worth.
Leaving them in would bend the curve toward business models the
board is not trying to value.

## The size curve

The core valuation is a power law in TVL:

```text
size-curve value = 10^(intercept + slope × log10(TVL) + sector residual)
```

The curve is fitted with Huber iteratively reweighted least squares.
Huber weighting limits the influence of extreme outliers, so one
protocol trading far above or below the curve does not drag the
whole fit toward itself.
A plain least-squares fit on log values would be simpler, but the
comp set contains exactly the kind of heavy-tailed observations
that make plain least squares fragile.

Sector residuals adjust the curve per category.
They use empirical-Bayes shrinkage with a constant of 8.
In practice that means a sector with many comps earns its own
adjustment, while a sector with only a few comps is pulled back
toward the global curve instead of being trusted at face value.
Shrinkage is the honest middle ground between ignoring sector
effects entirely and overfitting to a handful of observations.

A squared 7-day velocity tilt adjusts the raw value.
Recent TVL momentum therefore matters, but quadratically, so a
small drift barely moves the estimate while a strong move does.
Age is deliberately not tilted into the raw value.
Age already enters through launch odds, and tilting it into both
places double-counted it and raised the leave-one-out fold error.
Removing that double count is one of the verified improvements in
the current model.

Uncertainty bands come from the leave-one-out residual quartiles.
Each row carries a P25–P75 range around its estimate.
The band is not decoration: the verdict gate below is evaluated at
the P25 end, so the decision to farm must survive the pessimistic
quarter of the model's own error distribution.

## Launch odds

Implied value is not the size-curve value alone.
It is discounted by the estimated probability that a launch happens
at all:

```text
implied value = size-curve value × launch odds
```

Launch odds start from an age-bucket by TVL-tier launched share:
among comparable protocols, what fraction has already launched?
That share is smoothed toward the global launched share with a
constant of 10, so a thin bucket does not produce a wild estimate.

A two-parameter logistic adjustment then accounts for:

- the category's launch record, and
- the winsorized 7-day TVL change.

Winsorizing clamps the TVL change to the range −20% to +50%.
The clamp exists so that one week of frenzy, or one week of panic,
cannot zero out or explode a row's odds.
The logistic model is fitted by iteratively reweighted least squares
with a ridge penalty of 1, which keeps the two coefficients from
chasing noise in a modest sample.

There is also a guard rail.
If the held-out AUC of the launch-odds model is at most 0.5, the
model falls back to the flat prior.
An AUC at or below chance means the adjustment has no demonstrated
signal, and pretending otherwise would be worse than admitting the
prior is all we have.

## Ranking

Rows are ranked by implied value, strictly falling from rank 1.
The generator asserts that ordering before writing any output.
It also asserts that every watchlist protocol is present, that
implied values are positive whole numbers, that launch odds lie
strictly between 0 and 1, and that every farm plan has a sane
number of steps.
If an assertion fails, the run fails loudly instead of shipping a
quietly broken board.

## The verdict gate

The verdict answers the farming question at a recommended ticket.
Tickets are calibrated to protocol size at $1k, $5k, and $20k.
Costs are chain-aware estimates of gas and bridge fees over 90 days.
The farm plan assumes a 5% airdrop share of implied value at the
recommended ticket.
That assumption is printed on every row so it can be challenged
rather than buried in code.

The gates are:

| Verdict | Gate |
|---|---|
| `FARM` | P25 net expected value of at least $2 |
| `THIN` | Marginal, or canonical-token overlap to verify first |
| `SKIP` | 7-day TVL outflow worse than −10%, TVL under $8M, or P25 net EV under −$2 |

Three design choices in that table deserve emphasis.

First, the gate uses P25 net expected value, not the headline
estimate.
A farm that only pays under the median estimate is a coin flip
dressed as a recommendation.
Requiring the pessimistic quartile to clear $2 keeps the `FARM`
label meaningful.

Second, a sharp TVL outflow forces `SKIP` regardless of value.
Capital leaving a protocol faster than 10% in a week is a warning
sign that a static valuation snapshot cannot price.
The gate treats it as a veto, not as one more input to average away.

Third, very small protocols are `SKIP` by size alone.
Below $8M of TVL, fixed costs and illiquidity dominate any
plausible airdrop, and the size curve itself is extrapolating.
The board would rather say so plainly than rank noise.

`THIN` is the honest middle.
It marks rows that are marginal under the gate, or where a
canonical-token overlap needs verifying before any capital moves.
A `THIN` row is an invitation to check, not a recommendation.

Every row also carries a farm plan with per-step cost and time, a
minimum deposit, and a break-even fully diluted valuation.
The break-even figure lets a reader invert the model: instead of
trusting the implied value, they can ask how large the launch would
have to be for the farm to pay, and judge that number themselves.

## Verified results on the real snapshot

The figures below come from running the current model against the
real frozen snapshot, not from a synthetic fixture.
They describe that run; a different snapshot will change them.

- Board rows: 198
- Watchlist coverage: 40/40
- Verdict mix: 83 `FARM`, 25 `THIN`, 90 `SKIP`
- Size-curve leave-one-out fold error: 3.38x
- Spearman rank correlation: 0.340
- Launch-odds held-out AUC: 0.7824
- Held-out Brier score: 0.1843
- Label-shuffle placebo AUC: 0.5019
- Walk-forward size-curve fold error: 4.33x

Each metric checks a different failure mode.

The leave-one-out fold error asks how far the size curve typically
misses when each comp is predicted by a model that never saw it.
A fold error of 3.38x means the typical miss is large in absolute
terms, which is exactly why rows carry P25–P75 bands and why the
verdict gate is evaluated at P25.
Anyone reading implied values as price targets has not understood
this number.

Spearman ρ of 0.340 measures whether the curve at least orders
protocols sensibly, even where its levels are off.
For a radar, ordering is the primary product; the level is
secondary and heavily banded.

The launch-odds AUC of 0.7824 is measured held out, so it reflects
discrimination on protocols the fit did not train on.
It is comfortably above the 0.5 fallback threshold, so the logistic
adjustment is earning its place rather than decorating the prior.

The Brier score of 0.1843 checks calibration, not just ranking.
A model can rank launches well while stating probabilities that are
systematically too confident.
Brier penalises that, so reporting it next to AUC keeps the odds
honest as probabilities and not merely as scores.

The placebo test shuffles the launch labels and refits.
Its AUC of 0.5019 is essentially chance, which is what a healthy
pipeline should produce when the signal is destroyed.
A placebo AUC far from 0.5 would mean leakage somewhere in the
evaluation, and every other metric would be suspect.

The walk-forward check fits the size curve on the oldest 70% of
comps and tests on the newest 30%.
Its fold error of 4.33x is worse than the leave-one-out figure,
which is expected: predicting newer protocols from older ones is
harder than interpolating within the same era.
Reporting both numbers prevents the friendlier one from standing
alone.

## What was tried and rejected

Additional launch-odds features were evaluated against the real
snapshot, including chain count and log transforms of TVL and age.
Each variant lowered held-out AUC, so none of them shipped.
A feature that cannot improve held-out discrimination is not
insight; it is variance with a story attached.

The age tilt in raw value was removed for the same reason.
It double-counted a signal already present in launch odds and
raised leave-one-out fold error.
The squared velocity tilt and the removal of the age tilt together
moved leave-one-out fold error from 3.52x to 3.38x and walk-forward
fold error from 4.35x to 4.33x, with launch-odds AUC unchanged at
0.7824.
Those are modest gains, reported at their actual size.

## Known limitations

The fold errors are wide.
Implied values are an ordering with bands, not valuations a
treasury could book.
Any use of this board that ignores the P25–P75 range is a misuse.

Launch odds are a fitted proxy from one snapshot.
They are not a calibrated probability of a launch by any particular
date, and the model has no information about team intent, legal
constraints, or off-chain fundraising.
Protocols that will never launch for reasons invisible in TVL data
will still receive non-trivial odds.

Gas and bridge costs are chain-profile estimates, not live quotes.
On a congested day, real costs can exceed the estimate and flip a
marginal `FARM` to a loss.
The $2 P25 margin is a buffer, not a guarantee.

The 5% airdrop-share assumption is a convention, printed on every
row.
Actual allocations vary enormously by protocol, snapshot criteria,
and Sybil filtering.
A farm that clears the gate under 5% may not clear it under the
allocation that eventually happens.

Bootstrap rank ranges are not reported yet.
A row's rank is a point estimate from one fit; neighbouring rows
with overlapping bands should be read as effectively tied.
`docs/SENSITIVITY.md` records the criteria and the sensitivity plan
for that gap.

Finally, the snapshot is frozen.
TVL, categories, and token status all move.
The board describes the snapshot it was generated from, and
re-running against a newer snapshot is the only honest update path.

## Reproducing the run

Requirements: Node.js 22.18 or newer, for type stripping.
There are no dependencies to install and no network access is used.

```bash
node --experimental-strip-types main.ts --input input/snapshot.json --output out
```

That writes:

- `out/board.json` — the ranked board with implied values and plans,
- `out/dashboard/` — the static offline dashboard,
- `out/data.js` — the board data the dashboard reads,
- `out/screenshots/` — board, detail, and filtered views,
- `out/dossier.json` — the summary document for reviewers.

Open `out/dashboard/index.html` in a browser to read the board.
The generator prints the fresh model figures on every run and
asserts watchlist coverage, rank order, positive implied values,
launch odds inside (0, 1), and farm-plan length before writing
output, so a successful run is itself a partial verification.

To check the numbers in this document, re-run against the same
frozen snapshot and compare the printed figures with the verified
results section above.
If they differ, the snapshot or the model changed, and this
document should be updated in the same commit as the change.
Documentation that drifts from the model is worse than no
documentation, because it lends false confidence.

## Design stance

The model is intentionally small.
Every component — power-law curve, shrinkage, velocity tilt,
smoothed launch share, two-parameter logistic adjustment, P25 gate —
can be explained in a paragraph and challenged on its merits.
A larger model might fit the snapshot better and generalise worse,
and nobody could audit why a given row ranked where it did.

Where the model is weak, the board says so on its face: bands on
every value, a placebo test next to the AUC, a walk-forward error
next to the leave-one-out error, and a `SKIP` veto that a high rank
cannot override.
A radar that hides its error bars is decoration.
This one tries to be an instrument instead.
