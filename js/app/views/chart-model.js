// Ce qu'un graphique dessine, sans DOM, comme Grist le lit : le premier champ de la vue est l'axe des abscisses (ou les étiquettes des secteurs), les suivants sont les séries ; avec
// « plusieurs séries » le deuxième champ sépare les séries et les autres sont les valeurs ; avec « pas d'axe X » toutes les colonnes sont des séries rangées par numéro de ligne.
// Un champ dont la colonne est cachée à cette personne disparaît (Grist le retire aussi : le suivant prend sa place), une case cachée ne compte pas. Les dates et les textes sont des
// catégories, rangées dans l'ordre des lignes ; seuls les nombres forment un axe continu (courbes et nuages).
import { decodeCell } from '../../acl/formula/formula-eval.js';
import { cardFields, cellState, visibleCards } from './card-model.js';

const NUMERIC = ['Numeric', 'Int'];
const MAX_SERIES = 100;
const SORTED = ['line', 'area'];
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Les valeurs d'une colonne, ligne par ligne : { num, text } (le nombre quand la case en est un, le texte tel que la vue le montre : `ctx.text(colonne, ligne)`).
function columnValues(column, rows, ctx) {
  return rows.map(row => {
    if (cellState(ctx.view, column.colId, row.id).censored) return { num: null, text: '' };
    const value = decodeCell(row[column.colId]);
    return { num: typeof value === 'number' && Number.isFinite(value) ? value : null, text: ctx.text(column, row) };
  });
}

// Les séries de valeurs d'un groupe de colonnes : [{ label, ys }].
const seriesOf = (columns, rows, ctx) =>
  columns.map(column => ({ label: column.label, ys: columnValues(column, rows, ctx).map(v => v.num) }));

// « Plusieurs séries » : une série par valeur distincte du champ de séparation (au plus 100 séries en tout), pour chaque colonne de valeurs.
function groupedSeries(groups, columns, rows, ctx) {
  const keys = [...new Set(groups.map(g => g.text))].slice(0, Math.floor(MAX_SERIES / Math.max(1, columns.length)));
  const values = columns.map(c => columnValues(c, rows, ctx));
  return keys.flatMap(key =>
    columns.map((column, i) => ({
      label: columns.length > 1 ? `${key} - ${column.label}` : key,
      ys: groups.map((g, r) => (g.text === key ? values[i][r].num : null)),
    })),
  );
}

// Un secteur de camembert : l'étiquette, la valeur (1 par ligne quand il n'y a pas de deuxième champ).
function pieModel(type, columns, rows, ctx, options) {
  const labels = columnValues(columns[0], rows, ctx).map(v => v.text);
  const values = columns[1] ? columnValues(columns[1], rows, ctx).map(v => v.num) : labels.map(() => 1);
  const slices = labels.map((label, i) => ({ label, value: values[i] })).filter(s => s.value !== null && s.value > 0);
  const hole = type === 'donut' ? (typeof options.donutHoleSize === 'number' ? options.donutHoleSize : 0.75) : 0;
  return {
    kind: 'pie',
    slices: slices.sort((a, b) => compare(a.label, b.label)),
    hole,
    showTotal: type === 'donut' && Boolean(options.showTotal),
    totalSize: typeof options.textSize === 'number' ? options.textSize : 24,
    total: columns[1] ? slices.reduce((t, s) => t + s.value, 0) : slices.length,
  };
}

// Les courbes et les aires (comme les secteurs) sont rangées par abscisse croissante, quel que soit l'ordre des lignes ; les barres et le nuage gardent l'ordre des lignes.
function sortedByX(model, keys) {
  const order = keys.map((key, i) => i).sort((a, b) => compare(keys[a], keys[b]) || a - b);
  const pick = list => (list ? order.map(i => list[i]) : list);
  return {
    ...model,
    categories: pick(model.categories),
    xs: pick(model.xs),
    texts: pick(model.texts),
    series: model.series.map(s => ({ ...s, ys: pick(s.ys) })),
  };
}

// Le modèle d'un graphique pour la personne regardée : { kind: 'xy' | 'pie', type, … } ; `empty` quand les lignes ne sont pas lues (le cadre se dessine sans valeurs).
export function chartModel(widget, table, view, { rows: all, loaded, text }) {
  const { type, options } = widget.chart;
  const { fields, closed } = cardFields(widget, table, view);
  const columns = fields.map(f => f.column);
  const rows = loaded ? visibleCards(all, view) : [];
  const ctx = { view, text };
  const base = { type, closed, empty: !loaded, options, columns };
  if (!columns.length) return { ...base, kind: 'xy', series: [], categories: [], xTitle: '', yTitle: '', empty: true };
  if (type === 'pie' || type === 'donut') return { ...base, ...pieModel(type, columns, rows, ctx, options) };
  const noX = options.isXAxisUndefined === true;
  const xColumn = noX ? null : columns[type === 'scatter' ? 1 : 0];
  const rest = columns.filter((c, i) => (noX ? true : type === 'scatter' ? i > 1 : i > 0));
  const xValues = xColumn ? columnValues(xColumn, rows, ctx) : rows.map((r, i) => ({ num: i + 1, text: String(i + 1) }));
  const continuous = Boolean(xColumn) && NUMERIC.includes(String(xColumn.type)) && type !== 'bar' && xValues.every(v => v.num !== null);
  const multi = options.multiseries === true && rest.length > 1 && !noX;
  const series = multi ? groupedSeries(columnValues(rest[0], rows, ctx), rest.slice(1), rows, ctx) : seriesOf(rest, rows, ctx);
  const texts = type === 'scatter' ? columnValues(columns[0], rows, ctx).map(v => v.text) : null;
  const model = {
    ...base,
    kind: 'xy',
    series,
    categories: continuous ? null : xValues.map(v => v.text),
    xs: continuous ? xValues.map(v => v.num) : null,
    texts,
    xTitle: xColumn ? xColumn.label : '',
    yTitle: series.length === 1 && !multi ? series[0].label : '',
  };
  return SORTED.includes(type) && xColumn
    ? sortedByX(
        model,
        xValues.map(v => (continuous ? v.num : v.text)),
      )
    : model;
}
