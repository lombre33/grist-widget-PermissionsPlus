// Les graphiques à deux axes (barres, courbes, aires, nuage de points) tels que Plotly les dessine dans Grist : marges de 50 / 50 / 30 / 40, abscisses en catégories (étiquettes
// inclinées quand elles se touchent) ou continues, graduations rondes, grille grise, zéro sombre, barres groupées (0,8 de la case) ou empilées, légende à droite dès deux séries.
// Les couleurs viennent de la palette de Grist (classes `cs-0` à `cs-9`, voir css/vues.css). Pas d'orientation horizontale ni d'axe logarithmique : le graphique reste vertical et linéaire.
import { valueAxis } from '../../app/views/chart-scale.js';

const NS = 'http://www.w3.org/2000/svg';
const GLYPH = 6.8;

// Un élément SVG construit par le DOM, comme `h()` le fait pour le HTML : attributs en texte, enfants en nœuds ou en texte, jamais d'attribut `style` ni de HTML interprété.
export function svg(tag, attrs, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs || {}))
    if (value !== undefined && value !== null && value !== false) el.setAttribute(name, String(value));
  el.append(...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false));
  return el;
}

const longest = texts => texts.reduce((n, t) => Math.max(n, String(t).length), 0);

// Les bornes des valeurs : barres et aires partent de zéro, les piles s'additionnent.
function valueSpan(model) {
  const { type, options, series } = model;
  const stacked = options.stacked === true && (type === 'bar' || type === 'line');
  const all = [];
  const length = Math.max(0, ...series.map(s => s.ys.length));
  for (let i = 0; i < length; i++) {
    const own = series.map(s => s.ys[i]).filter(v => v !== null && v !== undefined);
    if (stacked) {
      all.push(
        own.filter(v => v > 0).reduce((t, v) => t + v, 0),
        own.filter(v => v < 0).reduce((t, v) => t + v, 0),
      );
    } else all.push(...own);
  }
  return { lo: all.length ? Math.min(...all) : 0, hi: all.length ? Math.max(...all) : 0, stacked, zero: type === 'bar' || type === 'area' };
}

// Les marges d'après ce qu'il faut écrire autour (légende, graduations, titres, étiquettes inclinées).
function frame(model, size, yAxis, categoryWidth) {
  const labels = model.categories || [];
  const legend = model.series.length > 1 ? Math.min(220, longest(model.series.map(s => s.label)) * GLYPH + 40) : 0;
  const tickW = longest(yAxis.ticks.map(t => t.text)) * GLYPH;
  const left = Math.max(50, tickW + 5 + (model.yTitle ? 23 : 0));
  const angle = labels.length && longest(labels) * GLYPH > categoryWidth - 6 ? (categoryWidth < 28 ? -90 : -30) : 0;
  const extent = angle ? 8 + longest(labels) * GLYPH * Math.abs(Math.sin((angle * Math.PI) / 180)) + 12 : 17;
  const right = legend ? legend + 32 : 50;
  const bottom = Math.min(size.height / 2, Math.max(42, extent + 13 + 12));
  return { left, right, top: 30, bottom, legend, angle, extent, plotW: size.width - left - right, plotH: size.height - 30 - bottom };
}

const num = v => Number(v.toFixed(2));

