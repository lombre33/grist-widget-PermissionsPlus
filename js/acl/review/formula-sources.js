// D'où viennent les valeurs calculées du document : pour chaque colonne qui ne dit pas elle-même ce qu'elle contient, ce qu'elle va chercher ailleurs. Une formule se calcule dans Grist
// avec tous les droits et sa valeur est gardée dans la colonne : qui lit la colonne lit ce que la formule est allée chercher, même dans une table ou une colonne qui lui est fermée
// (mesuré dans Grist 1.7.23 : test/reel/formules.test.mjs). Ce module dit, sans rien juger, quelles colonnes lisent quoi ; formula-leaks.js dit pour qui c'est un problème.
import { readFormula } from '../formula/column-reads.js';

// Une entrée : { tableId, colId (null pour la mise en forme d'une table), label, kind, reads }. `kind` : 'formula' (colonne de formule), 'trigger' (colonne de donnée calculée à la création
// d'une ligne), 'display' (une référence montre une colonne de la table qu'elle vise), 'summary' (une table de synthèse regroupe une autre table), 'style' (mise en forme conditionnelle).
// `reads` : [{ tableId, colId (null : la table sans nommer de colonne), own (la colonne de la ligne même), sure }]. `formula` : le texte de la formule (colonne, déclencheur, mise en forme) ; `says` : ce que fait
// l'entrée quand elle n'a pas de formule (référence qui affiche une colonne, table de synthèse), en une phrase.
const cache = new WeakMap();

const columnsOfSchema = schema => tableId => {
  const table = schema.tables.get(tableId);
  return table ? new Map(table.columns.map(c => [c.colId, c.type])) : null;
};

// Une référence à une autre table montre la colonne choisie de la ligne visée (la valeur de `gristHelper_Display`) : lisible aussi par qui ne lit pas cette table.
function displayEntry(table, column, schema) {
  const [kind, target] = column.type.split(':');
  if (!['Ref', 'RefList'].includes(kind) || !column.visible || !schema.tables.has(target)) return null;
  return {
    reads: [{ tableId: target, colId: column.visible, own: false, sure: true }],
    kind: 'display',
    says: `Référence vers « ${target} » : affiche sa colonne « ${column.visible} »`,
  };
}

// Une table de synthèse ne reprend aucune règle de sa table source : ses colonnes de regroupement en copient les valeurs, `group` en cite les lignes.
function summaryEntry(table, column) {
  const source = table.summarySource;
  if (column.summarySourceCol)
    return {
      reads: [{ tableId: source, colId: column.summarySourceCol, own: false, sure: true }],
      kind: 'summary',
      says: `Table de synthèse de « ${source} » : regroupe sa colonne « ${column.summarySourceCol} »`,
    };
  if (column.colId === 'group')
    return {
      reads: [{ tableId: source, colId: null, own: false, sure: true }],
      kind: 'summary',
      says: `Table de synthèse de « ${source} » : liste les lignes de chaque groupe`,
    };
  return null;
}

function formulaEntry(table, column, columnsOf) {
  if (!column.formula) return null;
  const reads = readFormula(column.formula, { tableId: table.tableId, columnsOf });
  // `count` d'une table de synthèse compte les lignes du groupe : celles de la table source.
  if (table.summarySource && reads.some(r => r.own && r.colId === 'group'))
    reads.push({ tableId: table.summarySource, colId: null, own: false, sure: true });
  return { reads, kind: column.trigger ? 'trigger' : 'formula', formula: column.formula };
}

function entriesOf(schema) {
  const columnsOf = columnsOfSchema(schema);
  const entries = [];
  for (const table of schema.tables.values()) {
    for (const column of table.columns) {
      const found = [
        table.summarySource && summaryEntry(table, column),
        !(table.summarySource && (column.summarySourceCol || column.colId === 'group')) && formulaEntry(table, column, columnsOf),
        displayEntry(table, column, schema),
      ].filter(Boolean);
      for (const one of found)
        if (one.reads.length) entries.push({ tableId: table.tableId, colId: column.colId, label: column.label, ...one });
    }
    for (const rule of table.styleRules || []) {
      const reads = readFormula(rule.formula, { tableId: table.tableId, columnsOf });
      if (reads.length)
        entries.push({
          tableId: table.tableId,
          colId: null,
          label: 'mise en forme conditionnelle',
          kind: 'style',
          reads,
          formula: rule.formula,
        });
    }
  }
  return entries;
}

export function sourcesOf(schema) {
  if (!cache.has(schema)) cache.set(schema, entriesOf(schema));
  return cache.get(schema);
}
