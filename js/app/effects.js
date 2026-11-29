// Les icônes de l'aperçu : pour une table, une colonne ou une ligne, quatre droits qu'on peut retirer d'un clic.
//   hide (cacher) · nocreate (empêcher d'ajouter) · noupdate (empêcher de modifier) · nodelete (empêcher de supprimer).
// `effectState` dit ce que la personne regardée subit déjà ; `findChoice` retrouve le choix du brouillon qui le produit.
export const EFFECTS = [
  { effect: 'hide', label: 'Masquer', short: 'Cacher', tip: { table: 'Masquer cette table', column: 'Masquer cette colonne', rows: 'Masquer' } },
  { effect: 'nocreate', label: 'Empêcher d\'ajouter', short: 'Pas d\'ajout', tip: { table: 'Empêcher d\'ajouter des lignes', rows: 'Empêcher d\'ajouter' } },
  { effect: 'noupdate', label: 'Empêcher de modifier', short: 'Pas de modification', tip: { table: 'Empêcher de modifier', column: 'Empêcher de modifier cette colonne', rows: 'Empêcher de modifier' } },
  { effect: 'nodelete', label: 'Empêcher de supprimer', short: 'Pas de suppression', tip: { table: 'Empêcher de supprimer des lignes', rows: 'Empêcher de supprimer' } },
];

// Les effets possibles selon ce qu'on vise (une colonne n'a ni ajout ni suppression : ce sont des lignes).
export const EFFECTS_OF = {
  table: ['hide', 'nocreate', 'noupdate', 'nodelete'],
  column: ['hide', 'noupdate'],
  rows: ['hide', 'noupdate', 'nodelete'],
};

const DENIED = { hide: 'read', nocreate: 'create', noupdate: 'update', nodelete: 'delete' };

// 'on' : la personne regardée est déjà bloquée ; 'mixed' : bloquée pour une partie (certaines lignes ou colonnes) ; 'off'.
// `spec` : { effect, scope, tableId, colId?, rowId? } ; `sim` : le résultat de store.simulate().
export function effectState(sim, spec) {
  const view = sim.tables.get(spec.tableId);
  if (!view) return 'off';
  const bit = DENIED[spec.effect];
  const level = v => (v === 'deny' ? 'on' : v === 'allow' ? 'off' : 'mixed');
  if (spec.scope === 'table') return view.hidden ? 'on' : level(view.table[bit]);
  if (spec.scope === 'column') return view.hiddenColumns.includes(spec.colId) ? 'on' : level((view.colState[spec.colId] || {})[bit] || 'allow');
  if (view.removedRows.includes(spec.rowId)) return 'on';
  const access = view.rowAccess[spec.rowId];
  return !access || bit === 'read' ? 'off' : level(access[bit]);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Le choix du brouillon qui correspond (même effet, même cible, même condition, même public), ou undefined.
export function findChoice(draft, spec, audience) {
  return draft.choices.find(c => c.effect === spec.effect && c.scope === spec.scope && c.tableId === spec.tableId
    && (c.colId || null) === (spec.colId || null) && (c.condition || null) === (spec.condition || null) && same(c.audience, audience));
}
