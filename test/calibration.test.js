import test from 'node:test';
import assert from 'node:assert/strict';

import {
  smoothWeights,
  linearTrend,
  observedTdee,
  calibrate,
  confidenceFor,
  currentTrendWeight,
  rateBasedAdjustment,
  weeklySummary,
  detectStall,
} from '../src/core/calibration.js';
import { KCAL_PER_KG } from '../src/core/energy.js';
import { addDays } from '../src/core/units.js';

const START = '2026-01-01';

/** Deterministic pseudo-noise, so tests never flake. */
function noise(i, amplitude = 0.6) {
  return (Math.sin(i * 12.9898) * 43758.5453 % 1) * amplitude;
}

/**
 * Simulate a person with a known true expenditure eating a known intake.
 * The scale readings get realistic day-to-day water noise laid on top.
 */
function simulate({ days, startKg, trueTdee, intake, noiseAmp = 0.6 }) {
  const weightLogs = [];
  const intakeLogs = [];
  let trueWeight = startKg;
  for (let i = 0; i < days; i += 1) {
    const date = addDays(START, i);
    weightLogs.push({ date, weightKg: Number((trueWeight + noise(i, noiseAmp)).toFixed(2)) });
    intakeLogs.push({ date, kcal: intake });
    trueWeight += (intake - trueTdee) / KCAL_PER_KG;
  }
  return { weightLogs, intakeLogs, asOf: addDays(START, days - 1), finalTrueWeight: trueWeight };
}

test('EWMA damps day-to-day noise', () => {
  const logs = [80, 81.4, 79.2, 80.8, 79.6, 80.4].map((w, i) => ({ date: addDays(START, i), weightKg: w }));
  const smoothed = smoothWeights(logs);

  const rawSpread = Math.max(...logs.map((l) => l.weightKg)) - Math.min(...logs.map((l) => l.weightKg));
  const trendSpread = Math.max(...smoothed.map((s) => s.trendKg)) - Math.min(...smoothed.map((s) => s.trendKg));
  assert.ok(trendSpread < rawSpread / 2, `trend spread ${trendSpread} should be well under raw ${rawSpread}`);
  assert.equal(smoothed[0].trendKg, 80, 'trend seeds from the first reading');
});

test('smoothing sorts by date and ignores non-numeric entries', () => {
  const logs = [
    { date: addDays(START, 2), weightKg: 80 },
    { date: START, weightKg: 82 },
    { date: addDays(START, 1), weightKg: null },
  ];
  const smoothed = smoothWeights(logs);
  assert.equal(smoothed.length, 2);
  assert.equal(smoothed[0].date, START);
});

test('linear trend recovers a known slope', () => {
  const points = Array.from({ length: 21 }, (_, i) => ({ date: addDays(START, i), trendKg: 80 - i * 0.05 }));
  const trend = linearTrend(points);
  assert.ok(Math.abs(trend.slopePerDay + 0.05) < 1e-9);
  assert.ok(Math.abs(trend.slopeKgPerWeek + 0.35) < 1e-9);
  assert.ok(trend.r2 > 0.999);
});

test('linear trend is safe on degenerate input', () => {
  assert.equal(linearTrend([]).slopePerDay, 0);
  assert.equal(linearTrend([{ date: START, trendKg: 80 }]).slopePerDay, 0);
  const flat = linearTrend(Array.from({ length: 5 }, (_, i) => ({ date: addDays(START, i), trendKg: 80 })));
  assert.equal(flat.slopePerDay, 0);
});

test('observed TDEE recovers a known true expenditure from noisy data', () => {
  const { weightLogs, intakeLogs, asOf } = simulate({ days: 28, startKg: 85, trueTdee: 2700, intake: 2200 });
  const observed = observedTdee({ weightLogs, intakeLogs, asOf, windowDays: 28 });

  assert.ok(observed.kcal !== null);
  assert.ok(Math.abs(observed.kcal - 2700) < 150, `recovered ${observed.kcal}, expected ~2700`);
  assert.equal(observed.meanIntakeKcal, 2200);
  assert.ok(observed.slopeKgPerWeek < 0);
  assert.equal(observed.confidence, 1);
});

test('observed TDEE recovers expenditure during a surplus too', () => {
  const { weightLogs, intakeLogs, asOf } = simulate({ days: 28, startKg: 70, trueTdee: 2400, intake: 2750 });
  const observed = observedTdee({ weightLogs, intakeLogs, asOf, windowDays: 28 });
  assert.ok(Math.abs(observed.kcal - 2400) < 150, `recovered ${observed.kcal}`);
  assert.ok(observed.slopeKgPerWeek > 0);
});

test('confidence ramps rather than switching on', () => {
  assert.equal(confidenceFor({ weighIns: 3, intakeDays: 3, spanDays: 5 }), 0);
  assert.equal(confidenceFor({ weighIns: 20, intakeDays: 2, spanDays: 21 }), 0, 'intake data is required');
  assert.equal(confidenceFor({ weighIns: 2, intakeDays: 20, spanDays: 21 }), 0, 'weight data is required');

  const early = confidenceFor({ weighIns: 8, intakeDays: 8, spanDays: 12 });
  const later = confidenceFor({ weighIns: 14, intakeDays: 14, spanDays: 21 });
  assert.ok(early > 0 && early < later);
  assert.equal(later, 1);
});

test('calibration falls back to the formula when data is thin', () => {
  const result = calibrate({
    formulaTdeeKcal: 2500,
    weightLogs: [{ date: START, weightKg: 80 }],
    intakeLogs: [{ date: START, kcal: 2000 }],
    asOf: addDays(START, 1),
  });
  assert.equal(result.source, 'formula');
  assert.equal(result.tdeeKcal, 2500);
  assert.equal(result.confidence, 0);
  assert.ok(result.notes.some((n) => /more weigh-in|food logging|10-day/.test(n.text)));
});

