import test from 'node:test';
import assert from 'node:assert/strict';

import {
  bmrMifflinStJeor,
  bmrKatchMcArdle,
  estimateBmr,
  estimateTdee,
  planEnergy,
  macroTargets,
  macroKcal,
  projectTrajectory,
  kcalDeltaToKgPerWeek,
  kgPerWeekToKcalDelta,
  resolveRateBand,
  KCAL_PER_KG,
} from '../src/core/energy.js';
import { getGoal, getPattern, resolveMacroSpec } from '../src/core/diets.js';
import { addDays, isoDate } from '../src/core/units.js';

const MALE = { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activity: 'moderate' };
const FEMALE = { sex: 'female', age: 30, heightCm: 165, weightKg: 65, activity: 'light' };
const TODAY = '2026-01-01';

test('Mifflin-St Jeor matches the published worked example', () => {
  // 10(80) + 6.25(180) - 5(30) + 5 = 800 + 1125 - 150 + 5
  assert.equal(bmrMifflinStJeor(MALE), 1780);
  // 10(65) + 6.25(165) - 5(30) - 161 = 650 + 1031.25 - 150 - 161
  assert.equal(bmrMifflinStJeor(FEMALE), 1370.25);
});

test('Katch-McArdle uses lean mass only', () => {
  // 370 + 21.6 * (80 * 0.85) = 370 + 21.6 * 68
  assert.equal(bmrKatchMcArdle({ weightKg: 80, bodyFatPct: 15 }), 370 + 21.6 * 68);
});

test('estimateBmr prefers Katch-McArdle only when body fat is usable', () => {
  assert.equal(estimateBmr(MALE).method, 'mifflin-st-jeor');
  assert.equal(estimateBmr({ ...MALE, bodyFatPct: 15 }).method, 'katch-mcardle');
  // Out-of-range values are ignored rather than trusted.
  assert.equal(estimateBmr({ ...MALE, bodyFatPct: 0 }).method, 'mifflin-st-jeor');
  assert.equal(estimateBmr({ ...MALE, bodyFatPct: 95 }).method, 'mifflin-st-jeor');
});

test('TDEE applies the activity multiplier', () => {
  const { bmrKcal, tdeeKcal, multiplier } = estimateTdee(MALE);
  assert.equal(multiplier, 1.55);
  assert.equal(tdeeKcal, Math.round(bmrKcal * 1.55));
});

test('energy balance conversions round-trip', () => {
  assert.equal(kcalDeltaToKgPerWeek(kgPerWeekToKcalDelta(0.5)), 0.5);
  // A 1100 kcal/day deficit is right about 1 kg/week.
  assert.ok(Math.abs(kcalDeltaToKgPerWeek(-KCAL_PER_KG / 7) + 1) < 1e-9);
});

test('a cut produces a deficit and a plausible ETA', () => {
  const goal = getGoal('cut');
  const { tdeeKcal, bmrKcal } = estimateTdee(MALE);
  const plan = planEnergy({ profile: MALE, goal, tdeeKcal, bmrKcal, targetWeightKg: 74, today: TODAY });

  assert.equal(plan.direction, -1);
  assert.ok(plan.adjustmentKcal < 0, 'expected a deficit');
  assert.ok(plan.targetKcal < tdeeKcal);
  assert.ok(plan.rateKgPerWeek < 0);
  // Default cut rate is 0.75% of bodyweight.
  assert.ok(Math.abs(plan.ratePctPerWeek - 0.75) < 0.05, `got ${plan.ratePctPerWeek}%`);
  assert.ok(plan.etaDate > TODAY);
});

test('a lean bulk produces a surplus capped well below a dirty bulk', () => {
  const goal = getGoal('lean_bulk');
  const { tdeeKcal, bmrKcal } = estimateTdee(MALE);
  const plan = planEnergy({ profile: MALE, goal, tdeeKcal, bmrKcal, targetWeightKg: 86, today: TODAY });

  assert.equal(plan.direction, 1);
  assert.ok(plan.adjustmentKcal > 0);
  assert.ok(plan.adjustmentKcal < tdeeKcal * 0.2 + 1);
  assert.ok(plan.ratePctPerWeek <= 0.5);
});

