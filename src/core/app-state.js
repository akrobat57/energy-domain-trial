/**
 * The wiring layer: state in, everything the UI needs out.
 *
 * Kept as one pure function so the whole pipeline — profile through calibration
 * through macros through meal plan — is testable without a browser, and so the
 * UI never has to know the order these steps run in.
 */

import { estimateTdee, planEnergy, macroTargets, projectTrajectory, leanMassKg } from './energy.js';
import { getGoal, getPattern, getTiming, resolveMacroSpec, combinationWarnings, scaledServings } from './diets.js';
import { calibrate, currentTrendWeight, rateBasedAdjustment, detectStall, weeklySummary, smoothWeights } from './calibration.js';
import { generateWeek } from './planner.js';
import { isoDate, round } from './units.js';

export const SCHEMA_VERSION = 1;

export function defaultState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    onboarded: false,
    units: { weight: 'kg', height: 'cm' },
    profile: {
      sex: 'male',
      age: 30,
      heightCm: 178,
      weightKg: 80,
      bodyFatPct: null,
      activity: 'light',
    },
    targetWeightKg: 75,
    targetDate: null,
    goalId: 'cut',
    patternId: 'mediterranean',
    timingId: 'three_meals',
    planSeed: 'week-1',
    weightLogs: [], // { date, weightKg }
    intakeLogs: [], // { date, kcal, proteinG? }
  };
}

/**
 * Below this calibration confidence, expenditure is still mostly the formula's
 * guess, so the weight-only correction is allowed to steer. Above it, the
 * observed TDEE already reflects reality and applying both would double-correct.
 */
const HANDOVER_CONFIDENCE = 0.5;

export function computePlan(state, today = isoDate()) {
  const goal = getGoal(state.goalId);
  const pattern = getPattern(state.patternId);
  const timing = getTiming(state.timingId);

  // Plan against trend weight, not the last scale reading — a single salty
  // dinner should not move anyone's calorie target.
  const trendWeightKg = currentTrendWeight(state.weightLogs);
  const profile = { ...state.profile, weightKg: trendWeightKg ?? state.profile.weightKg };

  const formula = estimateTdee(profile);
  const calibration = calibrate({
    formulaTdeeKcal: formula.tdeeKcal,
    weightLogs: state.weightLogs,
    intakeLogs: state.intakeLogs,
    asOf: today,
  });

  const energy = planEnergy({
    profile,
    goal,
    tdeeKcal: calibration.tdeeKcal,
    targetWeightKg: state.targetWeightKg,
    targetDate: state.targetDate,
    bmrKcal: formula.bmrKcal,
    today,
  });

  // Weight-only fallback: when food logging is too thin to calibrate
  // expenditure, the scale alone can still say whether the plan is working.
  const rateAdjustment = rateBasedAdjustment({
    weightLogs: state.weightLogs,
    plannedRateKgPerWeek: energy.rateKgPerWeek,
    currentTargetKcal: energy.targetKcal,
    asOf: today,
  });
  const useRateAdjustment =
    calibration.confidence < HANDOVER_CONFIDENCE && rateAdjustment.observedRateKgPerWeek !== null;

  const targetKcal = useRateAdjustment ? rateAdjustment.newTargetKcal : energy.targetKcal;
  const macros = macroTargets({ kcal: targetKcal, profile, goal, pattern: resolveMacroSpec(goal, pattern) });

  const week = generateWeek({
    dailyTargets: macros,
    patternId: pattern.id,
    timingId: timing.id,
    seed: state.planSeed ?? 'week-1',
    startDate: today,
  });

  const notes = [
    ...energy.notes,
    ...calibration.notes,
    ...(useRateAdjustment && !rateAdjustment.onTrack ? [{ level: 'info', text: rateAdjustment.reason }] : []),
  ];
  const stall = detectStall({ weightLogs: state.weightLogs, plannedRateKgPerWeek: energy.rateKgPerWeek, asOf: today });
  if (stall) notes.push(stall);

  return {
    today,
    goal,
    pattern,
    timing,
    profile,
    trendWeightKg,
    leanMassKg: leanMassKg(profile),
    formula,
    calibration,
    energy: { ...energy, targetKcal },
    rateAdjustment,
    usingRateAdjustment: useRateAdjustment,
    macros,
    servings: scaledServings(pattern, targetKcal),
    week,
    warnings: combinationWarnings(goal, pattern, timing),
    notes,
    trajectory: projectTrajectory({
      startWeightKg: profile.weightKg,
      targetWeightKg: state.targetWeightKg,
      adjustmentKcal: energy.adjustmentKcal,
      tdeeKcal: calibration.tdeeKcal,
      weeks: 52,
      startDate: today,
    }),
    history: smoothWeights(state.weightLogs),
    weekly: weeklySummary({ weightLogs: state.weightLogs, intakeLogs: state.intakeLogs, asOf: today, weeks: 12 }),
  };
}

