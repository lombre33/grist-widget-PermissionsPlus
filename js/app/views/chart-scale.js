// Les échelles d'un graphique comme Plotly (la bibliothèque de Grist) les choisit, sans DOM : l'étendue des valeurs avec sa marge de 5 %, les graduations « rondes » (2, 5 ou 10 fois
// une puissance de dix, une tous les quelque 80 pixels) et leur écriture (« 5k », « 2.5k », « 0.5 » : au-delà de 9999 le milliers s'écrit k, le million M). Mesuré dans Grist 1.7 :
// 0 à 25 000 sur 801 pixels donne un pas de 5 000 et la barre la plus haute s'arrête à 95 % de la hauteur.
const PIXELS_PER_TICK = 80;
const SI = new Map([
  [3, 'k'],
  [6, 'M'],
  [9, 'B'],
  [12, 'T'],
]);

// L'étendue affichée : de `lo` à `hi` avec une marge de chaque côté (5 % de la longueur finale côté barres et aires, 6 % de l'écart pour les courbes, mesuré dans Grist), sauf du côté du zéro quand l'axe part de zéro ; un seul point élargit à ±1.
export function paddedRange(lo, hi, { zero = false } = {}) {
  if (lo === hi) return zero && lo >= 0 ? [0, hi + 1] : [lo - 1, hi + 1];
  const fixedLow = zero && lo >= 0;
  const fixedHigh = zero && hi <= 0;
  const pad = (hi - lo) * (fixedLow || fixedHigh ? 0.05 / 0.95 : 0.06);
  return [fixedLow ? 0 : lo - pad, fixedHigh ? 0 : hi + pad];
}

// Le pas d'une graduation : le plus petit 2, 5 ou 10 fois une puissance de dix qui laisse au plus une graduation par 80 pixels.
export function tickStep(lo, hi, pixels) {
  const rough = Math.abs(hi - lo) / Math.max(2, pixels / PIXELS_PER_TICK);
  const base = 10 ** Math.floor(Math.log10(rough));
  return base * ([2, 5, 10].find(m => m >= rough / base - 1e-9) || 10);
}

// Les valeurs graduées entre `lo` et `hi`, multiples du pas.
export function tickValues(lo, hi, step) {
  const out = [];
  const digits = Math.max(0, 6 - Math.floor(Math.log10(step)));
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(Math.min(digits, 12))));
  return out;
}

// Comment écrire les graduations : l'exposant commun (3 pour « k ») quand la plus grande valeur dépasse 9999, et le nombre de décimales d'après le pas.
export function tickFormat(lo, hi, step) {
  const top = Math.max(Math.abs(lo), Math.abs(hi));
  const power = top > 0 ? Math.floor(Math.log10(top) + 0.01) : 0;
  const wanted = power > 3 ? 3 * Math.round((power - 1) / 3) : 0;
  const exponent = SI.has(wanted) ? wanted : 0;
  return { exponent, decimals: Math.max(0, 2 - Math.floor(Math.log10(step) + 0.01) + exponent) };
}

// L'écriture d'une graduation : « −2.5k », « 0 », « 0.5 ».
export function tickText(value, { exponent, decimals }) {
  if (value === 0) return '0';
  const text = (value / 10 ** exponent)
    .toFixed(decimals)
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');
  return `${text.startsWith('-') ? `−${text.slice(1)}` : text}${SI.get(exponent) || ''}`;
}

// Les graduations d'un axe de valeurs sur `pixels` pixels : { range, ticks: [{ value, text }] }.
export function valueAxis(lo, hi, pixels, options = {}) {
  const range = options.exact ? [lo, hi] : paddedRange(lo, hi, options);
  const step = tickStep(range[0], range[1], pixels);
  const format = tickFormat(range[0], range[1], step);
  return { range, ticks: tickValues(range[0], range[1], step).map(value => ({ value, text: tickText(value, format) })) };
}
