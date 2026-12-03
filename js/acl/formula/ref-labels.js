// Les références dites avec la valeur de la fiche qu'elles désignent, jamais avec son numéro. Une règle de Grist compare une colonne Référence à un numéro de fiche
// (`$Service == 3`, mesuré : `rec.Ref.Col` ne marche pas), mais personne ne lit « 3 » : partout où le widget dit une condition (phrases du panneau des règles, pastilles
// des éléments cachés, liste des changements, fenêtre de validation, relecture de sécurité), il dit la valeur que la référence montre (« Direction »).
// Aucun DOM, aucun état : on donne le schéma et les lignes déjà chargées.
import { decodeCell } from './formula-eval.js';

// La table qu'une colonne Référence ou Référence multiple désigne, ou null pour une autre colonne.
export const refTarget = column => {
  const m = /^Ref(?:List)?:(.+)$/.exec(String((column && column.type) || ''));
  return m ? m[1] : null;
};

// Ce que la référence montre d'une fiche de la table désignée (la colonne « à afficher » de la référence), à défaut son numéro.
export function refRowLabel(column, row) {
  const shown = column.visible && row[column.visible] !== undefined ? decodeCell(row[column.visible]) : null;
  return shown !== null && shown !== undefined && shown !== '' ? String([].concat(shown).join(', ')) : `#${row.id}`;
}

// Les tables dont il faut les lignes pour dire les conditions d'un modèle de règles : celles que désignent les colonnes Référence que des règles lisent.
// `schema` : { tables: Map } comme store.state.schema.
export function refTablesOfRules(model, schema) {
  const out = new Set();
  for (const res of model.resources) {
    const table = schema.tables.get(res.tableId);
    if (!table) continue;
    for (const rule of res.rules) {
      for (const [, colId] of String(rule.aclFormula || '').matchAll(/(?:\$|\b(?:new)?[rR]ec\.)([A-Za-z_]\w*)/g)) {
        const target = refTarget(table.columns.find(c => c.colId === colId));
        if (target && schema.tables.has(target)) out.add(target);
      }
    }
  }
  return [...out];
}

// Les mots d'une condition : les libellés des colonnes d'une table et la valeur d'une référence. `schema` et `rowsOf` sont des fonctions (l'état change).
//   colLabels(tableId) -> { colId: libellé }
//   refText(tableId, colId, value) -> « Direction » (entre guillemets), « vide » pour 0, « la fiche n° 7 » si la fiche n'est pas (encore) lue ; null si la colonne n'est pas une référence.
export function createWords({ schema, rowsOf }) {
  const columnOf = (tableId, colId) => {
    const t = schema().tables.get(tableId);
    return t ? t.columns.find(c => c.colId === colId) : null;
  };
  return {
    colLabels: tableId => Object.fromEntries(((schema().tables.get(tableId) || {}).columns || []).map(c => [c.colId, c.label || c.colId])),
    refText(tableId, colId, value) {
      const column = columnOf(tableId, colId);
      const target = column && refTarget(column);
      if (!target) return null;
      if (typeof value !== 'number' && !/^\d+$/.test(String(value))) return null;
      if (Number(value) === 0) return 'vide';
      const row = rowsOf(target).find(r => r.id === Number(value));
      return row ? `« ${refRowLabel(column, row)} »` : `la fiche n° ${value}`;
    },
  };
}
