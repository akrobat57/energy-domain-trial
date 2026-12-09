/**
 * Inline SVG charts. No chart library — these are two specific charts, and a
 * dependency would cost more than it saves.
 *
 * Conventions follow a fixed mark spec: 2px lines with round caps, markers at
 * r >= 4 carrying a 2px surface-coloured ring so they stay legible where they
 * overlap, hairline solid gridlines one step off the surface, and text in text
 * tokens rather than the series colour.
 */

import { formatDate } from '../core/units.js';

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Axis ticks at round numbers, covering [min, max] with roughly `count` steps. */
function niceTicks(min, max, count = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { ticks: [0, 1], lo: 0, hi: 1 };
  if (min === max) {
    const pad = Math.max(Math.abs(min) * 0.05, 1);
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm >= 7.5 ? 10 : norm >= 3.5 ? 5 : norm >= 1.5 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;

  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(6)));
  return { ticks, lo, hi, step };
}

const fmt = (n, digits = 1) => Number(n).toFixed(digits);

/**
 * Weight over time: scale readings, the smoothed trend through them, the
 * forward projection, and the target as a reference line.
 *
 * Scale dots are deliberately recessive and the trend is the loud mark — the
 * whole point of smoothing is that the daily number is noise and the trend is
 * the signal, so the chart should not give them equal weight.
 */
