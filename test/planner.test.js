import test from 'node:test';
import assert from 'node:assert/strict';

import { solvePortions, splitTargets, generateDay, generateWeek, shoppingList, swapItem } from '../src/core/planner.js';
import { FOODS, getFood, isAllowed, candidates, nutritionFor } from '../src/core/foods.js';
import { PATTERNS, TIMINGS, GOALS, getPattern, getTiming, getGoal, resolveMacroSpec, scaledServings } from '../src/core/diets.js';
import { macroTargets } from '../src/core/energy.js';

const PROFILE = { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activity: 'moderate' };

function targetsFor(goalId = 'cut', patternId = 'balanced', kcal = 2200) {
  const goal = getGoal(goalId);
  const pattern = getPattern(patternId);
  return macroTargets({ kcal, profile: PROFILE, goal, pattern: resolveMacroSpec(goal, pattern) });
}

// ---------------------------------------------------------------------------
// Portion solver
// ---------------------------------------------------------------------------

test('portion solver lands close to a reachable macro target', () => {
  const foods = ['chicken-breast', 'brown-rice', 'broccoli', 'olive-oil'].map(getFood);
  const target = { kcal: 700, proteinG: 50, carbG: 60, fatG: 22 };
  const portions = solvePortions(foods, target);

  const totals = portions.reduce(
    (acc, p) => {
      const n = nutritionFor(p.food, p.grams);
      return { kcal: acc.kcal + n.kcal, proteinG: acc.proteinG + n.proteinG, carbG: acc.carbG + n.carbG, fatG: acc.fatG + n.fatG };
    },
    { kcal: 0, proteinG: 0, carbG: 0, fatG: 0 },
  );

  assert.ok(Math.abs(totals.kcal - 700) / 700 < 0.08, `kcal ${totals.kcal}`);
  assert.ok(Math.abs(totals.proteinG - 50) / 50 < 0.12, `protein ${totals.proteinG}`);
});

test('portion solver never leaves a food outside its bounds', () => {
  const foods = ['olive-oil', 'chicken-breast', 'white-rice'].map(getFood);
  // A target that would love 400 g of olive oil if left unbounded.
  const portions = solvePortions(foods, { kcal: 4000, proteinG: 20, carbG: 20, fatG: 400 });
  for (const p of portions) {
    assert.ok(p.grams >= p.food.bounds.min - 1, `${p.food.id} at ${p.grams}g under min ${p.food.bounds.min}`);
    assert.ok(p.grams <= p.food.bounds.max + 1, `${p.food.id} at ${p.grams}g over max ${p.food.bounds.max}`);
  }
});

test('portion solver is deterministic and handles an empty food list', () => {
  const foods = ['salmon', 'quinoa'].map(getFood);
  const target = { kcal: 600, proteinG: 40, carbG: 50, fatG: 20 };
  assert.deepEqual(solvePortions(foods, target), solvePortions(foods, target));
  assert.deepEqual(solvePortions([], target), []);
});

test('portion solver survives a zero carb target', () => {
  const foods = ['salmon', 'avocado', 'spinach'].map(getFood);
  const portions = solvePortions(foods, { kcal: 700, proteinG: 45, carbG: 0, fatG: 50 });
  assert.ok(portions.every((p) => Number.isFinite(p.grams) && p.grams > 0));
});

// ---------------------------------------------------------------------------
// Meal splitting
// ---------------------------------------------------------------------------

test('meal splits sum back to the daily targets', () => {
  for (const timing of TIMINGS) {
    const daily = targetsFor('cut', 'balanced', 2200);
    const meals = splitTargets(daily, timing);
    const sum = (key) => meals.reduce((a, m) => a + m[key], 0);

    assert.ok(Math.abs(sum('kcal') - daily.kcal) < 1, `${timing.id} kcal`);
    assert.ok(Math.abs(sum('proteinG') - daily.proteinG) < 1, `${timing.id} protein`);
    assert.ok(Math.abs(sum('carbG') - daily.carbG) < 2, `${timing.id} carbs`);
    assert.ok(Math.abs(sum('fatG') - daily.fatG) < 2, `${timing.id} fat`);
  }
});

