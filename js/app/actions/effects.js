// Les icônes de l'aperçu : pour une table, une colonne ou une ligne, quatre droits qu'on peut retirer d'un clic.
//   hide (cacher) · nocreate (empêcher d'ajouter) · noupdate (empêcher de modifier) · nodelete (empêcher de supprimer).
// `effectState` dit ce que la personne regardée subit déjà ; `findChoice` retrouve le choix du brouillon qui le produit.
// « Rien sauf ça » (voir js/acl/rules/only.js) est leur miroir : onlyread (voir seulement ici) · onlyupdate (modifier seulement ici) · onlydelete (supprimer seulement ici).
import { isOnly } from '../../acl/rules/only.js';

export const EFFECTS = [
  {
    effect: 'hide',
    label: 'Masquer',
    short: 'Cacher',
    tip: { table: 'Masquer cette table', column: 'Masquer cette colonne', rows: 'Masquer' },
  },
  {
    effect: 'nocreate',
    label: "Empêcher d'ajouter",
    short: "Pas d'ajout",
    tip: { table: "Empêcher d'ajouter des lignes", rows: "Empêcher d'ajouter" },
  },
  {
    effect: 'noupdate',
    label: 'Empêcher de modifier',
    short: 'Pas de modification',
    tip: { table: 'Empêcher de modifier', column: 'Empêcher de modifier cette colonne', rows: 'Empêcher de modifier' },
  },
  {
    effect: 'nodelete',
    label: 'Empêcher de supprimer',
    short: 'Pas de suppression',
    tip: { table: 'Empêcher de supprimer des lignes', rows: 'Empêcher de supprimer' },
  },
];

// Les boutons de la rangée « Rien sauf ça » : un mot (le droit gardé), et ce que le clic fait selon ce qu'on vise.
export const ONLY_EFFECTS = [
  {
    effect: 'onlyread',
    label: 'Voir seulement ici',
    short: 'Voir',
    tip: {
      column: 'Rien sauf ça : seule cette colonne reste visible (les autres sont cachées)',
      rows: 'Rien sauf ça : seules ces lignes restent visibles (les autres sont cachées)',
    },
  },
  {
    effect: 'onlyupdate',
    label: 'Modifier seulement ici',
    short: 'Modifier',
    tip: {
      column: 'Rien sauf ça : seule cette colonne reste modifiable (les autres passent en lecture seule)',
      rows: 'Rien sauf ça : seules ces lignes restent modifiables (les autres passent en lecture seule)',
    },
  },
  {
    effect: 'onlydelete',
    label: 'Supprimer seulement ici',
    short: 'Supprimer',
    tip: { rows: "Rien sauf ça : seules ces lignes restent supprimables (les autres ne peuvent plus l'être)" },
  },
];
export const ONLY_OF = {
  column: ['onlyread', 'onlyupdate'],
  rows: ['onlyread', 'onlyupdate', 'onlydelete'],
};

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
  if (isOnly(spec.effect)) return onlyState(sim, spec);
  const view = sim.tables.get(spec.tableId);
  if (!view) return 'off';
  const bit = DENIED[spec.effect];
  const level = v => (v === 'deny' ? 'on' : v === 'allow' ? 'off' : 'mixed');
  if (spec.scope === 'table') return view.hidden ? 'on' : level(view.table[bit]);
  if (spec.scope === 'column')
    return view.hiddenColumns.includes(spec.colId) ? 'on' : level((view.colState[spec.colId] || {})[bit] || 'allow');
  if (view.removedRows.includes(spec.rowId)) return 'on';
  const access = view.rowAccess[spec.rowId];
  return !access || bit === 'read' ? 'off' : level(access[bit]);
}

// « Rien sauf ça » est allumé quand une règle garde ce droit à cet endroit : une pastille de la table le dit (celle du brouillon comme celle d'une règle du document).
function onlyState(sim, spec) {
  const items = ((sim.applied.get(spec.tableId) || {}).items || []).filter(i => i.effect === spec.effect && i.scope === spec.scope);
  const here =
    spec.scope === 'column'
      ? i => i.colId === spec.colId
      : i => (spec.rowId !== undefined && i.rowId === spec.rowId) || Boolean(spec.condition && i.condition === spec.condition);
  return items.some(here) ? 'on' : 'off';
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Le choix du brouillon qui correspond (même effet, même cible, même condition, même public), ou undefined.
export function findChoice(draft, spec, audience) {
  return draft.choices.find(
    c =>
      c.effect === spec.effect &&
      c.scope === spec.scope &&
      c.tableId === spec.tableId &&
      (c.colId || null) === (spec.colId || null) &&
      (c.condition || null) === (spec.condition || null) &&
      same(c.audience, audience),
  );
}
