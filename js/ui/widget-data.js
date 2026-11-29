// Ce que Grist remet à un widget personnalisé, pour le type d'utilisateur regardé : les lignes et colonnes de sa table que cette personne lit, pas une de plus ; avec
// l'accès complet, les autres tables qu'elle lit. Et ce que Grist répondrait à ses écritures, d'après les règles (refus, ou acceptation : rien n'est écrit dans le document).
// Mesuré dans un vrai Grist (test/reel/widgets.test.mjs, test/reel/widgets-faux.test.mjs) : « lit cette table » ne lit aucune autre table ; une table cachée à la personne
// reste refusée même avec l'accès complet ; un ajout refusé dit « Blocked by table create access rules » ; changer la structure dit « Blocked by full structure access rules » ;
// un lecteur ou un visiteur sans compte, qui ne modifie rien, reçoit « No write access ».
// Sans navigateur : ce module ne touche pas au DOM.

export const ACCESS_RANK = { none: 0, 'read table': 1, full: 2 };
export const accessOf = def => (def && ACCESS_RANK[def.access] !== undefined ? def.access : 'none');

// Grist n'envoie pas les colonnes d'aide (`gristHelper_…`) ni l'ordre manuel à un widget : seules celles que le schéma connaît.
const shownColumns = table => table.columns.map(c => c.colId);

// L'association des colonnes du widget (numéros de colonnes dans le document) en noms de colonnes : { nomDuWidget: 'Col' | ['A', 'B'] | null }.
export function mappingOf(def, table) {
  if (!def || !def.mapping) return null;
  const byRef = new Map(table.columns.map(c => [c.id, c.colId]));
  const out = {};
  for (const [name, ref] of Object.entries(def.mapping)) {
    if (Array.isArray(ref)) out[name] = ref.map(r => byRef.get(r)).filter(Boolean);
    else out[name] = byRef.get(ref) || null;
  }
  return out;
}

// Les colonnes que le widget reçoit : celles que le widget a demandées et qu'on lui a associées (sinon toutes celles de la table), sans celles que la personne ne lit pas.
export function receivedColumns({ table, view, declared, mapping }) {
  let ids = shownColumns(table);
  const wanted = declared && Array.isArray(declared.columns) && declared.columns.length;
  if (wanted && mapping) ids = [...new Set(Object.values(mapping).flat().filter(Boolean))].filter(id => ids.includes(id));
  return ids.filter(id => !view.hiddenColumns.includes(id));
}

// Les colonnes obligatoires que le widget demande et qu'on ne lui a pas associées : Grist les fait associer avant de lui envoyer des données.
export function unmappedColumns(declared, mapping) {
  const list = declared && Array.isArray(declared.columns) ? declared.columns : [];
  return list.map(c => (typeof c === 'string' ? { name: c } : c)).filter(c => !c.optional && !(mapping && mapping[c.name] && [].concat(mapping[c.name]).length)).map(c => c.name);
}

// Les données en colonnes, comme `fetchSelectedTable` et `fetchTable` les rendent : { id: [...], Col: [...] }. Une ligne cachée est retirée ; une cellule censurée vaut ['C'].
export function columnar({ rows, view, columns }) {
  const gone = new Set(view.removedRows || []);
  const kept = rows.filter(r => !gone.has(r.id));
  const out = { id: kept.map(r => r.id) };
  for (const colId of columns) {
    out[colId] = kept.map(r => {
      const censored = view.censored && view.censored[r.id];
      return censored && censored.includes(colId) ? ['C'] : (r[colId] === undefined ? null : r[colId]);
    });
  }
  return out;
}

// Les tables que la personne lit (donc que l'accès complet permet de lire), hors tables de synthèse.
export function readableTables(schema, sim) {
  return [...schema.tables.values()].filter(t => !t.summary && sim.tables.get(t.tableId) && !sim.tables.get(t.tableId).hidden).map(t => t.tableId);
}

// Les tables système (`_grist_…`) que lit un widget à accès complet (Permissions+ les lit pour trouver les tables, les pages et les règles). Mesuré dans un vrai Grist
// (test/reel/metadonnees.test.mjs) : la structure (tables, colonnes, pages, vues, partages) est rendue en entier à toute personne qui ouvre le document, même quand une table
// lui est cachée ; les règles (`_grist_ACLResources`, `_grist_ACLRules`) le sont en entier à un propriétaire et à une personne que les règles ne limitent pas en lecture, et
// rendues vides (sans erreur) à une personne qu'une règle limite en lecture (table, colonne ou lignes cachées) ; limiter seulement l'écriture n'y change rien.
export const isSystemTable = tableId => String(tableId).startsWith('_grist_');
const RULE_TABLES = new Set(['_grist_ACLResources', '_grist_ACLRules']);
export const limitedToRead = sim => [...sim.tables.values()].some(v => v.hidden || v.hiddenColumns.length || v.removedRows.length);
export const needsAllRows = tableId => RULE_TABLES.has(tableId);

