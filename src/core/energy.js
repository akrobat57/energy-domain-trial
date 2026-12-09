/**
 * The calorie engine: bodyweight -> BMR -> TDEE -> daily calorie target -> macros.
 *
 * Every function here is pure. Diet definitions live in diets.js and are passed
 * in, so this module has no idea what "keto" means — it only does arithmetic.
 *
 * See docs/DIETS.md for the evidence behind the constants.
 */

import { clamp, round, addDays, daysBetween, isoDate } from './units.js';

/**
 * Energy density of a change in bodyweight. The classic "3500 kcal per pound"
 * rule in metric. It overstates long-run loss (it ignores metabolic adaptation),
 * which is precisely why calibration.js re-derives expenditure from observation
 * instead of trusting this number indefinitely.
 */
export const KCAL_PER_KG = 7700;

/** FAO/WHO/UNU physical activity levels, from doubly-labelled-water studies. */
export const ACTIVITY_LEVELS = [
  { id: 'sedentary', label: 'Sedentary', multiplier: 1.2, hint: 'Desk job, little or no exercise' },
  { id: 'light', label: 'Lightly active', multiplier: 1.375, hint: 'Light exercise 1–3 days/week' },
  { id: 'moderate', label: 'Moderately active', multiplier: 1.55, hint: 'Moderate exercise 3–5 days/week' },
  { id: 'very', label: 'Very active', multiplier: 1.725, hint: 'Hard exercise 6–7 days/week' },
  { id: 'athlete', label: 'Extra active', multiplier: 1.9, hint: 'Twice-daily training or hard physical job' },
];

/** Most people overestimate this, so the app defaults one notch below "moderate". */
export const DEFAULT_ACTIVITY = 'light';

export function activityMultiplier(id) {
  return ACTIVITY_LEVELS.find((a) => a.id === id)?.multiplier ?? 1.375;
}

/** Sex constant in Mifflin-St Jeor. "other" takes the midpoint of the two. */
const SEX_OFFSET = { male: 5, female: -161, other: -78 };

/** Hard floors, below which the app refuses to set a target regardless of the math. */
const ABSOLUTE_MIN_KCAL = { male: 1500, female: 1200, other: 1350 };

/** A deficit past this fraction of TDEE costs lean mass faster than it is worth. */
const MAX_DEFICIT_FRACTION = 0.3;
const MAX_SURPLUS_FRACTION = 0.2;

/**
 * Mifflin-St Jeor. Predicts RMR within 10% for ~82% of adults — the most
 * accurate formula that needs only weight, height, age and sex.
 */
export function bmrMifflinStJeor({ sex, weightKg, heightCm, age }) {
  const offset = SEX_OFFSET[sex] ?? SEX_OFFSET.other;
  return 10 * weightKg + 6.25 * heightCm - 5 * age + offset;
}

/**
 * Katch-McArdle. Works off lean body mass, so it beats Mifflin-St Jeor for
 * lean or athletic bodies — but only when body fat % is actually measured.
 */
export function bmrKatchMcArdle({ weightKg, bodyFatPct }) {
  const leanKg = weightKg * (1 - bodyFatPct / 100);
  return 370 + 21.6 * leanKg;
}

export function leanMassKg({ weightKg, bodyFatPct }) {
  if (!isUsableBodyFat(bodyFatPct)) return null;
  return weightKg * (1 - bodyFatPct / 100);
}

function isUsableBodyFat(bodyFatPct) {
  return typeof bodyFatPct === 'number' && Number.isFinite(bodyFatPct) && bodyFatPct >= 3 && bodyFatPct <= 60;
}

/** Picks the better formula for the data available. */
export function estimateBmr(profile) {
  if (isUsableBodyFat(profile.bodyFatPct)) {
    return { kcal: bmrKatchMcArdle(profile), method: 'katch-mcardle' };
  }
  return { kcal: bmrMifflinStJeor(profile), method: 'mifflin-st-jeor' };
}

/**
 * Formula TDEE. Carries ±10–15% error — for most people that band is wider
 * than their entire deficit, which is why this is only ever a starting point.
 */