test('an impossible deadline is capped and reported, not silently obeyed', () => {
  const goal = getGoal('cut');
  const { tdeeKcal, bmrKcal } = estimateTdee(MALE);
  // 15 kg in 4 weeks.
  const plan = planEnergy({
    profile: MALE, goal, tdeeKcal, bmrKcal,
    targetWeightKg: 65, targetDate: addDays(TODAY, 28), today: TODAY,
  });

  assert.ok(plan.ratePctPerWeek <= 1.0 + 1e-9, 'rate must respect the 1%/week cap');
  assert.ok(plan.notes.some((n) => n.level === 'warn'), 'expected a warning about the cap');
  assert.ok(plan.etaDate > addDays(TODAY, 28), 'ETA must be pushed out past the requested date');
});

test('a comfortable deadline is honoured as requested', () => {
  const goal = getGoal('cut');
  const { tdeeKcal, bmrKcal } = estimateTdee(MALE);
  // 4 kg over 12 weeks = 0.33 kg/week, inside the band.
  const plan = planEnergy({
    profile: MALE, goal, tdeeKcal, bmrKcal,
    targetWeightKg: 76, targetDate: addDays(TODAY, 84), today: TODAY,
  });
  assert.ok(Math.abs(plan.rateKgPerWeek + 4 / 12) < 0.02);
  assert.ok(!plan.notes.some((n) => n.level === 'warn'));
});

test('calorie target never falls below BMR', () => {
  const goal = getGoal('aggressive_cut');
  const small = { sex: 'female', age: 55, heightCm: 152, weightKg: 95, activity: 'sedentary' };
  const { tdeeKcal, bmrKcal } = estimateTdee(small);
  const plan = planEnergy({ profile: small, goal, tdeeKcal, bmrKcal, targetWeightKg: 60, today: TODAY });

  assert.ok(plan.targetKcal >= bmrKcal, `${plan.targetKcal} should be >= BMR ${bmrKcal}`);
  assert.ok(plan.targetKcal >= 1200);
});

test('deficit is capped at 30% of maintenance', () => {
  const goal = getGoal('aggressive_cut');
  const big = { sex: 'male', age: 30, heightCm: 190, weightKg: 140, activity: 'moderate' };
  const { tdeeKcal, bmrKcal } = estimateTdee(big);
  const plan = planEnergy({ profile: big, goal, tdeeKcal, bmrKcal, targetWeightKg: 90, today: TODAY });

  assert.ok(plan.adjustmentKcal >= -tdeeKcal * 0.3 - 1);
  assert.ok(plan.notes.some((n) => /Capped the deficit/.test(n.text)));
});

test('goal and target weight disagreeing is flagged, and the target weight wins', () => {
  const goal = getGoal('lean_bulk');
  const { tdeeKcal, bmrKcal } = estimateTdee(MALE);
  const plan = planEnergy({ profile: MALE, goal, tdeeKcal, bmrKcal, targetWeightKg: 72, today: TODAY });

  assert.equal(plan.direction, -1);
  assert.ok(plan.adjustmentKcal < 0, 'should plan a deficit despite the bulk goal');
  assert.ok(plan.notes.some((n) => /opposite/.test(n.text)));
});

test('a target within half a kilo is treated as maintenance', () => {
  const goal = getGoal('cut');
  const { tdeeKcal, bmrKcal } = estimateTdee(MALE);
  const plan = planEnergy({ profile: MALE, goal, tdeeKcal, bmrKcal, targetWeightKg: 79.8, today: TODAY });

  assert.equal(plan.direction, 0);
  assert.equal(plan.adjustmentKcal, 0);
  assert.equal(plan.etaDate, null);
});

test('resolveRateBand falls back to standard bands on a mismatch', () => {
  assert.equal(resolveRateBand(getGoal('lean_bulk'), -1).mismatched, true);
  assert.equal(resolveRateBand(getGoal('cut'), -1).mismatched, false);
  assert.equal(resolveRateBand(getGoal('maintain'), 0).maxPct, 0);
});

