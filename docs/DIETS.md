# Diet research → what the app implements

Research notes behind the meal planner. The headline finding shaped the whole data model:

**"Diets" are three independent things, and most apps wrongly fuse them into one list.**

| Axis | Answers | Examples |
|---|---|---|
| **Goal** (energy strategy) | *How many* calories, and the macro split | Lean bulk, cut, recomp, maintain |
| **Pattern** (food rules) | *Which foods*, and quality constraints | Mediterranean, DASH, keto, vegan, paleo |
| **Timing** (meal structure) | *When* you eat | 3 meals, 3+2 snacks, 16:8 |

"Build muscle" is a goal — it says nothing about whether you eat fish or tofu. "Mediterranean" is a pattern — it works in a surplus or a deficit. Fusing them gives you a combinatorial menu ("Mediterranean muscle gain", "vegan cutting"…) that's impossible to maintain. Keeping them orthogonal means **4 goals × 12 patterns × 4 timings = 192 combinations from ~20 definitions**, and a Mediterranean cut is just `goal: cut` + `pattern: mediterranean`.

---

## Axis 1 — Goals (energy strategy)

Calories come from TDEE ± an adjustment. Protein is set per kg of bodyweight (not as a % of calories — percentages break at extreme calorie levels), fat gets a floor for hormonal health, carbs take the remainder.

| Goal | Energy | Protein (g/kg) | Fat | Safe rate |
|---|---|---|---|---|
| **Lean bulk** | +10% (≈ +250–350 kcal) | 1.8–2.2 | ≥0.8 g/kg | +0.25–0.5% BW/week |
| **Cut** | −15–20% | 2.0–2.4 | ≥0.6 g/kg | −0.5–1.0% BW/week |
| **Aggressive cut** | −25% | 2.4 | ≥0.6 g/kg | −1.0–1.5% BW/week, higher BF% only |
| **Recomp / maintain** | ±0% | 1.8–2.2 | ≥0.8 g/kg | ~0 |

Evidence behind the numbers:

- **Protein for growth plateaus ≈1.62 g/kg.** A 49-RCT meta-analysis found benefits to muscle mass and strength flattening there; the app's 1.8–2.2 range sits deliberately above the plateau as a logging-error buffer.
- **Protein for cutting runs higher than for bulking** — counterintuitive, but during a deficit protein is preserving tissue against a catabolic backdrop. Bodybuilders at ~1.65 g/kg kept all lean mass while a 0.77 g/kg group lost significant lean mass. At 2.4 g/kg with intense training, subjects *gained* lean mass in a ~40% deficit.
- **Rate caps matter more than the deficit size.** ACSM puts 0.5–1.0% BW/week as the target for most people; going faster costs lean mass and training output. On the gain side ~0.5–1% BW *per month* is the realistic ceiling for trained lifters — anything faster is mostly fat.
- **Fat floors** prevent the classic mistake of letting a high-protein/low-carb diet crush fat to near-zero.

The app clamps any target the user asks for to these bands, and tells them when it does.

## Axis 2 — Patterns (food rules)

