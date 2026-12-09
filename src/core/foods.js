/**
 * Seed food database.
 *
 * Entries are written in a compact form and expanded by `normalize()`:
 *
 *   id       stable key
 *   name     display name
 *   group    DASH-style food group, used for servings accounting
 *   roles    which slots in a meal template this food can fill
 *   n        [kcal, protein_g, carb_g, fat_g, fiber_g, sodium_mg] per 100 g
 *   serving  [grams, label] — one natural portion
 *   tags     drive pattern include/exclude rules (see diets.js)
 *   g        [minGrams, maxGrams] the portion solver may not leave this range
 *
 * Values are per 100 g as-eaten (cooked where a food is eaten cooked) and are
 * rounded reference figures — good enough to plan against, not lab-grade.
 *
 * Tag hierarchy matters: every animal-derived food carries `animal`, everything
 * from a slaughtered animal also carries `animal-flesh`, then the specific tag
 * (`poultry`, `red-meat`, `fish`). That lets vegan exclude one tag, vegetarian
 * exclude one tag, and pescatarian exclude two.
 */

const RAW = [
  // --- Poultry, meat -------------------------------------------------------
  { id: 'chicken-breast', name: 'Chicken breast, skinless', group: 'protein', roles: ['protein'],
    n: [165, 31, 0, 3.6, 0, 74], serving: [120, '1 fillet'], tags: ['animal', 'animal-flesh', 'poultry', 'lean-protein'], g: [80, 300] },
  { id: 'chicken-thigh', name: 'Chicken thigh, skinless', group: 'protein', roles: ['protein'],
    n: [179, 24.8, 0, 8.2, 0, 86], serving: [110, '2 thighs'], tags: ['animal', 'animal-flesh', 'poultry'], g: [80, 250] },
  { id: 'turkey-breast', name: 'Turkey breast', group: 'protein', roles: ['protein'],
    n: [135, 30, 0, 1, 0, 63], serving: [120, '1 portion'], tags: ['animal', 'animal-flesh', 'poultry', 'lean-protein'], g: [80, 280] },
  { id: 'beef-lean', name: 'Lean beef mince (5% fat)', group: 'protein', roles: ['protein'],
    n: [137, 21.4, 0, 5.6, 0, 66], serving: [120, '1 portion'], tags: ['animal', 'animal-flesh', 'red-meat', 'lean-protein'], g: [80, 250] },
  { id: 'beef-steak', name: 'Sirloin steak', group: 'protein', roles: ['protein'],
    n: [206, 27, 0, 10.6, 0, 55], serving: [150, '1 steak'], tags: ['animal', 'animal-flesh', 'red-meat'], g: [90, 250] },
  { id: 'pork-loin', name: 'Pork loin', group: 'protein', roles: ['protein'],
    n: [143, 26, 0, 3.5, 0, 52], serving: [120, '1 chop'], tags: ['animal', 'animal-flesh', 'red-meat', 'lean-protein'], g: [80, 250] },

  // --- Fish, seafood -------------------------------------------------------
  { id: 'salmon', name: 'Salmon fillet', group: 'protein', roles: ['protein'],
    n: [208, 20, 0, 13, 0, 59], serving: [130, '1 fillet'], tags: ['animal', 'animal-flesh', 'fish', 'fatty-fish', 'seafood', 'omega3'], g: [90, 220] },
  { id: 'cod', name: 'Cod fillet', group: 'protein', roles: ['protein'],
    n: [82, 18, 0, 0.7, 0, 54], serving: [150, '1 fillet'], tags: ['animal', 'animal-flesh', 'fish', 'seafood', 'lean-protein', 'low-energy-density'], g: [100, 280] },
  { id: 'tuna-canned', name: 'Tuna, canned in water', group: 'protein', roles: ['protein'],
    n: [116, 26, 0, 1, 0, 247], serving: [100, '1 small can'], tags: ['animal', 'animal-flesh', 'fish', 'seafood', 'lean-protein'], g: [60, 200] },
  { id: 'sardines', name: 'Sardines, canned', group: 'protein', roles: ['protein'],
    n: [208, 25, 0, 11.5, 0, 307], serving: [90, '1 tin'], tags: ['animal', 'animal-flesh', 'fish', 'fatty-fish', 'seafood', 'omega3'], g: [50, 150] },
  { id: 'mackerel', name: 'Mackerel fillet', group: 'protein', roles: ['protein'],
    n: [205, 19, 0, 13.9, 0, 83], serving: [120, '1 fillet'], tags: ['animal', 'animal-flesh', 'fish', 'fatty-fish', 'seafood', 'omega3'], g: [80, 200] },
  { id: 'shrimp', name: 'Prawns / shrimp', group: 'protein', roles: ['protein'],
    n: [99, 24, 0.2, 0.3, 0, 111], serving: [120, '1 portion'], tags: ['animal', 'animal-flesh', 'seafood', 'lean-protein', 'low-energy-density'], g: [80, 250] },

  // --- Eggs, dairy ---------------------------------------------------------
  { id: 'eggs', name: 'Whole eggs', group: 'protein', roles: ['protein', 'breakfast'],
    n: [143, 12.6, 0.7, 9.5, 0, 142], serving: [100, '2 large eggs'], tags: ['animal', 'egg', 'vegetarian-protein'], g: [50, 200] },
  { id: 'egg-whites', name: 'Egg whites', group: 'protein', roles: ['protein', 'breakfast'],
    n: [52, 11, 0.7, 0.2, 0, 166], serving: [150, '5 whites'], tags: ['animal', 'egg', 'lean-protein', 'low-energy-density'], g: [60, 300] },
  { id: 'greek-yogurt', name: 'Greek yogurt, 2%', group: 'dairy', roles: ['protein', 'breakfast', 'snack'],
    n: [73, 10, 3.6, 1.9, 0, 34], serving: [170, '1 pot'], tags: ['animal', 'dairy', 'low-fat-dairy', 'vegetarian-protein', 'low-energy-density'], g: [100, 400] },
  { id: 'cottage-cheese', name: 'Cottage cheese, 2%', group: 'dairy', roles: ['protein', 'snack'],
    n: [84, 11, 4.3, 2.3, 0, 364], serving: [150, '1 portion'], tags: ['animal', 'dairy', 'low-fat-dairy', 'vegetarian-protein', 'low-energy-density'], g: [80, 300] },
  { id: 'milk-semi', name: 'Milk, 2%', group: 'dairy', roles: ['drink', 'breakfast'],
    n: [50, 3.3, 4.8, 2, 0, 44], serving: [250, '1 glass'], tags: ['animal', 'dairy', 'low-fat-dairy', 'low-energy-density'], g: [100, 400] },
  { id: 'cheddar', name: 'Cheddar cheese', group: 'dairy', roles: ['fat', 'protein'],
    n: [403, 25, 1.3, 33, 0, 621], serving: [30, '1 slice'], tags: ['animal', 'dairy', 'full-fat-dairy', 'high-sodium'], g: [15, 80] },
  { id: 'feta', name: 'Feta cheese', group: 'dairy', roles: ['fat', 'protein'],
    n: [264, 14, 4.1, 21, 0, 917], serving: [40, '1 small block'], tags: ['animal', 'dairy', 'full-fat-dairy', 'high-sodium'], g: [15, 80] },
  { id: 'mozzarella', name: 'Mozzarella, part-skim', group: 'dairy', roles: ['fat', 'protein'],
    n: [254, 24, 2.8, 16, 0, 619], serving: [40, '1 portion'], tags: ['animal', 'dairy', 'full-fat-dairy'], g: [20, 90] },
  { id: 'butter', name: 'Butter', group: 'fats-oils', roles: ['fat'],
    n: [717, 0.9, 0.1, 81, 0, 11], serving: [10, '1 pat'], tags: ['animal', 'dairy', 'butter', 'saturated'], g: [5, 30] },

  // --- Plant proteins ------------------------------------------------------
  { id: 'tofu-firm', name: 'Tofu, firm', group: 'protein', roles: ['protein'],
    n: [144, 17, 2.8, 8.7, 2.3, 14], serving: [150, '1 block'], tags: ['plant-protein', 'soy', 'legume'], g: [100, 300] },
  { id: 'tempeh', name: 'Tempeh', group: 'protein', roles: ['protein'],
    n: [192, 20, 7.6, 11, 4.5, 9], serving: [100, '1 portion'], tags: ['plant-protein', 'soy', 'legume'], g: [70, 200] },
  { id: 'edamame', name: 'Edamame', group: 'protein', roles: ['protein', 'vegetable', 'snack'],
    n: [121, 12, 8.9, 5.2, 5.2, 6], serving: [120, '1 bowl'], tags: ['plant-protein', 'soy', 'legume', 'vegetable', 'low-energy-density'], g: [70, 220] },
  { id: 'seitan', name: 'Seitan', group: 'protein', roles: ['protein'],
    n: [370, 75, 14, 1.9, 0.6, 340], serving: [100, '1 portion'], tags: ['plant-protein', 'grain', 'gluten'], g: [60, 180] },
  { id: 'lentils', name: 'Lentils, cooked', group: 'nuts-seeds-legumes', roles: ['protein', 'carb'],
    n: [116, 9, 20, 0.4, 8, 2], serving: [180, '1 bowl'], tags: ['plant-protein', 'legume', 'low-energy-density', 'high-fiber'], g: [100, 350] },
  { id: 'chickpeas', name: 'Chickpeas, cooked', group: 'nuts-seeds-legumes', roles: ['protein', 'carb'],
    n: [164, 8.9, 27, 2.6, 7.6, 7], serving: [160, '1 bowl'], tags: ['plant-protein', 'legume', 'high-fiber'], g: [80, 300] },
  { id: 'black-beans', name: 'Black beans, cooked', group: 'nuts-seeds-legumes', roles: ['protein', 'carb'],
    n: [132, 8.9, 24, 0.5, 8.7, 2], serving: [160, '1 bowl'], tags: ['plant-protein', 'legume', 'low-energy-density', 'high-fiber'], g: [80, 300] },
  { id: 'kidney-beans', name: 'Kidney beans, cooked', group: 'nuts-seeds-legumes', roles: ['protein', 'carb'],
    n: [127, 8.7, 22.8, 0.5, 6.4, 2], serving: [160, '1 bowl'], tags: ['plant-protein', 'legume', 'low-energy-density', 'high-fiber'], g: [80, 300] },
  // Powders fill the snack role only — a portion solver that can reach for them
  // as a main-meal protein cheerfully puts 85 g of whey in a stir-fry.
  { id: 'whey-protein', name: 'Whey protein powder', group: 'protein', roles: ['snack'],
    n: [400, 80, 8, 5, 0, 300], serving: [30, '1 scoop'], tags: ['animal', 'dairy', 'supplement', 'lean-protein'], g: [15, 90] },
  { id: 'pea-protein', name: 'Pea protein powder', group: 'protein', roles: ['snack'],
    n: [400, 80, 5, 6, 2, 350], serving: [30, '1 scoop'], tags: ['plant-protein', 'supplement', 'legume'], g: [15, 90] },

  // --- Grains, starches ----------------------------------------------------
  { id: 'oats', name: 'Rolled oats, dry', group: 'grains', roles: ['carb', 'breakfast'],
    n: [379, 13, 67, 6.5, 10, 6], serving: [60, '1 bowl (dry)'], tags: ['grain', 'whole-grain', 'high-fiber'], g: [30, 120] },
  { id: 'brown-rice', name: 'Brown rice, cooked', group: 'grains', roles: ['carb'],
    n: [123, 2.7, 26, 1, 1.6, 4], serving: [180, '1 cup'], tags: ['grain', 'whole-grain', 'low-energy-density'], g: [80, 350] },
  { id: 'white-rice', name: 'White rice, cooked', group: 'grains', roles: ['carb'],
    n: [130, 2.7, 28, 0.3, 0.4, 1], serving: [180, '1 cup'], tags: ['grain', 'refined-grain', 'low-energy-density'], g: [80, 350] },
  { id: 'quinoa', name: 'Quinoa, cooked', group: 'grains', roles: ['carb'],
    n: [120, 4.4, 21, 1.9, 2.8, 7], serving: [180, '1 cup'], tags: ['grain', 'whole-grain', 'plant-protein', 'low-energy-density'], g: [80, 320] },
  { id: 'wholewheat-pasta', name: 'Wholewheat pasta, cooked', group: 'grains', roles: ['carb'],
    n: [124, 5, 26, 0.5, 4, 4], serving: [180, '1 bowl'], tags: ['grain', 'whole-grain', 'gluten', 'low-energy-density'], g: [80, 350] },
  { id: 'wholegrain-bread', name: 'Wholegrain bread', group: 'grains', roles: ['carb', 'breakfast'],
    n: [247, 13, 41, 3.4, 7, 400], serving: [60, '2 slices'], tags: ['grain', 'whole-grain', 'gluten', 'high-fiber'], g: [30, 150] },
  { id: 'sweet-potato', name: 'Sweet potato, baked', group: 'vegetables', roles: ['carb', 'vegetable'],
    n: [90, 2, 21, 0.1, 3.3, 36], serving: [200, '1 medium'], tags: ['starchy-vegetable', 'vegetable', 'low-energy-density'], g: [100, 400] },
  { id: 'potato', name: 'Potato, boiled', group: 'vegetables', roles: ['carb', 'vegetable'],
    n: [87, 2, 20, 0.1, 1.8, 4], serving: [200, '2 medium'], tags: ['starchy-vegetable', 'vegetable', 'low-energy-density'], g: [100, 400] },
  { id: 'couscous', name: 'Couscous, cooked', group: 'grains', roles: ['carb'],
    n: [112, 3.8, 23, 0.2, 1.4, 5], serving: [180, '1 cup'], tags: ['grain', 'gluten', 'low-energy-density'], g: [80, 320] },
  { id: 'barley', name: 'Pearl barley, cooked', group: 'grains', roles: ['carb'],
    n: [123, 2.3, 28, 0.4, 3.8, 3], serving: [180, '1 cup'], tags: ['grain', 'whole-grain', 'gluten', 'low-energy-density'], g: [80, 320] },
  { id: 'corn-tortilla', name: 'Corn tortillas', group: 'grains', roles: ['carb'],
    n: [218, 5.7, 45, 2.9, 5, 45], serving: [60, '2 tortillas'], tags: ['grain', 'whole-grain'], g: [30, 150] },

  // --- Vegetables ----------------------------------------------------------
  { id: 'broccoli', name: 'Broccoli', group: 'vegetables', roles: ['vegetable'],
    n: [34, 2.8, 7, 0.4, 2.6, 33], serving: [150, '1 portion'], tags: ['vegetable', 'low-energy-density', 'high-fiber'], g: [80, 350] },
  { id: 'spinach', name: 'Spinach', group: 'vegetables', roles: ['vegetable'],
    n: [23, 2.9, 3.6, 0.4, 2.2, 79], serving: [100, '2 handfuls'], tags: ['vegetable', 'leafy-green', 'low-energy-density'], g: [50, 250] },
  { id: 'kale', name: 'Kale', group: 'vegetables', roles: ['vegetable'],
    n: [49, 4.3, 8.8, 0.9, 3.6, 38], serving: [100, '2 handfuls'], tags: ['vegetable', 'leafy-green', 'low-energy-density', 'high-fiber'], g: [50, 250] },
  { id: 'mixed-greens', name: 'Mixed salad greens', group: 'vegetables', roles: ['vegetable'],
    n: [17, 1.4, 2.9, 0.2, 1.8, 28], serving: [80, '1 large salad'], tags: ['vegetable', 'leafy-green', 'low-energy-density'], g: [40, 200] },
  { id: 'bell-pepper', name: 'Bell peppers', group: 'vegetables', roles: ['vegetable'],
    n: [31, 1, 6, 0.3, 2.1, 4], serving: [120, '1 pepper'], tags: ['vegetable', 'low-energy-density'], g: [60, 300] },
  { id: 'zucchini', name: 'Courgette / zucchini', group: 'vegetables', roles: ['vegetable'],
    n: [17, 1.2, 3.1, 0.3, 1, 8], serving: [150, '1 medium'], tags: ['vegetable', 'low-energy-density'], g: [80, 350] },
  { id: 'cauliflower', name: 'Cauliflower', group: 'vegetables', roles: ['vegetable'],
    n: [25, 1.9, 5, 0.3, 2, 30], serving: [150, '1 portion'], tags: ['vegetable', 'low-energy-density'], g: [80, 350] },
  { id: 'tomato', name: 'Tomatoes', group: 'vegetables', roles: ['vegetable'],
    n: [18, 0.9, 3.9, 0.2, 1.2, 5], serving: [120, '2 medium'], tags: ['vegetable', 'low-energy-density'], g: [60, 300] },
  { id: 'cucumber', name: 'Cucumber', group: 'vegetables', roles: ['vegetable'],
    n: [15, 0.7, 3.6, 0.1, 0.5, 2], serving: [120, '1/2 cucumber'], tags: ['vegetable', 'low-energy-density'], g: [60, 300] },
  { id: 'carrot', name: 'Carrots', group: 'vegetables', roles: ['vegetable'],
    n: [41, 0.9, 9.6, 0.2, 2.8, 69], serving: [120, '2 medium'], tags: ['vegetable', 'low-energy-density'], g: [60, 300] },
  { id: 'green-beans', name: 'Green beans', group: 'vegetables', roles: ['vegetable'],
    n: [31, 1.8, 7, 0.2, 3.4, 6], serving: [150, '1 portion'], tags: ['vegetable', 'low-energy-density', 'high-fiber'], g: [80, 300] },
  { id: 'asparagus', name: 'Asparagus', group: 'vegetables', roles: ['vegetable'],
    n: [20, 2.2, 3.9, 0.1, 2.1, 2], serving: [150, '1 bunch'], tags: ['vegetable', 'low-energy-density'], g: [80, 300] },
  { id: 'mushrooms', name: 'Mushrooms', group: 'vegetables', roles: ['vegetable'],
    n: [22, 3.1, 3.3, 0.3, 1, 5], serving: [120, '1 portion'], tags: ['vegetable', 'low-energy-density'], g: [60, 300] },
  { id: 'brussels-sprouts', name: 'Brussels sprouts', group: 'vegetables', roles: ['vegetable'],
    n: [43, 3.4, 9, 0.3, 3.8, 25], serving: [150, '1 portion'], tags: ['vegetable', 'low-energy-density', 'high-fiber'], g: [80, 300] },
  { id: 'aubergine', name: 'Aubergine / eggplant', group: 'vegetables', roles: ['vegetable'],
    n: [25, 1, 6, 0.2, 3, 2], serving: [150, '1/2 medium'], tags: ['vegetable', 'low-energy-density'], g: [80, 300] },
  { id: 'cabbage', name: 'Cabbage', group: 'vegetables', roles: ['vegetable'],
    n: [25, 1.3, 5.8, 0.1, 2.5, 18], serving: [150, '1 portion'], tags: ['vegetable', 'low-energy-density'], g: [80, 350] },
  { id: 'onion', name: 'Onion', group: 'vegetables', roles: ['vegetable'],
    n: [40, 1.1, 9.3, 0.1, 1.7, 4], serving: [80, '1 medium'], tags: ['vegetable', 'low-energy-density'], g: [40, 160] },

  // --- Fruit ---------------------------------------------------------------
  { id: 'banana', name: 'Banana', group: 'fruits', roles: ['fruit', 'snack', 'carb'],
    n: [89, 1.1, 23, 0.3, 2.6, 1], serving: [120, '1 medium'], tags: ['fruit', 'high-carb-fruit'], g: [60, 250] },
  { id: 'apple', name: 'Apple', group: 'fruits', roles: ['fruit', 'snack'],
    n: [52, 0.3, 14, 0.2, 2.4, 1], serving: [180, '1 large'], tags: ['fruit', 'low-energy-density'], g: [80, 300] },
  { id: 'blueberries', name: 'Blueberries', group: 'fruits', roles: ['fruit', 'snack'],
    n: [57, 0.7, 14, 0.3, 2.4, 1], serving: [120, '1 handful'], tags: ['fruit', 'berry', 'low-energy-density'], g: [50, 250] },
  { id: 'strawberries', name: 'Strawberries', group: 'fruits', roles: ['fruit', 'snack'],
    n: [32, 0.7, 7.7, 0.3, 2, 1], serving: [150, '1 bowl'], tags: ['fruit', 'berry', 'low-energy-density'], g: [60, 300] },
  { id: 'raspberries', name: 'Raspberries', group: 'fruits', roles: ['fruit', 'snack'],
    n: [52, 1.2, 12, 0.7, 6.5, 1], serving: [120, '1 handful'], tags: ['fruit', 'berry', 'low-energy-density', 'high-fiber'], g: [50, 250] },
  { id: 'orange', name: 'Orange', group: 'fruits', roles: ['fruit', 'snack'],
    n: [47, 0.9, 12, 0.1, 2.4, 0], serving: [150, '1 large'], tags: ['fruit', 'low-energy-density'], g: [80, 300] },
  { id: 'grapes', name: 'Grapes', group: 'fruits', roles: ['fruit', 'snack'],
    n: [69, 0.7, 18, 0.2, 0.9, 2], serving: [120, '1 handful'], tags: ['fruit', 'high-carb-fruit'], g: [60, 250] },
  { id: 'mango', name: 'Mango', group: 'fruits', roles: ['fruit', 'snack'],
    n: [60, 0.8, 15, 0.4, 1.6, 1], serving: [150, '1/2 fruit'], tags: ['fruit', 'high-carb-fruit'], g: [60, 250] },
  { id: 'pineapple', name: 'Pineapple', group: 'fruits', roles: ['fruit', 'snack'],
    n: [50, 0.5, 13, 0.1, 1.4, 1], serving: [150, '1 bowl'], tags: ['fruit', 'high-carb-fruit', 'low-energy-density'], g: [60, 250] },
  { id: 'dates', name: 'Dates', group: 'fruits', roles: ['snack'],
    n: [282, 2.5, 75, 0.4, 8, 2], serving: [40, '2 dates'], tags: ['fruit', 'high-carb-fruit', 'high-fiber'], g: [15, 80] },

  // --- Fats, nuts, seeds ---------------------------------------------------
  { id: 'olive-oil', name: 'Extra virgin olive oil', group: 'fats-oils', roles: ['fat'],
    n: [884, 0, 0, 100, 0, 2], serving: [14, '1 tbsp'], tags: ['oil', 'olive-oil', 'plant', 'monounsaturated'], g: [5, 40] },
  { id: 'avocado', name: 'Avocado', group: 'fats-oils', roles: ['fat', 'vegetable'],
    n: [160, 2, 8.5, 14.7, 6.7, 7], serving: [100, '1/2 avocado'], tags: ['fruit', 'plant', 'monounsaturated', 'high-fiber'], g: [40, 200] },
  { id: 'almonds', name: 'Almonds', group: 'nuts-seeds-legumes', roles: ['fat', 'snack'],
    n: [579, 21, 22, 50, 12.5, 1], serving: [30, '1 handful'], tags: ['nut', 'plant', 'plant-protein', 'high-fiber'], g: [10, 60] },
  { id: 'walnuts', name: 'Walnuts', group: 'nuts-seeds-legumes', roles: ['fat', 'snack'],
    n: [654, 15, 14, 65, 6.7, 2], serving: [30, '1 handful'], tags: ['nut', 'plant', 'omega3'], g: [10, 60] },
  { id: 'cashews', name: 'Cashews', group: 'nuts-seeds-legumes', roles: ['fat', 'snack'],
    n: [553, 18, 30, 44, 3.3, 12], serving: [30, '1 handful'], tags: ['nut', 'plant', 'plant-protein'], g: [10, 60] },
  { id: 'peanut-butter', name: 'Peanut butter', group: 'nuts-seeds-legumes', roles: ['fat', 'snack'],
    n: [588, 25, 20, 50, 6, 17], serving: [32, '2 tbsp'], tags: ['nut', 'legume', 'plant', 'plant-protein'], g: [10, 60] },
  { id: 'chia', name: 'Chia seeds', group: 'nuts-seeds-legumes', roles: ['fat', 'breakfast'],
    n: [486, 17, 42, 31, 34, 16], serving: [20, '2 tbsp'], tags: ['seed', 'plant', 'omega3', 'high-fiber'], g: [8, 40] },
  { id: 'flaxseed', name: 'Ground flaxseed', group: 'nuts-seeds-legumes', roles: ['fat', 'breakfast'],
    n: [534, 18, 29, 42, 27, 30], serving: [20, '2 tbsp'], tags: ['seed', 'plant', 'omega3', 'high-fiber'], g: [8, 40] },
  { id: 'pumpkin-seeds', name: 'Pumpkin seeds', group: 'nuts-seeds-legumes', roles: ['fat', 'snack'],
    n: [559, 30, 11, 49, 6, 7], serving: [30, '1 handful'], tags: ['seed', 'plant', 'plant-protein'], g: [10, 60] },
  { id: 'tahini', name: 'Tahini', group: 'nuts-seeds-legumes', roles: ['fat'],
    n: [595, 17, 21, 54, 9.3, 115], serving: [20, '1 tbsp'], tags: ['seed', 'plant'], g: [8, 45] },
  { id: 'olives', name: 'Olives', group: 'fats-oils', roles: ['fat', 'snack'],
    n: [145, 1, 6, 15, 3.2, 1556], serving: [40, '8 olives'], tags: ['olive-oil', 'plant', 'monounsaturated', 'high-sodium'], g: [15, 80] },
  { id: 'hummus', name: 'Hummus', group: 'nuts-seeds-legumes', roles: ['fat', 'snack'],
    n: [166, 7.9, 14, 9.6, 6, 379], serving: [60, '1 portion'], tags: ['legume', 'plant', 'plant-protein'], g: [25, 120] },
  { id: 'dark-chocolate', name: 'Dark chocolate, 85%', group: 'sweets', roles: ['snack'],
    n: [598, 7.8, 46, 43, 11, 20], serving: [20, '2 squares'], tags: ['plant', 'treat'], g: [10, 50] },

  // --- Plant milks ---------------------------------------------------------
  { id: 'soy-milk', name: 'Soy milk, unsweetened', group: 'dairy', roles: ['drink', 'breakfast'],
    n: [33, 3.3, 1.8, 1.8, 0.6, 51], serving: [250, '1 glass'], tags: ['plant', 'soy', 'plant-protein', 'low-energy-density'], g: [100, 400] },
  { id: 'almond-milk', name: 'Almond milk, unsweetened', group: 'dairy', roles: ['drink', 'breakfast'],
    n: [15, 0.6, 0.6, 1.2, 0.3, 63], serving: [250, '1 glass'], tags: ['plant', 'nut', 'low-energy-density'], g: [100, 400] },
];

