/**
 * The diet registry.
 *
 * Three orthogonal axes rather than one flat list of "diets":
 *
 *   GOAL     how many calories, and the macro split   (cut / lean bulk / recomp …)
 *   PATTERN  which foods, and quality constraints     (Mediterranean / keto / vegan …)
 *   TIMING   how the day is divided into meals        (3 meals / 16:8 …)
 *
 * "Build muscle" says nothing about whether you eat fish or tofu, and
 * "Mediterranean" works in a deficit or a surplus. Keeping them separate turns
 * ~20 definitions into ~190 usable combinations. See docs/DIETS.md.
 */

import { FALLBACK_BANDS } from './energy.js';

// ---------------------------------------------------------------------------
// Axis 1: goals — the energy strategy
// ---------------------------------------------------------------------------

export const GOALS = [
  {
    id: 'cut',
    label: 'Cut',
    tagline: 'Lose fat, hold onto muscle',
    direction: -1,
    rate: FALLBACK_BANDS['-1'],
    proteinGPerKg: 2.2,
    minFatGPerKg: 0.6,
    blurb:
      'A moderate deficit at 0.5–1% of bodyweight per week. Protein runs higher than in a bulk — during a deficit it is defending existing muscle against a catabolic backdrop.',
    evidence: 'ACSM puts 0.5–1.0%/week as the target for most people; faster costs lean mass and training quality.',
  },
  {
    id: 'aggressive_cut',
    label: 'Aggressive cut',
    tagline: 'Faster fat loss, for higher starting body fat',
    direction: -1,
    rate: { minPct: 0.0075, maxPct: 0.015, defaultPct: 0.0115 },
    proteinGPerKg: 2.4,
    minFatGPerKg: 0.6,
    blurb:
      'Up to 1.5% of bodyweight per week. Only appropriate at higher body fat or for a short mini-cut — expect training performance to suffer.',
    evidence: 'At 2.4 g/kg protein with intense training, lean mass was preserved (and even gained) in a ~40% deficit.',
    warn: 'Not for lean individuals. If you are already under ~15% (men) or ~25% (women) body fat, use a standard cut.',
  },
  {
    id: 'lean_bulk',
    label: 'Lean bulk',
    tagline: 'Build muscle, minimise fat gain',
    direction: 1,
    rate: FALLBACK_BANDS['1'],
    proteinGPerKg: 2.0,
    minFatGPerKg: 0.8,
    blurb:
      'A small surplus, roughly +10% over maintenance. Gaining faster than ~0.5% of bodyweight per month is mostly fat — the muscle-building machinery has a speed limit that extra calories cannot raise.',
    evidence: 'Protein benefits for hypertrophy plateau around 1.62 g/kg across 49 RCTs; 2.0 g/kg leaves headroom for logging error.',
  },
  {
    id: 'recomp',
    label: 'Recomposition',
    tagline: 'Hold weight, shift composition',
    direction: 0,
    rate: { minPct: 0, maxPct: 0, defaultPct: 0 },
    proteinGPerKg: 2.0,
    minFatGPerKg: 0.8,
    blurb:
      'Maintenance calories with high protein and hard training, trading fat for muscle at roughly constant bodyweight. Slow, and the scale will barely move — judge it by the mirror, the tape, and your lifts.',
    evidence: 'Works best for newer trainees, those returning after a layoff, or anyone with fat to spare.',
  },
  {
    id: 'maintain',
    label: 'Maintain',
    tagline: 'Stay where you are',
    direction: 0,
    rate: { minPct: 0, maxPct: 0, defaultPct: 0 },
    proteinGPerKg: 1.6,
    minFatGPerKg: 0.8,
    blurb: 'Eat at maintenance. Useful as a diet break between cuts, or once you have arrived at your target.',
    evidence: null,
  },
];

// ---------------------------------------------------------------------------
// Axis 2: patterns — the food rules
//
//   exclude    tags a food must not carry
//   limitDays  tag -> max days per week a food carrying it may appear
//   emphasize  tags that get a scoring bonus during meal selection
//   servings   DASH-style daily targets, scaled to calorie level
// ---------------------------------------------------------------------------