Twelve patterns, each defined as *macro bias + food filters + optional daily servings targets*. Rankings referenced from the 2026 U.S. News list (Mediterranean #1 overall, DASH #2 and #1 heart-healthy).

**Whole-food patterns**
- **Mediterranean** — olive oil as primary fat, fish ≥2×/week, legumes, whole grains, red meat limited. Notably *unprescriptive*: no portion or calorie counting, which is exactly why it needs a calorie layer bolted on for a target-weight app.
- **DASH** — the opposite: highly prescriptive servings (4–5 veg, 4–5 fruit, 6–8 grains, ≤6 oz lean meat daily; 4–5 nuts/seeds/legumes weekly; sodium ≤2300 mg, ideal 1500). Servings scale with calorie level, so the app scales them off the computed target.
- **MIND** — Mediterranean/DASH hybrid, adds berries and leafy greens targets.
- **Volumetrics** — selects by energy density (kcal/g) rather than banning foods. Implemented as a scoring bias toward foods <1.5 kcal/g.

**Carbohydrate-restricted**
- **Keto** — 20–50 g net carbs (app defaults to 25 g), protein 1.6–2.0 g/kg, fat takes the remainder (~70–75% of calories).
- **Low-carb (moderate)** — 20–35% of calories from carbs. The safer lane: AHA guidance flags very-low-carb/keto as conflicting with long-term heart-health advice.
- **Paleo** — excludes grains, legumes, dairy, refined sugar.

**Plant-forward** (a spectrum, implemented as one filter chain)
- **Flexitarian** — meat capped at N days/week.
- **Pescatarian** — fish yes, other meat no.
- **Lacto-ovo vegetarian** — dairy and eggs yes, flesh no.
- **Vegan** — no animal products. Triggers a B12/iron/omega-3 note and raises the protein-source floor, since plant proteins are less leucine-dense.

**Balanced** — no restrictions, a neutral default so the goal engine can run standalone.

## Axis 3 — Timing

Meal-timing splits are a scheduling overlay, not a different diet. The evidence supports treating them as neutral-to-mildly-positive: 2025–2026 trials show 16:8 time-restricted eating is compatible with muscle gain when protein and total calories are met (a hypercaloric 16:8 study at 2.2 g/kg protein produced normal gains), and a 2026 meta-analysis of 8 RCTs found a modest fat-mass reduction. So the app treats timing as a preference, distributing the same daily targets across:

- 3 meals (30/40/30)
- 3 meals + 2 snacks (25/10/35/10/20)
- 16:8 TRE, 2 meals + 1 snack (40/20/40)
- OMAD (100)

Protein is distributed more evenly than calories across eating occasions, which is the one place timing genuinely matters for muscle protein synthesis.

---

## Calorie model

**BMR** — Mifflin-St Jeor by default; it predicts RMR within 10% for 82% of adults, better than any other weight-based formula. It ignores body composition, so when the user supplies a body-fat percentage the app switches to **Katch-McArdle** (370 + 21.6 × lean kg), which is more accurate for lean and athletic bodies.

**TDEE** = BMR × activity multiplier (1.2 sedentary → 1.9 athlete, from the FAO/WHO/UNU doubly-labelled-water categories). The app defaults to 1.375 and says so, because self-reported activity is systematically overestimated.

**The important caveat**: formula TDEE carries ±10–15% error. For a 2,500 kcal person that's ±350 kcal — larger than the entire deficit of a moderate cut. A static calculator therefore cannot be trusted to drive a target-weight plan, which is what the calibration layer is for.

## Calibration (why the app asks for weight data)

Rather than trusting the formula forever, the app back-calculates *observed* TDEE from what actually happened:

```
observed TDEE = mean daily intake − (trend slope in kg/day × 7700 kcal/kg)
```

Three details make this work in practice:

1. **Smooth the scale.** Raw daily weight is dominated by water, sodium, and gut content. An exponentially weighted moving average (α≈0.15, the Hacker's Diet approach) strips that out before any slope is fit.
2. **Fit the trend, don't difference the endpoints.** Least-squares regression over a 21-day window; a first-to-last subtraction inherits all the noise of two single days.
3. **Blend, then hand over.** With <14 days of data the formula estimate dominates; confidence ramps with data volume until the observed value takes over. This avoids wild swings in week one, which is where naive adaptive-TDEE implementations fail.

Known failure mode, surfaced in the UI rather than hidden: systematically under-logged food inflates observed TDEE. The app flags when observed and formula TDEE diverge by more than 15% — the outer edge of the formula's own error band, beyond which logging drift is a likelier explanation than an unusual metabolism.

---

## Sources

- [BMR Calculator — calculator.net](https://www.calculator.net/bmr-calculator.html)
- [Mifflin-St Jeor vs Harris-Benedict vs Katch-McArdle](https://mytdeecalculatorpro.com/mifflin-st-jeor-vs-har-benedict-vs-katch-mcardle/)
- [Most Accurate TDEE Calculator — three validated formulas compared](https://physiquelogic.com/calculators/tdee/accurate)
- [Activity multipliers (PAL) — how to pick yours honestly](https://www.weightloss-calculators.com/knowledge/activity-multipliers/)
- [TDEE activity level guide — FitnessVolt](https://fitnessvolt.com/tdee-calculator/activity-level-guide/)
- [Protein supplementation and resistance training — meta-analysis of 49 RCTs (PMC)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC3238153/)
- [Higher vs lower protein during energy deficit — AJCN randomized trial](https://ajcn.nutrition.org/article/S0002-9165(22)06559-5/fulltext)
- [Exercise preserves lean mass during severe energy deficit (PMC)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5522839/)
- [How much protein when cutting — Legion](https://legionathletics.com/when-cutting-how-much-protein/)
- [How fast should you bulk or cut — The Bodybuilding Dietitians](https://www.thebodybuildingdietitians.com/blog/how-fast-should-you-bulk-or-cut-evidence-based-guidelines)
- [Realistic rates of fat loss and muscle gain — Precision Nutrition](https://www.precisionnutrition.com/rates-of-fat-loss-and-muscle-gain)
- [Healthy, realistic rate of weight loss — Harvard Health](https://www.health.harvard.edu/weight-loss/what-does-a-healthy-realistic-rate-of-weight-loss-look-like-and-why-does-it-matter)
- [Cutting calculator — MacroFactor](https://macrofactor.com/cutting-calculator/)
- [DASH eating plan — NHLBI](https://www.nhlbi.nih.gov/health/dash-eating-plan)
- [DASH diet: guide to recommended servings — Mayo Clinic](https://www.mayoclinic.org/healthy-lifestyle/nutrition-and-healthy-eating/in-depth/dash-diet/art-20050989)
- [A guide to the DASH diet — Harvard Health](https://www.health.harvard.edu/diet-and-nutrition/a-guide-to-the-dash-diet)
- [Mediterranean diet: food list and meal plan — Cleveland Clinic](https://my.clevelandclinic.org/health/articles/16037-mediterranean-diet)
- [DASH vs Mediterranean explained — The Manual](https://www.themanual.com/fitness/dash-diet-vs-mediterranean-diet/)
- [Ketogenic diet: clinical applications and implementation — StatPearls/NCBI](https://www.ncbi.nlm.nih.gov/books/NBK499830/)
- [Diet review: ketogenic diet for weight loss — Harvard Nutrition Source](https://nutritionsource.hsph.harvard.edu/healthy-weight/diet-reviews/ketogenic-diet/)
- [Keto and paleo rank low for heart health — WebMD on the AHA statement](https://www.webmd.com/heart/news/20230428/cm/keto-paleo-diets-rank-low-for-heart-health)
- [Best diets of 2026 — Solv Health](https://www.solvhealth.com/health/best-diets)
- [Best diet plans of 2026 — Forbes Health](https://www.forbes.com/health/weight-loss/best-diets/)
- [Hypercaloric 16:8 time-restricted eating with resistance exercise (JISSN, 2025)](https://www.tandfonline.com/doi/full/10.1080/15502783.2025.2492184)
- [Time-restricted eating and fat mass in resistance-trained individuals — meta-analysis (PubMed, 2026)](https://pubmed.ncbi.nlm.nih.gov/41687432/)
- [What is TDEE — MacroFactor help](https://help.macrofactorapp.com/en/articles/230-what-is-total-daily-energy-expenditure-tdee)
- [MacroFactor's adaptive TDEE: how accurate is it](https://caleye.fit/blog/macrofactor-tdee-tracking-accuracy/)
- [How Pensum measures energy expenditure — full algorithm](https://pensumapp.com/expenditure)

**Not medical advice.** These are population-level heuristics; anyone with a medical condition, an eating disorder history, or who is pregnant should work from clinical guidance instead.
