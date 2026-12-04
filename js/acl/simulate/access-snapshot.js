// Ce que voit un type d'utilisateur (ou une personne) d'une table : un instantané, et comment le dire (pastille, ligne du dessous, détail).
// Aucun DOM. Partagé par l'impact avant validation (impact.js, avant puis après) et par la grille « qui voit quoi » (matrixOf, dans impact.js : un seul jeu de règles).
import { viewOfTable } from './ruler.js';
import { listed, plural } from '../words/wording.js';

export const ROWS_UNKNOWN = 'selon les lignes';

// Les trois droits d'écriture d'une table : sa clé dans un instantané, le verbe, et le nom (« sans ajout »).
export const WRITES = [
  { key: 'create', verb: 'ajouter', noun: 'ajout' },
  { key: 'update', verb: 'modifier', noun: 'modification' },
  { key: 'delete', verb: 'supprimer', noun: 'suppression' },
];

// « mixedColumns » (le droit dépend de la colonne) n'est pas une condition sur les lignes : les colonnes concernées sont dites à part (masquées, en lecture seule).
const norm = value => (value === 'mixedColumns' ? 'allow' : value);

// { hidden, read, create, update, delete, hiddenColumns, lockedColumns, rows: { visible, total } | null, visibleIds, rowRules } ; `rows` : les lignes chargées de la table (vide : on ne les compte pas),
// `visibleIds` : celles que la personne voit (vide si on ne les a pas), `rowRules` : les règles qui décident des lignes pour elle (Ruler.rowRules).
export function snapshot(ruler, table, rows, user) {
  const columns = table.columns.map(c => c.colId);
  const view = viewOfTable(ruler, table.tableId, columns, rows, user);
  const access = view.table;
  const readOnly = columns.filter(c => !view.hiddenColumns.includes(c) && view.colState[c].update === 'deny');
  return {
    hidden: view.hidden,
    read: norm(access.read),
    create: norm(access.create),
    update: norm(access.update),
    delete: norm(access.delete),
    hiddenColumns: view.hiddenColumns,
    lockedColumns: view.hidden || norm(access.update) === 'deny' ? [] : readOnly,
    rows: rows.length ? { visible: view.visibleRows.length, total: rows.length } : null,
    visibleIds: rows.length ? view.visibleRows : null,
    rowRules: ruler.rowRules(table.tableId, { user }),
  };
}

// Ce qui reste visible des lignes : « 3 lignes », « 2 lignes sur 5 », « selon les lignes » (une condition, sans les lignes pour la compter), ou rien à dire.
function rowsText(s) {
  if (!s.rows) return s.read === 'mixed' ? ROWS_UNKNOWN : null;
  const lines = plural(s.rows.visible, 'ligne', 'lignes');
  return s.rows.visible === s.rows.total ? lines : `${lines} sur ${s.rows.total}`;
}

// Ce qui limite l'écriture : « sans ajout ni suppression », ou « sous condition », puis les colonnes en lecture seule.
function writeLimits(s) {
  const refused = WRITES.filter(w => s[w.key] === 'deny').map(w => w.noun);
  const conditional = WRITES.some(w => s[w.key] !== 'allow');
  const limits = [];
  if (refused.length) limits.push(`sans ${listed(refused, 'ni')}`);
  else if (conditional && s.read !== 'mixed') limits.push('sous condition');
  if (s.lockedColumns.length) limits.push(plural(s.lockedColumns.length, 'colonne en lecture seule', 'colonnes en lecture seule'));
  return limits;
}

// Le niveau d'un instantané (rien / lit / modifie) et ce qui le rend partiel, pour la pastille « Lit en partie » et sa ligne du dessous.
export function sideOf(s) {
  if (s.hidden) return { tone: 'none', label: 'Rien', sub: '' };
  const edits = WRITES.some(w => s[w.key] !== 'deny');
  const partial = s.read !== 'allow' || s.hiddenColumns.length > 0 || (edits && WRITES.some(w => s[w.key] !== 'allow'));
  const sub = [
    rowsText(s),
    s.hiddenColumns.length ? plural(s.hiddenColumns.length, 'colonne masquée', 'colonnes masquées') : null,
    ...(edits ? writeLimits(s) : []),
  ];
  return {
    tone: edits ? 'edit' : 'read',
    label: `${edits ? 'Modifie' : 'Lit'}${partial ? ' en partie' : ''}`,
    sub: sub.filter(Boolean).join(' · '),
  };
}

// La structure du document (tables, colonnes, pages) pour un accès « deny » / « mixed » / « allow » : { tone, label }.
export const structureSide = access => ({
  tone: access === 'deny' ? 'none' : 'edit',
  label: access === 'deny' ? 'Réservée' : access === 'allow' ? 'Ouverte' : 'En partie',
});

// Ce qu'un instantané dit en phrases (le détail d'une case de la grille).
export function detailLines(s) {
  if (s.hidden) return ['La table est cachée.'];
  const lines = [];
  if (s.rows) {
    lines.push(
      s.rows.visible === s.rows.total
        ? `Toutes les lignes (${s.rows.total}).`
        : `${plural(s.rows.visible, 'ligne', 'lignes')} sur ${s.rows.total}.`,
    );
  } else lines.push(s.read === 'mixed' ? "Les lignes visibles dépendent d'une condition." : 'Toutes les lignes.');
  if (s.hiddenColumns.length)
    lines.push(`${s.hiddenColumns.length > 1 ? 'Colonnes masquées' : 'Colonne masquée'} : ${s.hiddenColumns.join(', ')}.`);
  lines.push(...writeDetail(s));
  if (s.lockedColumns.length)
    lines.push(`${s.lockedColumns.length > 1 ? 'Colonnes en lecture seule' : 'Colonne en lecture seule'} : ${s.lockedColumns.join(', ')}.`);
  return lines;
}

// Ce que la personne peut faire des lignes : « Peut ajouter. », « Peut modifier sous condition. », « Ne peut pas supprimer. » ou « Lecture seule. ».
function writeDetail(s) {
  const verbs = state => WRITES.filter(w => s[w.key] === state).map(w => w.verb);
  const can = verbs('allow');
  const maybe = verbs('mixed');
  const no = verbs('deny');
  if (!can.length && !maybe.length) return ['Lecture seule.'];
  return [
    ...(can.length ? [`Peut ${listed(can)}.`] : []),
    ...(maybe.length ? [`Peut ${listed(maybe)} sous condition.`] : []),
    ...(no.length ? [`Ne peut pas ${listed(no, 'ni')}.`] : []),
  ];
}
