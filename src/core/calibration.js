/**
 * Adaptive calibration: replace the formula's guess at expenditure with what
 * the user's own body actually did.
 *
 * A formula TDEE carries ±10–15% error, which for most people is wider than the
 * entire deficit they are trying to run. So after a couple of weeks of data we
 * stop asking the formula and start asking the scale:
 *
 *     observed TDEE = mean daily intake − (trend slope kg/day × 7700 kcal/kg)
 *
 * Three things make that work in practice, and all three are implemented here:
 *   1. smooth the scale before doing anything with it (EWMA)
 *   2. fit a regression to the trend, never subtract two single days
 *   3. blend with the formula until there is enough data to stand alone
 */

import { KCAL_PER_KG, kcalDeltaToKgPerWeek, kgPerWeekToKcalDelta } from './energy.js';
import { clamp, round, daysBetween, isoDate } from './units.js';

/** Hacker's Diet smoothing factor: each weigh-in moves the trend 15% of the way. */
export const DEFAULT_ALPHA = 0.15;

/** Regression window. Long enough to outlast a water-weight swing. */
export const DEFAULT_WINDOW_DAYS = 21;

const MIN_POINTS = 6;

/**
 * Flag a formula-vs-observed gap above this. Set at the outer edge of the
 * formula's own stated error (±10–15%): inside the band, the formula being
 * wrong explains it; outside it, under-logged food usually does.
 */
const DIVERGENCE_WARN = 0.15;

/**
 * Exponentially weighted moving average over weigh-ins.
 *
 * Raw daily weight is dominated by water, sodium and gut content — swings of
 * ±1.5 kg are routine and mean nothing. The trend line is the actual signal.
 *
 * @param {{date: string, weightKg: number}[]} logs
 * @returns {{date: string, weightKg: number, trendKg: number}[]} ascending by date
 */
export function smoothWeights(logs, alpha = DEFAULT_ALPHA) {
  const sorted = [...logs].filter((l) => Number.isFinite(l.weightKg)).sort((a, b) => a.date.localeCompare(b.date));
  let trend = null;
  return sorted.map((log) => {
    trend = trend === null ? log.weightKg : trend + alpha * (log.weightKg - trend);
    return { date: log.date, weightKg: log.weightKg, trendKg: round(trend, 3) };
  });
}

/**
 * Least-squares slope of trend weight against time.
 *
 * Regression rather than last-minus-first: a difference of two endpoints
 * inherits all the noise of exactly two days, which is how people convince
 * themselves they gained 2 kg overnight.
 */
export function linearTrend(points) {
  const n = points.length;
  if (n < 2) return { slopePerDay: 0, r2: 0, n };

  const t0 = points[0].date;
  const xs = points.map((p) => daysBetween(t0, p.date));
  const ys = points.map((p) => p.trendKg ?? p.weightKg);

  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;

  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0) return { slopePerDay: 0, r2: 0, n };

  const slope = sxy / sxx;
  const r2 = syy === 0 ? 1 : clamp((sxy * sxy) / (sxx * syy), 0, 1);
  return { slopePerDay: slope, slopeKgPerWeek: slope * 7, r2, n, spanDays: xs[n - 1] };
}

/** Entries dated within `windowDays` before `asOf` (future-dated entries dropped). */
const withinWindow = (entries, asOf, windowDays) =>
  entries.filter((e) => {
    const age = daysBetween(e.date, asOf);
    return age >= 0 && age <= windowDays;
  });

/**
 * How much to trust the observed number. Ramps in rather than switching on, so
 * week one does not produce a wild estimate from three noisy weigh-ins — the
 * failure mode of every naive adaptive-TDEE implementation.
 *
 * @returns {number} 0 (trust the formula) .. 1 (trust the observation)
 */
export function confidenceFor({ weighIns, intakeDays, spanDays }) {
  if (spanDays < 10 || weighIns < MIN_POINTS || intakeDays < MIN_POINTS) return 0;
  const w = clamp((weighIns - MIN_POINTS) / 8, 0, 1);
  const i = clamp((intakeDays - MIN_POINTS) / 8, 0, 1);
  const s = clamp((spanDays - 10) / 11, 0, 1);
  return round(Math.min(w, i) * (0.5 + 0.5 * s), 2);
}

/**
 * Back-calculate expenditure from intake and weight change.
 * Returns null when there is not enough data to say anything honest.
 */
export function observedTdee({ weightLogs, intakeLogs, windowDays = DEFAULT_WINDOW_DAYS, asOf = isoDate(), alpha = DEFAULT_ALPHA }) {
  const weights = withinWindow(smoothWeights(weightLogs, alpha), asOf, windowDays);
  const intakes = withinWindow(intakeLogs.filter((l) => Number.isFinite(l.kcal)), asOf, windowDays);

  const trend = linearTrend(weights);
  const spanDays = trend.spanDays ?? 0;
  const confidence = confidenceFor({ weighIns: weights.length, intakeDays: intakes.length, spanDays });
  if (confidence === 0) {
    return { kcal: null, confidence: 0, weighIns: weights.length, intakeDays: intakes.length, spanDays, trend };
  }

  const meanIntake = intakes.reduce((a, b) => a + b.kcal, 0) / intakes.length;
  const kcal = meanIntake - trend.slopePerDay * KCAL_PER_KG;

  return {
    kcal: round(kcal),
    meanIntakeKcal: round(meanIntake),
    slopeKgPerWeek: round(trend.slopePerDay * 7, 3),
    confidence,
    weighIns: weights.length,
    intakeDays: intakes.length,
    spanDays,
    trend,
  };
}

