// Un graphique tel que Grist le dessine dans la page : un cadre blanc qui porte le dessin (barres, courbes, aires, nuage, secteurs, anneau), calculé d'après ce que la personne regardée
// lit (colonnes cachées retirées comme Grist le fait, cases cachées ignorées, lignes cachées absentes). Sans « Données » cochée, le cadre se dessine vide. Le dessin suit la largeur du
// cadre : il est refait quand elle change. Les repères de droits restent dans la ligne de notes sous la vue (« Colonnes masquées : … »), comme pour les autres vues.
import { h } from '../../../kit/js/dom.js';
import { chartModel } from '../../app/views/chart-model.js';
import { cellView } from '../stage/cell.js';
import { drawPie } from './chart-pie.js';
import { drawXY } from './chart-xy.js';

const HEIGHT = 420;
const FIRST_WIDTH = 800;

// Le texte d'une case comme la vue la montre : les pastilles bout à bout, un booléen en toutes lettres.
const textOf = settings => (column, row) => {
  const shown = cellView(column, row, settings);
  return shown.kind === 'chips' ? shown.chips.join(', ') : shown.kind === 'bool' ? String(shown.checked) : shown.text || '';
};

export function renderChart(store, sim, widget, table, view, { showData }) {
  const loaded = showData && store.state.rows.has(table.tableId);
  const input = { rows: loaded ? store.rowsOf(table.tableId) : [], loaded, text: textOf(store.state.docSettings) };
  const model = chartModel(widget, table, view, input);
  const draw = width => (model.kind === 'pie' ? drawPie(model, { width, height: HEIGHT }) : drawXY(model, { width, height: HEIGHT }));
  const pane = h('div', { class: 'ch-pane', dataset: { chart: model.type, empty: model.empty ? '1' : '' } }, draw(FIRST_WIDTH));
  // Le dessin se refait à la largeur réelle du cadre (Plotly s'adapte de même).
  let width = FIRST_WIDTH;
  new ResizeObserver(() => {
    const now = Math.round(pane.clientWidth);
    if (now < 200 || Math.abs(now - width) < 2) return;
    width = now;
    pane.replaceChildren(draw(width));
  }).observe(pane);
  return pane;
}
