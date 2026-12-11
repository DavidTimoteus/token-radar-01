// How much of a rank is real, and what would have to move to change it.
//
// The board prints one rank per protocol, but that rank rests on 93 clean
// traded comps and a two-parameter curve. A different draw of comps gives a
// different curve, different sector lifts, and sometimes a different order.
// This module measures that spread instead of hiding it, in two ways:
//
//   1. Bootstrap. Resample the clean comps with replacement, refit the
//      exact same Huber size curve and empirical-Bayes sector table the
//      board uses, reprice every board row, and re-rank. Repeat a few
//      hundred times and report where each protocol actually lands:
//      a rank interval, an implied-value interval, and how often it
//      holds a top-10 or top-25 place.
//
//   2. Flip points. For the neighbour directly above and below each row,
//      solve in closed form for the single-input change that would tie
//      them: how far TVL would have to move, what 7-day growth would be
//      needed through the velocity tilt alone, and what launch odds
//      would be needed. A rank separated from its neighbour by 3% of
//      TVL is a coin toss; one separated by 400% is a fact.
//
// What this deliberately does not claim: the bootstrap holds launch odds
// and each protocol's own TVL and growth fixed, so it prices only the
// uncertainty that comes from which comps happened to trade. It is a
// floor on the true uncertainty, not the whole of it. The flip points are
// ceteris paribus for the same reason: in the full model a growth change
// also moves launch odds a little, so the velocity-only number is the
// conservative bound, and it says so where it is reported.
//
// Determinism is a deliverable requirement, so the resampling runs on a
// small seeded generator written here, never on Math.random. Same
// snapshot in, same bytes out, on any machine and any Node 22+.

export const BOOTSTRAP_REPS = 400;
export const BOOTSTRAP_SEED = 20261211;

// mulberry32: 32 bits of state, period 2^32, more than enough for
// 400 draws of 93 comps, and identical in every JS engine because it
// only uses 32-bit integer ops and one division at the end.
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return function next(): number {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Nearest-rank quantile on an already sorted list. Interpolation would
// invent fractional ranks nobody observed; for money it would also make
// the interval depend on a convention instead of on the refits.
export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) throw new Error('quantile of an empty list');
  const at = Math.ceil(q * sorted.length) - 1;
  const index = Math.max(0, Math.min(sorted.length - 1, at));
  return sorted[index];
}

function sortedCopy(values: number[]): number[] {
  return values.slice().sort((a, b) => a - b);
}

function shareAtOrBelow(values: number[], limit: number): number {
  let hits = 0;
  for (const v of values) if (v <= limit) hits++;
  return Math.round((hits / values.length) * 1000) / 1000;
}

// One bootstrap world: a resampled comp set, the curve refit on it, and
// the sector table that curve implies. The fit functions are the board's
// own, imported through the model object, so a refit can never drift
// from the estimator whose uncertainty it is supposed to measure.
function refitWorld(model: any, comps: any[], boardSet: any[], draw: () => number): any {
  const sample: any[] = [];
  for (let i = 0; i < comps.length; i++) {
    sample.push(comps[Math.floor(draw() * comps.length)]);
  }
  const coef = model.huberFit(sample.map(model.compPoint), 16);
  const sectors = model.sectorTable(sample, boardSet, coef);
  const residByCat: Record<string, number> = {};
  for (const s of sectors) residByCat[s.category] = s.resid;
  return { intercept: coef[0], slope: coef[1], residByCat };
}

// Reprice one board row inside one bootstrap world. Odds and the velocity
// tilt stay at their published values: this isolates comp-sample risk.
function valueInWorld(model: any, world: any, protocol: any, row: any): number {
  const resid = world.residByCat[row.category] ?? 0;
  const logValue = world.intercept + world.slope * Math.log10(row.tvl_usd) + resid;
  const sizeCurve = Math.pow(10, logValue) * model.velocityMult(protocol);
  return sizeCurve * row.launch_odds;
}

// Ranks inside one world, ties broken by slug exactly as the board does,
// so two runs of the program cannot disagree about an ordering.
function ranksInWorld(values: { slug: string; value: number }[]): Map<string, number> {
  const ordered = values.slice().sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
  const ranks = new Map<string, number>();
  ordered.forEach((entry, i) => ranks.set(entry.slug, i + 1));
  return ranks;
}