export function systemTable(tableId, { meta, sim, user }) {
  if (!meta || !meta.has(tableId)) throw new Error(`Table système « ${tableId} » non servie par l'aperçu`);
  const rows = meta.get(tableId);
  const emptied = RULE_TABLES.has(tableId) && !(user && user.Access === 'owners') && limitedToRead(sim);
  const shown = emptied ? [] : rows;
  const names = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => k !== 'id');
  const out = { id: shown.map(r => r.id) };
  for (const name of names) out[name] = shown.map(r => (r[name] === undefined ? null : r[name]));
  return out;
}

const STRUCTURE_ACTIONS = new Set(['AddTable', 'RemoveTable', 'RenameTable', 'AddColumn', 'AddHiddenColumn', 'AddVisibleColumn', 'RemoveColumn', 'RenameColumn', 'ModifyColumn', 'CreateViewSection', 'RemoveView', 'RemoveViewSection']);
const CREATES = new Set(['AddRecord', 'BulkAddRecord']);
const UPDATES = new Set(['UpdateRecord', 'BulkUpdateRecord']);
const DELETES = new Set(['RemoveRecord', 'BulkRemoveRecord']);
const ANNOUNCE = { create: 'Ajout', update: 'Modification', delete: 'Suppression' };

// Ce que Grist dirait d'un lot d'actions de ce widget pour cette personne : { error, log, retValues }. Une seule action refusée refuse tout le lot (comme Grist) ; une acceptée est
// seulement dite : rien n'est écrit. `log` : [{ ok, text }] pour l'affichage.
export function simulateWrites(actions, { schema, sim, user }) {
  const log = [];
  let error = null;
  const refuse = (text, message) => { log.push({ ok: false, text: `${text} : refusé (${message})` }); if (!error) error = message; };
  const retValues = [];
  let nextId = 1000000;
  const viewer = Boolean(user) && user.Access === 'viewers';
  for (const action of Array.isArray(actions) ? actions : []) {
    const [name, tableId, ...rest] = Array.isArray(action) ? action : [];
    // Un lecteur (et un visiteur sans compte) ne modifie rien : Grist le refuse avant de regarder les règles (mesuré : « No write access »).
    if (viewer) {
      refuse(`Action ${name || '?'}${tableId ? ` dans « ${tableId} »` : ''}`, 'No write access');
      retValues.push(null);
      continue;
    }
    if (STRUCTURE_ACTIONS.has(name)) {
      if (sim.structure === 'allow') log.push({ ok: true, text: `Changement de structure (${name}) : accepté, rien n'est écrit dans le document` });
      else refuse(`Changement de structure (${name})`, 'Blocked by full structure access rules');
      retValues.push(null);
      continue;
    }
    const kind = CREATES.has(name) ? 'create' : UPDATES.has(name) ? 'update' : DELETES.has(name) ? 'delete' : null;
    if (tableId && isSystemTable(tableId)) {
      // Les règles et la structure du document ne sont jamais modifiées depuis l'aperçu (un propriétaire le pourrait dans Grist, le faux Grist ne pose rien).
      refuse(`Action ${name || '?'} dans « ${tableId} »`, 'Aperçu : les règles et la structure du document ne sont jamais modifiées d\'ici');
      retValues.push(null);
      continue;
    }
    if (!kind || !tableId) {
      refuse(`Action ${name || '?'}`, 'Action non simulée dans l\'aperçu');
      retValues.push(null);
      continue;
    }
    const table = schema.tables.get(tableId);
    const view = sim.tables.get(tableId);
    if (!table || !view) { refuse(`${ANNOUNCE[kind]} dans « ${tableId} »`, `Table not found "${tableId}"`); retValues.push(null); continue; }
    const label = `${ANNOUNCE[kind]} dans « ${tableId} »`;
    const fields = kind === 'update' ? Object.keys(rest[1] || {}) : [];
    const columnDenied = fields.find(c => view.colState && view.colState[c] && view.colState[c].update === 'deny');
    if (user && user.Access === 'owners') log.push({ ok: true, text: `${label} : accepté (propriétaire), rien n'est écrit dans le document` });
    else if (columnDenied) refuse(label, 'Blocked by column update access rules');
    else if (view.table[kind] === 'deny') refuse(label, `Blocked by table ${kind} access rules`);
    else log.push({ ok: true, text: `${label} : accepté${view.table[kind] === 'allow' ? '' : ' (selon les lignes)'}, rien n'est écrit dans le document` });
    retValues.push(kind === 'create' ? (name === 'BulkAddRecord' ? (rest[0] || []).map(() => nextId++) : nextId++) : null);
  }
  return { error, log, retValues };
}
