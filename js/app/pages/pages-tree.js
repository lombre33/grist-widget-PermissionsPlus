// Les pages du document telles que la personne regardée les voit : l'arbre de Grist (retraits, branches cachées), la tuile de chaque page, les tables cachées. Aucune interface ici.
// Le volet de gauche du faux Grist (ui/nav/nav.js) le dessine ; l'impact et la grille « Qui voit quoi » s'en servent aussi.
import { STORAGE_TABLE } from '../actions/storage.js';

// Les zones sous l'arbre des pages, que la personne peut replier : les tables sans page, les pages cachées, les tables cachées (dans l'ordre du volet).
export const NAV_ZONES = ['orphans', 'pages', 'tables'];

// Une page n'existe pas pour ce type d'utilisateur dès qu'une des tables qu'elle montre lui est cachée (mesuré dans Grist 1.7.22 : une page à deux vues, dont une
// sur une table fermée, disparaît du volet de gauche ; une page vide reste).
export const isPageHidden = (page, sim) => page.widgets.some(w => sim.tables.get(w.tableId) && sim.tables.get(w.tableId).hidden);

// La tuile d'une page, comme Grist la découpe (splitPageInitial, app/client/ui2018/pages.ts) : un emoji en tête du nom est la tuile et n'est pas répété dans le nom ;
// sinon la tuile est la première lettre, que le nom garde. Les chiffres ne sont pas des emojis (ils correspondent pourtant à \p{Emoji}).
const EMOJI = String.raw`(?:\p{RI}\p{RI}|\p{Emoji}(?:\p{EMod}|\u{FE0F}\u{20E3}?|[\u{E0020}-\u{E007E}]+\u{E007F})?)`;
const INITIAL = new RegExp(`^${EMOJI}(?:\\u{200D}${EMOJI})*`, 'u');
export function splitPageInitial(name) {
  const text = String(name || '');
  const found = INITIAL.exec(text);
  if (found && !/^\d$/.test(found[0])) return { initial: found[0], displayName: text.slice(found[0].length).trim(), hasEmoji: true };
  return { initial: Array.from(text)[0] || '', displayName: text.trim(), hasEmoji: false };
}

// La page de ce widget lui-même (un widget personnalisé dont l'adresse est celle de cette page) : le volet de Grist la liste, on le dit plutôt que de laisser croire à une page de données.
const widgetBase = url => {
  const u = new URL(url, location.href);
  return `${u.origin}${u.pathname.replace(/index\.html$/, '')}`;
};
export function isOwnPage(page) {
  try {
    return page.widgets.some(
      w => w.custom && w.customView && w.customView.url && widgetBase(w.customView.url) === widgetBase(location.href),
    );
  } catch (e) {
    return false;
  }
}

// La page qui contient celle-ci dans l'arbre (la plus proche avant elle, de retrait plus faible), ou null. `pages` : les pages du document, sans les pages à part, dans leur ordre.
export function parentPage(pages, page) {
  const at = pages.indexOf(page);
  if (page.indentation === 0 || at < 0) return null;
  return (
    pages
      .slice(0, at)
      .reverse()
      .find(p => p.indentation < page.indentation) || null
  );
}

// La page, puis sa page parente, la parente de celle-ci, et ainsi jusqu'à la racine : ce qu'il faut voir de l'arbre pour que la page paraisse (Grist retire toute la branche d'une page cachée).
export function pageChain(pages, page) {
  const chain = [];
  for (let at = page; at && !chain.includes(at); at = parentPage(pages, at)) chain.push(at);
  return chain;
}

// L'arbre des pages tel que Grist le construit (menuPages dans DocModel.ts, puis fixIndents dans TreeModel.ts) : on retire les pages à part (la visite guidée du document…) et celles qui
// n'existent pas pour ce type d'utilisateur, avec toutes leurs sous-pages (une branche cachée l'est en entier) ; puis les retraits sont corrigés pour commencer à 0 et ne monter que d'un niveau à la fois.
// Chaque ligne : { page, depth, hasChildren }, dans l'ordre du document, sans tenir compte des pages repliées.
export function pageTree(store, sim) {
  const pages = store.state.schema.pages.filter(p => !p.special);
  const hidden = new Map();
  for (const page of pages) {
    const parent = parentPage(pages, page);
    hidden.set(page, isPageHidden(page, sim) || Boolean(parent && hidden.get(parent)));
  }
  const kept = pages.filter(p => !hidden.get(p));
  let next = 0;
  const rows = kept.map(page => {
    const depth = Math.min(next, page.indentation);
    next = depth + 1;
    return { page, depth, hasChildren: false };
  });
  rows.forEach((row, i) => {
    row.hasChildren = Boolean(rows[i + 1] && rows[i + 1].depth > row.depth);
  });
  return rows;
}