export function weightChart({ history = [], trajectory = [], targetWeightKg, unit = 'kg', convert = (v) => v, width = 720, height = 260 }) {
  const pad = { top: 14, right: 18, bottom: 28, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const hist = history.map((h) => ({ date: h.date, scale: convert(h.weightKg), trend: convert(h.trendKg) }));
  const proj = trajectory.map((p) => ({ date: p.date, weight: convert(p.weightKg) }));
  const target = Number.isFinite(targetWeightKg) ? convert(targetWeightKg) : null;

  if (!hist.length && !proj.length) return { svg: '', points: [] };

  const allDates = [...hist.map((h) => h.date), ...proj.map((p) => p.date)].sort();
  const t0 = new Date(`${allDates[0]}T00:00:00`).getTime();
  const t1 = new Date(`${allDates[allDates.length - 1]}T00:00:00`).getTime();
  const spanMs = Math.max(t1 - t0, 86_400_000);

  const values = [...hist.flatMap((h) => [h.scale, h.trend]), ...proj.map((p) => p.weight), ...(target !== null ? [target] : [])].filter(Number.isFinite);
  const { ticks, lo, hi } = niceTicks(Math.min(...values), Math.max(...values), 4);

  const x = (date) => pad.left + ((new Date(`${date}T00:00:00`).getTime() - t0) / spanMs) * plotW;
  const y = (v) => pad.top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;

  const parts = [];

  // Gridlines and y-axis ticks.
  for (const t of ticks) {
    parts.push(`<line x1="${pad.left}" y1="${fmt(y(t), 2)}" x2="${width - pad.right}" y2="${fmt(y(t), 2)}" stroke="var(--grid)" stroke-width="1"/>`);
    parts.push(
      `<text x="${pad.left - 8}" y="${fmt(y(t) + 3.5, 2)}" text-anchor="end" font-size="11" fill="var(--muted)" style="font-variant-numeric:tabular-nums">${fmt(t, 0)}</text>`,
    );
  }

  // Date ticks: first, middle, last.
  for (const date of [allDates[0], allDates[Math.floor(allDates.length / 2)], allDates[allDates.length - 1]]) {
    parts.push(
      `<text x="${fmt(x(date), 2)}" y="${height - 8}" text-anchor="middle" font-size="11" fill="var(--muted)">${escapeHtml(shortDate(date))}</text>`,
    );
  }

  // Target reference line, directly labelled — no legend entry needed for it.
  if (target !== null) {
    parts.push(
      `<line x1="${pad.left}" y1="${fmt(y(target), 2)}" x2="${width - pad.right}" y2="${fmt(y(target), 2)}" stroke="var(--baseline)" stroke-width="1"/>`,
      `<text x="${width - pad.right}" y="${fmt(y(target) - 6, 2)}" text-anchor="end" font-size="11" fill="var(--text-secondary)">target ${fmt(target, 1)} ${escapeHtml(unit)}</text>`,
    );
  }

  // Projection: same measure as the trend, so the same hue at reduced weight
  // rather than a new colour — it is the same series, continued.
  if (proj.length > 1) {
    parts.push(
      `<path d="${line(proj.map((p) => [x(p.date), y(p.weight)]))}" fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.32"/>`,
    );
  }

  // Scale readings: recessive dots.
  for (const h of hist) {
    if (!Number.isFinite(h.scale)) continue;
    parts.push(`<circle cx="${fmt(x(h.date), 2)}" cy="${fmt(y(h.scale), 2)}" r="2.5" fill="var(--muted)" opacity="0.55"/>`);
  }

  // Trend: the loud mark.
  if (hist.length > 1) {
    parts.push(
      `<path d="${line(hist.map((h) => [x(h.date), y(h.trend)]))}" fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
  }
  if (hist.length) {
    const last = hist[hist.length - 1];
    parts.push(
      `<circle cx="${fmt(x(last.date), 2)}" cy="${fmt(y(last.trend), 2)}" r="4.5" fill="var(--series-1)" stroke="var(--surface-1)" stroke-width="2"/>`,
    );
  }

  // Hover layer: one hit band per date, wider than the marks it covers.
  //
  // Band width comes from the real spacing between points, not plotW/count —
  // the x-axis spans history *plus* the projection, so history is compressed
  // into a fraction of the width and evenly-divided bands would overlap several
  // times over, handing every hover to whichever rect happened to be painted last.
  const points = [];
  const hitDates = hist.length ? hist.map((h) => h.date) : proj.map((p) => p.date);
  const hitXs = hitDates.map(x);
  const gaps = hitXs.slice(1).map((v, i) => v - hitXs[i]).filter((g) => g > 0);
  const bandW = Math.max(gaps.length ? Math.min(...gaps) : plotW, 4);

  hitDates.forEach((date) => {
    const h = hist.find((e) => e.date === date);
    const p = proj.find((e) => e.date === date);
    const px = x(date);
    points.push({
      date,
      x: px,
      y: y(h ? h.trend : p.weight),
      rows: [
        h && Number.isFinite(h.scale) ? { label: 'Scale', value: `${fmt(h.scale, 1)} ${unit}`, color: 'var(--muted)' } : null,
        h ? { label: 'Trend', value: `${fmt(h.trend, 1)} ${unit}`, color: 'var(--series-1)' } : null,
        !h && p ? { label: 'Projected', value: `${fmt(p.weight, 1)} ${unit}`, color: 'var(--series-1)' } : null,
      ].filter(Boolean),
    });
    parts.push(
      `<rect class="hit" data-date="${escapeHtml(date)}" x="${fmt(px - bandW / 2, 2)}" y="${pad.top}" width="${fmt(bandW, 2)}" height="${plotH}" fill="transparent"/>`,
    );
  });

  parts.push(`<line class="crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" stroke="var(--baseline)" stroke-width="1" opacity="0"/>`);

  return {
    svg: `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Weight trend over time with projection to target">${parts.join('')}</svg>`,
    points,
  };
}

/**
 * Weekly change columns. One series, so no legend — the heading names it.
 * Columns grow from a zero baseline in both directions.
 */
export function weeklyChangeChart({ rows = [], unit = 'kg', convert = (v) => v, width = 720, height = 160 }) {
  const data = rows.filter((r) => r.changeKg !== null && Number.isFinite(r.changeKg));
  if (data.length < 1) return { svg: '', points: [] };

  const pad = { top: 14, right: 18, bottom: 26, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const values = data.map((r) => convert(r.changeKg));
  const maxAbs = Math.max(...values.map(Math.abs), 0.2);
  const { ticks, lo, hi } = niceTicks(-maxAbs, maxAbs, 3);

  const band = plotW / data.length;
  const barW = Math.min(24, band * 0.55);
  const y = (v) => pad.top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
  const zero = y(0);

  const parts = [];
  for (const t of ticks) {
    parts.push(`<line x1="${pad.left}" y1="${fmt(y(t), 2)}" x2="${width - pad.right}" y2="${fmt(y(t), 2)}" stroke="var(--grid)" stroke-width="1"/>`);
    parts.push(
      `<text x="${pad.left - 8}" y="${fmt(y(t) + 3.5, 2)}" text-anchor="end" font-size="11" fill="var(--muted)" style="font-variant-numeric:tabular-nums">${t > 0 ? '+' : ''}${fmt(t, 1)}</text>`,
    );
  }
  parts.push(`<line x1="${pad.left}" y1="${fmt(zero, 2)}" x2="${width - pad.right}" y2="${fmt(zero, 2)}" stroke="var(--baseline)" stroke-width="1"/>`);

  const points = [];
  data.forEach((row, i) => {
    const v = convert(row.changeKg);
    const cx = pad.left + band * i + band / 2;
    const top = Math.min(y(v), zero);
    const h = Math.max(Math.abs(y(v) - zero), 1);
    // 4px rounded data-end, square at the baseline.
    parts.push(
      `<path d="${roundedColumn(cx - barW / 2, top, barW, h, v >= 0)}" fill="var(--series-1)"/>`,
      `<rect class="hit" data-index="${i}" x="${fmt(cx - band / 2, 2)}" y="${pad.top}" width="${fmt(band, 2)}" height="${plotH}" fill="transparent"/>`,
    );
    parts.push(
      `<text x="${fmt(cx, 2)}" y="${height - 8}" text-anchor="middle" font-size="11" fill="var(--muted)">${row.weeksAgo === 0 ? 'now' : `−${row.weeksAgo}w`}</text>`,
    );
    points.push({
      index: i,
      x: cx,
      y: top,
      rows: [
        { label: row.weeksAgo === 0 ? 'This week' : `${row.weeksAgo} week(s) ago`, value: `${v > 0 ? '+' : ''}${fmt(v, 2)} ${unit}`, color: 'var(--series-1)' },
        row.avgIntakeKcal ? { label: 'Avg intake', value: `${row.avgIntakeKcal} kcal`, color: 'var(--muted)' } : null,
      ].filter(Boolean),
    });
  });

  return {
    svg: `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Weight change per week">${parts.join('')}</svg>`,
    points,
  };
}

function roundedColumn(x, y, w, h, up) {
  const r = Math.min(4, w / 2, h);
  return up
    ? `M${fmt(x, 2)},${fmt(y + h, 2)} L${fmt(x, 2)},${fmt(y + r, 2)} Q${fmt(x, 2)},${fmt(y, 2)} ${fmt(x + r, 2)},${fmt(y, 2)} L${fmt(x + w - r, 2)},${fmt(y, 2)} Q${fmt(x + w, 2)},${fmt(y, 2)} ${fmt(x + w, 2)},${fmt(y + r, 2)} L${fmt(x + w, 2)},${fmt(y + h, 2)} Z`
    : `M${fmt(x, 2)},${fmt(y, 2)} L${fmt(x, 2)},${fmt(y + h - r, 2)} Q${fmt(x, 2)},${fmt(y + h, 2)} ${fmt(x + r, 2)},${fmt(y + h, 2)} L${fmt(x + w - r, 2)},${fmt(y + h, 2)} Q${fmt(x + w, 2)},${fmt(y + h, 2)} ${fmt(x + w, 2)},${fmt(y + h - r, 2)} L${fmt(x + w, 2)},${fmt(y, 2)} Z`;
}

const line = (pts) => pts.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${fmt(px, 2)},${fmt(py, 2)}`).join(' ');

function shortDate(iso) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Wire the hover layer. An HTML/SVG chart is interactive by nature; the tooltip
 * is the channel that carries every value the chart deliberately does not label.
 */
export function attachHover(container, points, { keyAttr = 'data-date', keyField = 'date' } = {}) {
  const svg = container.querySelector('svg');
  const tooltip = container.querySelector('.chart-tooltip');
  if (!svg || !tooltip || !points.length) return;

  const crosshair = svg.querySelector('.crosshair');

  const hide = () => {
    tooltip.classList.remove('visible');
    if (crosshair) crosshair.setAttribute('opacity', '0');
  };

  for (const hit of svg.querySelectorAll('.hit')) {
    const key = keyAttr === 'data-index' ? Number(hit.getAttribute('data-index')) : hit.getAttribute(keyAttr);
    const point = points.find((p) => p[keyField] === key);
    if (!point) continue;

    hit.addEventListener('mouseenter', () => {
      tooltip.innerHTML = renderTooltip(point);
      tooltip.classList.add('visible');

      // SVG user units -> container pixels.
      const scale = container.clientWidth / svg.viewBox.baseVal.width;
      const left = point.x * scale;
      tooltip.style.left = `${Math.min(Math.max(left + 10, 4), container.clientWidth - tooltip.offsetWidth - 4)}px`;
      tooltip.style.top = `${Math.max(point.y * scale - tooltip.offsetHeight - 8, 0)}px`;

      if (crosshair) {
        crosshair.setAttribute('x1', point.x);
        crosshair.setAttribute('x2', point.x);
        crosshair.setAttribute('opacity', '1');
      }
    });
    hit.addEventListener('mouseleave', hide);
  }
  container.addEventListener('mouseleave', hide);
}

function renderTooltip(point) {
  const head = point.date ? `<div class="tt-date">${escapeHtml(formatDate(point.date))}</div>` : '';
  const rows = point.rows
    .map(
      (r) =>
        `<div class="tt-row"><span class="swatch" style="background:${r.color}"></span><span>${escapeHtml(r.label)}</span><strong style="margin-left:auto">${escapeHtml(r.value)}</strong></div>`,
    )
    .join('');
  return head + rows;
}

/**
 * Macro split as a single stacked bar. Three series, so a legend is required;
 * each segment also carries its gram value as a direct label, which doubles as
 * the documented relief for the aqua slot's sub-3:1 contrast in light mode.
 */
export function macroBar({ proteinG, carbG, fatG }) {
  const kcal = [proteinG * 4, carbG * 4, fatG * 9];
  const total = kcal.reduce((a, b) => a + b, 0) || 1;
  const segments = [
    { name: 'Protein', grams: proteinG, kcal: kcal[0], color: 'var(--series-1)' },
    { name: 'Carbs', grams: carbG, kcal: kcal[1], color: 'var(--series-2)' },
    { name: 'Fat', grams: fatG, kcal: kcal[2], color: 'var(--series-3)' },
  ];

  const bar = segments
    .map((s) => `<div class="seg" style="background:${s.color};flex:0 0 ${((s.kcal / total) * 100).toFixed(2)}%"></div>`)
    .join('');

  const legend = segments
    .map(
      (s) =>
        `<div class="item"><span class="key" style="background:${s.color}"></span><span>${s.name}</span><span class="g">${Math.round(s.grams)} g · ${Math.round((s.kcal / total) * 100)}%</span></div>`,
    )
    .join('');

  return `<div class="macro-bar" role="img" aria-label="Macronutrient split by calories">${bar}</div><div class="macro-legend">${legend}</div>`;
}