/** Portion bounds used when a food does not declare its own. */
const DEFAULT_BOUNDS = [40, 250];

function normalize(raw) {
  const [kcal, protein, carb, fat, fiber = 0, sodium = 0] = raw.n;
  const [servingG, servingLabel] = raw.serving;
  const [minG, maxG] = raw.g ?? DEFAULT_BOUNDS;
  const energyDensity = kcal / 100; // kcal per gram

  const tags = new Set(raw.tags);
  // Derived tags, so patterns can select on them without every entry restating.
  if (energyDensity <= 1.5) tags.add('low-energy-density');
  if (!tags.has('animal')) tags.add('plant');
  if (fiber >= 6) tags.add('high-fiber');

  return {
    id: raw.id,
    name: raw.name,
    group: raw.group,
    roles: raw.roles,
    tags: [...tags],
    per100g: { kcal, protein, carb, fat, fiber, sodium },
    serving: { g: servingG, label: servingLabel },
    bounds: { min: minG, max: maxG },
    energyDensity,
  };
}

export const FOODS = RAW.map(normalize);

const BY_ID = new Map(FOODS.map((f) => [f.id, f]));
export const getFood = (id) => BY_ID.get(id);

/**
 * Net carbohydrate: total minus fibre. This is the number low-carb patterns are
 * actually specified in — "20–50 g of carbs" on keto has always meant net, and
 * applying the ceiling to total carbs instead makes leafy vegetables look
 * unaffordable while letting genuinely high-carb foods through.
 */
