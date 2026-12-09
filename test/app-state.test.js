import test from 'node:test';
import assert from 'node:assert/strict';

import { computePlan, defaultState, upsertLog, removeLog, validateProfile, validateTarget, headline } from '../src/core/app-state.js';
import { migrate, exportJson, importJson, exportCsv } from '../src/core/storage.js';
import { GOALS, PATTERNS, TIMINGS } from '../src/core/diets.js';
import { KCAL_PER_KG } from '../src/core/energy.js';
import { addDays } from '../src/core/units.js';

const TODAY = '2026-08-06';

const baseState = (overrides = {}) => ({
  ...defaultState(),
  onboarded: true,
  profile: { sex: 'male', age: 34, heightCm: 181, weightKg: 88, bodyFatPct: 22, activity: 'moderate' },
  targetWeightKg: 78,
  goalId: 'cut',
  patternId: 'mediterranean',
  timingId: 'three_meals',
  planSeed: 'test',
  ...overrides,
});

/** N days of logs for someone with a known true expenditure. */
function withLogs(state, { days = 35, trueTdee = 2850, intake = 2250, logIntake = true } = {}) {
  const start = addDays(TODAY, -(days - 1));
  const weightLogs = [];
  const intakeLogs = [];
  let w = state.profile.weightKg;
  for (let i = 0; i < days; i += 1) {
    const date = addDays(start, i);
    weightLogs.push({ date, weightKg: Number((w + Math.sin(i * 12.9898) * 0.7).toFixed(2)) });
    if (logIntake) intakeLogs.push({ date, kcal: intake });
    w += (intake - trueTdee) / KCAL_PER_KG;
  }
  return { ...state, weightLogs, intakeLogs };
}

// ---------------------------------------------------------------------------
// The full pipeline
// ---------------------------------------------------------------------------

test('a fresh profile produces a complete, coherent plan', () => {
  const plan = computePlan(baseState(), TODAY);

  assert.ok(plan.macros.kcal > 1200);
  assert.equal(plan.energy.direction, -1);
  assert.equal(plan.week.days.length, 7);
  assert.equal(plan.calibration.source, 'formula');
  assert.ok(plan.trajectory.length > 1);

  const head = headline(plan);
  assert.equal(head.targetKcal, plan.macros.kcal);
  assert.ok(head.etaDate > TODAY);
});

test('every goal x pattern x timing combination produces a usable plan', () => {
  for (const goal of GOALS) {
    for (const pattern of PATTERNS) {
      for (const timing of TIMINGS) {
        const plan = computePlan(baseState({ goalId: goal.id, patternId: pattern.id, timingId: timing.id }), TODAY);
        const label = `${goal.id}/${pattern.id}/${timing.id}`;

        assert.ok(plan.macros.kcal >= 1200, `${label}: calorie target fell to ${plan.macros.kcal}`);
        assert.ok(plan.macros.proteinG > 0 && plan.macros.fatG > 0, `${label}: degenerate macros`);
        assert.equal(plan.week.days.length, 7, `${label}: wrong day count`);
        for (const day of plan.week.days) {
          assert.ok(day.meals.length === timing.meals.length, `${label}: wrong meal count`);
          assert.ok(day.meals.every((m) => m.items.length > 0), `${label}: produced an empty meal`);
        }
      }
    }
  }
});

/**
 * Regression: a Mediterranean cut for a heavier user used to land 38% short on
 * protein and 81% over on carbs. Calories looked fine (−3%), which is exactly
 * why calorie-only fitting missed it — the meal picked a legume anchor whose
 * portion bounds could never carry the protein target.
 */
test('plans hit protein targets, not just calorie targets', () => {
  const failures = [];
  for (const goal of GOALS) {
    for (const pattern of PATTERNS) {
      const plan = computePlan(baseState({ goalId: goal.id, patternId: pattern.id }), TODAY);
      const { kcalErrorPct, proteinErrorPct } = plan.week.accuracy;

      if (Math.abs(kcalErrorPct) > 8) failures.push(`${goal.id}/${pattern.id}: calories ${kcalErrorPct}% off`);
      // Undershooting protein is the harmful direction — a cut that misses it
      // costs lean mass. Overshooting on maintenance is merely untidy.
      if (proteinErrorPct < -12) failures.push(`${goal.id}/${pattern.id}: protein ${proteinErrorPct}% short`);
      if (proteinErrorPct > 30) failures.push(`${goal.id}/${pattern.id}: protein ${proteinErrorPct}% over`);
    }
  }
  assert.deepEqual(failures, [], `\n${failures.join('\n')}`);
});

test('the plan calibrates to measured expenditure once data exists', () => {
  const cold = computePlan(baseState(), TODAY);
  const warm = computePlan(withLogs(baseState(), { trueTdee: 2850 }), TODAY);

  assert.equal(cold.calibration.source, 'formula');
  assert.equal(warm.calibration.source, 'observed');
  assert.ok(Math.abs(warm.calibration.tdeeKcal - 2850) < 200, `calibrated to ${warm.calibration.tdeeKcal}`);
  assert.ok(warm.calibration.tdeeKcal !== cold.calibration.tdeeKcal);
});

test('planning uses trend weight rather than the last scale reading', () => {
  const state = withLogs(baseState());
  const spiked = { ...state, weightLogs: [...state.weightLogs, { date: TODAY, weightKg: 95 }] };
  const plan = computePlan(spiked, TODAY);

  assert.ok(plan.trendWeightKg < 90, `trend ${plan.trendWeightKg} should ignore a one-day 95 kg spike`);
  assert.equal(plan.profile.weightKg, plan.trendWeightKg);
});

