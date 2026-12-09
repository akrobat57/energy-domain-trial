# Meal Planner

A personal meal planner that works backwards from a target weight: it computes what you burn, sets a calorie and macro target to reach your goal at a safe rate, builds a week of meals that hit those targets, and then **corrects itself** as your weight data comes in.

No build step, no dependencies, no server. Everything runs in the browser and stays on your device.

```bash
npm start          # http://localhost:8080
npm test           # 87 unit tests, node --test
```

---

## The idea

Most planners are a calorie calculator bolted to a recipe list. Two things make this one different.

**1. "Diet" is three independent choices, not one.**

|  | Answers | Examples |
|---|---|---|
| **Goal** | how *many* calories, and the macro split | cut · aggressive cut · lean bulk · recomp · maintain |
| **Pattern** | *which* foods, and quality rules | Mediterranean · DASH · MIND · keto · lower-carb · paleo · volumetrics · flexitarian · pescatarian · vegetarian · vegan · balanced |
| **Timing** | *when* you eat | 3 meals · 3+2 snacks · 16:8 · OMAD |

"Build muscle" says nothing about whether you eat fish or tofu, and "Mediterranean" works in a deficit or a surplus. Keeping them orthogonal turns ~20 definitions into **240 working combinations** — a Mediterranean cut is just `cut` + `mediterranean`.

**2. The calorie target is measured, not assumed.**

A formula TDEE carries ±10–15% error — for most people that band is wider than the entire deficit they are trying to run. So once you have logged enough, the app stops asking the formula and back-calculates what you actually burn:

```
observed TDEE = mean intake − (trend slope kg/day × 7700 kcal/kg)
```

The research and citations behind every number are in **[docs/DIETS.md](docs/DIETS.md)**.

---

## What it does

- **Target-weight planning.** Enter a goal weight and optionally a date. Rates outside the safe band (0.5–1% of bodyweight/week for loss, 0.25–0.5%/week for gain) are **capped and explained**, never silently obeyed — ask for 15 kg in 4 weeks and it tells you what it did instead, with a revised date.
- **Safety floors that hold.** Never below BMR, never below 1,200/1,500 kcal, deficit capped at 30% of maintenance, surplus at 20%.
- **Better formula when it can.** Mifflin-St Jeor by default; supply a body-fat percentage and it switches to Katch-McArdle, which accounts for lean mass.
- **Meal plans that hit the numbers.** A week of meals, typically within ~5% on calories and protein, with portions in grams, a shopping list, and a reshuffle button.
- **Self-correcting.** Log your weight and the plan adapts. Log calories too and it also learns your true maintenance.
- **Honest about failure modes.** Flags stalls, flags when your measured expenditure diverges from the formula by more than 15% (usually under-logging, not an unusual metabolism), and shows how much of your target is measured versus estimated.
- **Your data stays yours.** localStorage only; JSON and CSV export.

## How the calibration works

Three details separate this from a naive adaptive-TDEE implementation:

1. **Smooth before measuring.** Raw daily weight is water, sodium and gut content; ±1.5 kg swings are routine and meaningless. An EWMA (α=0.15) strips that out, and the *trend* weight — not the last scale reading — is what plans are built on. Weigh in after a salty dinner and your calorie target barely moves.
2. **Regress, don't subtract.** A least-squares fit over 21 days, not last-minus-first, which would inherit the noise of exactly two days.
3. **Hand over gradually.** Below ~10 days the formula owns the estimate; confidence ramps with data volume until the measured value takes over. Naive implementations flip to observed immediately and produce wild targets in week one.

If you weigh yourself but don't log food, a **weight-only fallback** still corrects the target from the gap between your planned and actual rate — damped to 60% and capped at 15% per adjustment, so one noisy week can't rewrite the plan.

## Layout

```
index.html            app shell
styles.css            theming (light/dark), validated chart palette
src/core/             pure logic, no DOM — all of it unit tested
  energy.js             BMR, TDEE, target calories, safety clamps, projection
  diets.js              the goal × pattern × timing registry
  foods.js              84-food database with macros, tags, portion bounds
  planner.js            meal selection + bounded portion solver
  calibration.js        EWMA, trend regression, observed TDEE, stall detection
  app-state.js          wires it together; one pure computePlan(state) → view model
  storage.js            localStorage, migration, export/import
src/ui/                DOM rendering and inline SVG charts
docs/DIETS.md          the research, with citations
test/                  87 tests
```

The core is pure functions with no DOM access, so the whole pipeline — profile through calibration through macros through meal plan — is testable without a browser.

### How meals are built

Two stages, deliberately separated:

1. **Selection** — pick *which* foods appear, honouring the pattern's exclusions, weekly limits (Mediterranean's one red-meat day), weekly minimums (two fish meals), and variety. Discrete, seeded, reproducible.
2. **Portioning** — solve *how much* of each, minimising weighted squared error against the meal's macro targets subject to per-food portion bounds. The objective is convex and each coordinate has a closed-form optimum, so bounded cyclic coordinate descent converges in a few sweeps with no solver dependency.

Doing both at once is what makes naive planners emit "300 g of olive oil": the solver needs bounds, and bounds only make sense once you know what the food is. Meals also **resize** — a single OMAD meal can't hold 2,600 kcal within four bounded portions, and a 120 kcal snack can't go below three minimum portions, so the item count adapts to the target.

## Known limits

- **Meals are assembled from foods, not recipes.** The macros are right and the portions are real, but combinations can read oddly — the app will happily pair tempeh with banana. Recipe templates are the natural next step.
- **Nutrition data is rounded reference values** for 84 common foods, good enough to plan against but not lab-grade, and there is no branded-food or barcode lookup.
- **Calorie logging is a single daily number.** There is no food diary; the app takes your total from whatever you already use.
- **Protein can overshoot on maintenance plans** by up to ~20% when minimum portion sizes bind. Harmless, but untidy.
- **Population-level heuristics, not medical advice.** Anyone with a medical condition, a history of disordered eating, or who is pregnant should work from clinical guidance instead.
