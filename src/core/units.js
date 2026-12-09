/**
 * Unit conversion and formatting. The app stores everything in metric
 * (kg, cm, g, kcal) and converts only at the UI boundary.
 */

export const LB_PER_KG = 2.2046226218;
export const CM_PER_IN = 2.54;

export const kgToLb = (kg) => kg * LB_PER_KG;
export const lbToKg = (lb) => lb / LB_PER_KG;
export const cmToIn = (cm) => cm / CM_PER_IN;
export const inToCm = (inches) => inches * CM_PER_IN;

/** 178 -> { feet: 5, inches: 10 } (inches rounded, carrying into feet at 12). */
export function cmToFeetInches(cm) {
  const totalIn = Math.round(cmToIn(cm));
  return { feet: Math.floor(totalIn / 12), inches: totalIn % 12 };
}

export const feetInchesToCm = (feet, inches) => inToCm(feet * 12 + inches);

/** Weight in the user's preferred unit, e.g. formatWeight(80.4, 'lb') -> "177.2 lb". */
export function formatWeight(kg, unit = 'kg', digits = 1) {
  const value = unit === 'lb' ? kgToLb(kg) : kg;
  return `${value.toFixed(digits)} ${unit}`;
}

export function toKg(value, unit) {
  return unit === 'lb' ? lbToKg(value) : value;
}

export function fromKg(kg, unit) {
  return unit === 'lb' ? kgToLb(kg) : kg;
}

export function toCm(value, unit) {
  return unit === 'in' ? inToCm(value) : value;
}

export const round = (n, digits = 0) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

export const clamp = (n, min, max) => Math.min(Math.max(n, min), max);

/** Local-time ISO date (YYYY-MM-DD). Avoids the UTC shift of toISOString(). */
export function isoDate(date = new Date()) {
  const d = new Date(date);
  const offsetMs = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - offsetMs).toISOString().slice(0, 10);
}

export function addDays(isoOrDate, days) {
  const d = typeof isoOrDate === 'string' ? new Date(`${isoOrDate}T00:00:00`) : new Date(isoOrDate);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

/** Whole days from a to b (both YYYY-MM-DD), positive when b is later. */
export function daysBetween(a, b) {
  const start = new Date(`${a}T00:00:00`);
  const end = new Date(`${b}T00:00:00`);
  return Math.round((end - start) / 86_400_000);
}

export function formatDate(iso) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