export function bootstrapRanks(
  model: any,
  snapshot: any,
  rows: any[],
  reps: number = BOOTSTRAP_REPS,
  seed: number = BOOTSTRAP_SEED,
): any {
  const comps = model.cleanComps(snapshot);
  const boardSet = model.boardUniverse(snapshot);
  const protocolBySlug = new Map<string, any>();
  for (const p of boardSet) protocolBySlug.set(p.slug, p);
  for (const row of rows) {
    if (!protocolBySlug.has(row.slug)) {
      throw new Error('bootstrap row is not in the board universe: ' + row.slug);
    }
  }
  const rankDraws = new Map<string, number[]>();
  const valueDraws = new Map<string, number[]>();
  for (const row of rows) {
    rankDraws.set(row.slug, []);
    valueDraws.set(row.slug, []);
  }
  const slopes: number[] = [];
  const intercepts: number[] = [];
  const draw = seededRandom(seed);
  for (let rep = 0; rep < reps; rep++) {
    const world = refitWorld(model, comps, boardSet, draw);
    slopes.push(world.slope);
    intercepts.push(world.intercept);
    const values = rows.map((row) => ({
      slug: row.slug,
      value: valueInWorld(model, world, protocolBySlug.get(row.slug), row),
    }));
    const ranks = ranksInWorld(values);
    for (const entry of values) {
      valueDraws.get(entry.slug)!.push(entry.value);
      rankDraws.get(entry.slug)!.push(ranks.get(entry.slug)!);
    }
  }
  const bySlug: Record<string, any> = {};
  for (const row of rows) {
    const ranks = sortedCopy(rankDraws.get(row.slug)!);
    const values = sortedCopy(valueDraws.get(row.slug)!);
    const rankP10 = quantile(ranks, 0.1);
    const rankP90 = quantile(ranks, 0.9);
    bySlug[row.slug] = {
      rank_median: quantile(ranks, 0.5),
      rank_p10: rankP10,
      rank_p90: rankP90,
      rank_width: rankP90 - rankP10,
      implied_p10_usd: Math.round(quantile(values, 0.1)),
      implied_median_usd: Math.round(quantile(values, 0.5)),
      implied_p90_usd: Math.round(quantile(values, 0.9)),
      prob_top10: shareAtOrBelow(ranks, 10),
      prob_top25: shareAtOrBelow(ranks, 25),
      prob_published_rank: Math.round(
        (ranks.filter((r) => r === row.rank).length / ranks.length) * 1000,
      ) / 1000,
    };
  }
  const sortedSlopes = sortedCopy(slopes);
  const sortedIntercepts = sortedCopy(intercepts);
  return {
    reps,
    seed,
    comps_resampled: comps.length,
    holds_fixed: 'launch odds, each protocol TVL and 7-day growth',
    slope_p10: Math.round(quantile(sortedSlopes, 0.1) * 10000) / 10000,
    slope_median: Math.round(quantile(sortedSlopes, 0.5) * 10000) / 10000,
    slope_p90: Math.round(quantile(sortedSlopes, 0.9) * 10000) / 10000,
    intercept_p10: Math.round(quantile(sortedIntercepts, 0.1) * 10000) / 10000,
    intercept_p90: Math.round(quantile(sortedIntercepts, 0.9) * 10000) / 10000,
    by_slug: bySlug,
  };
}

// The velocity tilt, inverted. The board squares 1 + clamp(growth * 0.4%)
// with the clamp at -22% and +38%, so growth past about +95% or below
// -55% in a week buys nothing more. Returning null for an unreachable
// flip is the honest answer; a number past the clamp would be fiction.
export function growthForValueRatio(currentGrowth: number, ratio: number): number | null {
  const tiltNow = 1 + Math.max(-0.22, Math.min(0.38, (currentGrowth / 100) * 0.4));
  const tiltNeeded = tiltNow * Math.sqrt(ratio);
  const inner = tiltNeeded - 1;
  if (inner < -0.22 || inner > 0.38) return null;
  return Math.round((inner / 0.4) * 1000) / 10;
}

