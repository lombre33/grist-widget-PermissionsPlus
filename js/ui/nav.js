// Le volet de gauche du faux Grist, tel que Grist le montre au type d'utilisateur regardé : l'arbre de ses pages (une page imbriquée est sous sa page
// parente, qu'on peut replier), puis « Données source ». Le volet se lit d'abord comme celui de Grist : le nom de la page, lisible, passe avant tout. Sur la même ligne,
// à droite, en petit et pâle, chaque page porte la ou les tables qu'elle montre : cette mention de table est la poignée des droits de la table (survol : la même barre d'icônes que sur la table elle-même ; clic : on va à la page et la barre reste ouverte).
// L'icône d'une page dit le genre de sa vue, comme dans Grist (tableau, fiche, liste de fiches, graphique, formulaire, calendrier, widget personnalisé).
// En rouge, en pointillés, hors de Grist : les tables cachées à ce type d'utilisateur, qu'un clic rétablit.
import { h } from '../../kit/js/dom.js';
import { keyOf } from './float.js';
import { icon } from './icons.js';
import { pagesOf } from './pages-view.js';
import { STORAGE_TABLE } from '../app/storage.js';

// Une page n'existe pas pour ce type d'utilisateur dès qu'une des tables qu'elle montre lui est cachée (mesuré dans Grist 1.7.22 : une page à deux vues, dont une
// sur une table fermée, disparaît du volet de gauche ; une page vide reste).
export const isPageHidden = (page, sim) => page.widgets.some(w => sim.tables.get(w.tableId) && sim.tables.get(w.tableId).hidden);
const FLAG_ICON = { nocreate: ['plus', 'Pas d\'ajout'], noupdate: ['pencil', 'Pas de modification'], nodelete: ['trash', 'Pas de suppression'] };
const MAX_DEPTH = 4;
const PAGE_GLYPH = { record: 'table', single: 'card', detail: 'cardlist', chart: 'chart', form: 'form', custom: 'custom', calendar: 'calendar', 'custom.calendar': 'calendar' };
// L'icône d'une page : celle du genre de sa première vue (une page vide garde l'icône des pages).
export const pageGlyph = page => (page.widgets[0] && PAGE_GLYPH[page.widgets[0].kind]) || 'page';

// La page de ce widget lui-même (un widget personnalisé dont l'adresse est celle de cette page) : le volet de Grist la liste, on le dit plutôt que de laisser croire à une page de données.
const widgetBase = url => { const u = new URL(url, location.href); return `${u.origin}${u.pathname.replace(/index\.html$/, '')}`; };
export function isOwnPage(page) {
  try { return page.widgets.some(w => w.custom && w.customView && w.customView.url && widgetBase(w.customView.url) === widgetBase(location.href)); } catch (e) { return false; }
}

// Les pages que ce type d'utilisateur voit, à plat.
export function visiblePages(store, sim) {
  return pagesOf(store.state.schema).filter(p => !isPageHidden(p, sim));
}

// Les lignes de l'arbre : { page, depth, hasChildren, collapsed }, sans les pages cachées ni celles sous une page repliée.
export function pageRows(store, sim) {
  const all = pagesOf(store.state.schema);
  const { collapsed } = store.state;
  const visible = p => !isPageHidden(p, sim);
  const rows = [];
  const parents = [];
  all.forEach((page, i) => {
    while (parents.length && parents[parents.length - 1].indentation >= page.indentation) parents.pop();
    const folded = parents.some(p => collapsed.has(p.viewId));
    let hasChildren = false;
    for (let j = i + 1; j < all.length && all[j].indentation > page.indentation; j++) if (visible(all[j])) { hasChildren = true; break; }
    parents.push(page);
    if (visible(page) && !folded) rows.push({ page, depth: Math.min(page.indentation, MAX_DEPTH), hasChildren, collapsed: collapsed.has(page.viewId) });
  });
  return rows;
}

// Les tables réelles du document (pas les tables de synthèse, qu'on retrouve sous « Données source »), cachées ou non pour ce type d'utilisateur.
export function tablesOf(store, sim) {
  const all = [...store.state.schema.tables.values()].filter(t => !t.summary);
  // La table des sauvegardes de Permissions+ est cachée aux non-propriétaires par une règle du widget : ce n'est pas un choix de la personne, on ne la liste pas parmi les tables cachées.
  return { shown: all.filter(t => !sim.tables.get(t.tableId).hidden), hidden: all.filter(t => sim.tables.get(t.tableId).hidden && t.tableId !== STORAGE_TABLE) };
}