export const netCarbs = (carbG, fiberG) => Math.max(0, carbG - fiberG);

export const netCarbsPer100g = (food) => netCarbs(food.per100g.carb, food.per100g.fiber);

/** Nutrition for an arbitrary portion, in grams. */
export function nutritionFor(food, grams) {
  const scale = grams / 100;
  const n = food.per100g;
  return {
    kcal: n.kcal * scale,
    proteinG: n.protein * scale,
    carbG: n.carb * scale,
    netCarbG: netCarbs(n.carb, n.fiber) * scale,
    fatG: n.fat * scale,
    fiberG: n.fiber * scale,
    sodiumMg: n.sodium * scale,
  };
}

export const emptyNutrition = () => ({ kcal: 0, proteinG: 0, carbG: 0, netCarbG: 0, fatG: 0, fiberG: 0, sodiumMg: 0 });

export function addNutrition(a, b) {
  return {
    kcal: a.kcal + b.kcal,
    proteinG: a.proteinG + b.proteinG,
    carbG: a.carbG + b.carbG,
    netCarbG: (a.netCarbG ?? 0) + (b.netCarbG ?? 0),
    fatG: a.fatG + b.fatG,
    fiberG: a.fiberG + b.fiberG,
    sodiumMg: a.sodiumMg + b.sodiumMg,
  };
}

export const sumNutrition = (items) => items.reduce((acc, n) => addNutrition(acc, n), emptyNutrition());

/** True when the food satisfies the pattern's exclusion rules. */
export function isAllowed(food, pattern) {
  const excluded = pattern.exclude ?? [];
  if (excluded.some((tag) => food.tags.includes(tag))) return false;

  // Net-carb density ceiling. Tag-based exclusion alone lets cashews (27 g net
  // carbs per 100 g) into a keto plan, because no keto tag happens to apply.
  if (pattern.maxNetCarbPer100g != null && netCarbsPer100g(food) > pattern.maxNetCarbPer100g) return false;
  if (pattern.maxEnergyDensity && food.energyDensity > pattern.maxEnergyDensity) {
    // Fats are exempt: no pattern can hit a fat target using only foods under
    // 1.6 kcal/g, since pure fat is 9.
    if (!food.roles.includes('fat')) return false;
  }
  return true;
}

/** Foods a pattern allows, optionally restricted to a slot role. */
export function candidates(pattern, role, extraFilter) {
  return FOODS.filter(
    (f) => (!role || f.roles.includes(role)) && isAllowed(f, pattern) && (!extraFilter || extraFilter(f)),
  );
}