test('calibration overrides a badly wrong formula once data exists', () => {
  const { weightLogs, intakeLogs, asOf } = simulate({ days: 28, startKg: 85, trueTdee: 2700, intake: 2200 });
  // Formula guessed 3200 — nearly 500 kcal too high.
  const result = calibrate({ formulaTdeeKcal: 3200, weightLogs, intakeLogs, asOf, windowDays: 28 });

  assert.equal(result.source, 'observed');
  assert.ok(Math.abs(result.tdeeKcal - 2700) < 150, `blended to ${result.tdeeKcal}`);
  assert.ok(result.notes.some((n) => n.level === 'warn' && /logging gap/.test(n.text)));
});

test('partial data blends between formula and observation', () => {
  const { weightLogs, intakeLogs, asOf } = simulate({ days: 13, startKg: 85, trueTdee: 2700, intake: 2200 });
  const result = calibrate({ formulaTdeeKcal: 3200, weightLogs, intakeLogs, asOf, windowDays: 21 });

  assert.equal(result.source, 'blended');
  assert.ok(result.confidence > 0 && result.confidence < 1);
  assert.ok(result.tdeeKcal < 3200 && result.tdeeKcal > result.observedTdeeKcal);
});

test('trend weight, not the last scale reading, is what plans use', () => {
  const logs = Array.from({ length: 20 }, (_, i) => ({ date: addDays(START, i), weightKg: 80 }));
  logs.push({ date: addDays(START, 20), weightKg: 83 }); // one salty dinner
  const trend = currentTrendWeight(logs);
  assert.ok(trend < 80.6, `trend ${trend} should barely move for a single 3 kg spike`);
});

test('weight-only adjustment corrects a plan that is running slow', () => {
  // Planning for -0.6 kg/week but only losing ~0.2.
  const { weightLogs, asOf } = simulate({ days: 21, startKg: 90, trueTdee: 2500, intake: 2280 });
  const result = rateBasedAdjustment({
    weightLogs, plannedRateKgPerWeek: -0.6, currentTargetKcal: 2000, asOf,
  });

  assert.equal(result.onTrack, false);
  assert.ok(result.adjustmentKcal < 0, 'should cut calories further');
  assert.ok(result.newTargetKcal < 2000);
  assert.ok(Math.abs(result.observedRateKgPerWeek + 0.2) < 0.1, `observed ${result.observedRateKgPerWeek}`);
});

test('weight-only adjustment leaves an on-track plan alone', () => {
  const { weightLogs, asOf } = simulate({ days: 21, startKg: 90, trueTdee: 2500, intake: 1950 });
  const result = rateBasedAdjustment({
    weightLogs, plannedRateKgPerWeek: -0.5, currentTargetKcal: 1950, asOf,
  });
  assert.equal(result.onTrack, true);
  assert.equal(result.adjustmentKcal, 0);
  assert.equal(result.newTargetKcal, 1950);
});

test('weight-only adjustment is capped so one bad week cannot rewrite the plan', () => {
  // Gaining fast while planning to lose fast — an enormous raw correction.
  const { weightLogs, asOf } = simulate({ days: 21, startKg: 90, trueTdee: 2000, intake: 3500 });
  const result = rateBasedAdjustment({
    weightLogs, plannedRateKgPerWeek: -1.0, currentTargetKcal: 2000, asOf,
  });
  assert.ok(Math.abs(result.adjustmentKcal) <= 2000 * 0.15 + 1, `adjustment was ${result.adjustmentKcal}`);
});

test('weight-only adjustment declines to act on too little data', () => {
  const logs = Array.from({ length: 3 }, (_, i) => ({ date: addDays(START, i), weightKg: 80 - i * 0.1 }));
  const result = rateBasedAdjustment({
    weightLogs: logs, plannedRateKgPerWeek: -0.5, currentTargetKcal: 2000, asOf: addDays(START, 2),
  });
  assert.equal(result.adjustmentKcal, 0);
  assert.equal(result.observedRateKgPerWeek, null);
  assert.match(result.reason, /Not enough weight data/);
});

test('weekly summary buckets by week and reports week-over-week change', () => {
  const { weightLogs, intakeLogs, asOf } = simulate({ days: 28, startKg: 85, trueTdee: 2700, intake: 2200 });
  const rows = weeklySummary({ weightLogs, intakeLogs, asOf, weeks: 4 });

  assert.equal(rows.length, 4);
  assert.equal(rows[0].weeksAgo, 3, 'oldest week first');
  assert.equal(rows[0].changeKg, null);
  assert.ok(rows.slice(1).every((r) => r.changeKg < 0), 'every later week should be lighter');
  assert.equal(rows[0].avgIntakeKcal, 2200);
});

test('a genuine stall is detected', () => {
  const { weightLogs, asOf } = simulate({ days: 28, startKg: 90, trueTdee: 2000, intake: 2000 });
  const stall = detectStall({ weightLogs, plannedRateKgPerWeek: -0.6, asOf });
  assert.ok(stall, 'expected a stall to be reported');
  assert.match(stall.text, /no change/);
});

test('normal progress is not reported as a stall', () => {
  const { weightLogs, asOf } = simulate({ days: 28, startKg: 90, trueTdee: 2600, intake: 2000 });
  assert.equal(detectStall({ weightLogs, plannedRateKgPerWeek: -0.55, asOf }), null);
});

test('a maintenance plan can never stall', () => {
  const { weightLogs, asOf } = simulate({ days: 28, startKg: 90, trueTdee: 2000, intake: 2000 });
  assert.equal(detectStall({ weightLogs, plannedRateKgPerWeek: 0, asOf }), null);
});