// What one input, moved alone, would have to do for this row to tie one
// named neighbour. TVL enters as TVL^slope, so the TVL multiplier is the
// value ratio raised to 1/slope: with a slope near 0.43, doubling implied
// value through size alone takes roughly five times the TVL, which is
// exactly the kind of thing a reader should see before trusting a gap.
export function flipAgainst(row: any, neighbour: any, slope: number): any {
  const ratio = neighbour.implied_value_usd / row.implied_value_usd;
  const tvlMultiplier = Math.pow(ratio, 1 / slope);
  const oddsNeeded = row.launch_odds * ratio;
  return {
    slug: neighbour.slug,
    rank: neighbour.rank,
    // Neighbours can sit 0.002% apart, so these keep enough digits that
    // a real gap never rounds down to a fake exact tie.
    value_ratio: Math.round(ratio * 1000000) / 1000000,
    tvl_change_pct: Math.round((tvlMultiplier - 1) * 100000) / 1000,
    tvl_needed_usd: Math.round(row.tvl_usd * tvlMultiplier),
    growth_7d_needed_pct: growthForValueRatio(row.change_7d ?? 0, ratio),
    odds_needed: oddsNeeded > 0.95 ? null : Math.round(oddsNeeded * 1000) / 1000,
  };
}

// Verdicts flip on money, not on rank. FARM needs P25 net EV of at least
// $2 on the recommended ticket and SKIP starts under -$2, unless a hard
// gate (outflow, shallow pool) already decided it. The airdrop share is
// the softest assumption in the whole farm plan, so report the share at
// which the verdict would change next to the 5% the board assumes.
export function verdictCushion(row: any): any {
  const hardGate = (row.change_7d ?? 0) < -10 || row.tvl_usd < 8000000;
  const threshold = row.verdict === 'FARM' ? 2 : -2;
  const cushion = Math.round((row.net_ev_p25_usd - threshold) * 100) / 100;
  let shareFlip: number | null = null;
  if (!hardGate && row.p25_airdrop_rec_usd > 0) {
    const recNeeded = row.est_cost_90d_usd + threshold;
    shareFlip = Math.round((5 * recNeeded / row.p25_airdrop_rec_usd) * 100) / 100;
    if (shareFlip < 0) shareFlip = null;
  }
  return {
    hard_gate: hardGate,
    net_ev_threshold_usd: threshold,
    net_ev_cushion_usd: cushion,
    airdrop_share_flip_pct: shareFlip,
    airdrop_share_assumed_pct: 5,
  };
}

// Attach both measurements to every row, in place, and hand back the
// run-level summary for the methodology block. Rows must already carry
// their published ranks: neighbours are read off that order, so calling
// this before ranking would silently measure the wrong gaps.
export function attachUncertainty(model: any, snapshot: any, payload: any): any {
  const rows = payload.rows;
  rows.forEach((row: any, i: number) => {
    if (row.rank !== i + 1) throw new Error('uncertainty needs ranked rows, broke at ' + row.slug);
  });
  const boot = bootstrapRanks(model, snapshot, rows);
  const slope = payload.model.slope;
  rows.forEach((row: any, i: number) => {
    row.uncertainty = boot.by_slug[row.slug];
    row.flip_points = {
      above: i > 0 ? flipAgainst(row, rows[i - 1], slope) : null,
      below: i < rows.length - 1 ? flipAgainst(row, rows[i + 1], slope) : null,
      verdict: verdictCushion(row),
      basis: 'one input moved alone; growth through the velocity tilt only',
    };
  });
  const watch = rows.filter((r: any) => r.in_watchlist);
  const widths = sortedCopy(watch.map((r: any) => r.uncertainty.rank_width));
  const fragile = rows.filter(
    (r: any) => r.flip_points.above && Math.abs(r.flip_points.above.tvl_change_pct) < 25,
  ).length;
  return {
    bootstrap_reps: boot.reps,
    bootstrap_seed: boot.seed,
    comps_resampled: boot.comps_resampled,
    holds_fixed: boot.holds_fixed,
    slope_p10: boot.slope_p10,
    slope_median: boot.slope_median,
    slope_p90: boot.slope_p90,
    intercept_p10: boot.intercept_p10,
    intercept_p90: boot.intercept_p90,
    watchlist_rank_width_median: quantile(widths, 0.5),
    watchlist_rank_width_max: widths[widths.length - 1],
    rows_within_25pct_tvl_of_the_row_above: fragile,
    reading:
      'Rank intervals price comp-sample risk only, so they are a floor on ' +
      'uncertainty. A wide interval or a small TVL flip point means the ' +
      'published rank is an ordering convenience, not a finding.',
  };
}
