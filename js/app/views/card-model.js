// Les champs d'une fiche tels que Grist les range, sans DOM : ceux de la vue que la personne regardée lit, puis leur disposition (rangées de deux quand rien n'est écrit,
// sinon le texte `layoutSpec` de la vue, le même que celui d'une page) ; et l'état d'une case (cachée, en lecture seule) pour cette personne.
import { pageLayout } from '../pages/page-layout.js';

const parseOptions = text => {
  try {
    const found = JSON.parse(text || '{}');
    return found && typeof found === 'object' ? found : {};
  } catch (e) {
    return {};
  }
};

// La colonne telle que la fiche la montre : les options propres au champ passent avant celles de la colonne (format de nombre, couleurs des choix…).
const shownColumn = (column, own) =>
  own && Object.keys(own).length ? { ...column, widgetOptions: JSON.stringify({ ...parseOptions(column.widgetOptions), ...own }) } : column;

// Les champs de la vue, dans l'ordre, ou toutes les colonnes de la table quand la vue n'en a pas : { fields: [{ id, column }], closed: [étiquette…] }. Un champ dont la colonne
// est cachée à cette personne disparaît (Grist le retire aussi : la fiche se range sans lui) ; `closed` dit lesquels.
export function cardFields(widget, table, view) {
  const defs =
    widget.fieldDefs && widget.fieldDefs.length
      ? widget.fieldDefs
      : table.columns.map((c, i) => ({ id: -(i + 1), colId: c.colId, options: {} }));
  const fields = [];
  const closed = [];
  for (const def of defs) {
    const column = table.columns.find(c => c.colId === def.colId);
    if (!column) continue;
    if ((view.hiddenColumns || []).includes(column.colId)) closed.push(column.label);
    else fields.push({ id: def.id, column: shownColumn(column, def.options) });
  }
  return { fields, closed };
}

// La disposition des champs : null (aucun champ), un champ seul, ou { dir: 'col' | 'row', children, size } ; chaque feuille est { widget: { id, column }, size }.
export function cardTree(widget, fields) {
  const items = fields.map((f, i) => ({ ...f, parentPos: i }));
  return pageLayout({ widgets: items, layout: widget.layoutSpec }).tree;
}

// Ce qu'une case de la fiche est pour la personne regardée : cachée (« masqué ») ou en lecture seule (la table, la ligne, la colonne ou la case).
export function cellState(view, colId, rowId) {
  const access = (view.rowAccess || {})[rowId] || {};
  const censored = ((view.censored || {})[rowId] || []).includes(colId);
  const readOnlyRow = view.table.update === 'deny' || access.update === 'deny';
  const lockedHere = ((view.readOnlyCells || {})[rowId] || []).includes(colId);
  const state = (view.colState || {})[colId];
  return { censored, locked: Boolean(readOnlyRow || lockedHere || (state && state.update === 'deny')) };
}

// Les lignes qu'une fiche montre : celles que la personne lit (les lignes cachées par une règle n'y sont pas).
export const visibleCards = (rows, view) => rows.filter(r => !(view.removedRows || []).includes(r.id));
