// Le volet de gauche du « faux Grist » : les pages du document, puis les données brutes (toutes les tables). Cliquer change ce que montre le centre.
import { h } from '../../kit/js/dom.js';
import { icon } from './icons.js';
import { pagesOf } from './pages-view.js';

export const isPageHidden = (page, sim) => page.widgets.every(w => sim.tables.get(w.tableId) && sim.tables.get(w.tableId).hidden);

function item(label, glyph, selected, onClick, extra = null, attrs = {}) {
  return h('li', {}, h('button', { type: 'button', 'aria-current': selected ? 'page' : null, on: { click: onClick }, ...attrs, class: `navitem ${selected ? 'is-current' : ''} ${attrs.hidden ? 'is-hidden' : ''}` },
    icon(glyph, { size: 14 }), h('span', { class: 'navname' }, label), extra));
}

// Les pages visibles pour la personne regardée (avec les fantômes : toutes, celles qu'elle ne voit pas barrées).
export function visiblePages(store, sim) {
  return pagesOf(store.state.schema).map(p => ({ ...p, hidden: isPageHidden(p, sim) })).filter(p => store.state.ghost || !p.hidden);
}

export function renderNav(store, sim) {
  const { selected } = store.state;
  const pages = visiblePages(store, sim);
  const current = selected.kind === 'page' && pages.some(p => p.viewId === selected.viewId) ? selected.viewId : null;
  return h('nav', { class: 'nav', 'aria-label': 'Pages du document' },
    h('h4', {}, 'Pages'),
    h('ul', { class: 'navlist' }, pages.length ? pages.map(p => item(p.name, 'page', current === p.viewId, () => store.select({ kind: 'page', viewId: p.viewId }),
      p.hidden ? h('span', { class: 'chip bad' }, 'masquée') : null, { hidden: p.hidden, dataset: { page: p.viewId } }))
      : [h('li', { class: 'navempty' }, 'Aucune page')]),
    h('h4', {}, 'Données'),
    h('ul', { class: 'navlist' }, item('Données brutes', 'table', current === null, () => store.select({ kind: 'raw' }), null, { dataset: { page: 'raw' } })));
}
