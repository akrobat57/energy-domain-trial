/**
 * Persistence. Everything lives in localStorage on the user's own device —
 * there is no server, no account, and no health data leaving the browser.
 *
 * Export/import exists because localStorage is easy to lose: clearing site data
 * or switching browsers wipes it. A JSON file is the backup.
 */

import { defaultState, SCHEMA_VERSION } from './app-state.js';

const KEY = 'meal-planner:state:v1';

const hasStorage = () => {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
};

export function load() {
  if (!hasStorage()) return defaultState();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    return migrate(JSON.parse(raw));
  } catch (err) {
    console.warn('Could not read saved data, starting fresh:', err);
    return defaultState();
  }
}

export function save(state) {
  if (!hasStorage()) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (err) {
    // Quota exceeded, or private-mode restrictions.
    console.warn('Could not save:', err);
    return false;
  }
}

export function clear() {
  if (hasStorage()) localStorage.removeItem(KEY);
}

/**
 * Bring older saved data up to the current schema. Unknown-but-newer versions
 * are merged onto defaults rather than rejected, so a stale browser tab cannot
 * destroy a newer save.
 */
export function migrate(state) {
  const base = defaultState();
  if (!state || typeof state !== 'object') return base;

  const merged = {
    ...base,
    ...state,
    schemaVersion: SCHEMA_VERSION,
    units: { ...base.units, ...(state.units ?? {}) },
    profile: { ...base.profile, ...(state.profile ?? {}) },
    weightLogs: Array.isArray(state.weightLogs) ? state.weightLogs : [],
    intakeLogs: Array.isArray(state.intakeLogs) ? state.intakeLogs : [],
  };

  merged.weightLogs = merged.weightLogs
    .filter((l) => l && typeof l.date === 'string' && Number.isFinite(Number(l.weightKg)))
    .map((l) => ({ date: l.date, weightKg: Number(l.weightKg), note: l.note ?? undefined }))
    .sort((a, b) => a.date.localeCompare(b.date));

  merged.intakeLogs = merged.intakeLogs
    .filter((l) => l && typeof l.date === 'string' && Number.isFinite(Number(l.kcal)))
    .map((l) => ({ date: l.date, kcal: Number(l.kcal), proteinG: Number.isFinite(Number(l.proteinG)) ? Number(l.proteinG) : undefined }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return merged;
}

export function exportJson(state) {
  return JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2);
}

export function importJson(text) {
  const parsed = JSON.parse(text);
  return migrate(parsed);
}

/** Weight logs as CSV, for anyone who would rather keep their history in a spreadsheet. */
export function exportCsv(state) {
  const rows = [['date', 'weight_kg', 'intake_kcal']];
  const intakeByDate = new Map(state.intakeLogs.map((l) => [l.date, l.kcal]));
  const dates = [...new Set([...state.weightLogs.map((l) => l.date), ...state.intakeLogs.map((l) => l.date)])].sort();
  const weightByDate = new Map(state.weightLogs.map((l) => [l.date, l.weightKg]));

  for (const date of dates) {
    rows.push([date, weightByDate.get(date) ?? '', intakeByDate.get(date) ?? '']);
  }
  return rows.map((r) => r.join(',')).join('\n');
}
