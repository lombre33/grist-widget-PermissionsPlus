// Pour une personne : les colonnes qu'elle lit et dont la valeur vient d'une table, d'une colonne ou de lignes qu'elle ne lit pas (voir formula-sources.js, et mesuré dans Grist 1.7.23).
// Cacher une colonne de formule règle le point pour elle, pas pour celles qui la lisent (`$Colonne + 1` montre encore ce que la première allait chercher) : on suit donc ces colonnes de proche en proche.
import { sourcesOf } from './formula-sources.js';

// Pourquoi une lecture est refusée à cette personne : 'table' (la table entière), 'column' (la colonne), 'cells' (la colonne, sur certaines lignes), 'rows' (des lignes de la table), ou null.
function refusal(read, access) {
  if (access.table(read.tableId) === 'deny') return 'table';
  const rows = access.rows(read.tableId) === 'mixed'; // les règles de la table retirent des lignes
  if (read.colId !== null) {
    const column = access.column(read.tableId, read.colId);
    if (column === 'deny') return 'column';
    if (column === 'mixed' && !rows) return 'cells'; // sinon ce sont ses lignes qui se retirent, dit plus bas
  }
  return rows && !read.own ? 'rows' : null; // la colonne de sa propre ligne n'est pas lue sur d'autres lignes
}

const STRONG = ['table', 'column'];

// Un refus certain d'une table ou d'une colonne est un danger ; le reste (des lignes, des cases, une lecture devinée, une référence qui montre un nom) est à vérifier.
function levelOf(kind, why) {
  if (kind === 'display') return 'warn';
  return why.some(w => (STRONG.includes(w.state) && w.sure) || (w.state === 'via' && w.through.level === 'danger')) ? 'danger' : 'warn';
}

const accessOf = (ruler, user) => {
  const tables = new Map();
  const rows = new Map();
  const columns = new Map();
  return {
    rows: tableId => {
      if (!rows.has(tableId)) rows.set(tableId, ruler.rowsAccess(tableId, { user }).read);
      return rows.get(tableId);
    },
    table: tableId => {
      if (!tables.has(tableId)) tables.set(tableId, ruler.tableAccess(tableId, { user }).read);
      return tables.get(tableId);
    },
    column: (tableId, colId) => {
      const key = `${tableId}|${colId}`;
      if (!columns.has(key)) columns.set(key, ruler.columnAccess(tableId, colId, { user }).read);
      return columns.get(key);
    },
  };
};

// `schema` : le schéma du document ; `ruler` : le simulateur des règles ; `user` : la personne telle que les règles la voient ; `skipTables` : tables dont on ne dit rien.
// Rend [{ tableId, colId (null : mise en forme), label, kind, level, formula (le texte de la formule), says (ce que fait une référence ou une synthèse), why: [{ tableId, colId, state, sure, through? }] }] dans l'ordre du schéma ; `state` vaut aussi 'via' (la colonne lue est
// visible mais elle-même concernée : `through` est son entrée).
export function leaksOf({ schema, ruler, user, skipTables = [] }) {
  const entries = sourcesOf(schema).filter(e => !skipTables.includes(e.tableId));
  const byColumn = new Map();
  for (const entry of entries)
    byColumn.set(`${entry.tableId}|${entry.colId}`, [...(byColumn.get(`${entry.tableId}|${entry.colId}`) || []), entry]);
  const access = accessOf(ruler, user);
  const done = new Map();
  const visiting = new Set();

  const judge = entry => {
    if (done.has(entry)) return done.get(entry);
    if (visiting.has(entry)) return null; // des colonnes qui se lisent en rond : on ne dit rien de plus
    visiting.add(entry);
    let found = null;
    if (access.table(entry.tableId) !== 'deny' && (entry.colId === null || access.column(entry.tableId, entry.colId) !== 'deny')) {
      const why = [];
      for (const read of entry.reads) {
        const state = refusal(read, access);
        if (state) why.push({ tableId: read.tableId, colId: read.colId, state, sure: read.sure });
        else if (read.colId !== null)
          for (const other of byColumn.get(`${read.tableId}|${read.colId}`) || []) {
            const through = other !== entry && judge(other);
            if (through) why.push({ tableId: read.tableId, colId: read.colId, state: 'via', sure: read.sure, through });
          }
      }
      if (why.length)
        found = {
          tableId: entry.tableId,
          colId: entry.colId,
          label: entry.label,
          kind: entry.kind,
          level: levelOf(entry.kind, why),
          formula: entry.formula || '',
          says: entry.says || '',
          why,
        };
    }
    visiting.delete(entry);
    done.set(entry, found);
    return found;
  };
  return entries.map(judge).filter(Boolean);
}
