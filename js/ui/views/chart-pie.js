// Le camembert et l'anneau tels que Plotly les dessine dans Grist : secteurs triés du plus grand au plus petit en partant du haut dans le sens des aiguilles, part en pourcentage
// dans le secteur (dehors quand il est trop étroit), légende à droite, total au centre de l'anneau quand l'option est cochée. Mêmes couleurs que les autres graphiques (`cs-0` à `cs-9`).
import { legendOf, svg } from './chart-xy.js';

const TAU = Math.PI * 2;
const point = (cx, cy, r, angle) => [Number((cx + r * Math.sin(angle)).toFixed(2)), Number((cy - r * Math.cos(angle)).toFixed(2))];

// Le dessin d'un secteur (ou d'un anneau quand `inner` > 0) entre deux angles.
function slicePath(cx, cy, outer, inner, from, to) {
  const large = to - from > Math.PI ? 1 : 0;
  const [x1, y1] = point(cx, cy, outer, from);
  const [x2, y2] = point(cx, cy, outer, to);
  if (to - from >= TAU - 1e-6) {
    const [bx, by] = point(cx, cy, outer, from + Math.PI);
    const ring = `M${x1},${y1}A${outer},${outer} 0 1 1 ${bx},${by}A${outer},${outer} 0 1 1 ${x1},${y1}Z`;
    if (!inner) return ring;
    const [ix, iy] = point(cx, cy, inner, from);
    const [jx, jy] = point(cx, cy, inner, from + Math.PI);
    return `${ring}M${ix},${iy}A${inner},${inner} 0 1 0 ${jx},${jy}A${inner},${inner} 0 1 0 ${ix},${iy}Z`;
  }
  if (!inner) return `M${cx},${cy}L${x1},${y1}A${outer},${outer} 0 ${large} 1 ${x2},${y2}Z`;
  const [x3, y3] = point(cx, cy, inner, to);
  const [x4, y4] = point(cx, cy, inner, from);
  return `M${x1},${y1}A${outer},${outer} 0 ${large} 1 ${x2},${y2}L${x3},${y3}A${inner},${inner} 0 ${large} 0 ${x4},${y4}Z`;
}

// La part comme Plotly l'écrit : trois chiffres significatifs (« 8.38% », « 23.4% », « 50% »).
const percent = share => `${Number((share * 100).toPrecision(3))}%`;
// Les couleurs de la palette assez claires pour porter un texte sombre (Plotly choisit le texte d'après la luminance du fond).
const LIGHT = new Set([1, 6, 8, 9]);

// La part d'un secteur : dans l'arc quand elle tient, le long du rayon (texte couché) quand l'arc est trop étroit mais que le rayon suffit, dehors sinon.
function sliceText(text, { cx, cy, radius, inner, angle, mid, light }) {
  const wide = angle >= Math.PI ? 0.5 : angle >= 1.2 ? 0.62 : 0.8;
  const at = inner ? (radius + inner) / 2 : radius * wide;
  const width = text.length * 6.6;
  const dark = light ? ' is-dark' : '';
  if (angle * at >= width) {
    const [x, y] = point(cx, cy, at, mid);
    return svg('text', { class: `ch-pct is-in${dark}`, x, y: y + 4, 'text-anchor': 'middle' }, text);
  }
  if (angle * radius * 0.85 >= 14 && radius - inner >= width + 8) {
    const [x, y] = point(cx, cy, inner ? at : radius * 0.8, mid);
    const turn = ((mid * 180) / Math.PI + 270) % 360;
    return svg(
      'text',
      {
        class: `ch-pct is-in${dark}`,
        x,
        y: y + 4,
        'text-anchor': 'middle',
        transform: `rotate(${turn > 90 && turn < 270 ? turn + 180 : turn} ${x} ${y})`,
      },
      text,
    );
  }
  const [x, y] = point(cx, cy, radius * 1.1, mid);
  return svg('text', { class: 'ch-pct', x, y: y + 4, 'text-anchor': x < cx ? 'end' : 'start' }, text);
}

// Les secteurs se suivent dans le sens inverse des aiguilles (comme Plotly) en partant de la fin du premier, qui finit donc au haut : le premier occupe le début du sens des aiguilles, puis
// viennent les autres à rebours (mesuré dans Grist 1.7). `from` et `to` sont les angles cumulés du secteur, `first` celui du premier ; la réponse est en angles du sens des aiguilles.
const sweep = (from, to, first) => [first - to, first - from];

// Les secteurs et leur part : dedans quand le texte tient (couché dans l'arc, ou couché le long du rayon quand l'arc est trop étroit), dehors sinon.
function slices(model, cx, cy, radius) {
  const total = model.slices.reduce((t, s) => t + s.value, 0);
  const inner = radius * model.hole;
  const out = [];
  const first = (model.slices[0].value / total) * TAU;
  let from = 0;
  model.slices.forEach((s, j) => {
    const to = from + (s.value / total) * TAU;
    const [a0, a1] = sweep(from, to, first);
    const mid = (a0 + a1) / 2;
    out.push(
      svg(
        'path',
        { class: `cs-${j % 10} ch-slice`, d: slicePath(cx, cy, radius, inner, a0, a1) },
        svg('title', {}, `${s.label} : ${s.value}`),
      ),
    );
    out.push(sliceText(percent(s.value / total), { cx, cy, radius, inner, angle: to - from, mid, light: LIGHT.has(j % 10) }));
    from = to;
  });
  return out;
}

// Le camembert ou l'anneau dessiné dans `size` ; sans secteur (rien à lire), le cadre reste vide.
export function drawPie(model, size) {
  const legendW = Math.min(240, Math.max(...model.slices.map(s => s.label.length), 4) * 6.8 + 40);
  const plotW = size.width - 50 - legendW - 24;
  const plotH = size.height - 70;
  const radius = Math.max(20, (Math.min(plotW, plotH) / 2) * 0.97);
  const cx = 50 + plotW / 2;
  const cy = 30 + plotH / 2;
  const shown = model.slices.slice(0, Math.max(1, Math.floor((size.height - 40) / 20)));
  return svg(
    'svg',
    {
      class: 'ch-svg',
      viewBox: `0 0 ${size.width} ${size.height}`,
      width: size.width,
      height: size.height,
      role: 'img',
      'aria-label': `Graphique en ${model.hole ? 'anneau' : 'secteurs'}`,
    },
    model.slices.length ? slices(model, cx, cy, radius) : null,
    model.showTotal
      ? svg('text', { class: 'ch-total', x: cx, y: cy + 8, 'text-anchor': 'middle', 'font-size': model.totalSize }, String(model.total))
      : null,
    model.slices.length
      ? legendOf(
          shown.map(s => s.label),
          size.width - legendW - 4,
          40,
        )
      : null,
  );
}