export function estimateTdee(profile) {
  const bmr = estimateBmr(profile);
  const multiplier = activityMultiplier(profile.activity);
  return {
    bmrKcal: round(bmr.kcal),
    tdeeKcal: round(bmr.kcal * multiplier),
    method: bmr.method,
    multiplier,
    uncertaintyKcal: round(bmr.kcal * multiplier * 0.125),
  };
}

/** kcal/day of imbalance -> kg/week of bodyweight change. */
export const kcalDeltaToKgPerWeek = (kcalPerDay) => (kcalPerDay * 7) / KCAL_PER_KG;

/** kg/week of bodyweight change -> kcal/day of imbalance. */
export const kgPerWeekToKcalDelta = (kgPerWeek) => (kgPerWeek * KCAL_PER_KG) / 7;

/**
 * Which rate band applies. Normally the goal's own band, but if the user picked
 * a goal that disagrees with where their target weight sits (a "lean bulk" with
 * a target 5 kg below current), the target weight wins and we say so.
 */
export function resolveRateBand(goal, direction) {
  if (direction === 0) return { minPct: 0, maxPct: 0, defaultPct: 0, mismatched: false };
  const mismatched = goal.direction !== 0 && Math.sign(goal.direction) !== Math.sign(direction);
  const band = mismatched ? FALLBACK_BANDS[direction] : goal.rate;
  return { ...band, mismatched };
}

/** Standard safe bands as a fraction of bodyweight per week (unsigned). */
export const FALLBACK_BANDS = {
  '-1': { minPct: 0.0025, maxPct: 0.01, defaultPct: 0.0075 },
  '1': { minPct: 0.00125, maxPct: 0.005, defaultPct: 0.0025 },
};

/**
 * The core planning call: given who you are, where you want to be, and by when,
 * produce a daily calorie target plus an honest account of every clamp applied.
 *
 * @param {object} args
 * @param {object} args.profile            sex, age, heightCm, weightKg, bodyFatPct, activity
 * @param {object} args.goal               a goal from diets.js
 * @param {number} args.tdeeKcal           expenditure to plan against (formula or calibrated)
 * @param {number} [args.targetWeightKg]   defaults to holding current weight
 * @param {string} [args.targetDate]       YYYY-MM-DD; when set, drives the rate
 * @param {number} [args.bmrKcal]          used for the "never eat below BMR" floor
 * @param {string} [args.today]
 */