// Les pages que ce type d'utilisateur ne voit pas, avec la raison : { page, why: 'table', tables } (une de ses tables lui est cachée) ou { page, why: 'branch', parent } (elle dépend d'une page cachée : Grist cache toute la branche).
// Les pages à part (visite guidée…) ne comptent pas : Grist ne les montre à personne.
export function hiddenPages(store, sim) {
  const shown = new Set(pageTree(store, sim).map(r => r.page));
  const pages = store.state.schema.pages.filter(p => !p.special);
  return pages
    .filter(p => !shown.has(p))
    .flatMap(page => {
      const hidden = [...new Set(page.widgets.map(w => w.tableId).filter(id => sim.tables.get(id) && sim.tables.get(id).hidden))];
      // La table des sauvegardes de Permissions+ est cachée aux non-propriétaires par une règle du widget, pas par un choix de la personne : sa page n'est pas listée (comme sa table).
      const tables = hidden.filter(id => id !== STORAGE_TABLE);
      if (hidden.length) return tables.length ? [{ page, why: 'table', tables }] : [];
      return [{ page, why: 'branch', parent: parentPage(pages, page) }];
    });
}

// Les pages que ce type d'utilisateur voit, à plat.
export const visiblePages = (store, sim) => pageTree(store, sim).map(r => r.page);

// Ce qui est ouvert au centre. Une page ou une table choisie, tant qu'elle existe pour ce type d'utilisateur ; sinon, comme Grist qui ouvre un document sur sa première page, la première page
// qu'il voit, sauf celle de ce widget (le faux Grist ne s'ouvre pas sur lui-même) ; sans aucune page à montrer, la liste « Données source ». Le centre et le volet lisent la même réponse :
// la page d'arrivée est donc aussi celle que le volet marque.
export function currentSelection(store, sim) {
  const { selected, schema } = store.state;
  const pages = visiblePages(store, sim);
  if (selected.kind === 'page' && pages.some(p => p.viewId === selected.viewId)) return selected;
  if (selected.kind === 'table' && schema.tables.has(selected.tableId)) return selected;
  const landing = pages.find(page => !isOwnPage(page));
  return landing ? { kind: 'page', viewId: landing.viewId } : { kind: 'raw' };
}

// Les lignes du volet : l'arbre, sans les pages sous une page repliée (`unfold` : toutes, pour la recherche). { page, depth, hasChildren, collapsed }
export function pageRows(store, sim, { unfold = false } = {}) {
  const collapsed = unfold ? new Set() : store.state.collapsed;
  const rows = [];
  let foldedAt = null;
  for (const row of pageTree(store, sim)) {
    if (foldedAt !== null && row.depth > foldedAt) continue;
    foldedAt = null;
    const folded = row.hasChildren && collapsed.has(row.page.viewId);
    if (folded) foldedAt = row.depth;
    rows.push({ ...row, collapsed: folded });
  }
  return rows;
}

// Les tables que ce type d'utilisateur lit mais qu'aucune page visible pour lui ne montre : il ne les trouve que dans « Données source » (mesuré dans Grist 1.7.23 : la page « Raw data »
// liste ces tables (« tables not included in page layouts », dit-elle) pour un éditeur et un lecteur comme pour le propriétaire, et les droits de la table sont les mêmes que par une page). C'est le cas d'une table
// dont on a retiré la page sans supprimer les données, ou dont les seules pages sont cachées à ce type d'utilisateur. Les tables de synthèse comptent aussi. Dans l'ordre de la page « Raw data » de Grist :
// par identifiant de table, sans tenir compte de la casse (mesuré : B10, B9, B_2 ; l'accent d'un nom de table ne change rien : l'identifiant n'en a pas).
// Chaque ligne : { table, pages } ; `pages` : les pages (cachées pour lui) qui montrent la table, vide quand aucune page ne la montre.
export function rawOnlyTables(store, sim) {
  const onPage = new Set(visiblePages(store, sim).flatMap(p => p.widgets.map(w => w.tableId)));
  const pages = store.state.schema.pages.filter(p => !p.special);
  return [...store.state.schema.tables.values()]
    .filter(t => !sim.tables.get(t.tableId).hidden && !onPage.has(t.tableId))
    .sort((a, b) => (a.tableId.toLowerCase() < b.tableId.toLowerCase() ? -1 : 1))
    .map(table => ({ table, pages: pages.filter(p => p.widgets.some(w => w.tableId === table.tableId)) }));
}

// Les tables réelles du document (pas les tables de synthèse, qu'on retrouve sous « Données source »), cachées ou non pour ce type d'utilisateur.
export function tablesOf(store, sim) {
  const all = [...store.state.schema.tables.values()].filter(t => !t.summary);
  // La table des sauvegardes de Permissions+ est cachée aux non-propriétaires par une règle du widget : ce n'est pas un choix de la personne, on ne la liste pas parmi les tables cachées.
  return {
    shown: all.filter(t => !sim.tables.get(t.tableId).hidden),
    hidden: all.filter(t => sim.tables.get(t.tableId).hidden && t.tableId !== STORAGE_TABLE),
  };
}