// ---------------------------------------------------------------------------
// Log mutation — one entry per date, newest data wins
// ---------------------------------------------------------------------------

export function upsertLog(logs, entry) {
  const next = logs.filter((l) => l.date !== entry.date);
  next.push(entry);
  return next.sort((a, b) => a.date.localeCompare(b.date));
}

export const removeLog = (logs, date) => logs.filter((l) => l.date !== date);

/**
 * Validate and coerce a profile the user typed. Returns coerced values plus a
 * list of field errors, so the UI can show them inline instead of silently
 * planning off a height of 17 cm.
 */
export function validateProfile(input) {
  const errors = {};
  const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));

  const age = num(input.age);
  if (!Number.isFinite(age) || age < 14 || age > 100) errors.age = 'Age must be between 14 and 100.';

  const heightCm = num(input.heightCm);
  if (!Number.isFinite(heightCm) || heightCm < 120 || heightCm > 230) errors.heightCm = 'Height must be between 120 and 230 cm.';

  const weightKg = num(input.weightKg);
  if (!Number.isFinite(weightKg) || weightKg < 30 || weightKg > 300) errors.weightKg = 'Weight must be between 30 and 300 kg.';

  let bodyFatPct = input.bodyFatPct === '' || input.bodyFatPct == null ? null : num(input.bodyFatPct);
  if (bodyFatPct !== null && (!Number.isFinite(bodyFatPct) || bodyFatPct < 3 || bodyFatPct > 60)) {
    errors.bodyFatPct = 'Body fat must be between 3% and 60%, or left blank.';
    bodyFatPct = null;
  }

  return {
    errors,
    valid: Object.keys(errors).length === 0,
    profile: {
      sex: ['male', 'female', 'other'].includes(input.sex) ? input.sex : 'other',
      age,
      heightCm,
      weightKg,
      bodyFatPct,
      activity: input.activity,
    },
  };
}

export function validateTarget({ targetWeightKg, targetDate, currentWeightKg, today = isoDate() }) {
  const errors = {};
  const target = Number(targetWeightKg);
  if (!Number.isFinite(target) || target < 30 || target > 300) {
    errors.targetWeightKg = 'Target weight must be between 30 and 300 kg.';
  }
  if (targetDate && targetDate <= today) errors.targetDate = 'Pick a date in the future.';

  // A target more than 40% away from current is almost always a typo
  // (lb entered into a kg field) rather than a plan.
  if (Number.isFinite(target) && Number.isFinite(currentWeightKg)) {
    const ratio = Math.abs(target - currentWeightKg) / currentWeightKg;
    if (ratio > 0.4) errors.targetWeightKg = 'That is more than 40% away from your current weight — check the units.';
  }
  return { errors, valid: Object.keys(errors).length === 0 };
}

/** Compact summary for the header, so the UI does not recompute it. */
export function headline(plan) {
  const { energy, macros, calibration } = plan;
  return {
    targetKcal: macros.kcal,
    proteinG: macros.proteinG,
    carbG: macros.carbG,
    fatG: macros.fatG,
    tdeeKcal: calibration.tdeeKcal,
    tdeeSource: calibration.source,
    rateKgPerWeek: energy.rateKgPerWeek,
    etaDate: energy.etaDate,
    deltaKg: energy.deltaKg,
    weeksToGoal: energy.weeksToGoal,
    adjustmentKcal: energy.adjustmentKcal,
    proteinGPerKg: round(macros.proteinG / plan.profile.weightKg, 2),
  };
}