export function planEnergy({
  profile,
  goal,
  tdeeKcal,
  targetWeightKg,
  targetDate,
  bmrKcal,
  today = isoDate(),
}) {
  const notes = [];
  const currentKg = profile.weightKg;
  const target = Number.isFinite(targetWeightKg) ? targetWeightKg : currentKg;
  const deltaKg = target - currentKg;

  // Under ~0.5 kg of separation there is nothing to plan for; hold maintenance.
  const direction = Math.abs(deltaKg) < 0.5 ? 0 : Math.sign(deltaKg);
  const band = resolveRateBand(goal, direction);
  if (band.mismatched) {
    notes.push({
      level: 'warn',
      text: `Your target weight means ${direction < 0 ? 'losing' : 'gaining'} weight, which is the opposite of the "${goal.label}" goal. Using standard ${direction < 0 ? 'fat-loss' : 'muscle-gain'} rate limits instead.`,
    });
  }

  const maxKgPerWeek = band.maxPct * currentKg;
  const minKgPerWeek = band.minPct * currentKg;

  // 1. Desired rate — from the deadline if there is one, else the goal default.
  let rateKgPerWeek;
  let requestedRate = null;
  if (direction === 0) {
    rateKgPerWeek = 0;
  } else if (targetDate) {
    const days = daysBetween(today, targetDate);
    if (days <= 0) {
      notes.push({ level: 'warn', text: 'Target date is in the past; planning at the default rate instead.' });
      rateKgPerWeek = direction * band.defaultPct * currentKg;
    } else {
      requestedRate = deltaKg / (days / 7);
      rateKgPerWeek = requestedRate;
    }
  } else {
    rateKgPerWeek = direction * band.defaultPct * currentKg;
  }

  // 2. Clamp to the safe band.
  if (direction !== 0) {
    const magnitude = clamp(Math.abs(rateKgPerWeek), minKgPerWeek, maxKgPerWeek);
    if (requestedRate !== null && Math.abs(Math.abs(requestedRate) - magnitude) > 0.005) {
      const tooFast = Math.abs(requestedRate) > magnitude;
      notes.push({
        level: tooFast ? 'warn' : 'info',
        text: tooFast
          ? `That date needs ${Math.abs(requestedRate).toFixed(2)} kg/week, above the safe limit of ${maxKgPerWeek.toFixed(2)} kg/week (${(band.maxPct * 100).toFixed(2)}% of bodyweight). Capped — see the revised date below.`
          : `That date only needs ${Math.abs(requestedRate).toFixed(2)} kg/week. Holding a minimum of ${minKgPerWeek.toFixed(2)} kg/week so the change stays measurable above scale noise.`,
      });
    }
    rateKgPerWeek = direction * magnitude;
  }

  // 3. Convert to calories and apply the deficit/surplus ceilings.
  let adjustment = kgPerWeekToKcalDelta(rateKgPerWeek);
  const maxDeficit = -tdeeKcal * MAX_DEFICIT_FRACTION;
  const maxSurplus = tdeeKcal * MAX_SURPLUS_FRACTION;
  if (adjustment < maxDeficit) {
    notes.push({
      level: 'warn',
      text: `Capped the deficit at ${Math.round(MAX_DEFICIT_FRACTION * 100)}% of maintenance (${Math.round(-maxDeficit)} kcal/day).`,
    });
    adjustment = maxDeficit;
  }
  if (adjustment > maxSurplus) {
    notes.push({
      level: 'warn',
      text: `Capped the surplus at ${Math.round(MAX_SURPLUS_FRACTION * 100)}% of maintenance (${Math.round(maxSurplus)} kcal/day). Faster gains are mostly fat.`,
    });
    adjustment = maxSurplus;
  }

  // 4. Absolute floor: never below BMR, never below the hard minimum.
  let targetKcal = tdeeKcal + adjustment;
  const floor = Math.max(ABSOLUTE_MIN_KCAL[profile.sex] ?? ABSOLUTE_MIN_KCAL.other, bmrKcal ?? 0);
  if (targetKcal < floor) {
    notes.push({
      level: 'warn',
      text: `Raised to ${Math.round(floor)} kcal — the floor is your BMR (${Math.round(bmrKcal ?? 0)} kcal), since eating below it long-term is not something this app will plan for.`,
    });
    targetKcal = floor;
    adjustment = targetKcal - tdeeKcal;
  }

  // 5. Re-derive the achievable rate from the calories that survived the clamps.
  const achievableRate = kcalDeltaToKgPerWeek(adjustment);
  const weeksToGoal = achievableRate === 0 || direction === 0 ? null : deltaKg / achievableRate;
  const etaDate = weeksToGoal && weeksToGoal > 0 ? addDays(today, Math.ceil(weeksToGoal * 7)) : null;

  return {
    tdeeKcal: round(tdeeKcal),
    targetKcal: round(targetKcal),
    adjustmentKcal: round(adjustment),
    direction,
    currentWeightKg: round(currentKg, 1),
    targetWeightKg: round(target, 1),
    deltaKg: round(deltaKg, 1),
    rateKgPerWeek: round(achievableRate, 3),
    ratePctPerWeek: round((Math.abs(achievableRate) / currentKg) * 100, 2),
    weeksToGoal: weeksToGoal === null ? null : round(weeksToGoal, 1),
    etaDate,
    notes,
  };
}

/**
 * Macro split. Protein is set per kg of bodyweight and fat gets a floor;
 * carbohydrate absorbs whatever is left. Percent-of-calories splits break down
 * at low calorie levels, which is exactly when protein matters most.
 */
