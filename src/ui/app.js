/**
 * UI controller. Plain DOM, no framework: the app re-renders the active tab
 * from state on every change, which at this size is both fast enough and much
 * easier to reason about than incremental updates.
 */

import { computePlan, defaultState, upsertLog, removeLog, validateProfile, validateTarget, headline } from '../core/app-state.js';
import * as storage from '../core/storage.js';
import { GOALS, PATTERNS, TIMINGS } from '../core/diets.js';
import { ACTIVITY_LEVELS } from '../core/energy.js';
import { isoDate, formatDate, fromKg, toKg, round, daysBetween } from '../core/units.js';
import { weightChart, weeklyChangeChart, macroBar, attachHover } from './charts.js';

const TABS = [
  { id: 'plan', label: 'Today’s plan' },
  { id: 'log', label: 'Log' },
  { id: 'progress', label: 'Progress' },
  { id: 'setup', label: 'Setup' },
  { id: 'diets', label: 'Diets' },
];

let state = storage.load();
let ui = { tab: state.onboarded ? 'plan' : 'setup', day: 0, formErrors: {} };

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const weightUnit = () => state.units.weight;
const toDisplay = (kg, digits = 1) => round(fromKg(kg, weightUnit()), digits);
const fromDisplay = (value) => toKg(Number(value), weightUnit());

function persist() {
  if (!storage.save(state)) {
    console.warn('Changes are not being saved — check that this browser allows local storage.');
  }
}