export const PATTERNS = [
  {
    id: 'balanced',
    label: 'Balanced',
    family: 'flexible',
    tagline: 'No restrictions',
    blurb: 'No food is off the table. The goal engine sets calories and macros; you choose what fills them.',
    exclude: [],
    emphasize: ['whole-grain', 'vegetable', 'fruit', 'lean-protein'],
  },
  {
    id: 'mediterranean',
    label: 'Mediterranean',
    family: 'whole-food',
    tagline: 'Ranked #1 diet overall for 2026',
    blurb:
      'Olive oil as the primary fat, fish at least twice a week, legumes and whole grains daily, red meat occasional. Famously unprescriptive about portions — which is exactly why it pairs well with a calorie layer on top.',
    fatPctKcal: 0.38,
    exclude: ['ultra-processed'],
    limitDays: { 'red-meat': 1 },
    emphasize: ['olive-oil', 'fish', 'legume', 'vegetable', 'whole-grain', 'nut'],
    minWeekly: { fish: 2 },
  },
  {
    id: 'dash',
    label: 'DASH',
    family: 'whole-food',
    tagline: '#1 for heart health, built to lower blood pressure',
    blurb:
      'The prescriptive counterpart to Mediterranean: explicit daily servings per food group and a firm sodium ceiling. Servings below are scaled to your calorie target.',
    sodiumMaxMg: 2300,
    exclude: ['ultra-processed'],
    limitDays: { 'red-meat': 2 },
    emphasize: ['vegetable', 'fruit', 'low-fat-dairy', 'whole-grain', 'legume'],
    // Servings per day at a 2000 kcal reference, scaled linearly from there.
    servings: {
      grains: { perDay: 7, unit: 'servings of whole grains' },
      vegetables: { perDay: 4.5, unit: 'servings' },
      fruits: { perDay: 4.5, unit: 'servings' },
      dairy: { perDay: 2.5, unit: 'servings of low-fat dairy' },
      protein: { perDay: 2, unit: 'servings (≤6 oz total) of lean meat, poultry or fish' },
      'nuts-seeds-legumes': { perWeek: 4.5, unit: 'servings' },
    },
  },
  {
    id: 'mind',
    label: 'MIND',
    family: 'whole-food',
    tagline: 'Mediterranean + DASH, tuned for brain health',
    blurb:
      'A hybrid that keeps the Mediterranean structure but adds explicit daily leafy greens and near-daily berries, and is stricter about fried food and butter.',
    fatPctKcal: 0.35,
    exclude: ['ultra-processed', 'fried'],
    limitDays: { 'red-meat': 1, butter: 1 },
    emphasize: ['leafy-green', 'berry', 'olive-oil', 'nut', 'fish', 'legume', 'whole-grain'],
    minWeekly: { 'leafy-green': 6, berry: 2 },
  },
  {
    id: 'volumetrics',
    label: 'Volumetrics',
    family: 'flexible',
    tagline: 'Big portions, low energy density',
    blurb:
      'Selects by calories per gram rather than banning anything. Water- and fibre-rich foods let the plate stay full while the calorie total stays where you need it — the most direct answer to hunger on a cut.',
    exclude: [],
    emphasize: ['low-energy-density', 'vegetable', 'fruit', 'legume'],
    maxEnergyDensity: 1.6,
    fiberGPer1000Kcal: 18,
  },
  {
    id: 'keto',
    label: 'Ketogenic',
    family: 'low-carb',
    tagline: 'Very low carb, high fat',
    blurb:
      'Carbohydrate held to 20–50 g/day so the body runs on ketones. Strong appetite suppression for some people, socially awkward for most, and a deficit is still what drives fat loss.',
    maxCarbG: 30,
    carbTargetIsNet: true,
    maxNetCarbPer100g: 15,
    proteinGPerKg: 1.8,
    minFatGPerKg: 1.0,
    fiberGPer1000Kcal: 8,
    exclude: ['grain', 'legume', 'high-carb-fruit', 'starchy-vegetable', 'added-sugar', 'ultra-processed'],
    emphasize: ['fatty-fish', 'egg', 'olive-oil', 'nut', 'leafy-green', 'full-fat-dairy'],
    warn: 'The AHA flags very-low-carb patterns as conflicting with long-term heart-health guidance. Expect a rough first week, and drink more water and salt than feels normal.',
  },
  {
    id: 'lowcarb',
    label: 'Lower-carb',
    family: 'low-carb',
    tagline: 'Moderate restriction, no ketosis',
    blurb:
      'Carbohydrate capped around 25% of calories. Most of the appetite benefit of keto without the rigidity, and the version cardiology guidance is comfortable with.',
    maxCarbPctKcal: 0.25,
    minFatGPerKg: 0.9,
    exclude: ['added-sugar', 'refined-grain', 'ultra-processed'],
    emphasize: ['lean-protein', 'vegetable', 'nut', 'legume'],
  },
  {
    id: 'paleo',
    label: 'Paleo',
    family: 'whole-food',
    tagline: 'No grains, legumes, dairy or refined sugar',
    blurb:
      'Whole foods only, on the premise of eating what was available pre-agriculture. Effective largely because it eliminates ultra-processed food; the historical rationale is shakier than the practical result.',
    exclude: ['grain', 'legume', 'dairy', 'added-sugar', 'ultra-processed'],
    emphasize: ['lean-protein', 'vegetable', 'fruit', 'nut', 'seed'],
  },
  {
    id: 'flexitarian',
    label: 'Flexitarian',
    family: 'plant-forward',
    tagline: 'Mostly plants, meat a few times a week',
    blurb:
      'Plant-based by default with meat as an occasional guest. Delivers most of the measured benefit of vegetarian eating without the all-or-nothing commitment.',
    exclude: ['ultra-processed'],
    limitDays: { 'animal-flesh': 3 },
    emphasize: ['legume', 'vegetable', 'whole-grain', 'nut', 'plant-protein'],
  },
  {
    id: 'pescatarian',
    label: 'Pescatarian',
    family: 'plant-forward',
    tagline: 'Fish and seafood, no other meat',
    blurb: 'Vegetarian plus seafood. Keeps easy complete protein and omega-3s on the table, which makes it the least effortful step away from meat.',
    exclude: ['red-meat', 'poultry'],
    emphasize: ['fish', 'seafood', 'legume', 'vegetable', 'whole-grain'],
  },
  {
    id: 'vegetarian',
    label: 'Vegetarian (lacto-ovo)',
    family: 'plant-forward',
    tagline: 'Dairy and eggs, no flesh',
    blurb: 'No meat, poultry or fish; dairy and eggs stay. Eggs and dairy carry most of the protein load, so hitting a high protein target stays straightforward.',
    exclude: ['animal-flesh'],
    emphasize: ['egg', 'dairy', 'legume', 'vegetable', 'whole-grain', 'nut'],
  },
  {
    id: 'vegan',
    label: 'Vegan',
    family: 'plant-forward',
    tagline: 'No animal products at all',
    blurb:
      'Entirely plant-based. Protein targets are reachable but need planning — plant proteins are less leucine-dense, so this pattern nudges protein up and leans on soy, legumes and seitan.',
    exclude: ['animal'],
    proteinGPerKg: null, // resolved below: goal protein + 10%
    proteinBonus: 1.1,
    emphasize: ['plant-protein', 'legume', 'soy', 'nut', 'seed', 'whole-grain'],
    warn: 'Supplement B12, and keep an eye on iron, iodine, and omega-3 (algae oil). These are the four that reliably come up short.',
  },
];

