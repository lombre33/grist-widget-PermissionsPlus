// Rétablir une page cachée à ce type d'utilisateur : ce qu'il faut rouvrir pour qu'elle reparaisse dans son volet, dit d'avance. Aucune interface ici.
// Une page n'existe pas pour lui dès qu'une de ses tables lui est fermée, et sa branche entière disparaît avec elle (voir pages-tree.js) : la rétablir veut dire rouvrir les tables fermées
// de la page et de ses pages parentes. Le geste n'est jamais deviné : il est essayé sur une copie du brouillon (`store.simulate(brouillon)`), et le plan dit ce que cet essai a rouvert.
import { draftWithRestored } from '../../acl/rules/draft.js';
import { STORAGE_TABLE } from '../actions/storage.js';
import { pageChain, visiblePages } from './pages-tree.js';

// Ce qui ferme la table à cette personne et qu'on sait retirer : les droits de lecture retirés par un choix du brouillon (qu'on retire) ou par une règle du document (retirée à « Valider »).
const hideFlags = (sim, tableId) =>
  ((sim.applied.get(tableId) || { flags: [] }).flags || []).filter(
    f => f.effect === 'hide' && (f.choiceId || f.ruleId || f.rawId || f.docWide),
  );

// Le plan pour une page de `hiddenPages(store, sim)` :
//  - reopened : les tables que le geste rouvre, chacune avec les éléments à retirer ({ tableId, flags }), les siennes d'abord, puis celles de ses pages parentes ;
//  - stuck : les tables qui resteraient fermées, avec `why` : 'widget' (la table des sauvegardes, que Permissions+ réserve lui-même aux propriétaires) ou 'rule' (une règle qui n'est pas propre à
//    cette table, ou à condition, ou le rôle) ; le geste n'est alors pas fait du tout (tout ou rien) ;
//  - appears : les autres pages qui reparaîtraient du même coup (la branche, les pages qui montrent les mêmes tables), dans l'ordre du volet ;
//  - possible : la page reparaîtrait vraiment.
export function reopenPlan(store, sim, entry) {
  const pages = store.state.schema.pages.filter(p => !p.special);
  const tableIds = chain => [...new Set(chain.flatMap(page => page.widgets.map(w => w.tableId)))];
  const closed = id => Boolean(sim.tables.get(id) && sim.tables.get(id).hidden);
  const wanted = tableIds(pageChain(pages, entry.page)).filter(closed);
  const flags = wanted.flatMap(id => hideFlags(sim, id));
  const after = store.simulate(draftWithRestored(store.state.draft, flags));
  const opened = [...sim.tables.keys()].filter(id => closed(id) && !after.tables.get(id).hidden);
  const reopened = [...wanted.filter(id => opened.includes(id)), ...opened.filter(id => !wanted.includes(id))].map(tableId => ({
    tableId,
    flags: hideFlags(sim, tableId),
  }));
  const stuck = wanted
    .filter(id => after.tables.get(id).hidden)
    .map(tableId => ({ tableId, why: tableId === STORAGE_TABLE ? 'widget' : 'rule' }));
  const before = new Set(visiblePages(store, sim));
  const shown = visiblePages(store, after);
  return {
    page: entry.page,
    possible: shown.includes(entry.page),
    reopened,
    stuck,
    appears: shown.filter(p => p !== entry.page && !before.has(p)),
  };
}