test('macros add up to the calorie target', () => {
  for (const goalId of ['cut', 'lean_bulk', 'recomp', 'maintain', 'aggressive_cut']) {
    for (const patternId of ['balanced', 'mediterranean', 'keto', 'lowcarb', 'vegan', 'dash']) {
      const goal = getGoal(goalId);
      const pattern = getPattern(patternId);
      const kcal = 2400;
      const m = macroTargets({ kcal, profile: MALE, goal, pattern: resolveMacroSpec(goal, pattern) });
      const implied = macroKcal(m);
      assert.ok(
        Math.abs(implied - kcal) < 15,
        `${goalId}/${patternId}: macros imply ${implied} kcal against a target of ${kcal}`,
      );
      assert.ok(m.proteinG > 0 && m.fatG > 0 && m.carbG >= 0);
    }
  }
});

test('keto respects its carbohydrate ceiling and pushes calories into fat', () => {
  const goal = getGoal('cut');
  const pattern = getPattern('keto');
  const m = macroTargets({ kcal: 2000, profile: MALE, goal, pattern: resolveMacroSpec(goal, pattern) });
  // The ceiling is on *net* carbs; fibre rides on top of it.
  assert.ok(m.netCarbG <= 30, `net carbs were ${m.netCarbG} g`);
  assert.ok(m.carbG > m.netCarbG, 'total carbs should exceed net carbs by the fibre target');
  assert.ok(m.fatPct > 55, `fat was only ${m.fatPct}% of calories`);
});

test('lower-carb caps carbohydrate as a share of calories', () => {
  const goal = getGoal('cut');
  const pattern = getPattern('lowcarb');
  const m = macroTargets({ kcal: 2000, profile: MALE, goal, pattern: resolveMacroSpec(goal, pattern) });
  assert.ok(m.carbPct <= 26, `carbs were ${m.carbPct}%`);
});

test('vegan raises protein above the goal baseline', () => {
  const goal = getGoal('cut');
  const balanced = macroTargets({ kcal: 2200, profile: MALE, goal, pattern: resolveMacroSpec(goal, getPattern('balanced')) });
  const vegan = macroTargets({ kcal: 2200, profile: MALE, goal, pattern: resolveMacroSpec(goal, getPattern('vegan')) });
  assert.ok(vegan.proteinG > balanced.proteinG);
});

test('protein scales off lean mass for a high body-fat profile', () => {
  const goal = getGoal('cut');
  const pattern = resolveMacroSpec(goal, getPattern('balanced'));
  const obese = { ...MALE, weightKg: 130, bodyFatPct: 42 };
  const m = macroTargets({ kcal: 2200, profile: obese, goal, pattern });
  // 2.2 g/kg of total bodyweight would be 286 g — far more than needed.
  assert.ok(m.proteinG < 250, `got ${m.proteinG} g`);
  assert.ok(m.proteinG > 150);
});

test('macros stay feasible at a very low calorie target', () => {
  const goal = getGoal('aggressive_cut');
  const pattern = resolveMacroSpec(goal, getPattern('keto'));
  const m = macroTargets({ kcal: 1200, profile: { ...MALE, weightKg: 110 }, goal, pattern });
  assert.ok(m.carbG >= 0 && m.fatG >= 0 && m.proteinG > 0);
  assert.ok(Math.abs(macroKcal(m) - 1200) < 25);
});

test('trajectory converges on the target and flattens as weight falls', () => {
  const points = projectTrajectory({
    startWeightKg: 90, targetWeightKg: 80, adjustmentKcal: -500, tdeeKcal: 2800, weeks: 60, startDate: TODAY,
  });
  assert.ok(points.length > 2);
  const last = points[points.length - 1];
  assert.ok(last.weightKg <= 90);

  const firstStep = points[0].weightKg - points[1].weightKg;
  const lastStep = points[points.length - 2].weightKg - last.weightKg;
  assert.ok(lastStep < firstStep, 'weekly loss should shrink as maintenance falls');
});

test('maintenance trajectory is flat', () => {
  const points = projectTrajectory({
    startWeightKg: 80, targetWeightKg: 80, adjustmentKcal: 0, tdeeKcal: 2500, weeks: 8, startDate: TODAY,
  });
  assert.ok(points.every((p) => Math.abs(p.weightKg - 80) < 0.01));
});

test('isoDate is local-time safe', () => {
  assert.match(isoDate(new Date('2026-01-01T23:30:00')), /^2026-01-0[12]$/);
});