// La pastille d'une table sous le nom d'une page : sa poignée des droits (cachée, pas d'ajout… et le nombre de règles sur colonnes ou lignes).
function tableChip(store, sim, tableId, viewId) {
  const mine = sim.applied.get(tableId) || { flags: [], items: [] };
  const flags = mine.flags.filter(f => FLAG_ICON[f.effect]);
  const key = keyOf.nav(tableId, viewId);
  return h('button', {
    type: 'button', class: 'tchip', dataset: { fk: key, table: tableId }, 'aria-label': `Table ${tableId} : régler ses droits`, title: `Table ${tableId} : survoler pour régler ses droits`,
    on: { click: () => { store.select({ kind: 'page', viewId }); store.set({ pin: key }); } },
  }, icon('table', { size: 12 }), h('span', { class: 'nm' }, tableId),
  flags.map(f => h('span', { class: 'mk', title: FLAG_ICON[f.effect][1] }, icon(FLAG_ICON[f.effect][0], { slash: true, size: 11 }))),
  mine.items.length ? h('span', { class: 'cnt', title: `${mine.items.length} règle${mine.items.length > 1 ? 's' : ''} sur des colonnes ou des lignes` }, String(mine.items.length)) : null);
}

function pageEntry(store, sim, row, current) {
  const { page, depth, hasChildren } = row;
  const tableIds = [...new Set(page.widgets.map(w => w.tableId).filter(id => sim.tables.get(id) && !sim.tables.get(id).hidden))];
  const toggle = hasChildren
    ? h('button', { type: 'button', class: 'pchev', 'aria-expanded': String(!row.collapsed), 'aria-label': `${row.collapsed ? 'Déplier' : 'Replier'} les pages de « ${page.name} »`, dataset: { fold: page.viewId }, on: { click: () => store.toggleFold(page.viewId) } }, icon('chevron', { size: 12 }))
    : h('span', { class: 'pchev ph' });
  // Clic droit sur la ligne de la page (nom, icône, ligne) : la barre des droits de la première table de la page s'ouvre à la souris (float.js lit `data-ctx`).
  const ctx = tableIds.length ? keyOf.nav(tableIds[0], page.viewId) : null;
  return h('li', { class: `pg d${depth}`, dataset: ctx ? { depth, ctx } : { depth } },
    h('div', { class: `prow ${current ? 'is-current' : ''}` }, toggle,
      h('button', { type: 'button', class: `gp ${current ? 'is-current' : ''}`, 'aria-current': current ? 'page' : null, dataset: { page: page.viewId }, title: page.name || 'Sans titre', on: { click: () => store.select({ kind: 'page', viewId: page.viewId }) } },
        icon(pageGlyph(page), { size: 16 }), h('span', { class: 'nm' }, page.name || 'Sans titre'), isOwnPage(page) ? h('small', { class: 'selftag', title: 'Cette page montre Permissions+ lui-même' }, 'ce widget') : null),
      tableIds.length ? h('div', { class: 'pt' }, tableIds.map(id => tableChip(store, sim, id, page.viewId))) : null));
}

export function renderNav(store, sim) {
  const { selected } = store.state;
  const rows = pageRows(store, sim);
  const { hidden } = tablesOf(store, sim);
  const currentPage = selected.kind === 'page' && rows.some(r => r.page.viewId === selected.viewId) ? selected.viewId : null;
  const restoreOf = table => (sim.applied.get(table.tableId) || { flags: [] }).flags.filter(f => f.effect === 'hide');
  return h('nav', { class: 'gnav', 'aria-label': 'Pages du document' },
    h('ul', { class: 'navlist tree' }, rows.length ? rows.map(r => pageEntry(store, sim, r, currentPage === r.page.viewId)) : [h('li', { class: 'none' }, 'Aucune page visible')]),
    h('h2', { class: 'gh' }, 'Outils'),
    h('ul', { class: 'navlist' }, h('li', {}, h('button', { type: 'button', class: `gp ${selected.kind === 'raw' || selected.kind === 'table' ? 'is-current' : ''}`, dataset: { page: 'raw' }, title: 'Toutes les tables du document, comme la page « Données source » de Grist', on: { click: () => store.select({ kind: 'raw' }) } },
      icon('database', { size: 16 }), h('span', { class: 'nm' }, 'Données source')))),
    h('h2', { class: 'gh our' }, 'Tables cachées', hidden.length ? h('span', { class: 'cnt' }, String(hidden.length)) : null),
    h('ul', { class: 'navlist' }, hidden.length ? hidden.map(t => h('li', { class: 'hid' }, icon('table', { size: 16 }), h('s', {}, t.tableId),
      restoreOf(t).length
        ? h('button', { type: 'button', class: 'back', 'aria-label': `Rétablir la table ${t.tableId}`, dataset: { restore: t.tableId }, on: { click: () => restoreOf(t).forEach(f => store.restoreItem(f)) } }, icon('restore', { size: 12 }), 'Rétablir')
        : h('span', { class: 'soft', title: 'Cachée par le rôle ou par les règles par défaut du document' }, 'par défaut')))
      : [h('li', { class: 'none' }, 'Aucune pour ce type d\'utilisateur')]));
}
