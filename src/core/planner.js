/**
 * Meal plan generation.
 *
 * Two stages, deliberately separated:
 *
 *   1. SELECTION  pick which foods appear, honouring the pattern's rules,
 *                 weekly limits and variety. Discrete, stochastic, seeded.
 *   2. PORTIONING solve how much of each to eat so the meal hits its macro
 *                 targets. Continuous, deterministic, convex.
 *
 * Doing it in one step is what makes naive planners produce "300 g of olive oil"
 * — the portion solver needs bounds, and bounds only make sense once you know
 * what the food is.
 */

import { getTiming, getPattern } from './diets.js';
import { FOODS, candidates, nutritionFor, sumNutrition, emptyNutrition } from './foods.js';
import { round, clamp } from './units.js';

// ---------------------------------------------------------------------------
// Seeded randomness — so a plan can be regenerated identically, and a "shuffle"
// button produces a different plan rather than a different universe each render.
// ---------------------------------------------------------------------------

function hashSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i += 1) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates, so the shuffle is uniform and driven by the seeded rng. */
function shuffle(items, rng) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function weightedPick(rng, items, weightOf) {
  const weights = items.map(weightOf);
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return items[Math.floor(rng() * items.length)];
  let r = rng() * total;
  for (let i = 0; i < items.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

// ---------------------------------------------------------------------------
// Meal templates — the shape of a meal, before any specific food is chosen
// ---------------------------------------------------------------------------

const TEMPLATES = {
  breakfast: [
    { id: 'porridge', name: 'Porridge bowl', slots: ['breakfast', 'fruit', 'fat'] },
    { id: 'eggs', name: 'Eggs & greens', slots: ['protein', 'carb', 'vegetable'] },
    { id: 'yogurt', name: 'Yogurt bowl', slots: ['protein', 'fruit', 'fat'] },
    { id: 'savoury', name: 'Savoury plate', slots: ['protein', 'vegetable', 'carb', 'fat'] },
  ],
  main: [
    { id: 'plate', name: 'Classic plate', slots: ['protein', 'carb', 'vegetable', 'fat'] },
    { id: 'bowl', name: 'Grain bowl', slots: ['protein', 'carb', 'vegetable', 'vegetable', 'fat'] },
    { id: 'salad', name: 'Big salad', slots: ['protein', 'vegetable', 'vegetable', 'fat', 'carb'] },
    { id: 'stirfry', name: 'Stir-fry', slots: ['protein', 'vegetable', 'vegetable', 'carb', 'fat'] },
  ],
  snack: [
    { id: 'single', name: 'Snack', slots: ['snack'] },
    { id: 'pair', name: 'Snack', slots: ['snack', 'fruit'] },
    { id: 'protein-snack', name: 'Protein snack', slots: ['protein', 'fruit'] },
  ],
};

function templateGroup(mealId) {
  if (mealId === 'breakfast') return 'breakfast';
  if (mealId.startsWith('snack')) return 'snack';
  return 'main';
}

/** minWeekly constraints name a tag; this is the slot role that can satisfy it. */
const ROLE_FOR_TAG = {
  fish: 'protein',
  'fatty-fish': 'protein',
  'leafy-green': 'vegetable',
  berry: 'fruit',
  legume: 'protein',
};

// ---------------------------------------------------------------------------
// Portioning: bounded coordinate descent on a convex quadratic
// ---------------------------------------------------------------------------

/**
 * Every macro error is measured in calories, not grams.
 *
 * This matters more than it looks. Normalising each macro by its own gram
 * target means a keto meal with an 8 g carb target treats a 4 g carb overshoot
 * as a 50% error, while a 200 kcal miss on a 700 kcal meal is only 28% — so the
 * solver starves the entire meal to dodge a rounding error's worth of carbs.
 * Converting grams to calories first puts all four terms in the same units and
 * the pathology disappears.
 */
const KCAL_PER_G = { kcal: 1, proteinG: 4, carbG: 4, fatG: 9 };

/**
 * Choose grams for each food so the meal hits its macro targets.
 *
 * Minimises a weighted sum of squared calorie-space errors subject to each
 * food's portion bounds. The objective is convex and each coordinate's optimum
 * has a closed form, so cyclic coordinate descent converges in a few sweeps —
 * no solver dependency, and fully deterministic.
 *
 * Protein is weighted heaviest: missing it has real consequences for the goal,
 * whereas the carb/fat split is mostly preference.
 */
export function solvePortions(foods, target, { sweeps = 80 } = {}) {
  if (!foods.length) return [];

  const macros = ['kcal', 'proteinG', 'carbG', 'fatG'];
  const weights = { kcal: 1.0, proteinG: 1.4, carbG: 0.5, fatG: 0.5 };

  // Contribution of 1 g of each food to each macro.
  const coef = foods.map((f) => ({
    kcal: f.per100g.kcal / 100,
    proteinG: f.per100g.protein / 100,
    carbG: f.per100g.carb / 100,
    fatG: f.per100g.fat / 100,
  }));

  // Common scale for every term: the meal's calorie size.
  const scale = Math.max(target.kcal ?? 0, 100) ** 2;

  // Start from each food's natural serving size, clamped into bounds.
  const grams = foods.map((f) => clamp(f.serving.g, f.bounds.min, f.bounds.max));

  for (let sweep = 0; sweep < sweeps; sweep += 1) {
    let maxDelta = 0;
    for (let i = 0; i < foods.length; i += 1) {
      // Totals contributed by every other food.
      const rest = {};
      for (const m of macros) {
        let sum = 0;
        for (let j = 0; j < foods.length; j += 1) if (j !== i) sum += coef[j][m] * grams[j];
        rest[m] = sum;
      }

      let numerator = 0;
      let denominator = 0;
      for (const m of macros) {
        // Convert this macro's gram-space coefficient into calorie space.
        const c = coef[i][m] * KCAL_PER_G[m];
        if (c === 0) continue;
        const w = weights[m] / scale;
        numerator += w * c * (((target[m] ?? 0) - rest[m]) * KCAL_PER_G[m]);
        denominator += w * c * c;
      }

      const next = denominator === 0 ? grams[i] : clamp(numerator / denominator, foods[i].bounds.min, foods[i].bounds.max);
      maxDelta = Math.max(maxDelta, Math.abs(next - grams[i]));
      grams[i] = next;
    }
    if (maxDelta < 0.25) break;
  }

  return grams.map((g, i) => ({ food: foods[i], grams: roundPortion(g) }));
}

/** Total calories of a set of solved portions. */
function portionKcal(portions) {
  return portions.reduce((a, p) => a + (p.food.per100g.kcal * p.grams) / 100, 0);
}

/** Total protein of a set of solved portions. */
function portionProtein(portions) {
  return portions.reduce((a, p) => a + (p.food.per100g.protein * p.grams) / 100, 0);
}

const atMax = (p) => p.grams >= p.food.bounds.max - 2;
const atMin = (p) => p.grams <= p.food.bounds.min + 1;

/** Portions people can actually measure: 5 g steps for bulk, 1 g for oils. */
function roundPortion(g) {
  if (g < 25) return Math.max(1, Math.round(g));
  if (g < 60) return Math.round(g / 2) * 2;
  return Math.round(g / 5) * 5;
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

/**
 * Score a food for selection. Pattern emphasis pulls foods in; recent use pushes
 * them out, which is the whole of the variety mechanism.
 *
 * `proteinDemand` is the share of the meal's calories that must come from
 * protein. It gates the protein slot: a 2.2 g/kg cut needs ~36% of calories
 * from protein, which lentils (31% of their own calories, but only 116 kcal per
 * 100 g) cannot carry — the portion solver hits the bounds long before the
 * target. Without this gate a plant-emphasising pattern picks a legume anchor
 * and lands 38% short on protein while overshooting carbs.
 */
function scoreFood(food, pattern, usage, proteinDemand = 0) {
  let score = 1;
  const emphasized = (pattern.emphasize ?? []).filter((tag) => food.tags.includes(tag)).length;
  score *= 1 + emphasized * 0.8;
  if (pattern.maxEnergyDensity && food.energyDensity <= pattern.maxEnergyDensity) score *= 1.3;

  if (proteinDemand > 0 && food.roles.includes('protein') && food.per100g.kcal > 0) {
    const supply = (food.per100g.protein * 4) / food.per100g.kcal;
    const ratio = supply / proteinDemand;
    // Asymmetric: falling short is punished hard, exceeding is only mildly
    // rewarded, since surplus protein density is easy to dilute with carbs or fat.
    score *= ratio >= 1 ? 1 + 0.3 * Math.min(ratio - 1, 2) : ratio ** 2.5;
  }

  const used = usage.get(food.id) ?? 0;
  score /= 1 + used * 2.5;
  return score;
}

/** Share of a meal's calories that has to arrive as protein. */
const proteinDemandOf = (mealTarget) =>
  mealTarget?.kcal > 0 ? ((mealTarget.proteinG ?? 0) * 4) / mealTarget.kcal : 0;

/**
 * Foods still permitted today given the pattern's per-week day limits
 * (Mediterranean's "red meat at most once a week", flexitarian's "meat 3 days").
 *
 * The limits count *days*, not servings: `weekTagDays` holds how many previous
 * days used each tag, and `dayTagCounts` says whether today already has. A day
 * that already spent its red-meat allowance can keep using it at dinner —
 * spending it twice in one day still costs one day.
 */
function limitFilter(pattern, dayTagCounts, weekTagDays) {
  const limits = pattern.limitDays ?? {};
  return (food) => {
    for (const [tag, maxDays] of Object.entries(limits)) {
      if (!food.tags.includes(tag)) continue;
      if (dayTagCounts.has(tag)) continue; // today is already counted against the limit
      if ((weekTagDays.get(tag) ?? 0) >= maxDays) return false;
    }
    return true;
  };
}

/** One food for one slot, or null when the pattern leaves the slot unfillable. */
function pickOne({ role, pattern, rng, usage, dayTagCounts, weekTagDays, excludeIds, requireTag, proteinDemand = 0 }) {
  const allowed = limitFilter(pattern, dayTagCounts, weekTagDays);
  let pool = candidates(pattern, role, (f) => allowed(f) && !excludeIds.has(f.id));
  if (requireTag) {
    const forced = pool.filter((f) => f.tags.includes(requireTag));
    if (!forced.length) return null;
    pool = forced;
  }
  if (!pool.length) return null;
  return weightedPick(rng, pool, (f) => scoreFood(f, pattern, usage, proteinDemand));
}

function pickFoodsForMeal({ template, pattern, rng, usage, dayTagCounts, weekTagDays, forcedTag, proteinDemand = 0 }) {
  const chosen = [];
  const chosenIds = new Set();
  let forced = forcedTag ?? null;

  for (const role of template.slots) {
    // A forced weekly requirement (fish twice a week) claims the first slot of
    // the matching role, then releases.
    const requireTag = forced && ROLE_FOR_TAG[forced] === role ? forced : null;
    const food =
      (requireTag && pickOne({ role, pattern, rng, usage, dayTagCounts, weekTagDays, excludeIds: chosenIds, requireTag, proteinDemand })) ||
      pickOne({ role, pattern, rng, usage, dayTagCounts, weekTagDays, excludeIds: chosenIds, proteinDemand });

    if (!food) continue; // pattern leaves this slot unfillable (keto carbs) — drop it
    if (requireTag && food.tags.includes(requireTag)) forced = null;
    chosen.push(food);
    chosenIds.add(food.id);
  }
  return chosen;
}

const MAX_ITEMS = 9;
const FIT_TOLERANCE = 0.07;

/**
 * When a meal is short on calories, add a food that fills the macro it is
 * actually short of. A fixed role order gets this badly wrong on restrictive
 * patterns: keto has no carb candidates, so a carb-first order falls through to
 * protein and a 144 g protein target ends up at 217 g. Ranking by shortfall
 * puts fat first for keto, which is what a keto meal is short of.
 */
function growRoles(portions, mealTarget) {
  const totals = portions.reduce(
    (a, p) => {
      const s = p.grams / 100;
      return {
        proteinG: a.proteinG + p.food.per100g.protein * s,
        carbG: a.carbG + p.food.per100g.carb * s,
        fatG: a.fatG + p.food.per100g.fat * s,
      };
    },
    { proteinG: 0, carbG: 0, fatG: 0 },
  );

  // Rank by shortfall expressed in calories, so the three are comparable.
  const shortfalls = [
    { role: 'protein', kcal: ((mealTarget.proteinG ?? 0) - totals.proteinG) * 4 },
    { role: 'carb', kcal: ((mealTarget.carbG ?? 0) - totals.carbG) * 4 },
    { role: 'fat', kcal: ((mealTarget.fatG ?? 0) - totals.fatG) * 9 },
  ].sort((a, b) => b.kcal - a.kcal);

  return [...shortfalls.map((s) => s.role), 'vegetable'];
}

/**
 * Resize the meal until it can actually hold its calorie target.
 *
 * A template is a fixed number of slots, but portion bounds cap how much those
 * slots can carry — one OMAD meal cannot reach 2,600 kcal from four bounded
 * portions, and a 120 kcal snack cannot go below the minimum portions of three.
 * So the item count is not fixed: add a food when short, drop one when over,
 * re-solving each time, and keep whichever attempt landed closest.
 */
function fitToCapacity({ foods, mealTarget, pattern, rng, usage, dayTagCounts, weekTagDays }) {
  let current = [...foods];
  let portions = solvePortions(current, mealTarget);
  const target = Math.max(mealTarget.kcal, 1);
  const proteinTarget = Math.max(mealTarget.proteinG ?? 0, 1);

  // Score on calories *and* protein. Calories alone would call a meal finished
  // while it sat 38% short on protein — which is the miss that actually costs
  // you muscle on a cut.
  const errorOf = (p) =>
    Math.abs(portionKcal(p) - target) / target + 1.2 * (Math.abs(portionProtein(p) - proteinTarget) / proteinTarget);

  let best = { portions, error: errorOf(portions) };
  let lastAction = null;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const kcal = portionKcal(portions);
    const proteinShort = portionProtein(portions) < proteinTarget * 0.85;
    const short = kcal < target * (1 - FIT_TOLERANCE) || proteinShort;
    // A meal short on protein is never "over" — it needs a swap, not a trim.
    const over = !proteinShort && kcal > target * (1 + FIT_TOLERANCE);

    // Stop on a direction flip — otherwise add/remove can oscillate forever.
    if (short && lastAction === 'remove') break;
    if (over && lastAction === 'add') break;

    if (short && current.length < MAX_ITEMS) {
      const excludeIds = new Set(current.map((f) => f.id));
      let added = null;
      for (const role of growRoles(portions, mealTarget)) {
        added = pickOne({ role, pattern, rng, usage, dayTagCounts, weekTagDays, excludeIds, proteinDemand: proteinDemandOf(mealTarget) });
        if (added) break;
      }
      if (!added) break;
      current.push(added);
      lastAction = 'add';
    } else if (over && current.length > 1) {
      // Drop the biggest calorie contributor, but never the last protein source.
      const proteinCount = current.filter((f) => f.roles.includes('protein')).length;
      const removable = portions.filter((p) => !(p.food.roles.includes('protein') && proteinCount <= 1));
      if (!removable.length) break;
      const worst = removable.reduce((a, b) => ((b.food.per100g.kcal * b.grams) > (a.food.per100g.kcal * a.grams) ? b : a));
      current = current.filter((f) => f.id !== worst.food.id);
      lastAction = 'remove';
    } else {
      break;
    }

    portions = solvePortions(current, mealTarget);
    const error = errorOf(portions);
    if (error < best.error) best = { portions, error };
  }

  return best.portions;
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

/**
 * Split daily macro targets across the day's meals. Protein is distributed more
 * evenly than calories (it is the macro where per-meal distribution matters);
 * carbs and fat absorb whatever calories are left in each meal, in the same
 * ratio as the daily split.
 */
export function splitTargets(dailyTargets, timing) {
  const dailyRestKcal = dailyTargets.carbG * 4 + dailyTargets.fatG * 9;
  const carbShare = dailyRestKcal > 0 ? (dailyTargets.carbG * 4) / dailyRestKcal : 0;

  return timing.meals.map((meal) => {
    const kcal = dailyTargets.kcal * meal.kcalPct;
    const proteinG = dailyTargets.proteinG * meal.proteinPct;
    const restKcal = Math.max(0, kcal - proteinG * 4);
    return {
      id: meal.id,
      label: meal.label,
      kcal,
      proteinG,
      carbG: (restKcal * carbShare) / 4,
      fatG: (restKcal * (1 - carbShare)) / 9,
    };
  });
}

function buildMeal({ mealTarget, pattern, rng, usage, dayTagCounts, weekTagDays, forcedTag }) {
  const group = templateGroup(mealTarget.id);
  const template = TEMPLATES[group][Math.floor(rng() * TEMPLATES[group].length)];
  const foods = pickFoodsForMeal({ template, pattern, rng, usage, dayTagCounts, weekTagDays, forcedTag, proteinDemand: proteinDemandOf(mealTarget) });
  const portions = fitToCapacity({ foods, mealTarget, pattern, rng, usage, dayTagCounts, weekTagDays });

  const items = portions
    .filter((p) => p.grams > 0)
    .map((p) => ({
      foodId: p.food.id,
      name: p.food.name,
      grams: p.grams,
      servingLabel: p.food.serving.label,
      servings: round(p.grams / p.food.serving.g, 1),
      nutrition: roundNutrition(nutritionFor(p.food, p.grams)),
      tags: p.food.tags,
      group: p.food.group,
    }));

  // Book-keeping for variety and weekly limits.
  for (const p of portions) {
    usage.set(p.food.id, (usage.get(p.food.id) ?? 0) + 1);
    for (const tag of p.food.tags) dayTagCounts.set(tag, (dayTagCounts.get(tag) ?? 0) + 1);
  }

  return {
    id: mealTarget.id,
    label: mealTarget.label,
    templateName: template.name,
    target: roundNutrition({ ...mealTarget, fiberG: 0, sodiumMg: 0 }),
    items,
    totals: roundNutrition(sumNutrition(items.map((i) => i.nutrition))),
  };
}

function roundNutrition(n) {
  const carbG = round(n.carbG ?? 0);
  const fiberG = round(n.fiberG ?? 0);
  return {
    kcal: round(n.kcal ?? 0),
    proteinG: round(n.proteinG ?? 0),
    carbG,
    netCarbG: n.netCarbG != null ? round(n.netCarbG) : Math.max(0, carbG - fiberG),
    fatG: round(n.fatG ?? 0),
    fiberG,
    sodiumMg: round(n.sodiumMg ?? 0),
  };
}

/**
 * One day's meals.
 *
 * `usage` and `weekTagDays` are carried in from the week so a day knows what
 * the rest of the week has already eaten. Called standalone, a day simply
 * starts from a clean slate.
 */
export function generateDay({
  dailyTargets,
  patternId,
  timingId,
  seed = 'day',
  usage = new Map(),
  weekTagDays = new Map(),
  forcedTags = [],
}) {
  const pattern = getPattern(patternId);
  const timing = getTiming(timingId);
  const rng = mulberry32(hashSeed(seed));
  const dayTagCounts = new Map();
  const mealTargets = splitTargets(dailyTargets, timing);
  const pending = [...forcedTags];

  const meals = mealTargets.map((mealTarget) => {
    // Hand any outstanding weekly requirement to the first meal whose template
    // can host it.
    const forcedTag = pending.length && templateGroup(mealTarget.id) !== 'snack' ? pending[0] : null;
    const meal = buildMeal({ mealTarget, pattern, rng, usage, dayTagCounts, weekTagDays, forcedTag });
    if (forcedTag && meal.items.some((i) => i.tags.includes(forcedTag))) pending.shift();
    return meal;
  });

  const totals = roundNutrition(sumNutrition(meals.flatMap((m) => m.items.map((i) => i.nutrition))));
  return { meals, totals, dayTags: [...dayTagCounts.keys()], unmetForcedTags: pending };
}

/**
 * A week of meals.
 *
 * Weekly minimums (Mediterranean's two fish meals, MIND's six days of leafy
 * greens) are assigned to specific days up front rather than hoped for, because
 * a purely greedy day-by-day selection satisfies them only by luck.
 */
export function generateWeek({ dailyTargets, patternId, timingId, seed = 'week', days = 7, startDate }) {
  const pattern = getPattern(patternId);
  const rng = mulberry32(hashSeed(`${seed}:schedule`));

  // Spread each weekly requirement across distinct days.
  const schedule = Array.from({ length: days }, () => []);
  for (const [tag, count] of Object.entries(pattern.minWeekly ?? {})) {
    for (const d of shuffle([...Array(days).keys()], rng).slice(0, Math.min(count, days))) {
      schedule[d].push(tag);
    }
  }

  const usage = new Map();
  // How many days so far have used each tag — this is what per-week limits
  // like "red meat at most once" are counted against.
  const weekTagDays = new Map();
  const plan = [];

  for (let d = 0; d < days; d += 1) {
    // Decay usage so a food used on Monday is fair game again by Thursday.
    for (const [id, count] of usage) {
      if (count <= 0.25) usage.delete(id);
      else usage.set(id, count * 0.55);
    }
    const day = generateDay({
      dailyTargets,
      patternId,
      timingId,
      seed: `${seed}:day${d}`,
      usage,
      weekTagDays,
      forcedTags: schedule[d],
    });
    for (const tag of day.dayTags) weekTagDays.set(tag, (weekTagDays.get(tag) ?? 0) + 1);
    plan.push({ dayIndex: d, date: startDate ? addDaysLocal(startDate, d) : null, ...day });
  }

  return {
    days: plan,
    accuracy: planAccuracy(plan, dailyTargets),
    shoppingList: shoppingList(plan),
    unmet: plan.flatMap((d) => d.unmetForcedTags),
  };
}

function addDaysLocal(iso, days) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

/** How close the generated plan lands to target, averaged over the week. */
export function planAccuracy(days, dailyTargets) {
  if (!days.length) return null;
  const mean = (fn) => days.reduce((a, d) => a + fn(d), 0) / days.length;
  const pctErr = (actual, target) => (target > 0 ? ((actual - target) / target) * 100 : 0);

  return {
    kcal: round(mean((d) => d.totals.kcal)),
    proteinG: round(mean((d) => d.totals.proteinG)),
    carbG: round(mean((d) => d.totals.carbG)),
    fatG: round(mean((d) => d.totals.fatG)),
    fiberG: round(mean((d) => d.totals.fiberG)),
    sodiumMg: round(mean((d) => d.totals.sodiumMg)),
    kcalErrorPct: round(pctErr(mean((d) => d.totals.kcal), dailyTargets.kcal), 1),
    proteinErrorPct: round(pctErr(mean((d) => d.totals.proteinG), dailyTargets.proteinG), 1),
    carbErrorPct: round(pctErr(mean((d) => d.totals.carbG), dailyTargets.carbG), 1),
    fatErrorPct: round(pctErr(mean((d) => d.totals.fatG), dailyTargets.fatG), 1),
  };
}

/** Aggregate every portion in the plan into one shopping list, by food group. */
export function shoppingList(days) {
  const totals = new Map();
  for (const day of days) {
    for (const meal of day.meals) {
      for (const item of meal.items) {
        const existing = totals.get(item.foodId);
        if (existing) existing.grams += item.grams;
        else totals.set(item.foodId, { foodId: item.foodId, name: item.name, group: item.group, grams: item.grams });
      }
    }
  }
  const byGroup = new Map();
  for (const entry of totals.values()) {
    entry.grams = Math.round(entry.grams);
    entry.kg = round(entry.grams / 1000, 2);
    if (!byGroup.has(entry.group)) byGroup.set(entry.group, []);
    byGroup.get(entry.group).push(entry);
  }
  return [...byGroup.entries()]
    .map(([group, items]) => ({ group, items: items.sort((a, b) => b.grams - a.grams) }))
    .sort((a, b) => a.group.localeCompare(b.group));
}

/**
 * Swap one item for an alternative that fills the same role, re-solving the
 * meal's portions so the macros still land. This is the "I don't like salmon"
 * button.
 */
export function swapItem({ meal, mealTarget, foodId, patternId, seed = 'swap' }) {
  const pattern = getPattern(patternId);
  const target = FOODS.find((f) => f.id === foodId);
  if (!target) return meal;

  const role = target.roles[0];
  const keepIds = new Set(meal.items.map((i) => i.foodId));
  const pool = candidates(pattern, role, (f) => !keepIds.has(f.id));
  if (!pool.length) return meal;

  const rng = mulberry32(hashSeed(`${seed}:${foodId}:${meal.id}`));
  const replacement = weightedPick(rng, pool, (f) => scoreFood(f, pattern, new Map()));

  const foods = meal.items.map((i) => (i.foodId === foodId ? replacement : FOODS.find((f) => f.id === i.foodId)));
  const portions = solvePortions(foods, mealTarget ?? meal.target);
  const items = portions.map((p) => ({
    foodId: p.food.id,
    name: p.food.name,
    grams: p.grams,
    servingLabel: p.food.serving.label,
    servings: round(p.grams / p.food.serving.g, 1),
    nutrition: roundNutrition(nutritionFor(p.food, p.grams)),
    tags: p.food.tags,
    group: p.food.group,
  }));

  return { ...meal, items, totals: roundNutrition(sumNutrition(items.map((i) => i.nutrition))) };
}

export { emptyNutrition };
