// Le contexte d'un point de la relecture de sécurité : la règle en cause (dite en une phrase, la formule à part), ce que le point retire à ces personnes (colonnes, lignes, cases) et,
// quand les lignes sont chargées, combien et lesquelles. Aucun DOM : de simples objets, que le volet de la relecture met en page et que les essais lisent.
//   cause : { sentence, understood, formula, partial, ref: { rule, tableId }, status, label? } ; `ref.rule` est le repère de la règle dans le panneau des règles (son numéro dans le document,
//   ou celui du choix du brouillon), `status` vaut 'existing' (déjà dans le document) ou 'new' (posée par le brouillon), `label` le rôle de la règle dans le point quand il y en a plusieurs
//   (« Règle masquée », « Règle au-dessus »).
//   hides : [{ kind: 'columns' | 'rows' | 'cells' | 'formulas', label, text, names? (les colonnes en pastilles), groups? (colonnes calculées rangées par source fermée : { kind, source, note, names }), stat?, needsRows?, note? }] ; `stat` dit « 2 sur 5 » et quelques lignes quand les lignes sont chargées ; `note` dit pourquoi on ne
//   peut pas les compter (une règle du document les cache déjà aux propriétaires : Grist ne les montre alors pas non plus au widget, qui lit les lignes comme un propriétaire).
import { rowViews } from '../formula/formula-eval.js';
import { rowConditionText, ruleSentence } from '../words/phrase.js';
import { viewOfTable } from '../simulate/ruler.js';
import { clip, quoted } from '../words/wording.js';

const MAX_CAUSES = 3;
const MAX_EXAMPLES = 3;
const UNCOUNTABLE = 'Grist ne les montre pas non plus à ce widget : on ne peut pas les compter.';
const labelsOf = table => Object.fromEntries(((table && table.columns) || []).map(c => [c.colId, c.label || c.colId]));

// Le repère d'une règle dans le panneau des règles (le même que `data-rule` d'une ligne du panneau) : son numéro dans le document, sinon celui du choix du brouillon.
const ruleRef = (rule, tableId) => ({ rule: rule.id || rule.choiceId ? String(rule.id || rule.choiceId) : null, tableId });

// Une règle dite pour la relecture : sa phrase, sa formule (pour l'info-bulle) et son repère.
// `words` : les mots des conditions (createWords de ref-labels.js) : libellés des colonnes et valeur des références, jamais un numéro de fiche.
export function causeOf({ rule, tableId, colIds = '*', partial = false, label = '' }, { people = null, words = null } = {}) {
  const said = ruleSentence(rule, { tableId, colIds }, { people, words });
  return {
    sentence: said.text,
    understood: said.understood,
    formula: rule.aclFormula || '',
    partial,
    ref: ruleRef(rule, tableId),
    status: rule.id ? 'existing' : 'new',
    ...(label ? { label } : {}),
  };
}

// « #2 Alpha » : le numéro de la ligne et sa première valeur de texte, pour la reconnaître.
function rowLabel(row, columns) {
  const col = columns.find(c => ['Text', 'Choice'].includes(c.type) && typeof row[c.colId] === 'string' && row[c.colId].trim());
  return col ? `#${row.id} ${clip(row[col.colId].trim(), 24)}` : `#${row.id}`;
}

// Ce que les règles font aux lignes de la table pour cette personne, quand on a les lignes : { total, hidden: [ids], censored: [ids], examples }.
function rowsFacts({ ruler, table, user, rows }) {
  const list = rowViews(rows);
  const columns = table.columns.map(c => c.colId);
  const view = viewOfTable(ruler, table.tableId, columns, list, user);
  const byId = new Map(rows.map(r => [r.id, r]));
  const hidden = view.removedRows;
  const censored = Object.keys(view.censored).map(Number);
  const ids = hidden.length ? hidden : censored;
  return { total: rows.length, hidden, censored, examples: ids.slice(0, MAX_EXAMPLES).map(id => rowLabel(byId.get(id), table.columns)) };
}

const countText = (n, total, examples) =>
  `${n} sur ${total}${n && examples.length ? ` (${examples.join(', ')}${n > examples.length ? '…' : ''})` : ''}`;
const conditionOf = (causes, words, tableId) => {
  const parts = causes.map(c =>
    rowConditionText(c.rule, words && words.colLabels(tableId), words && ((colId, value) => words.refText(tableId, colId, value))),
  );
  return parts.length && parts.every(Boolean) ? [...new Set(parts)].join(' ou ') : null;
};

// Les trois façons dont une règle cache quelque chose aux propriétaires, chacune dite en une ligne : { kind, label, text, stat?, needsRows?, note? }.
function columnsHide(names) {
  return { kind: 'columns', label: 'Colonnes cachées', text: quoted(names).join(', '), names };
}

function rowsHide({ causes, words, tableId, facts, countable }) {
  const condition = conditionOf(causes, words, tableId);
  return {
    kind: 'rows',
    label: 'Lignes cachées',
    text: condition ? `celles où ${condition}` : 'selon la formule de la règle',
    stat: facts ? countText(facts.hidden.length, facts.total, facts.examples) : null,
    ...countable,
  };
}

function cellsHide({ causes, names, words, tableId, facts, countable }) {
  const condition = conditionOf(causes, words, tableId);
  return {
    kind: 'cells',
    label: 'Cases vides',
    text: `${names.length > 1 ? 'colonnes' : 'colonne'} ${quoted(names).join(', ')}${condition ? ` sur les lignes où ${condition}` : ''}`,
    names,
    stat: facts ? countText(facts.censored.length, facts.total, facts.examples) : null,
    ...countable,
  };
}