export function macroTargets({ kcal, profile, goal, pattern = {} }) {
  const weightKg = profile.weightKg;
  const lean = leanMassKg(profile);

  // For protein, scale off lean mass when body fat is high — a 130 kg person at
  // 40% fat does not need 2.2 g/kg of total bodyweight. Treating them as if they
  // carried 25% fat is the standard adjustment.
  const referenceKg = lean ? Math.min(weightKg, lean / 0.75) : weightKg;

  const proteinGPerKg = pattern.proteinGPerKg ?? goal.proteinGPerKg;
  let proteinG = proteinGPerKg * referenceKg;

  const fatFloorG = (pattern.minFatGPerKg ?? goal.minFatGPerKg) * referenceKg;
  let fatG = pattern.fatPctKcal ? (pattern.fatPctKcal * kcal) / 9 : fatFloorG;
  fatG = Math.max(fatG, fatFloorG);

  let carbG = (kcal - proteinG * 4 - fatG * 9) / 4;

  const fiberPer1000 = pattern.fiberGPer1000Kcal ?? 14;
  const fiberG = (kcal / 1000) * fiberPer1000;

  // Hard carbohydrate ceilings (keto, low-carb) spill their calories into fat.
  let maxCarbG = pattern.maxCarbG ?? (pattern.maxCarbPctKcal ? (pattern.maxCarbPctKcal * kcal) / 4 : null);

  // Low-carb ceilings are specified in *net* carbs — "20–50 g on keto" has
  // always meant net. Fibre is carbohydrate the body does not extract energy
  // from, so it rides on top of the ceiling rather than competing for it.
  if (maxCarbG != null && pattern.carbTargetIsNet) maxCarbG += fiberG;

  if (maxCarbG != null && carbG > maxCarbG) {
    carbG = maxCarbG;
    fatG = (kcal - proteinG * 4 - carbG * 4) / 9;
  }

  // Not enough calories to cover protein + fat: give up fat down to the floor,
  // then trim protein. Carbs are already at zero by this point.
  if (carbG < 0) {
    carbG = 0;
    const overshootKcal = proteinG * 4 + fatG * 9 - kcal;
    const fatGiveG = Math.min(overshootKcal / 9, Math.max(0, fatG - fatFloorG));
    fatG -= fatGiveG;
    const stillOver = proteinG * 4 + fatG * 9 - kcal;
    if (stillOver > 0) proteinG -= stillOver / 4;
  }

  return {
    kcal: round(kcal),
    proteinG: round(proteinG),
    carbG: round(carbG),
    netCarbG: round(Math.max(0, carbG - fiberG)),
    fatG: round(fatG),
    fiberG: round(fiberG),
    carbTargetIsNet: Boolean(pattern.carbTargetIsNet),
    proteinGPerKg: round(proteinG / weightKg, 2),
    proteinPct: round(((proteinG * 4) / kcal) * 100),
    carbPct: round(((carbG * 4) / kcal) * 100),
    fatPct: round(((fatG * 9) / kcal) * 100),
    sodiumMaxMg: pattern.sodiumMaxMg ?? null,
  };
}

/** kcal implied by a macro triple — used to verify plans add up. */
export const macroKcal = ({ proteinG = 0, carbG = 0, fatG = 0 }) => proteinG * 4 + carbG * 4 + fatG * 9;

/**
 * Weekly weight projection for the progress chart. Recomputes the rate as
 * weight changes, so the curve flattens realistically instead of running
 * linearly off the bottom of the chart.
 */
export function projectTrajectory({ startWeightKg, targetWeightKg, adjustmentKcal, tdeeKcal, weeks = 26, startDate = isoDate() }) {
  const points = [];
  let weight = startWeightKg;
  const direction = Math.sign(targetWeightKg - startWeightKg);

  for (let week = 0; week <= weeks; week += 1) {
    points.push({ date: addDays(startDate, week * 7), week, weightKg: round(weight, 2) });
    if (direction !== 0 && (weight - targetWeightKg) * direction >= 0) break;

    // Expenditure tracks bodyweight: as you shrink, so does maintenance, so a
    // fixed calorie intake yields a shrinking deficit.
    const scaledTdee = tdeeKcal * (weight / startWeightKg);
    const intake = tdeeKcal + adjustmentKcal;
    const weeklyChange = kcalDeltaToKgPerWeek(intake - scaledTdee);
    if (Math.abs(weeklyChange) < 0.001) break;
    weight += weeklyChange;
  }
  return points;
}
