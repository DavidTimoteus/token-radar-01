// Self-check for lib/uncertainty.ts. No framework, no fixture files:
// node --experimental-strip-types tests/uncertainty.check.ts
// Exits non-zero on the first broken promise, prints one line when the
// module still does what its header says.

import {
  seededRandom,
  quantile,
  growthForValueRatio,
  flipAgainst,
  verdictCushion,
  bootstrapRanks,
} from '../lib/uncertainty.ts';
import '../dashboard/model.js';

const MODEL = (globalThis as any).RadarModel;
let checks = 0;

function expect(name: string, condition: boolean): void {
  checks++;
  if (!condition) throw new Error('uncertainty check failed: ' + name);
}

function near(a: number, b: number, tolerance: number): boolean {
  return Math.abs(a - b) <= tolerance;
}

// The generator is the determinism contract, so pin its behaviour:
// same seed, same stream; different seed, different stream; and every
// draw inside [0, 1) so a comp index can never run off the end.
const first = seededRandom(42);
const second = seededRandom(42);
const other = seededRandom(43);
const streamA = [first(), first(), first(), first(), first()];
const streamB = [second(), second(), second(), second(), second()];
expect('same seed repeats', JSON.stringify(streamA) === JSON.stringify(streamB));
expect('other seed differs', other() !== streamA[0]);
const many = seededRandom(7);
let low = 1;
let high = 0;
for (let i = 0; i < 10000; i++) {
  const v = many();
  if (v < low) low = v;
  if (v > high) high = v;
}
expect('draws stay in range', low >= 0 && high < 1);
expect('draws actually spread', low < 0.01 && high > 0.99);

// Nearest-rank quantiles: observed values only, edges included.
const ten = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
expect('p10 of ten', quantile(ten, 0.1) === 1);
expect('median of ten', quantile(ten, 0.5) === 5);
expect('p90 of ten', quantile(ten, 0.9) === 9);
expect('single value', quantile([8], 0.9) === 8);

// The velocity tilt, round-tripped through the board's own function:
// ask for the growth that lifts value 20%, then check the tilt agrees.
const start = { change_7d: 4 };
const needed = growthForValueRatio(4, 1.2);
expect('reachable growth exists', needed !== null);
const lifted = MODEL.velocityMult({ change_7d: needed }) / MODEL.velocityMult(start);
expect('growth flip round-trips', near(lifted, 1.2, 0.01));
expect('past the clamp is null, not fiction', growthForValueRatio(0, 4) === null);
expect('below the clamp is null too', growthForValueRatio(0, 0.2) === null);

// TVL flips follow the power law, not intuition: at slope 0.5, four
// times the TVL buys twice the value, so catching a neighbour worth
// double takes +300% TVL, and odds that would pass the 0.95 cap are null.
const row = {
  slug: 'a', rank: 5, tvl_usd: 100000000, implied_value_usd: 1000000,
  launch_odds: 0.6, change_7d: 0,
};
const above = { slug: 'b', rank: 4, implied_value_usd: 2000000 };
const flip = flipAgainst(row, above, 0.5);
expect('power-law TVL flip', near(flip.tvl_change_pct, 300, 0.1));
expect('TVL needed in dollars', flip.tvl_needed_usd === 400000000);
expect('impossible odds are null', flip.odds_needed === null);
const close = flipAgainst(row, { slug: 'c', rank: 4, implied_value_usd: 1000200 }, 0.4334);
expect('tiny gaps do not round to a tie', close.tvl_change_pct > 0);

// Verdict cushions: a FARM row $7 over water on a $10 P25 share and $1
// of costs keeps farming until the airdrop share falls to 1.5%, while a
// hard-gated row reports no share at all because money did not decide it.
const farm = verdictCushion({
  verdict: 'FARM', change_7d: 3, tvl_usd: 50000000, net_ev_p25_usd: 9,
  p25_airdrop_rec_usd: 10, est_cost_90d_usd: 1,
});
expect('farm cushion', farm.net_ev_cushion_usd === 7);
expect('farm share flip', farm.airdrop_share_flip_pct === 1.5);
const gated = verdictCushion({
  verdict: 'SKIP', change_7d: -30, tvl_usd: 50000000, net_ev_p25_usd: 9,
  p25_airdrop_rec_usd: 10, est_cost_90d_usd: 1,
});
expect('hard gate named', gated.hard_gate === true);
expect('hard gate has no share flip', gated.airdrop_share_flip_pct === null);

// The bootstrap end to end on a synthetic snapshot built here: traded
// comps on a known curve with scatter, plus pre-token rows far enough
// apart that the order should mostly survive resampling. Two calls with
// the same seed must agree byte for byte, which is the whole point.
function syntheticSnapshot(): any {
  const draw = seededRandom(99);
  const protocols: any[] = [];
  for (let i = 0; i < 60; i++) {
    const tvl = Math.pow(10, 7 + draw() * 2.5);
    const scatter = (draw() - 0.5) * 0.8;
    protocols.push({
      slug: 'comp-' + i, name: 'Comp ' + i, category: i % 3 ? 'Dexs' : 'Lending',
      chains: ['Ethereum'], tvl_usd: Math.round(tvl),
      mcap_usd: Math.round(Math.pow(10, 3.5 + 0.45 * Math.log10(tvl) + scatter)),
      gecko_id: 'comp-' + i, symbol: 'C' + i, change_7d: 1, listed_at: '2024-01-01',
    });
  }
  for (let i = 0; i < 12; i++) {
    protocols.push({
      slug: 'pre-' + i, name: 'Pre ' + i, category: 'Dexs', chains: ['Base'],
      tvl_usd: Math.round(Math.pow(10, 7.2 + i * 0.18)), mcap_usd: null,
      gecko_id: null, symbol: null, change_7d: 2, listed_at: '2024-06-01',
    });
  }
  return {
    as_of: '2026-12-01', source: 'synthetic check', floor_usd: 50000000,
    watchlist: ['pre-11', 'pre-5'], protocols,
  };
}

const snapshot = syntheticSnapshot();
const payload = MODEL.buildPayload(snapshot);
const runA = bootstrapRanks(MODEL, snapshot, payload.rows, 120, 1234);
const runB = bootstrapRanks(MODEL, snapshot, payload.rows, 120, 1234);
expect('bootstrap is deterministic', JSON.stringify(runA) === JSON.stringify(runB));
expect('all comps resampled', runA.comps_resampled === 60);
expect('slope interval rises', runA.slope_p10 < runA.slope_median && runA.slope_median < runA.slope_p90);
expect('slope near the planted 0.45', near(runA.slope_median, 0.45, 0.12));
for (const r of payload.rows) {
  const u = runA.by_slug[r.slug];
  expect('interval ordered for ' + r.slug, u.rank_p10 <= u.rank_median && u.rank_median <= u.rank_p90);
  expect('value interval ordered for ' + r.slug, u.implied_p10_usd <= u.implied_p90_usd);
}
const biggest = runA.by_slug['pre-11'];
expect('the giant usually leads', biggest.rank_median <= 2);
expect('the giant is safe in the top ten', biggest.prob_top10 > 0.9);

console.log('uncertainty check: ' + checks + ' promises held');