test('every timing declares meal shares that sum to 1', () => {
  for (const timing of TIMINGS) {
    const kcal = timing.meals.reduce((a, m) => a + m.kcalPct, 0);
    const protein = timing.meals.reduce((a, m) => a + m.proteinPct, 0);
    assert.ok(Math.abs(kcal - 1) < 1e-9, `${timing.id} kcal shares sum to ${kcal}`);
    assert.ok(Math.abs(protein - 1) < 1e-9, `${timing.id} protein shares sum to ${protein}`);
  }
});

// ---------------------------------------------------------------------------
// Day and week generation
// ---------------------------------------------------------------------------

test('generated days land near their calorie and protein targets for every pattern', () => {
  for (const pattern of PATTERNS) {
    const daily = targetsFor('cut', pattern.id, 2200);
    const day = generateDay({ dailyTargets: daily, patternId: pattern.id, timingId: 'three_meals', seed: 'test' });

    const kcalErr = Math.abs(day.totals.kcal - daily.kcal) / daily.kcal;
    const proteinErr = Math.abs(day.totals.proteinG - daily.proteinG) / daily.proteinG;
    assert.ok(kcalErr < 0.12, `${pattern.id}: ${day.totals.kcal} kcal vs target ${daily.kcal} (${(kcalErr * 100).toFixed(1)}% off)`);
    assert.ok(proteinErr < 0.2, `${pattern.id}: ${day.totals.proteinG} g protein vs target ${daily.proteinG}`);
    assert.ok(day.meals.every((m) => m.items.length > 0), `${pattern.id} produced an empty meal`);
  }
});

test('generated days work across every goal and timing combination', () => {
  for (const goal of GOALS) {
    for (const timing of TIMINGS) {
      const daily = targetsFor(goal.id, 'balanced', 2600);
      const day = generateDay({ dailyTargets: daily, patternId: 'balanced', timingId: timing.id, seed: `${goal.id}-${timing.id}` });
      assert.equal(day.meals.length, timing.meals.length);
      const err = Math.abs(day.totals.kcal - daily.kcal) / daily.kcal;
      assert.ok(err < 0.15, `${goal.id}/${timing.id}: ${(err * 100).toFixed(1)}% off target`);
    }
  }
});

test('patterns never select a food they exclude', () => {
  for (const pattern of PATTERNS) {
    const daily = targetsFor('maintain', pattern.id, 2400);
    const week = generateWeek({ dailyTargets: daily, patternId: pattern.id, timingId: 'three_plus_two', seed: 'exclusion' });

    for (const day of week.days) {
      for (const meal of day.meals) {
        for (const item of meal.items) {
          const food = getFood(item.foodId);
          assert.ok(isAllowed(food, pattern), `${pattern.id} selected ${food.name}, which it excludes`);
        }
      }
    }
  }
});

test('vegan selects no animal products at all', () => {
  const daily = targetsFor('lean_bulk', 'vegan', 2800);
  const week = generateWeek({ dailyTargets: daily, patternId: 'vegan', timingId: 'three_meals', seed: 'vegan' });
  const allItems = week.days.flatMap((d) => d.meals.flatMap((m) => m.items));

  assert.ok(allItems.length > 0);
  assert.ok(!allItems.some((i) => i.tags.includes('animal')), 'found an animal product in a vegan plan');
});

test('pescatarian keeps fish but drops other meat', () => {
  const daily = targetsFor('cut', 'pescatarian', 2200);
  const week = generateWeek({ dailyTargets: daily, patternId: 'pescatarian', timingId: 'three_meals', seed: 'pesc' });
  const tags = week.days.flatMap((d) => d.meals.flatMap((m) => m.items.flatMap((i) => i.tags)));

  assert.ok(!tags.includes('red-meat'));
  assert.ok(!tags.includes('poultry'));
});

test('keto plans stay under their carbohydrate ceiling', () => {
  const daily = targetsFor('cut', 'keto', 2000);
  const week = generateWeek({ dailyTargets: daily, patternId: 'keto', timingId: 'three_meals', seed: 'keto' });

  for (const day of week.days) {
    assert.ok(day.totals.netCarbG <= 50, `keto day hit ${day.totals.netCarbG} g net carbs`);
  }
  assert.ok(week.accuracy.fatG > week.accuracy.carbG, 'keto should be fat-dominant');
});