// ---------------------------------------------------------------------------
// Axis 3: timing — how the day is divided
//
// Protein is distributed more evenly than calories: it is the one macro where
// per-meal distribution measurably affects the outcome.
// ---------------------------------------------------------------------------

export const TIMINGS = [
  {
    id: 'three_meals',
    label: '3 meals',
    tagline: 'Breakfast, lunch, dinner',
    meals: [
      { id: 'breakfast', label: 'Breakfast', kcalPct: 0.3, proteinPct: 0.3 },
      { id: 'lunch', label: 'Lunch', kcalPct: 0.35, proteinPct: 0.35 },
      { id: 'dinner', label: 'Dinner', kcalPct: 0.35, proteinPct: 0.35 },
    ],
  },
  {
    id: 'three_plus_two',
    label: '3 meals + 2 snacks',
    tagline: 'Steadier through the day',
    meals: [
      { id: 'breakfast', label: 'Breakfast', kcalPct: 0.25, proteinPct: 0.25 },
      { id: 'snack_am', label: 'Morning snack', kcalPct: 0.1, proteinPct: 0.1 },
      { id: 'lunch', label: 'Lunch', kcalPct: 0.3, proteinPct: 0.3 },
      { id: 'snack_pm', label: 'Afternoon snack', kcalPct: 0.1, proteinPct: 0.1 },
      { id: 'dinner', label: 'Dinner', kcalPct: 0.25, proteinPct: 0.25 },
    ],
  },
  {
    id: 'tre_16_8',
    label: '16:8 fasting',
    tagline: 'All eating in an 8-hour window',
    blurb:
      'Compatible with both cutting and gaining as long as protein and total calories are met — a 2025 trial produced normal muscle gains on a hypercaloric 16:8 protocol at 2.2 g/kg protein.',
    meals: [
      { id: 'lunch', label: 'First meal (~12:00)', kcalPct: 0.4, proteinPct: 0.35 },
      { id: 'snack_pm', label: 'Snack (~16:00)', kcalPct: 0.15, proteinPct: 0.15 },
      { id: 'dinner', label: 'Last meal (~19:30)', kcalPct: 0.45, proteinPct: 0.5 },
    ],
  },
  {
    id: 'omad',
    label: 'One meal a day',
    tagline: 'Everything in one sitting',
    blurb: 'Simple to follow, hard to hit a high protein target in one sitting, and impractical at high calorie levels. Included for completeness.',
    meals: [{ id: 'dinner', label: 'Daily meal', kcalPct: 1, proteinPct: 1 }],
  },
];

