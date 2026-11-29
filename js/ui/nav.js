// Le volet de gauche du faux Grist, tel que le type d'utilisateur regardé le voit : ses pages, ses tables (survoler un nom ouvre la même barre
// d'icônes que sur la table elle-même), puis, en rouge, les tables qui lui sont cachées, qu'un clic rétablit.
import { h } from '../../kit/js/dom.js';
import { keyOf } from './float.js';
import { icon } from './icons.js';
import { pagesOf } from './pages-view.js';

export const isPageHidden = (page, sim) => page.widgets.every(w => sim.tables.get(w.tableId) && sim.tables.get(w.tableId).hidden);
const FLAG_ICON = { nocreate: ['plus', 'Pas d\'ajout'], noupdate: ['pencil', 'Pas de modification'], nodelete: ['trash', 'Pas de suppression'] };

// Les pages que ce type d'utilisateur voit (celles dont toutes les tables lui sont cachées n'existent pas pour lui).
export function visiblePages(store, sim) {
  return pagesOf(store.state.schema).filter(p => !isPageHidden(p, sim));
}

// Les tables réelles du document (pas les tables de synthèse, qu'on retrouve sous « Toutes les tables »), cachées ou non pour ce type d'utilisateur.
export function tablesOf(store, sim) {
  const all = [...store.state.schema.tables.values()].filter(t => !t.summary);
  return { shown: all.filter(t => !sim.tables.get(t.tableId).hidden), hidden: all.filter(t => sim.tables.get(t.tableId).hidden) };
}

const page = (label, selected, onClick, attrs = {}) => h('li', {}, h('button', { type: 'button', class: `gp ${selected ? 'is-current' : ''}`, 'aria-current': selected ? 'page' : null, on: { click: onClick }, ...attrs },
  h('i', {}, label.slice(0, 1).toUpperCase()), h('span', { class: 'nm' }, label)));

function tableEntry(store, sim, table, selected) {
  const mine = sim.applied.get(table.tableId) || { flags: [], items: [] };
  const flags = mine.flags.filter(f => FLAG_ICON[f.effect]);
  return h('li', {}, h('button', {
    type: 'button', class: `gp nt ${selected ? 'is-current' : ''}`, 'aria-current': selected ? 'page' : null,
    dataset: { fk: keyOf.nav(table.tableId), table: table.tableId }, 'aria-label': `Table ${table.tableId} : régler ses droits`,
    on: { click: () => { store.select({ kind: 'table', tableId: table.tableId }); store.set({ pin: keyOf.nav(table.tableId) }); } },
  }, icon('table', { size: 14 }), h('span', { class: 'nm' }, table.tableId),
  flags.map(f => h('span', { class: 'mk', title: FLAG_ICON[f.effect][1] }, icon(FLAG_ICON[f.effect][0], { slash: true, size: 12 }))),
  mine.items.length ? h('span', { class: 'cnt', title: `${mine.items.length} règle${mine.items.length > 1 ? 's' : ''} sur des colonnes ou des lignes` }, String(mine.items.length)) : null));
}

export function renderNav(store, sim) {
  const { selected } = store.state;
  const pages = visiblePages(store, sim);
  const { shown, hidden } = tablesOf(store, sim);
  const currentPage = selected.kind === 'page' && pages.some(p => p.viewId === selected.viewId) ? selected.viewId : null;
  const restoreOf = table => (sim.applied.get(table.tableId) || { flags: [] }).flags.filter(f => f.effect === 'hide');
  return h('nav', { class: 'gnav', 'aria-label': 'Pages et tables du document' },
    h('h4', { class: 'gh' }, 'Pages'),
    h('ul', { class: 'navlist' }, pages.length ? pages.map(p => page(p.name, currentPage === p.viewId, () => store.select({ kind: 'page', viewId: p.viewId }), { dataset: { page: p.viewId } }))
      : [h('li', { class: 'none' }, 'Aucune page visible')]),
    h('h4', { class: 'gh' }, 'Tables'),
    h('ul', { class: 'navlist' },
      h('li', {}, h('button', { type: 'button', class: `gp ${selected.kind === 'raw' ? 'is-current' : ''}`, dataset: { page: 'raw' }, on: { click: () => store.select({ kind: 'raw' }) } },
        h('i', {}, '≡'), h('span', { class: 'nm' }, 'Toutes les tables'))),
      shown.length ? shown.map(t => tableEntry(store, sim, t, selected.kind === 'table' && selected.tableId === t.tableId)) : h('li', { class: 'none' }, 'Aucune table visible')),
    h('h4', { class: 'gh our' }, 'Tables cachées', hidden.length ? h('span', { class: 'cnt' }, String(hidden.length)) : null),
    h('ul', { class: 'navlist' }, hidden.length ? hidden.map(t => h('li', { class: 'hid' }, h('i', {}, t.tableId.slice(0, 1).toUpperCase()), h('s', {}, t.tableId),
      restoreOf(t).length
        ? h('button', { type: 'button', class: 'back', 'aria-label': `Rétablir la table ${t.tableId}`, dataset: { restore: t.tableId }, on: { click: () => restoreOf(t).forEach(f => store.restoreItem(f)) } }, icon('restore', { size: 12 }), 'Rétablir')
        : h('span', { class: 'soft', title: 'Cachée par le rôle ou par les règles par défaut du document' }, 'par défaut')))
      : [h('li', { class: 'none' }, 'Aucune pour ce type d\'utilisateur')]));
}