test('Mediterranean meets its weekly fish minimum', () => {
  for (const seed of ['a', 'b', 'c', 'd']) {
    const daily = targetsFor('maintain', 'mediterranean', 2400);
    const week = generateWeek({ dailyTargets: daily, patternId: 'mediterranean', timingId: 'three_meals', seed });
    const fishDays = week.days.filter((d) => d.meals.some((m) => m.items.some((i) => i.tags.includes('fish')))).length;
    assert.ok(fishDays >= 2, `seed ${seed}: only ${fishDays} fish day(s), needs 2`);
  }
});

test('Mediterranean honours its once-a-week red meat limit', () => {
  const daily = targetsFor('maintain', 'mediterranean', 2400);
  const week = generateWeek({ dailyTargets: daily, patternId: 'mediterranean', timingId: 'three_meals', seed: 'redmeat' });
  const redMeatDays = week.days.filter((d) => d.meals.some((m) => m.items.some((i) => i.tags.includes('red-meat')))).length;
  assert.ok(redMeatDays <= 1, `red meat appeared on ${redMeatDays} days`);
});

test('a week gives variety rather than the same day seven times', () => {
  const daily = targetsFor('cut', 'balanced', 2200);
  const week = generateWeek({ dailyTargets: daily, patternId: 'balanced', timingId: 'three_meals', seed: 'variety' });

  const distinct = new Set(week.days.flatMap((d) => d.meals.flatMap((m) => m.items.map((i) => i.foodId))));
  assert.ok(distinct.size >= 15, `only ${distinct.size} distinct foods across the week`);

  const daySignatures = week.days.map((d) => d.meals.flatMap((m) => m.items.map((i) => i.foodId)).sort().join(','));
  assert.equal(new Set(daySignatures).size, 7, 'every day should differ');
});

test('the same seed reproduces the same week, a different seed does not', () => {
  const daily = targetsFor('cut', 'balanced', 2200);
  const sig = (seed) => JSON.stringify(generateWeek({ dailyTargets: daily, patternId: 'balanced', timingId: 'three_meals', seed }).days);

  assert.equal(sig('same'), sig('same'));
  assert.notEqual(sig('same'), sig('different'));
});

test('weekly accuracy stays within a few percent of target', () => {
  const daily = targetsFor('cut', 'mediterranean', 2300);
  const week = generateWeek({ dailyTargets: daily, patternId: 'mediterranean', timingId: 'three_plus_two', seed: 'accuracy' });

  assert.ok(Math.abs(week.accuracy.kcalErrorPct) < 8, `kcal off by ${week.accuracy.kcalErrorPct}%`);
  assert.ok(Math.abs(week.accuracy.proteinErrorPct) < 15, `protein off by ${week.accuracy.proteinErrorPct}%`);
});

test('plans work at the extremes of the calorie range', () => {
  for (const kcal of [1200, 1600, 3200, 4000]) {
    const daily = targetsFor(kcal < 2000 ? 'cut' : 'lean_bulk', 'balanced', kcal);
    const day = generateDay({ dailyTargets: daily, patternId: 'balanced', timingId: 'three_plus_two', seed: `k${kcal}` });
    const err = Math.abs(day.totals.kcal - kcal) / kcal;
    assert.ok(err < 0.15, `${kcal} kcal plan was ${(err * 100).toFixed(1)}% off`);
  }
});

// ---------------------------------------------------------------------------
// Shopping list and swapping
// ---------------------------------------------------------------------------

test('shopping list aggregates every portion in the week', () => {
  const daily = targetsFor('cut', 'balanced', 2200);
  const week = generateWeek({ dailyTargets: daily, patternId: 'balanced', timingId: 'three_meals', seed: 'shopping' });

  const listed = week.shoppingList.flatMap((g) => g.items);
  const planned = week.days.flatMap((d) => d.meals.flatMap((m) => m.items));

  assert.equal(new Set(listed.map((i) => i.foodId)).size, new Set(planned.map((i) => i.foodId)).size);
  const totalListed = listed.reduce((a, i) => a + i.grams, 0);
  const totalPlanned = planned.reduce((a, i) => a + i.grams, 0);
  assert.ok(Math.abs(totalListed - totalPlanned) < 1, `${totalListed} g listed vs ${totalPlanned} g planned`);
});