/**
 * The main entry point: what expenditure should the plan use today?
 *
 * Blends formula and observation by confidence, and surfaces the failure modes
 * rather than hiding them — systematically under-logged food inflates the
 * observed number, and the honest response is to say so, not to quietly serve
 * someone a 3,200 kcal "maintenance".
 */
export function calibrate({ formulaTdeeKcal, weightLogs = [], intakeLogs = [], windowDays = DEFAULT_WINDOW_DAYS, asOf = isoDate(), alpha = DEFAULT_ALPHA }) {
  const observed = observedTdee({ weightLogs, intakeLogs, windowDays, asOf, alpha });
  const notes = [];

  if (observed.kcal === null) {
    const need = [];
    if (observed.weighIns < MIN_POINTS) need.push(`${MIN_POINTS - observed.weighIns} more weigh-in(s)`);
    if (observed.intakeDays < MIN_POINTS) need.push(`${MIN_POINTS - observed.intakeDays} more day(s) of food logging`);
    notes.push({
      level: 'info',
      text: need.length
        ? `Still using the formula estimate. ${need.join(' and ')} over at least 10 days will switch this to your measured expenditure.`
        : 'Still using the formula estimate — needs at least a 10-day span of data.',
    });
    return {
      tdeeKcal: round(formulaTdeeKcal),
      source: 'formula',
      confidence: 0,
      formulaTdeeKcal: round(formulaTdeeKcal),
      observedTdeeKcal: null,
      trendWeightKg: currentTrendWeight(weightLogs, alpha),
      observed,
      notes,
    };
  }

  const blended = formulaTdeeKcal * (1 - observed.confidence) + observed.kcal * observed.confidence;
  const divergence = Math.abs(observed.kcal - formulaTdeeKcal) / formulaTdeeKcal;

  if (divergence > DIVERGENCE_WARN) {
    notes.push({
      level: 'warn',
      text: `Your measured expenditure (${Math.round(observed.kcal)} kcal) is ${Math.round(divergence * 100)}% away from the formula estimate (${Math.round(formulaTdeeKcal)} kcal). Metabolisms vary, but a gap this size is more often a logging gap — check portion sizes, cooking oils, and drinks before accepting it.`,
    });
  }
  if (observed.trend.r2 < 0.3 && Math.abs(observed.slopeKgPerWeek) < 0.15) {
    notes.push({
      level: 'info',
      text: 'Your weight is flat and noisy over this window, so the trend is weak. More weigh-ins will sharpen it — daily, same time, after waking, is ideal.',
    });
  }
  if (observed.confidence < 1) {
    notes.push({
      level: 'info',
      text: `Blending formula and measured expenditure at ${Math.round(observed.confidence * 100)}% measured. This shifts fully to measured as the data builds.`,
    });
  }

  return {
    tdeeKcal: round(blended),
    source: observed.confidence >= 0.99 ? 'observed' : 'blended',
    confidence: observed.confidence,
    formulaTdeeKcal: round(formulaTdeeKcal),
    observedTdeeKcal: observed.kcal,
    trendWeightKg: currentTrendWeight(weightLogs, alpha),
    observed,
    notes,
  };
}

/** Latest smoothed weight — the number to plan against, not the last scale reading. */
export function currentTrendWeight(weightLogs, alpha = DEFAULT_ALPHA) {
  const smoothed = smoothWeights(weightLogs, alpha);
  return smoothed.length ? smoothed[smoothed.length - 1].trendKg : null;
}

/**
 * Weight-only fallback: correct the calorie target from the gap between the
 * rate you planned for and the rate you got. Needs no food logging at all,
 * which matters because most people weigh themselves far more reliably than
 * they log meals.
 *
 * The correction is damped (60%) and capped, because chasing every week's
 * noise with a full correction makes the target oscillate.
 */