// Le tracé lissé d'une aire : une courbe qui passe par chaque point (Plotly relie les points par une spline), des tangentes tirées des voisins.
function splinePath(points) {
  let d = `M${num(points[0][0])},${num(points[0][1])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(points.length - 1, i + 2)]];
    d += `C${num(p1[0] + (p2[0] - p0[0]) / 6)},${num(p1[1] + (p2[1] - p0[1]) / 6)} ${num(p2[0] - (p3[0] - p1[0]) / 6)},${num(p2[1] - (p3[1] - p1[1]) / 6)} ${num(p2[0])},${num(p2[1])}`;
  }
  return d;
}

// Les cases du graphique : où tombe chaque abscisse (centre d'une case de catégorie, ou valeur continue), et où tombe une valeur.
function scales(model, fr, yAxis, blank) {
  const { categories, xs, options } = model;
  const count = categories ? categories.length : 0;
  const continuous = xs && xs.length ? valueAxis(Math.min(...xs), Math.max(...xs), fr.plotW) : null;
  const xAxis = blank ? valueAxis(-1, 6, fr.plotW, { exact: true }) : continuous;
  // Les barres occupent chacune une case entière ; courbes et nuage placent leurs points à des positions 0, 1, 2… avec une marge de 6 % de l'écart, l'aire sans marge (mesuré dans Grist).
  const dots = model.type !== 'bar';
  const pad = model.type === 'area' ? 0 : Math.max(0.06 * (count - 1), count === 1 ? 0.5 : 0.1);
  const unit = fr.plotW / (dots ? Math.max(1, count - 1 + 2 * pad) : Math.max(1, count));
  const x = i =>
    xAxis
      ? fr.left + ((xs[i] - xAxis.range[0]) / (xAxis.range[1] - xAxis.range[0])) * fr.plotW
      : fr.left + (dots ? pad + i : i + 0.5) * unit;
  const [lo, hi] = yAxis.range;
  const y = v =>
    options.invertYAxis === true ? fr.top + ((v - lo) / (hi - lo)) * fr.plotH : fr.top + fr.plotH - ((v - lo) / (hi - lo)) * fr.plotH;
  return { x, y, xAxis, count };
}

// La grille, le zéro, les graduations et les titres.
function axes(model, fr, yAxis, sc) {
  const out = [];
  const bottom = fr.top + fr.plotH;
  for (const tick of yAxis.ticks) {
    const y = num(sc.y(tick.value));
    out.push(
      svg('path', { class: tick.value === 0 ? 'ch-zero' : 'ch-grid', d: `M${fr.left},${y}h${fr.plotW}` }),
      svg('text', { class: 'ch-tick', 'data-axis': 'y', x: fr.left - 5, y: num(y + 4.2), 'text-anchor': 'end' }, tick.text),
    );
  }
  if (sc.xAxis) {
    for (const tick of sc.xAxis.ticks) {
      const x = num(fr.left + ((tick.value - sc.xAxis.range[0]) / (sc.xAxis.range[1] - sc.xAxis.range[0])) * fr.plotW);
      out.push(
        svg('path', { class: tick.value === 0 ? 'ch-zero' : 'ch-grid', d: `M${x},${fr.top}v${fr.plotH}` }),
        svg('text', { class: 'ch-tick', 'data-axis': 'x', x, y: bottom + 17, 'text-anchor': 'middle' }, tick.text),
      );
    }
  } else {
    model.categories.forEach((label, i) => {
      const x = num(sc.x(i));
      if (model.type !== 'bar') out.push(svg('path', { class: 'ch-grid', d: `M${x},${fr.top}v${fr.plotH}` }));
      const attrs = { class: 'ch-tick', 'data-axis': 'x', x, y: bottom + 17, 'text-anchor': fr.angle ? 'end' : 'middle' };
      if (fr.angle) attrs.transform = `rotate(${fr.angle} ${x} ${bottom + 12})`;
      out.push(svg('text', attrs, label));
    });
  }
  if (model.xTitle)
    out.push(
      svg('text', { class: 'ch-title', x: num(fr.left + fr.plotW / 2), y: bottom + fr.extent + 13, 'text-anchor': 'middle' }, model.xTitle),
    );
  if (model.yTitle) {
    const x = 15.8;
    const y = num(fr.top + fr.plotH / 2);
    out.push(svg('text', { class: 'ch-title', x, y, 'text-anchor': 'middle', transform: `rotate(-90 ${x} ${y})` }, model.yTitle));
  }
  return out;
}

// Des barres : groupées côte à côte dans 80 % de la case, ou empilées (positives au-dessus du zéro, négatives dessous).
function bars(model, fr, sc, span) {
  const cw = fr.plotW / Math.max(1, sc.count);
  const k = span.stacked ? 1 : model.series.length;
  const out = [];
  const zero = sc.y(0);
  const below = new Map();
  const above = new Map();
  model.series.forEach((s, j) => {
    s.ys.forEach((v, i) => {
      if (v === null || v === undefined) return;
      const width = (cw * 0.8) / k;
      const x = fr.left + i * cw + cw * 0.1 + (span.stacked ? 0 : j * width);
      const base = span.stacked ? (v >= 0 ? above : below).get(i) || 0 : 0;
      if (span.stacked) (v >= 0 ? above : below).set(i, base + v);
      const [a, b] = [sc.y(base), sc.y(base + v)];
      out.push(
        svg(
          'rect',
          { class: `cs-${j % 10} ch-bar`, x: num(x), y: num(Math.min(a, b)), width: num(width), height: num(Math.abs(a - b)) },
          svg('title', {}, `${s.label} : ${v}`),
        ),
      );
    });
  });
  return out.length ? out : [svg('path', { class: 'ch-zero', d: `M${fr.left},${zero}h${fr.plotW}` })];
}

// Des courbes, des aires ou un nuage de points : un tracé par série, des marqueurs, les trous qui coupent la ligne (sauf « relier les trous »).
function lines(model, fr, sc, span) {
  const { type, options } = model;
  const stacked = span.stacked;
  const acc = [];
  const out = [];
  model.series.forEach((s, j) => {
    const runs = [[]];
    s.ys.forEach((v, i) => {
      if (v === null || v === undefined) {
        if (options.lineConnectGaps !== true) runs.push([]);
        return;
      }
      acc[i] = (stacked ? acc[i] || 0 : 0) + v;
      runs[runs.length - 1].push([sc.x(i), sc.y(acc[i]), v, i]);
    });
    for (const run of runs.filter(r => r.length)) {
      if (type !== 'scatter') {
        const d = type === 'area' ? splinePath(run) : run.map(([x, y], i) => `${i ? 'L' : 'M'}${num(x)},${num(y)}`).join('');
        if (type === 'area')
          out.push(
            svg('path', {
              class: `cs-${j % 10} ch-fill`,
              d: `${d}L${num(run[run.length - 1][0])},${num(sc.y(0))}L${num(run[0][0])},${num(sc.y(0))}Z`,
            }),
          );
        out.push(svg('path', { class: `cs-${j % 10} ch-line`, d }));
      }
      if (type === 'scatter' || (type === 'line' && options.lineMarkers !== false) || (type === 'area' && run.length < 20)) {
        for (const [x, y, v, i] of run) {
          out.push(svg('circle', { class: `cs-${j % 10} ch-dot`, cx: num(x), cy: num(y), r: 3 }, svg('title', {}, `${s.label} : ${v}`)));
          if (type === 'scatter' && model.texts && model.texts[i])
            out.push(svg('text', { class: 'ch-tick', x: num(x), y: num(y + 18), 'text-anchor': 'middle' }, model.texts[i]));
        }
      }
    }
  });
  return out;
}

// La légende : une ligne par série, à droite du cadre.
export function legendOf(entries, x, y0) {
  return entries.map((label, j) =>
    svg(
      'g',
      { class: 'ch-legend' },
      svg('rect', { class: `cs-${j % 10}`, x, y: y0 + j * 20 - 6, width: 12, height: 12 }),
      svg('text', { class: 'ch-tick', x: x + 20, y: y0 + j * 20 + 4 }, label),
    ),
  );
}

// Le graphique à deux axes dessiné dans `size` ({ width, height }). Sans valeurs à montrer, le cadre vide de Plotly : abscisses de −1 à 6, ordonnées de −1 à 4.
export function drawXY(model, size) {
  const span = valueSpan(model);
  const count = model.categories ? model.categories.length : model.xs ? model.xs.length : 0;
  const blank = model.empty || !model.series.length || !count;
  const probe = blank
    ? valueAxis(-1, 4, size.height - 70, { exact: true })
    : valueAxis(span.lo, span.hi, size.height - 70, { zero: span.zero });
  const fr = frame(model, size, probe, count ? (size.width - 150) / count : 100);
  const yAxis = blank ? valueAxis(-1, 4, fr.plotH, { exact: true }) : valueAxis(span.lo, span.hi, fr.plotH, { zero: span.zero });
  const shown = blank ? { ...model, categories: null, xs: [], series: [] } : model;
  const sc = scales(shown, fr, yAxis, blank);
  const marks = blank ? [] : model.type === 'bar' ? bars(model, fr, sc, span) : lines(model, fr, sc, span);
  return svg(
    'svg',
    {
      class: 'ch-svg',
      viewBox: `0 0 ${size.width} ${size.height}`,
      width: size.width,
      height: size.height,
      role: 'img',
      'aria-label': ariaLabel(model),
    },
    axes(shown, fr, yAxis, sc),
    marks,
    fr.legend && !blank
      ? legendOf(
          model.series.map(s => s.label),
          size.width - fr.right + 24,
          40,
        )
      : null,
  );
}

const NAMES = { bar: 'barres', line: 'courbes', area: 'aires', scatter: 'nuage de points' };
const ariaLabel = model =>
  `Graphique en ${NAMES[model.type] || model.type}${model.yTitle ? ` : ${model.yTitle}` : ''}${model.xTitle ? ` selon ${model.xTitle}` : ''}`;