test('shopping list is empty for an empty plan', () => {
  assert.deepEqual(shoppingList([]), []);
});

test('swapping an item replaces it and re-solves the portions', () => {
  const daily = targetsFor('cut', 'balanced', 2200);
  const day = generateDay({ dailyTargets: daily, patternId: 'balanced', timingId: 'three_meals', seed: 'swap' });
  const meal = day.meals.find((m) => m.items.length > 1);
  const victim = meal.items[0].foodId;

  const swapped = swapItem({ meal, mealTarget: meal.target, foodId: victim, patternId: 'balanced' });
  assert.ok(!swapped.items.some((i) => i.foodId === victim), 'the swapped-out food is still there');
  assert.equal(swapped.items.length, meal.items.length);

  const err = Math.abs(swapped.totals.kcal - meal.target.kcal) / meal.target.kcal;
  assert.ok(err < 0.2, `after the swap the meal was ${(err * 100).toFixed(1)}% off target`);
});

test('swapping an unknown food is a no-op', () => {
  const daily = targetsFor('cut', 'balanced', 2200);
  const day = generateDay({ dailyTargets: daily, patternId: 'balanced', timingId: 'three_meals', seed: 'noop' });
  assert.deepEqual(swapItem({ meal: day.meals[0], foodId: 'not-a-food', patternId: 'balanced' }), day.meals[0]);
});

// ---------------------------------------------------------------------------
// Data integrity
// ---------------------------------------------------------------------------

test('every food has coherent nutrition data', () => {
  for (const food of FOODS) {
    const { kcal, protein, carb, fat } = food.per100g;
    const implied = protein * 4 + carb * 4 + fat * 9;
    // Atwater factors against reference table values: allow rounding slack,
    // plus fibre which contributes less than 4 kcal/g.
    assert.ok(Math.abs(implied - kcal) <= Math.max(30, kcal * 0.15), `${food.id}: ${kcal} kcal listed, macros imply ${implied.toFixed(0)}`);
    assert.ok(food.bounds.min > 0 && food.bounds.max > food.bounds.min, `${food.id} has bad bounds`);
    assert.ok(food.roles.length > 0, `${food.id} has no role`);
    assert.ok(food.serving.g > 0, `${food.id} has no serving size`);
  }
});

test('food ids are unique', () => {
  assert.equal(new Set(FOODS.map((f) => f.id)).size, FOODS.length);
});

test('animal tagging is internally consistent', () => {
  for (const food of FOODS) {
    if (food.tags.includes('animal-flesh')) {
      assert.ok(food.tags.includes('animal'), `${food.id} is flesh but not tagged animal`);
    }
    if (food.tags.includes('red-meat') || food.tags.includes('poultry') || food.tags.includes('fish')) {
      assert.ok(food.tags.includes('animal-flesh'), `${food.id} needs the animal-flesh tag`);
    }
    assert.equal(food.tags.includes('plant'), !food.tags.includes('animal'), `${food.id} is tagged both plant and animal`);
  }
});

test('every pattern can fill a protein, vegetable and fat slot', () => {
  for (const pattern of PATTERNS) {
    for (const role of ['protein', 'vegetable', 'fat']) {
      assert.ok(candidates(pattern, role).length > 0, `${pattern.id} has no candidates for the ${role} slot`);
    }
  }
});

test('DASH servings scale with the calorie target', () => {
  const at2000 = scaledServings(getPattern('dash'), 2000);
  const at3000 = scaledServings(getPattern('dash'), 3000);
  const veg2000 = at2000.find((s) => s.group === 'vegetables').perDay;
  const veg3000 = at3000.find((s) => s.group === 'vegetables').perDay;

  assert.equal(veg2000, 4.5);
  assert.ok(veg3000 > veg2000);
  assert.equal(scaledServings(getPattern('balanced'), 2000), null);
});

test('lookups fall back rather than returning undefined', () => {
  assert.equal(getGoal('nonsense').id, GOALS[0].id);
  assert.equal(getPattern('nonsense').id, PATTERNS[0].id);
  assert.equal(getTiming('nonsense').id, TIMINGS[0].id);
});