export function rateBasedAdjustment({ weightLogs, plannedRateKgPerWeek, currentTargetKcal, windowDays = DEFAULT_WINDOW_DAYS, asOf = isoDate(), alpha = DEFAULT_ALPHA }) {
  const weights = withinWindow(smoothWeights(weightLogs, alpha), asOf, windowDays);
  const trend = linearTrend(weights);

  if (weights.length < MIN_POINTS || (trend.spanDays ?? 0) < 10) {
    return { adjustmentKcal: 0, newTargetKcal: round(currentTargetKcal), observedRateKgPerWeek: null, onTrack: null,
      reason: `Not enough weight data yet — ${MIN_POINTS} weigh-ins over at least 10 days are needed before adjusting.` };
  }

  const observedRate = trend.slopePerDay * 7;
  const gapKgPerWeek = plannedRateKgPerWeek - observedRate;
  const rawAdjustment = kgPerWeekToKcalDelta(gapKgPerWeek);

  // Damp, then cap at 15% of the current target so one odd week cannot
  // rewrite the plan.
  const damped = rawAdjustment * 0.6;
  const cap = currentTargetKcal * 0.15;
  const adjustmentKcal = round(clamp(damped, -cap, cap));

  // Inside a quarter of a kg per week of plan is indistinguishable from noise.
  const onTrack = Math.abs(gapKgPerWeek) < 0.25;

  return {
    adjustmentKcal: onTrack ? 0 : adjustmentKcal,
    newTargetKcal: round(currentTargetKcal + (onTrack ? 0 : adjustmentKcal)),
    observedRateKgPerWeek: round(observedRate, 3),
    plannedRateKgPerWeek: round(plannedRateKgPerWeek, 3),
    gapKgPerWeek: round(gapKgPerWeek, 3),
    onTrack,
    r2: round(trend.r2, 2),
    reason: onTrack
      ? `On track: ${formatRate(observedRate)} against a plan of ${formatRate(plannedRateKgPerWeek)}. No change needed.`
      : `Actual ${formatRate(observedRate)} vs planned ${formatRate(plannedRateKgPerWeek)} — ${adjustmentKcal > 0 ? 'raising' : 'lowering'} the daily target by ${Math.abs(adjustmentKcal)} kcal.`,
  };
}

function formatRate(kgPerWeek) {
  if (Math.abs(kgPerWeek) < 0.01) return 'holding steady';
  // round(), not toFixed() — the UI renders these same numbers through round(),
  // and the two disagree on halfway values, which shows up as a tile reading
  // −0.64 above a sentence reading −0.65.
  const value = round(kgPerWeek, 2);
  return `${value > 0 ? '+' : ''}${value.toFixed(2)} kg/week`;
}

/**
 * Week-by-week summary for the progress view. Weeks are counted backwards from
 * `asOf` so the current partial week is week 0.
 */
export function weeklySummary({ weightLogs, intakeLogs = [], asOf = isoDate(), alpha = DEFAULT_ALPHA, weeks = 12 }) {
  const smoothed = smoothWeights(weightLogs, alpha);
  if (!smoothed.length) return [];

  const buckets = new Map();
  for (const point of smoothed) {
    const age = daysBetween(point.date, asOf);
    if (age < 0) continue;
    const week = Math.floor(age / 7);
    if (week >= weeks) continue;
    if (!buckets.has(week)) buckets.set(week, { week, trend: [], scale: [], intake: [] });
    buckets.get(week).trend.push(point.trendKg);
    buckets.get(week).scale.push(point.weightKg);
  }
  for (const log of intakeLogs) {
    const age = daysBetween(log.date, asOf);
    if (age < 0 || !Number.isFinite(log.kcal)) continue;
    const week = Math.floor(age / 7);
    if (week >= weeks || !buckets.has(week)) continue;
    buckets.get(week).intake.push(log.kcal);
  }

  const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const rows = [...buckets.values()]
    .sort((a, b) => b.week - a.week)
    .map((b) => ({
      weeksAgo: b.week,
      avgTrendKg: round(mean(b.trend), 2),
      avgScaleKg: round(mean(b.scale), 2),
      avgIntakeKcal: b.intake.length ? round(mean(b.intake)) : null,
      weighIns: b.scale.length,
    }));

  // Week-over-week deltas, oldest first so each row can see its predecessor.
  return rows.map((row, i) => ({
    ...row,
    changeKg: i === 0 ? null : round(row.avgTrendKg - rows[i - 1].avgTrendKg, 2),
  }));
}

/**
 * A stall is three-plus weeks of no movement while running a real deficit or
 * surplus. Worth naming explicitly, because the usual causes (logging drift,
 * unlogged weekends, or genuine adaptation) call for different responses.
 */
export function detectStall({ weightLogs, plannedRateKgPerWeek, asOf = isoDate(), alpha = DEFAULT_ALPHA }) {
  if (Math.abs(plannedRateKgPerWeek) < 0.05) return null;
  const weights = withinWindow(smoothWeights(weightLogs, alpha), asOf, 28);
  if (weights.length < 10) return null;

  const trend = linearTrend(weights);
  if ((trend.spanDays ?? 0) < 21) return null;
  const observed = trend.slopePerDay * 7;
  if (Math.abs(observed) >= Math.abs(plannedRateKgPerWeek) * 0.35) return null;

  return {
    level: 'warn',
    text: `Three weeks with essentially no change (${observed >= 0 ? '+' : ''}${observed.toFixed(2)} kg/week) while planning for ${plannedRateKgPerWeek.toFixed(2)} kg/week. In order of likelihood: intake has crept up beyond what is logged, activity has dropped, or your expenditure has genuinely adapted. The calorie target below has already been corrected for it.`,
  };
}

export { kcalDeltaToKgPerWeek, kgPerWeekToKcalDelta };