// ---------------------------------------------------------------------------
// Lookup + resolution
// ---------------------------------------------------------------------------

export const getGoal = (id) => GOALS.find((g) => g.id === id) ?? GOALS[0];
export const getPattern = (id) => PATTERNS.find((p) => p.id === id) ?? PATTERNS[0];
export const getTiming = (id) => TIMINGS.find((t) => t.id === id) ?? TIMINGS[0];

/**
 * Merge a goal and a pattern into the single macro spec that energy.js wants.
 * The pattern wins on anything it explicitly sets; otherwise the goal's numbers
 * carry through. `proteinBonus` lets a pattern scale the goal's protein rather
 * than replace it — vegan needs "whatever the goal says, plus 10%", not a
 * fixed number that would fight the goal.
 */
export function resolveMacroSpec(goal, pattern) {
  const spec = {
    maxCarbG: pattern.maxCarbG,
    maxCarbPctKcal: pattern.maxCarbPctKcal,
    carbTargetIsNet: pattern.carbTargetIsNet,
    fatPctKcal: pattern.fatPctKcal,
    minFatGPerKg: pattern.minFatGPerKg ?? goal.minFatGPerKg,
    fiberGPer1000Kcal: pattern.fiberGPer1000Kcal,
    sodiumMaxMg: pattern.sodiumMaxMg,
  };
  if (pattern.proteinGPerKg) spec.proteinGPerKg = pattern.proteinGPerKg;
  else if (pattern.proteinBonus) spec.proteinGPerKg = goal.proteinGPerKg * pattern.proteinBonus;
  return spec;
}

/** Every warning the chosen combination should surface, in one list. */
export function combinationWarnings(goal, pattern, timing) {
  const warnings = [];
  if (goal.warn) warnings.push({ source: goal.label, text: goal.warn });
  if (pattern.warn) warnings.push({ source: pattern.label, text: pattern.warn });

  if (pattern.family === 'low-carb' && goal.direction > 0) {
    warnings.push({
      source: 'Combination',
      text: 'Low-carb bulking is uphill work: carbohydrate is what fuels hard training and drives the surplus. Doable, but the higher-carb patterns make gaining easier.',
    });
  }
  if (pattern.id === 'vegan' && goal.proteinGPerKg >= 2.2) {
    warnings.push({
      source: 'Combination',
      text: 'A vegan pattern at this protein target needs deliberate planning — expect soy, seitan, legumes and likely a protein powder to do the heavy lifting.',
    });
  }
  if (timing.id === 'omad' && goal.direction > 0) {
    warnings.push({
      source: 'Combination',
      text: 'Eating a surplus in one sitting is genuinely difficult, and one protein feeding a day is not how you would choose to build muscle. Consider 16:8 instead.',
    });
  }
  if (timing.id === 'omad' && goal.proteinGPerKg >= 2.2) {
    warnings.push({
      source: 'Combination',
      text: 'Absorbing this much protein in a single meal is inefficient. Splitting across at least two eating occasions is the better call.',
    });
  }
  return warnings;
}

/** DASH servings scaled from its 2000 kcal reference to the user's target. */
export function scaledServings(pattern, kcal) {
  if (!pattern.servings) return null;
  const scale = kcal / 2000;
  return Object.entries(pattern.servings).map(([group, spec]) => ({
    group,
    unit: spec.unit,
    perDay: spec.perDay ? Math.round(spec.perDay * scale * 2) / 2 : null,
    perWeek: spec.perWeek ? Math.round(spec.perWeek * scale * 2) / 2 : null,
  }));
}