// Pourquoi les propriétaires ne voient pas tout dans une table : les règles qui les visent et ce qu'elles leur cachent.
// `rows` : les lignes déjà chargées de la table, ou null quand on ne les a pas (on ne les compte alors pas) ; `complete` : faux quand les règles du document cachent déjà des lignes aux
// propriétaires (celles qu'on a lues sont alors une partie seulement : les compter serait faux).
export function ownersContext({ ruler, table, user, words = null, people, rows, complete = true }) {
  const { tableId } = table;
  const denials = ruler.readDenials(tableId, { user });
  const labels = labelsOf(table);
  const labelOf = colId => labels[colId] || colId;
  const closed = ruler.tableAccess(tableId, { user }).read === 'deny'; // la table entière : le titre du point le dit déjà
  const hiddenColumns = closed
    ? []
    : viewOfTable(
        ruler,
        tableId,
        table.columns.map(c => c.colId),
        [],
        user,
      ).hiddenColumns;
  const partial = closed ? [] : denials.filter(d => d.partial);
  const rowCauses = partial.filter(d => d.colIds === '*');
  const cellCauses = partial.filter(d => d.colIds !== '*');
  const facts = rows && complete && partial.length ? rowsFacts({ ruler, table, user, rows }) : null;
  const countable = { needsRows: !facts && complete, note: complete ? null : UNCOUNTABLE };

  const hides = [];
  if (hiddenColumns.length) hides.push(columnsHide(hiddenColumns.map(labelOf)));
  if (rowCauses.length) hides.push(rowsHide({ causes: rowCauses, words, tableId, facts, countable }));
  if (cellCauses.length) {
    const names = [...new Set(cellCauses.flatMap(d => d.colIds))].map(labelOf);
    const cells = cellsHide({ causes: cellCauses, names, words, tableId, facts, countable });
    hides.push({ ...cells, needsRows: countable.needsRows && !rowCauses.length });
  }
  const shown = denials.slice(0, MAX_CAUSES).map(d => causeOf(d, { people, words }));
  return { tableId, causes: shown, more: Math.max(0, denials.length - shown.length), hides };
}

// La règle qui a déclenché un point lu dans une formule : elle est elle-même la cause.
export function ruleContext(entry, { people, words }) {
  const { res, rule } = entry;
  return {
    tableId: res.tableId,
    causes: [causeOf({ rule, tableId: res.tableId, colIds: res.colIds }, { people, words })],
    more: 0,
    hides: [],
  };
}

// Un point qui ne tient pas à une règle (une table laissée ouverte) : on ne peut que renvoyer vers les règles de la table.
export const tableContext = tableId => ({ tableId, causes: [], more: 0, hides: [] });

// ---- Les points de la relecture (lint.js et lint-document.js les écrivent) ----

const NON_OWNERS = { kind: 'all' };

// Un point de la relecture : `code` dit le contrôle, `target` ce qu'il vise (les deux font l'identifiant). `why` dit pourquoi c'est un risque et `advice` ce qu'il faut faire : mis
// bout à bout, ils font le `detail` (info-bulle et lecteurs d'écran). `head` est le titre court de l'écran (à défaut le `title`), `who` les personnes touchées en morceaux ; le reste
// (tableId, context, fix) est repris tel quel.
export const point = ({ code, level, target, title, detail, why = '', advice = '', ...extra }) => ({
  id: `${code}:${target}`,
  code,
  level,
  title,
  detail: detail ?? [why, advice].filter(Boolean).join(' '),
  why,
  advice,
  ...extra,
});
// De quoi regarder le point comme la personne qu'il touche : `look` { persona, label } (voir shadow.js, lookAs) ; le faux Grist la regardera sur la table du point.
const LOOKS = {
  owners: { persona: { kind: 'owner', role: 'owners' }, label: 'un propriétaire' },
  editors: { persona: { kind: 'role', value: 'editors', role: 'editors' }, label: 'un éditeur' },
  viewers: { persona: { kind: 'role', value: 'viewers', role: 'viewers' }, label: 'un lecteur' },
};
export const lookOf = role => ({ look: { persona: { ...LOOKS[role].persona }, label: LOOKS[role].label } });

export const hideTable = tableId => ({
  label: 'Réserver aux propriétaires',
  choice: { effect: 'hide', scope: 'table', tableId, audience: NON_OWNERS },
});

export const rulesOf = model => model.resources.flatMap(res => res.rules.filter(r => !r.disabled).map(rule => ({ res, rule })));
export const writable = access => [access.create, access.update, access.delete].some(v => v !== 'deny');

// La famille d'un point : le petit mot au-dessus de son titre dans la liste (« Colonnes calculées », « Groupes et personnes »…), pour qu'on voie de quoi il s'agit avant de lire la phrase.
// Un code de contrôle (lint.js, lint-document.js, lint-formulas.js) a une famille ; un code inconnu n'en a pas.
const FAMILIES = {
  'Colonnes calculées': ['formula-leak', 'ref-display'],
  'Droits des propriétaires': ['owners-limited', 'owners-censored'],
  'Groupes et personnes': ['people-open', 'people-duplicates', 'people-spaces'],
  Sauvegardes: ['backup-open'],
  'Document public': ['open-public'],
  Règles: ['shadowed-rule', 'empty-equal', 'unknown-names', 'substring', 'viewer-write'],
};
const BY_CODE = new Map(Object.entries(FAMILIES).flatMap(([family, codes]) => codes.map(code => [code, family])));
export const familyOf = code => BY_CODE.get(code) || '';
