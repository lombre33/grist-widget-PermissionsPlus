// Accompagner la création de la table des personnes et des groupes : les actions Grist, sans interface.
// Deux façons de ranger les groupes d'une personne, au choix de la personne qui utilise le widget :
//  - une liste de choix (colonne « Groupes » de type Liste de choix) : la plus simple ;
//  - des références (une table « Groupes » et une colonne de références multiples) : pour des groupes qui
//    ont leurs propres informations.
export const PEOPLE_TABLE = 'Personnes';
export const GROUPS_TABLE = 'Groupes';

const choicesOptions = names => JSON.stringify({ choices: names, choiceOptions: {} });

// Un nom de table libre : celui qu'on veut, sinon suivi d'un numéro (Personnes, Personnes2…), comme Grist en donne un à une table de même nom (la casse ne compte pas).
// Sans cela, créer « Personnes » quand elle existe fait créer « Personnes2 » par Grist, et le widget relierait l'ancienne.
export function freeTableId(wanted, taken) {
  const used = new Set([...taken].map(id => String(id).toLowerCase()));
  let name = wanted;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${wanted}${n}`;
  return name;
}

// Crée la table des personnes (et celle des groupes si besoin). `names` : groupes de départ. `tableId`, `groupsTable` : leurs noms, quand les noms habituels sont pris (freeTableId).
export function createPeopleActions({ mode = 'choice', names = [], tableId = PEOPLE_TABLE, groupsTable = GROUPS_TABLE } = {}) {
  const actions = [];
  const personColumns = [
    { id: 'Email', type: 'Text' },
    { id: 'Nom', type: 'Text' },
  ];
  if (mode === 'reflist') {
    actions.push(['AddTable', groupsTable, [{ id: 'Nom', type: 'Text' }]]);
    if (names.length) actions.push(['BulkAddRecord', groupsTable, names.map(() => null), { Nom: names }]);
    personColumns.push({ id: 'Groupes', type: `RefList:${groupsTable}` });
  } else {
    personColumns.push({ id: 'Groupes', type: 'ChoiceList', widgetOptions: choicesOptions(names) });
  }
  actions.push(['AddTable', tableId, personColumns]);
  return actions;
}

// Le lien à poser dans les règles pour cette table (voir draft.link).
export const linkFor = (tableId = PEOPLE_TABLE, lookupColId = 'Email', attrName = 'Personne') => ({
  attrName,
  tableId,
  lookupColId,
  charId: 'Email',
});

// Ajoute un groupe à la colonne des groupes de la table des personnes.
export function addGroupActions(people, column, name) {
  if (column.type === 'Choice' || column.type === 'ChoiceList') {
    let options = {};
    try {
      options = JSON.parse(column.widgetOptions || '{}');
    } catch (e) {
      options = {};
    }
    options.choices = [...new Set([...column.choices, name])];
    return [['ModifyColumn', people.tableId, column.colId, { widgetOptions: JSON.stringify(options) }]];
  }
  return [['AddRecord', column.type.split(':')[1], null, { [people.groupLabelCol || 'Nom']: name }]];
}

// Ajoute une personne avec ses groupes (valeurs telles que people.groups les donne).
export function addPersonActions(people, column, { email, name = '', groups = [] }) {
  const fields = { [people.lookupColId]: email };
  if (name && people.hasName) fields.Nom = name;
  if (column) fields[column.colId] = groupCell(column, groups);
  return [['AddRecord', people.tableId, null, fields]];
}

export function setGroupsActions(people, column, rowId, groups) {
  return [['UpdateRecord', people.tableId, rowId, { [column.colId]: groupCell(column, groups) }]];
}

// La valeur d'une cellule de groupes, au format de Grist.
export function groupCell(column, groups) {
  if (column.type === 'ChoiceList') return ['L', ...groups];
  if (column.type === 'Choice') return groups[0] ?? '';
  if (column.type.startsWith('RefList:')) return ['L', ...groups.map(Number)];
  return groups.length ? Number(groups[0]) : 0;
}

// Une colonne qui ne retient qu'un seul groupe par personne (choix simple, référence simple) : y mettre une personne la fait quitter son autre groupe.
export const isSingleGroup = column => column.type === 'Choice' || column.type.startsWith('Ref:');

// Les actions qui font de `memberIds` (lignes de la table des personnes) exactement les membres du groupe `value` : le groupe est ajouté à celles qui le gagnent et retiré à celles qui le
// perdent ; les autres lignes ne bougent pas. Une seule action, ou aucune quand rien ne change. Colonne à un seul groupe : une personne cochée quitte son autre groupe.
export function setMembersActions(people, column, value, memberIds) {
  const wanted = new Set(memberIds);
  const same = v => String(v) === String(value);
  const ids = [];
  const cells = [];
  for (const row of people.rows) {
    const current = groupsOfCell(row.values[column.colId]);
    if (wanted.has(row.id) === current.some(same)) continue;
    const next = !wanted.has(row.id) ? current.filter(v => !same(v)) : isSingleGroup(column) ? [value] : [...current, value];
    ids.push(row.id);
    cells.push(groupCell(column, next));
  }
  return ids.length ? [['BulkUpdateRecord', people.tableId, ids, { [column.colId]: cells }]] : [];
}

// Les groupes qui contiennent une personne, d'après sa cellule.
export function groupsOfCell(cell) {
  if (cell === null || cell === undefined || cell === '' || cell === 0) return [];
  return Array.isArray(cell) ? cell.slice(1) : [cell];
}