function setState(patch) {
  state = { ...state, ...patch };
  persist();
  render();
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

function render() {
  const plan = computePlan(state);
  $('#tabs').innerHTML = TABS.map(
    (t) => `<button role="tab" data-tab="${t.id}" aria-selected="${ui.tab === t.id}">${esc(t.label)}</button>`,
  ).join('');

  const head = headline(plan);
  $('#header-summary').innerHTML = state.onboarded
    ? `<span class="pill">${esc(plan.goal.label)}</span> <span class="pill">${esc(plan.pattern.label)}</span> <span class="pill">${head.targetKcal.toLocaleString()} kcal/day</span>`
    : '<span class="tiny">Set up your profile to get started</span>';

  const views = { plan: renderPlan, log: renderLog, progress: renderProgress, setup: renderSetup, diets: renderDiets };
  $('#view').innerHTML = views[ui.tab](plan);

  if (ui.tab === 'progress') wireCharts(plan);
}

function wireCharts(plan) {
  const trendEl = $('#chart-weight');
  if (trendEl?.dataset.points) attachHover(trendEl, JSON.parse(trendEl.dataset.points));

  const weeklyEl = $('#chart-weekly');
  if (weeklyEl?.dataset.points) {
    attachHover(weeklyEl, JSON.parse(weeklyEl.dataset.points), { keyAttr: 'data-index', keyField: 'index' });
  }
}

// ---------------------------------------------------------------------------
// Plan view
// ---------------------------------------------------------------------------

function renderPlan(plan) {
  if (!state.onboarded) {
    return `<div class="card"><h2>Welcome</h2><p class="sub">This app builds a meal plan around a calorie target derived from your body, your goal, and — once you start logging — how your weight actually responds.</p>
      <p>Head to <strong>Setup</strong> to enter your details and pick a diet.</p>
      <div class="button-row"><button class="action primary" data-goto="setup">Get started</button></div></div>`;
  }

  const head = headline(plan);
  const { macros, energy, week } = plan;
  const day = week.days[Math.min(ui.day, week.days.length - 1)];

  return `
    ${renderHeadline(plan, head)}
    ${renderNotes(plan)}
    <div class="card">
      <div class="spread">
        <div><h2>Meal plan</h2><div class="sub">${esc(plan.pattern.label)} · ${esc(plan.timing.label)} · 7-day rotation</div></div>
        <button class="action" data-action="reshuffle">Shuffle plan</button>
      </div>
      <div class="day-strip">
        ${week.days
          .map(
            (d, i) =>
              `<button data-day="${i}" aria-pressed="${i === Math.min(ui.day, week.days.length - 1)}">${
                d.date ? esc(dayLabel(d.date, i)) : `Day ${i + 1}`
              }</button>`,
          )
          .join('')}
      </div>
      <hr class="rule">
      ${day.meals.map(renderMeal).join('')}
      <hr class="rule">
      ${renderDayTotals(day, macros)}
    </div>
    ${plan.servings ? renderServings(plan) : ''}
    ${renderShoppingList(week)}
  `;
}

function renderHeadline(plan, head) {
  const { energy, macros, calibration } = plan;
  const dir = energy.direction;
  const rateText =
    dir === 0
      ? 'holding steady'
      : `${energy.rateKgPerWeek > 0 ? '+' : '−'}${Math.abs(toDisplay(energy.rateKgPerWeek, 2))} ${weightUnit()}/week`;

  return `
    <div class="card">
      <div class="label tiny">Eat this many calories per day</div>
      <div class="hero">
        <span class="figure">${head.targetKcal.toLocaleString()}</span>
        <span class="unit">kcal</span>
        <span class="aside">${
          head.adjustmentKcal === 0
            ? 'at maintenance'
            : `${head.adjustmentKcal > 0 ? '+' : '−'}${Math.abs(head.adjustmentKcal)} kcal vs maintenance (${calibration.tdeeKcal.toLocaleString()})`
        }</span>
      </div>
      ${macroBar(macros)}
      <div class="tiles" style="margin-top:1rem">
        <div class="tile"><div class="label">Rate</div><div class="value" style="font-size:1.15rem">${esc(rateText)}</div>
          <div class="delta">${energy.ratePctPerWeek}% of bodyweight</div></div>
        <div class="tile"><div class="label">To go</div><div class="value">${Math.abs(toDisplay(energy.deltaKg, 1))}<span class="unit">${weightUnit()}</span></div>
          <div class="delta">${toDisplay(plan.profile.weightKg, 1)} → ${toDisplay(energy.targetWeightKg, 1)} ${weightUnit()}</div></div>
        <div class="tile"><div class="label">Target date</div><div class="value" style="font-size:1.15rem">${
          energy.etaDate ? esc(formatDate(energy.etaDate)) : '—'
        }</div><div class="delta">${energy.weeksToGoal ? `${energy.weeksToGoal} weeks` : 'no change planned'}</div></div>
        <div class="tile"><div class="label">Maintenance</div><div class="value">${calibration.tdeeKcal.toLocaleString()}<span class="unit">kcal</span></div>
          <div class="delta">${
            calibration.source === 'formula'
              ? 'estimated from formula'
              : `${Math.round(calibration.confidence * 100)}% from your own data`
          }</div></div>
      </div>
    </div>`;
}

function renderNotes(plan) {
  const items = [
    ...plan.notes.map((n) => ({ level: n.level, text: n.text })),
    ...plan.warnings.map((w) => ({ level: 'warn', text: `${w.source}: ${w.text}` })),
  ];
  if (!items.length) return '';
  const icon = { warn: '⚠', info: 'ℹ', critical: '⛔', good: '✓' };
  return `<div>${items
    .map((n) => `<div class="note ${esc(n.level)}"><span class="icon">${icon[n.level] ?? 'ℹ'}</span><span>${esc(n.text)}</span></div>`)
    .join('')}</div>`;
}

function renderMeal(meal) {
  return `
    <div class="meal">
      <div class="meal-head">
        <span class="name">${esc(meal.label)}<span class="tiny" style="font-weight:400"> · ${esc(meal.templateName)}</span></span>
        <span class="kcal">${meal.totals.kcal} kcal · ${meal.totals.proteinG}P / ${meal.totals.carbG}C / ${meal.totals.fatG}F</span>
      </div>
      <ul class="meal-items">
        ${meal.items
          .map(
            (i) =>
              `<li><span>${esc(i.name)}</span><span class="portion">${i.grams} g${
                i.servings >= 0.4 ? ` · ${i.servings}× ${esc(i.servingLabel)}` : ''
              }</span></li>`,
          )
          .join('')}
      </ul>
    </div>`;
}

function renderDayTotals(day, macros) {
  const row = (label, actual, target, unit = 'g') => {
    const diff = actual - target;
    const pct = target ? Math.round((diff / target) * 100) : 0;
    return `<tr><td>${esc(label)}</td><td class="num">${actual}${unit}</td><td class="num">${target}${unit}</td>
      <td class="num" style="color:${Math.abs(pct) <= 10 ? 'var(--text-secondary)' : 'var(--serious)'}">${pct > 0 ? '+' : ''}${pct}%</td></tr>`;
  };
  return `
    <details open>
      <summary>Day totals vs target</summary>
      <div class="table-wrap"><table>
        <thead><tr><th>Nutrient</th><th class="num">Plan</th><th class="num">Target</th><th class="num">Diff</th></tr></thead>
        <tbody>
          ${row('Calories', day.totals.kcal, macros.kcal, '')}
          ${row('Protein', day.totals.proteinG, macros.proteinG)}
          ${row('Carbs', day.totals.carbG, macros.carbG)}
          ${row('Fat', day.totals.fatG, macros.fatG)}
          ${row('Fibre', day.totals.fiberG, macros.fiberG)}
        </tbody>
      </table></div>
      <p class="tiny" style="margin-top:.5rem">Sodium ${day.totals.sodiumMg} mg${
        macros.sodiumMaxMg ? ` (target under ${macros.sodiumMaxMg} mg)` : ''
      }${macros.carbTargetIsNet ? ` · net carbs ${day.totals.netCarbG} g` : ''}</p>
    </details>`;
}

function renderServings(plan) {
  return `
    <div class="card">
      <h3>${esc(plan.pattern.label)} daily servings</h3>
      <div class="sub">Scaled to your ${plan.macros.kcal} kcal target.</div>
      <div class="table-wrap"><table>
        <thead><tr><th>Food group</th><th class="num">Target</th></tr></thead>
        <tbody>${plan.servings
          .map(
            (s) =>
              `<tr><td>${esc(s.group.replace(/-/g, ' '))}</td><td class="num">${
                s.perDay ? `${s.perDay} / day` : `${s.perWeek} / week`
              }<div class="tiny">${esc(s.unit)}</div></td></tr>`,
          )
          .join('')}</tbody>
      </table></div>
      ${plan.macros.sodiumMaxMg ? `<p class="tiny">Sodium ceiling ${plan.macros.sodiumMaxMg} mg/day (1,500 mg is the ideal target).</p>` : ''}
    </div>`;
}

function renderShoppingList(week) {
  return `
    <div class="card">
      <details>
        <summary>Shopping list for the week</summary>
        ${week.shoppingList
          .map(
            (g) => `<h4 style="margin-top:.75rem;font-size:.8rem;color:var(--text-secondary)">${esc(g.group.replace(/-/g, ' '))}</h4>
          <ul class="meal-items">${g.items
            .map((i) => `<li><span>${esc(i.name)}</span><span class="portion">${i.grams >= 1000 ? `${i.kg} kg` : `${i.grams} g`}</span></li>`)
            .join('')}</ul>`,
          )
          .join('')}
      </details>
    </div>`;
}

const dayLabel = (iso, i) => (i === 0 ? 'Today' : new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short' }));

// ---------------------------------------------------------------------------
// Log view
// ---------------------------------------------------------------------------

function renderLog(plan) {
  const today = isoDate();
  const todayWeight = state.weightLogs.find((l) => l.date === today);
  const todayIntake = state.intakeLogs.find((l) => l.date === today);

  const dates = [...new Set([...state.weightLogs.map((l) => l.date), ...state.intakeLogs.map((l) => l.date)])]
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 30);
  const weightBy = new Map(state.weightLogs.map((l) => [l.date, l.weightKg]));
  const intakeBy = new Map(state.intakeLogs.map((l) => [l.date, l.kcal]));
  const trendBy = new Map(plan.history.map((h) => [h.date, h.trendKg]));

  return `
    <div class="card">
      <h2>Log today</h2>
      <div class="sub">Weigh yourself at the same time each day — first thing, after the toilet, before eating. Consistency matters far more than the number.</div>
      <div class="inline">
        <div class="field">
          <label for="log-date">Date</label>
          <input type="date" id="log-date" value="${today}" max="${today}">
        </div>
        <div class="field">
          <label for="log-weight">Weight (${weightUnit()})</label>
          <input type="number" id="log-weight" step="0.1" inputmode="decimal" placeholder="${
            todayWeight ? toDisplay(todayWeight.weightKg) : toDisplay(plan.profile.weightKg)
          }">
        </div>
        <div class="field">
          <label for="log-kcal">Calories eaten <span class="tiny">(optional)</span></label>
          <input type="number" id="log-kcal" step="10" inputmode="numeric" placeholder="${todayIntake ? todayIntake.kcal : plan.macros.kcal}">
        </div>
        <button class="action primary" data-action="save-log">Save</button>
      </div>
      <p class="tiny" style="margin-top:.75rem">Weight alone is enough to keep your plan honest. Adding calories lets the app work out your actual maintenance instead of estimating it — worth doing for a couple of weeks even if you stop afterwards.</p>
    </div>

    ${renderCalibrationStatus(plan)}

    <div class="card">
      <h3>Recent entries</h3>
      ${
        dates.length
          ? `<div class="table-wrap"><table>
              <thead><tr><th>Date</th><th class="num">Weight</th><th class="num">Trend</th><th class="num">Calories</th><th></th></tr></thead>
              <tbody>${dates
                .map(
                  (d) => `<tr>
                    <td>${esc(formatDate(d))}</td>
                    <td class="num">${weightBy.has(d) ? `${toDisplay(weightBy.get(d))} ${weightUnit()}` : '—'}</td>
                    <td class="num">${trendBy.has(d) ? `${toDisplay(trendBy.get(d))}` : '—'}</td>
                    <td class="num">${intakeBy.has(d) ? intakeBy.get(d).toLocaleString() : '—'}</td>
                    <td class="num"><button class="action quiet" data-action="delete-log" data-date="${d}" title="Delete this entry">✕</button></td>
                  </tr>`,
                )
                .join('')}</tbody>
            </table></div>`
          : '<div class="empty">Nothing logged yet. Your first weigh-in starts the trend.</div>'
      }
    </div>`;
}

function renderCalibrationStatus(plan) {
  const { calibration, rateAdjustment, usingRateAdjustment } = plan;
  const observed = calibration.observed;

  return `
    <div class="card">
      <h3>Calibration</h3>
      <div class="sub">How much of your calorie target now comes from your own data rather than a formula.</div>
      <div class="tiles">
        <div class="tile"><div class="label">Formula estimate</div><div class="value">${calibration.formulaTdeeKcal.toLocaleString()}<span class="unit">kcal</span></div>
          <div class="delta">${esc(plan.formula.method === 'katch-mcardle' ? 'Katch-McArdle' : 'Mifflin-St Jeor')} · ±${plan.formula.uncertaintyKcal}</div></div>
        <div class="tile"><div class="label">Measured from your data</div><div class="value">${
          calibration.observedTdeeKcal ? calibration.observedTdeeKcal.toLocaleString() : '—'
        }<span class="unit">${calibration.observedTdeeKcal ? 'kcal' : ''}</span></div>
          <div class="delta">${observed.weighIns} weigh-ins · ${observed.intakeDays} intake days</div></div>
        <div class="tile"><div class="label">In use</div><div class="value">${calibration.tdeeKcal.toLocaleString()}<span class="unit">kcal</span></div>
          <div class="delta">${Math.round(calibration.confidence * 100)}% measured</div></div>
        <div class="tile"><div class="label">Actual rate</div><div class="value" style="font-size:1.15rem">${
          rateAdjustment.observedRateKgPerWeek === null
            ? '—'
            : `${rateAdjustment.observedRateKgPerWeek > 0 ? '+' : ''}${toDisplay(rateAdjustment.observedRateKgPerWeek, 2)} ${weightUnit()}/wk`
        }</div><div class="delta">${
          rateAdjustment.observedRateKgPerWeek === null
            ? 'needs more data'
            : `planned ${toDisplay(rateAdjustment.plannedRateKgPerWeek, 2)}`
        }</div></div>
      </div>
      <p class="tiny" style="margin-top:.75rem">${esc(rateAdjustment.reason)}${
        usingRateAdjustment ? ' Applied to your target, damped so one noisy week cannot swing the plan.' : ''
      }</p>
    </div>`;
}

// ---------------------------------------------------------------------------
// Progress view
// ---------------------------------------------------------------------------

function renderProgress(plan) {
  const convert = (kg) => fromKg(kg, weightUnit());
  const trend = weightChart({
    history: plan.history,
    trajectory: plan.trajectory,
    targetWeightKg: state.targetWeightKg,
    unit: weightUnit(),
    convert,
  });
  const weekly = weeklyChangeChart({ rows: plan.weekly, unit: weightUnit(), convert });

  return `
    <div class="card">
      <h2>Weight</h2>
      <div class="sub">Daily readings are noise; the trend line is the signal. The faded continuation is where your current calorie target leads.</div>
      ${
        trend.svg
          ? `<div class="chart" id="chart-weight" data-points='${esc(JSON.stringify(trend.points))}'>${trend.svg}<div class="chart-tooltip"></div></div>
             <div class="legend">
               <span class="item"><span class="key" style="background:var(--muted)"></span>Scale reading</span>
               <span class="item"><span class="key line" style="background:var(--series-1)"></span>Trend</span>
               <span class="item"><span class="key line" style="background:var(--series-1);opacity:.32"></span>Projection</span>
             </div>`
          : '<div class="empty">Log a few weigh-ins and this chart appears.</div>'
      }
    </div>

    <div class="card">
      <h3>Change per week</h3>
      <div class="sub">Week-over-week movement in trend weight.</div>
      ${
        weekly.svg
          ? `<div class="chart" id="chart-weekly" data-points='${esc(JSON.stringify(weekly.points))}'>${weekly.svg}<div class="chart-tooltip"></div></div>`
          : '<div class="empty">Needs at least two weeks of weigh-ins.</div>'
      }
      ${
        plan.weekly.length
          ? `<div class="table-wrap" style="margin-top:.75rem"><table>
              <thead><tr><th>Week</th><th class="num">Trend weight</th><th class="num">Change</th><th class="num">Avg intake</th><th class="num">Weigh-ins</th></tr></thead>
              <tbody>${[...plan.weekly]
                .reverse()
                .map(
                  (r) => `<tr>
                    <td>${r.weeksAgo === 0 ? 'This week' : `${r.weeksAgo} week${r.weeksAgo === 1 ? '' : 's'} ago`}</td>
                    <td class="num">${toDisplay(r.avgTrendKg)} ${weightUnit()}</td>
                    <td class="num">${r.changeKg === null ? '—' : `${r.changeKg > 0 ? '+' : ''}${toDisplay(r.changeKg, 2)}`}</td>
                    <td class="num">${r.avgIntakeKcal ? r.avgIntakeKcal.toLocaleString() : '—'}</td>
                    <td class="num">${r.weighIns}</td>
                  </tr>`,
                )
                .join('')}</tbody>
            </table></div>`
          : ''
      }
    </div>

    ${renderCalibrationStatus(plan)}`;
}

// ---------------------------------------------------------------------------
// Setup view
// ---------------------------------------------------------------------------

function renderSetup(plan) {
  const p = state.profile;
  const e = ui.formErrors;
  const err = (field) => (e[field] ? `<div class="error">${esc(e[field])}</div>` : '');

  return `
    <div class="card">
      <h2>About you</h2>
      <div class="sub">Used to estimate what you burn. Body fat is optional — supply it and the app switches to a formula that accounts for lean mass.</div>
      <div class="grid three">
        <div class="field"><label for="f-sex">Sex</label>
          <select id="f-sex">${['male', 'female', 'other']
            .map((s) => `<option value="${s}" ${p.sex === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`)
            .join('')}</select>
          <div class="hint">Affects the BMR formula's constant.</div></div>
        <div class="field"><label for="f-age">Age</label><input type="number" id="f-age" value="${esc(p.age)}" min="14" max="100">${err('age')}</div>
        <div class="field"><label for="f-height">Height (cm)</label><input type="number" id="f-height" value="${esc(p.heightCm)}" min="120" max="230">${err('heightCm')}</div>
        <div class="field"><label for="f-weight">Current weight (${weightUnit()})</label>
          <input type="number" id="f-weight" step="0.1" value="${toDisplay(p.weightKg)}">${err('weightKg')}
          ${plan.trendWeightKg ? `<div class="hint">Planning uses your trend weight, ${toDisplay(plan.trendWeightKg)} ${weightUnit()}.</div>` : ''}</div>
        <div class="field"><label for="f-bodyfat">Body fat % <span class="tiny">(optional)</span></label>
          <input type="number" id="f-bodyfat" step="0.5" value="${p.bodyFatPct ?? ''}" placeholder="—">${err('bodyFatPct')}</div>
        <div class="field"><label for="f-units">Units</label>
          <select id="f-units">
            <option value="kg" ${weightUnit() === 'kg' ? 'selected' : ''}>Kilograms</option>
            <option value="lb" ${weightUnit() === 'lb' ? 'selected' : ''}>Pounds</option>
          </select></div>
      </div>
      <div class="field"><label for="f-activity">Activity level</label>
        <select id="f-activity">${ACTIVITY_LEVELS.map(
          (a) => `<option value="${a.id}" ${p.activity === a.id ? 'selected' : ''}>${esc(a.label)} (×${a.multiplier}) — ${esc(a.hint)}</option>`,
        ).join('')}</select>
        <div class="hint">Most people land on “lightly active”. Overstating this is the most common way a calorie target ends up too high.</div></div>
    </div>

    <div class="card">
      <h2>Target</h2>
      <div class="sub">Set a weight, and optionally a date. Rates outside the safe band get capped and explained rather than silently obeyed.</div>
      <div class="inline">
        <div class="field"><label for="f-target">Target weight (${weightUnit()})</label>
          <input type="number" id="f-target" step="0.1" value="${toDisplay(state.targetWeightKg)}">${err('targetWeightKg')}</div>
        <div class="field"><label for="f-targetdate">Target date <span class="tiny">(optional)</span></label>
          <input type="date" id="f-targetdate" value="${state.targetDate ?? ''}" min="${isoDate()}">${err('targetDate')}</div>
      </div>
    </div>

    <div class="card">
      <h2>Goal</h2>
      <div class="sub">The energy strategy: how many calories, and how they split.</div>
      <div class="choices">${GOALS.map(
        (g) => `<button class="choice" data-set="goalId" data-value="${g.id}" aria-pressed="${state.goalId === g.id}">
          <div class="name">${esc(g.label)}</div><div class="tagline">${esc(g.tagline)}</div></button>`,
      ).join('')}</div>
      <p class="tiny" style="margin-top:.75rem">${esc(plan.goal.blurb)}</p>
    </div>

    <div class="card">
      <h2>Eating pattern</h2>
      <div class="sub">Which foods, and the quality rules. Independent of your goal — any pattern works in a deficit or a surplus.</div>
      <div class="choices">${PATTERNS.map(
        (pt) => `<button class="choice" data-set="patternId" data-value="${pt.id}" aria-pressed="${state.patternId === pt.id}">
          <div class="name">${esc(pt.label)}</div><div class="tagline">${esc(pt.tagline)}</div></button>`,
      ).join('')}</div>
      <p class="tiny" style="margin-top:.75rem">${esc(plan.pattern.blurb)}</p>
    </div>

    <div class="card">
      <h2>Meal timing</h2>
      <div class="sub">How the same daily targets get divided up.</div>
      <div class="choices">${TIMINGS.map(
        (t) => `<button class="choice" data-set="timingId" data-value="${t.id}" aria-pressed="${state.timingId === t.id}">
          <div class="name">${esc(t.label)}</div><div class="tagline">${esc(t.tagline)}</div></button>`,
      ).join('')}</div>
    </div>

    <div class="card">
      <div class="button-row">
        <button class="action primary" data-action="save-setup">Save and build my plan</button>
        <button class="action" data-action="export">Export data</button>
        <button class="action" data-action="import">Import data</button>
        <button class="action danger" data-action="reset">Reset everything</button>
      </div>
      <input type="file" id="import-file" accept="application/json" hidden>
      <p class="tiny" style="margin-top:.75rem">Everything is stored in this browser only — nothing is uploaded anywhere. Clearing site data will erase it, so export a backup now and then.</p>
    </div>`;
}

// ---------------------------------------------------------------------------
// Diets reference view
// ---------------------------------------------------------------------------

function renderDiets() {
  const section = (title, blurb, items, extra = () => '') => `
    <div class="card">
      <h2>${esc(title)}</h2>
      <div class="sub">${esc(blurb)}</div>
      ${items
        .map(
          (i) => `<div style="padding:.7rem 0;border-top:1px solid var(--grid)">
            <div class="spread"><strong>${esc(i.label)}</strong><span class="tiny">${esc(i.tagline ?? '')}</span></div>
            <p class="muted" style="margin:.35rem 0 0">${esc(i.blurb ?? '')}</p>
            ${i.evidence ? `<p class="tiny" style="margin:.3rem 0 0">Evidence: ${esc(i.evidence)}</p>` : ''}
            ${i.warn ? `<div class="note warn" style="margin-top:.5rem"><span class="icon">⚠</span><span>${esc(i.warn)}</span></div>` : ''}
            ${extra(i)}
          </div>`,
        )
        .join('')}
    </div>`;

  return `
    <div class="card">
      <h2>How this app models diets</h2>
      <p class="muted">Most apps present one flat list mixing "build muscle" with "Mediterranean" — but those answer different questions. A goal sets <em>how much</em> you eat; a pattern sets <em>what</em>; timing sets <em>when</em>. They are independent, so a Mediterranean cut is just a cut with Mediterranean food rules. Full research notes and citations are in <code>docs/DIETS.md</code>.</p>
    </div>
    ${section('Goals', 'The energy strategy — calories and macro split.', GOALS, (g) =>
      `<p class="tiny" style="margin:.3rem 0 0">Protein ${g.proteinGPerKg} g/kg · fat floor ${g.minFatGPerKg} g/kg${
        g.direction ? ` · ${(g.rate.minPct * 100).toFixed(2)}–${(g.rate.maxPct * 100).toFixed(2)}% bodyweight/week` : ''
      }</p>`,
    )}
    ${section('Eating patterns', 'Food rules and quality constraints.', PATTERNS, (p) => {
      const bits = [];
      if (p.maxCarbG) bits.push(`net carbs ≤ ${p.maxCarbG} g`);
      if (p.maxCarbPctKcal) bits.push(`carbs ≤ ${Math.round(p.maxCarbPctKcal * 100)}% of calories`);
      if (p.fatPctKcal) bits.push(`fat ≈ ${Math.round(p.fatPctKcal * 100)}% of calories`);
      if (p.sodiumMaxMg) bits.push(`sodium ≤ ${p.sodiumMaxMg} mg`);
      if (p.exclude?.length) bits.push(`excludes ${p.exclude.map((t) => t.replace(/-/g, ' ')).join(', ')}`);
      if (p.limitDays) bits.push(...Object.entries(p.limitDays).map(([t, d]) => `${t.replace(/-/g, ' ')} max ${d} day${d === 1 ? '' : 's'}/week`));
      if (p.minWeekly) bits.push(...Object.entries(p.minWeekly).map(([t, n]) => `${t.replace(/-/g, ' ')} at least ${n}×/week`));
      return bits.length ? `<p class="tiny" style="margin:.3rem 0 0">${esc(bits.join(' · '))}</p>` : '';
    })}
    ${section('Meal timing', 'Scheduling, not composition.', TIMINGS, (t) =>
      `<p class="tiny" style="margin:.3rem 0 0">${t.meals.map((m) => `${esc(m.label)} ${Math.round(m.kcalPct * 100)}%`).join(' · ')}</p>`,
    )}
    <div class="card">
      <div class="note info"><span class="icon">ℹ</span><span>Not medical advice. These are population-level heuristics. Anyone with a medical condition, a history of disordered eating, or who is pregnant should work from clinical guidance instead.</span></div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-tab], [data-action], [data-set], [data-day], [data-goto]');
  if (!target) return;

  if (target.dataset.tab) {
    ui.tab = target.dataset.tab;
    return render();
  }
  if (target.dataset.goto) {
    ui.tab = target.dataset.goto;
    return render();
  }
  if (target.dataset.day !== undefined && target.dataset.day !== '') {
    ui.day = Number(target.dataset.day);
    return render();
  }
  if (target.dataset.set) {
    return setState({ [target.dataset.set]: target.dataset.value });
  }

  const actions = {
    'save-setup': saveSetup,
    'save-log': saveLog,
    'delete-log': () => {
      const { date } = target.dataset;
      state.weightLogs = removeLog(state.weightLogs, date);
      state.intakeLogs = removeLog(state.intakeLogs, date);
      persist();
      render();
    },
    reshuffle: () => setState({ planSeed: `week-${Date.now()}` }),
    export: exportData,
    import: () => $('#import-file').click(),
    reset: () => {
      if (confirm('Erase your profile, plan and all logged data from this browser? This cannot be undone.')) {
        storage.clear();
        state = defaultState();
        ui = { tab: 'setup', day: 0, formErrors: {} };
        render();
      }
    },
  };
  actions[target.dataset.action]?.();
});

document.addEventListener('change', (event) => {
  if (event.target.id === 'import-file') importData(event.target.files[0]);
  // Changing units re-renders so every field shows the new unit immediately.
  if (event.target.id === 'f-units') {
    setState({ units: { ...state.units, weight: event.target.value } });
  }
});

function saveSetup() {
  const value = (id) => $(`#${id}`)?.value ?? '';
  const result = validateProfile({
    sex: value('f-sex'),
    age: value('f-age'),
    heightCm: value('f-height'),
    weightKg: fromDisplay(value('f-weight')),
    bodyFatPct: value('f-bodyfat'),
    activity: value('f-activity'),
  });

  const targetWeightKg = fromDisplay(value('f-target'));
  const targetDate = value('f-targetdate') || null;
  const targetCheck = validateTarget({ targetWeightKg, targetDate, currentWeightKg: result.profile.weightKg });

  ui.formErrors = { ...result.errors, ...targetCheck.errors };
  if (!result.valid || !targetCheck.valid) return render();

  state = { ...state, profile: result.profile, targetWeightKg, targetDate, onboarded: true };
  ui.tab = 'plan';
  ui.day = 0;
  persist();
  render();
}

function saveLog() {
  const date = $('#log-date').value || isoDate();
  const weight = $('#log-weight').value;
  const kcal = $('#log-kcal').value;

  if (weight !== '') {
    const kg = fromDisplay(weight);
    if (kg > 20 && kg < 400) state.weightLogs = upsertLog(state.weightLogs, { date, weightKg: round(kg, 2) });
  }
  if (kcal !== '') {
    const value = Number(kcal);
    if (value > 0 && value < 20000) state.intakeLogs = upsertLog(state.intakeLogs, { date, kcal: Math.round(value) });
  }

  $('#log-weight').value = '';
  $('#log-kcal').value = '';
  persist();
  render();
}

function exportData() {
  const blob = new Blob([storage.exportJson(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `meal-planner-${isoDate()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function importData(file) {
  if (!file) return;
  try {
    state = storage.importJson(await file.text());
    persist();
    ui.tab = 'plan';
    render();
  } catch (err) {
    alert(`That file could not be read as a backup: ${err.message}`);
  }
}

render();