test('weight-only logging still corrects the target, without double-correcting', () => {
  // No intake logs, so calibration cannot run; the rate-based path takes over.
  const state = withLogs(baseState(), { trueTdee: 2600, intake: 2400, logIntake: false });
  const plan = computePlan(state, TODAY);

  assert.equal(plan.calibration.source, 'formula');
  assert.equal(plan.usingRateAdjustment, true);
  assert.ok(plan.rateAdjustment.observedRateKgPerWeek !== null);

  // With full intake logging the calibrated TDEE does the work instead.
  const both = computePlan(withLogs(baseState(), { trueTdee: 2600, intake: 2400 }), TODAY);
  assert.equal(both.usingRateAdjustment, false, 'must not stack both corrections');
});

test('an over-ambitious target is capped and explained', () => {
  const plan = computePlan(baseState({ targetWeightKg: 65, targetDate: addDays(TODAY, 30) }), TODAY);
  assert.ok(plan.notes.some((n) => n.level === 'warn'));
  assert.ok(plan.energy.etaDate > addDays(TODAY, 30));
});

test('combination warnings surface for awkward pairings', () => {
  const plan = computePlan(baseState({ goalId: 'lean_bulk', patternId: 'keto', timingId: 'omad' }), TODAY);
  assert.ok(plan.warnings.length >= 2, 'expected warnings for a keto OMAD bulk');
});

test('DASH surfaces scaled servings; other patterns do not', () => {
  assert.ok(computePlan(baseState({ patternId: 'dash' }), TODAY).servings.length > 0);
  assert.equal(computePlan(baseState({ patternId: 'balanced' }), TODAY).servings, null);
});

test('changing the seed changes the plan but not the targets', () => {
  const a = computePlan(baseState({ planSeed: 'a' }), TODAY);
  const b = computePlan(baseState({ planSeed: 'b' }), TODAY);

  assert.equal(a.macros.kcal, b.macros.kcal);
  assert.notEqual(JSON.stringify(a.week.days), JSON.stringify(b.week.days));
});

// ---------------------------------------------------------------------------
// Logs and validation
// ---------------------------------------------------------------------------

test('upsertLog replaces same-day entries and keeps order', () => {
  let logs = [];
  logs = upsertLog(logs, { date: '2026-08-02', weightKg: 80 });
  logs = upsertLog(logs, { date: '2026-08-01', weightKg: 81 });
  logs = upsertLog(logs, { date: '2026-08-02', weightKg: 79.5 });

  assert.equal(logs.length, 2);
  assert.equal(logs[0].date, '2026-08-01');
  assert.equal(logs[1].weightKg, 79.5);
  assert.equal(removeLog(logs, '2026-08-01').length, 1);
});

test('profile validation catches nonsense and passes sane input', () => {
  const good = validateProfile({ sex: 'female', age: 30, heightCm: 165, weightKg: 62, bodyFatPct: '', activity: 'light' });
  assert.equal(good.valid, true);
  assert.equal(good.profile.bodyFatPct, null);

  const bad = validateProfile({ sex: 'male', age: 4, heightCm: 17, weightKg: 900, bodyFatPct: 90, activity: 'light' });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.age && bad.errors.heightCm && bad.errors.weightKg && bad.errors.bodyFatPct);
});

test('target validation flags a unit mix-up', () => {
  // 175 typed into a kg field by someone thinking in pounds.
  const mixed = validateTarget({ targetWeightKg: 175, currentWeightKg: 88, today: TODAY });
  assert.equal(mixed.valid, false);
  assert.match(mixed.errors.targetWeightKg, /units/);

  assert.equal(validateTarget({ targetWeightKg: 78, currentWeightKg: 88, today: TODAY }).valid, true);
  assert.equal(
    validateTarget({ targetWeightKg: 78, targetDate: addDays(TODAY, -5), currentWeightKg: 88, today: TODAY }).valid,
    false,
  );
});

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

test('migrate fills defaults and discards corrupt log rows', () => {
  const migrated = migrate({
    profile: { weightKg: 90 },
    weightLogs: [{ date: '2026-01-01', weightKg: '81.5' }, { date: '2026-01-02' }, null, { weightKg: 80 }],
    intakeLogs: [{ date: '2026-01-01', kcal: '2000' }, { date: 'x', kcal: 'abc' }],
  });

  assert.equal(migrated.schemaVersion, 1);
  assert.equal(migrated.profile.weightKg, 90);
  assert.equal(migrated.profile.sex, 'male', 'missing fields fall back to defaults');
  assert.equal(migrated.weightLogs.length, 1);
  assert.equal(migrated.weightLogs[0].weightKg, 81.5, 'numeric strings are coerced');
  assert.equal(migrated.intakeLogs.length, 1);
});

test('migrate survives garbage input', () => {
  assert.equal(migrate(null).onboarded, false);
  assert.equal(migrate('nonsense').onboarded, false);
  assert.equal(migrate(42).weightLogs.length, 0);
});

test('export and import round-trip', () => {
  const state = withLogs(baseState());
  const restored = importJson(exportJson(state));

  assert.equal(restored.weightLogs.length, state.weightLogs.length);
  assert.equal(restored.targetWeightKg, state.targetWeightKg);
  assert.equal(restored.goalId, state.goalId);
});

test('CSV export merges weight and intake by date', () => {
  const csv = exportCsv({
    weightLogs: [{ date: '2026-01-01', weightKg: 80 }, { date: '2026-01-02', weightKg: 79.8 }],
    intakeLogs: [{ date: '2026-01-02', kcal: 2100 }],
  });
  const lines = csv.split('\n');

  assert.equal(lines[0], 'date,weight_kg,intake_kcal');
  assert.equal(lines[1], '2026-01-01,80,');
  assert.equal(lines[2], '2026-01-02,79.8,2100');
});
