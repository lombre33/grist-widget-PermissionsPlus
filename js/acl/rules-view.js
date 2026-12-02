// Les règles dites avec des mots, pour trois endroits : le panneau « Règles d'accès » (comme la page des règles de Grist, avec ce qui est
// nouveau, existant, modifié ou supprimé par rapport au document), les pastilles des éléments cachés ou limités sous chaque table, et
// la liste des tables cachées. Aucune interface ici : de simples listes, essayables sans navigateur.
import { audienceFormula } from './draft.js';
import { RowView, compileFormula } from './formula-eval.js';
import { parseFormula } from './formula-parse.js';
import { treeOf } from './model.js';
import { lenientPermissions } from './permissions.js';
import { ONLY_OF_DENIAL, unwrapNot } from './only.js';
import { decidedAbove, prepare } from './shadow.js';
import { formulaSentence, ruleSentence, rowConditionSentence } from './phrase.js';

// Dans l'ordre de la page des règles de Grist : Lire, Modifier, Créer, Supprimer.
export const RIGHTS = [
  ['read', 'Lire', 'R'],
  ['update', 'Modifier', 'U'],
  ['create', 'Créer', 'C'],
  ['delete', 'Supprimer', 'D'],
];
const OWNER_FORMULA = 'user.Access == OWNER';

// Les publics qu'on sait reconnaître dans une formule (ceux que le widget écrit, plus les rôles).
function candidates(people) {
  const list = [{ kind: 'all' }, { kind: 'anon' }, { kind: 'role', value: 'editors' }, { kind: 'role', value: 'viewers' }];
  if (people) {
    list.push({ kind: 'outsider' });
    for (const g of people.groups || []) list.push({ kind: 'group', value: g.value }, { kind: 'notgroup', value: g.value });
  }
  return list;
}

const groupLabel = (value, people) =>
  (((people && people.groups) || []).find(g => String(g.value) === String(value)) || { label: String(value) }).label;

// Le nom court d'un public, pour la colonne « Qui ».
function whoLabel(audience, people) {
  switch (audience.kind) {
    case 'all':
      return 'Tout le monde';
    case 'anon':
      return 'Visiteurs';
    case 'outsider':
      return 'Connectés inconnus';
    case 'role':
      return audience.value === 'editors' ? 'Editors' : 'Viewers';
    case 'owner':
      return 'Owners';
    case 'group':
      return `Groupe ${groupLabel(audience.value, people)}`;
    case 'notgroup':
      return `Sauf le groupe ${groupLabel(audience.value, people)}`;
    case 'email':
      return audience.value;
    default:
      return '?';
  }
}

// Ce qui suit le « qui » dans une formule du widget : '' (rien), la condition entre parenthèses, ou le contraire d'une condition (`not (…)`, voir only.js) ; null sinon.
const tail = (formula, who) => {
  if (formula === who) return '';
  const open = `(${who}) and (`;
  if (formula.startsWith(open) && formula.endsWith(')')) return formula.slice(open.length, -1);
  const joined = `(${who}) and `;
  return formula.startsWith(joined) && unwrapNot(formula.slice(joined.length)) !== null ? formula.slice(joined.length) : null;
};
const EMAIL = /^\(?user\.Access != OWNER and user\.Email\.lower\(\) == ("(?:[^"\\]|\\.)*")/;

// Sépare la formule d'une règle en « qui » (un public reconnu) et « condition » (le reste, sur la ligne).
// Rend { audience, label, cond, who } : `who` est la formule du public seul ('' si la formule n'est pas reconnue).
export function splitWho(formula, people) {
  const formulaText = String(formula || '').trim();
  if (!formulaText) return { audience: null, label: 'Tout le monde', cond: '', who: '' };
  if (formulaText === OWNER_FORMULA) return { audience: { kind: 'owner' }, label: 'Owners', cond: '', who: formulaText };
  for (const audience of candidates(people)) {
    const who = audienceFormula(audience, people);
    const rest = who ? tail(formulaText, who) : null;
    if (rest !== null) return { audience, label: whoLabel(audience, people), cond: rest, who };
  }
  return splitEmail(formulaText, people) || { audience: null, label: 'Selon la formule', cond: formulaText, who: '' };
}

// Ce qui suit l'adresse en tête d'une formule : '' (rien), la condition sur la ligne, ou null si la formule n'a pas la forme que le widget écrit.
function emailCondition(formulaText, after) {
  if (!formulaText.startsWith('(')) return after === '' ? '' : null;
  if (after === ')') return '';
  if (after.startsWith(') and (') && after.endsWith(')')) return after.slice(7, -1);
  return after.startsWith(') and ') && unwrapNot(after.slice(6)) !== null ? after.slice(6) : null;
}

// Une formule qui vise une personne par son adresse : { audience, label, cond, who }, ou null.
function splitEmail(formulaText, people) {
  const m = EMAIL.exec(formulaText);
  if (!m) return null;
  const cond = emailCondition(formulaText, formulaText.slice(m[0].length));
  if (cond === null) return null;
  const audience = { kind: 'email', value: JSON.parse(m[1]) };
  return { audience, label: whoLabel(audience, people), cond, who: audienceFormula(audience, people) };
}

const isEmpty = rule => !rule.aclFormula && !rule.permissionsText;
// Les règles d'une section qui disent quelque chose, sans celles que le widget pose pour son propre compte (`ignoreMemos`).
const liveRules = (res, ignoreMemos) => res.rules.filter(rule => !isEmpty(rule) && !ignoreMemos.includes(rule.memo));
const colsKey = colIds => (colIds === '*' ? '*' : colIds.join(','));
const sameTarget = (a, b) => a.tableId === b.tableId && colsKey(a.colIds) === colsKey(b.colIds);

function targetTitle(res) {
  if (res.tableId === '*') return 'Règles par défaut du document';
  if (res.tableId === '*SPECIAL') return 'Règles spéciales';
  if (res.colIds === '*') return `Table ${res.tableId}`;
  return `Table ${res.tableId} · ${res.colIds.length > 1 ? 'colonnes' : 'colonne'} ${res.colIds.join(', ')}`;
}

const rightsText = rights =>
  RIGHTS.filter(([k]) => rights[k] === 'deny')
    .map(([, label]) => label.toLowerCase())
    .join(', ') || 'aucun refus';

// Les règles du modèle voulu (`next`) comparées à celles du document (`base`) : nouvelle (sans identifiant connu du document), existante, modifiée
// (même identifiant, droits, formule ou cible changés) ou supprimée (présente dans le document, absente de `next`).
// `choices` : les choix du brouillon, qui portent la condition dite avec des mots. `tableOrder` : l'ordre des tables du document.
// `ignoreMemos` : les règles techniques du widget (la réserve de la table des sauvegardes) qu'on ne montre ni ne compte : la personne ne les a pas posées.
export function ruleRows({ base, next, choices = [], people = null, words = null, tableOrder = [], ignoreMemos = [] }) {
  const technical = rule => ignoreMemos.includes(rule.memo);
  const wordsOf = new Map(choices.map(c => [c.id, c.conditionText || '']));
  const before = rulesById(base);
  const rows = [];
  const seen = new Set();
  const make = (res, rule, status, prev) => rows.push(ruleRow(res, rule, status, { prev, people, words, wordsOf, index: rows.length }));
  for (const res of next.resources) {
    for (const rule of res.rules) {
      if (isEmpty(rule) || technical(rule)) continue;
      const prev = rule.id ? before.get(rule.id) : null;
      if (rule.id) seen.add(rule.id);
      make(res, rule, !prev ? 'new' : ruleChanged(prev, rule, res) ? 'mod' : 'keep', prev);
    }
  }
  for (const [id, { res, rule }] of before) if (!seen.has(id) && !isEmpty(rule) && !technical(rule)) make(res, rule, 'del', null);
  const counts = { new: 0, mod: 0, keep: 0, del: 0 };
  rows.forEach(r => {
    counts[r.status]++;
  });
  return { rows, counts, sections: sections(rows, tableOrder) };
}

// Les règles d'un modèle qui ont un identifiant, chacune avec sa ressource.
function rulesById(model) {
  const byId = new Map();
  for (const res of model.resources) for (const rule of res.rules) if (rule.id) byId.set(rule.id, { res, rule });
  return byId;
}

// La règle a-t-elle changé de droits, de formule ou de cible depuis le document ?
const ruleChanged = (prev, rule, res) =>
  prev.rule.permissionsText !== rule.permissionsText || prev.rule.aclFormula !== rule.aclFormula || !sameTarget(prev.res, res);

// Ce que la règle disait avant d'être modifiée.
function wasText(prev, rule, res, { people, words }) {
  const was = [];
  if (prev.rule.permissionsText !== rule.permissionsText)
    was.push(`refusé avant : ${rightsText(lenientPermissions(prev.rule.permissionsText))}`);
  if (prev.rule.aclFormula !== rule.aclFormula)
    was.push(
      `condition avant : ${formulaSentence(prev.rule.aclFormula, prev.res, { people, words }) || prev.rule.aclFormula || 'toujours'}`,
    );
  if (!sameTarget(prev.res, res)) was.push(`cible avant : ${targetTitle(prev.res)}`);
  return was.join(' · ');
}

// Une ligne du panneau : la règle, qui elle vise, ce qu'elle refuse, et (si elle est modifiée) ce qu'elle disait avant.
function ruleRow(res, rule, status, { prev, people, words, wordsOf, index }) {
  const split = splitWho(rule.aclFormula, people);
  const row = {
    key: rule.id ? `r${rule.id}` : `n${rule.choiceId || index}`,
    status,
    tableId: res.tableId,
    colIds: res.colIds,
    target: targetTitle(res),
    who: split.label,
    audience: split.audience,
    cond: split.cond,
    condText: wordsOf.get(rule.choiceId) || '',
    rights: lenientPermissions(rule.permissionsText),
    ruleId: rule.id || null,
    choiceId: rule.choiceId || null,
    choiceIds: rule.choiceIds || (rule.choiceId ? [rule.choiceId] : []),
    baseline: Boolean(rule.baseline),
    origin: rule.origin,
    why: String(rule.memo || '').replace(/^Permissions\+ : /, ''),
    formula: rule.aclFormula,
    permissionsText: rule.permissionsText,
    memo: rule.memo || '',
  };
  // La règle dite avec des mots, toutes les règles comprises (celles écrites à la main aussi) ; `understood` est faux quand on n'a pas su la dire en entier.
  const said = ruleSentence(rule, res, { people, words });
  row.sentence = said.text;
  row.understood = said.understood;
  if (status === 'mod' && prev) row.was = wasText(prev, rule, res, { people, words });
  return row;
}

// Les règles rangées comme dans Grist : une section par table (les colonnes d'abord, puis la table entière), le document à la fin.
function sections(rows, tableOrder) {
  const rank = id => (id === '*' ? 1e6 : id === '*SPECIAL' ? 1e6 - 1 : tableOrder.indexOf(id) + 1 || 1e5);
  const byTable = new Map();
  for (const row of rows) {
    if (!byTable.has(row.tableId)) byTable.set(row.tableId, new Map());
    const key = `${row.tableId}|${colsKey(row.colIds)}`;
    const blocks = byTable.get(row.tableId);
    if (!blocks.has(key)) blocks.set(key, { key, title: row.target, wide: row.colIds === '*', rows: [] });
    blocks.get(key).rows.push(row);
  }
  return [...byTable.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([tableId, blocks]) => ({
      tableId,
      title: tableId === '*' ? 'Règles par défaut du document' : tableId === '*SPECIAL' ? 'Règles spéciales' : `Table ${tableId}`,
      blocks: [...blocks.values()].sort((x, y) => Number(x.wide) - Number(y.wide)),
    }));
}

// Ce que cette règle retire à la personne, dit en effets d'icônes : 'hide' (lecture), 'nocreate', 'noupdate', 'nodelete'.
function denials(rights, onTable) {
  if (rights.read === 'deny') return ['hide'];
  const out = [];
  if (onTable && rights.create === 'deny') out.push('nocreate');
  if (rights.update === 'deny') out.push('noupdate');
  if (onTable && rights.delete === 'deny') out.push('nodelete');
  return out;
}

// Ce qu'une règle sur des lignes retire : cacher, ne plus modifier, ne plus supprimer (l'ajout se dit sur la table, pas sur des lignes).
const rowDenials = rights =>
  rights.read === 'deny' || rights.delete !== 'deny' ? denials(rights, false) : [...denials(rights, false), 'nodelete'];

const ID_CONDITION = /^\$id == (\d+)$/;

// La règle vise-t-elle cette personne ? true / false / 'maybe' (la formule inconnue lit `rec` : selon la ligne).
// Un public reconnu est jugé sur sa partie « qui » seule ; la condition sur la ligne se lit à part.
function applies(rule, user, split) {
  try {
    const formula = split.audience ? split.who : rule.tree || treeOf(rule.aclFormula);
    return compileFormula(typeof formula === 'string' ? treeOf(formula) : formula)({ user });
  } catch (e) {
    return e && e.code === 'NEED_ROW_DATA' ? 'maybe' : false;
  }
}

// Ce qui est caché ou limité pour une personne, table par table, d'après les règles du modèle voulu : { flags, items }.
//  - flags : les droits retirés sur toute la table ('hide', 'nocreate', 'noupdate', 'nodelete'), chacun avec la règle qui le pose ;
//  - items : les colonnes cachées ou non modifiables, et les lignes (une ligne précise ou une condition) cachées, non modifiables ou non supprimables.
// Chaque élément garde `choiceId` (choix du brouillon) ou `ruleId` (règle du document) : c'est ce qu'on retire pour le rétablir.
export function appliedByTable({ next, user, people = null, words = null, choices = [], ignoreMemos = [] }) {
  const out = new Map();
  const entry = tableId => {
    if (!out.has(tableId)) out.set(tableId, { flags: [], items: [] });
    return out.get(tableId);
  };
  const wordsOf = new Map(choices.map(c => [c.id, c.conditionText || '']));
  const choiceOf = new Map(choices.map(c => [c.id, c]));
  const only = columnOnly(next, { user, people, ignoreMemos });
  for (const res of next.resources) {
    if (res.tableId === '*' || res.tableId === '*SPECIAL') continue;
    const above = []; // les règles du dessus, dans la même liste : une règle qui accorde déjà un droit à cette personne l'emporte sur un refus placé plus bas
    const shield = (only.get(res.tableId) || { shield: new Set() }).shield;
    for (const rule of liveRules(res, ignoreMemos)) {
      const { flags, items } = ruleDenials(res, rule, {
        user,
        people,
        words,
        wordsOf,
        choiceOf,
        shield,
        granted: decidedAbove(above, user),
      });
      above.push(prepare(rule));
      if (!flags.length && !items.length) continue;
      entry(res.tableId).flags.push(...flags);
      entry(res.tableId).items.push(...items);
    }
  }
  for (const [tableId, { items }] of only) entry(tableId).items.push(...items);
  return out;
}

// « Rien sauf ça » sur une colonne (voir only.js) : une règle de colonne accorde à cette personne le droit de lire ou de modifier, et une règle de la table entière, sans condition,
// le lui retire partout ailleurs. Rend, par table, { items, shield } : les colonnes seules à garder ce droit, et les droits (« read », « update ») dont le refus de la table n'est
// que le « reste » : ce refus ne s'affiche pas en plus, la pastille de la colonne le dit déjà.
const COLUMN_RIGHTS = [
  ['read', 'onlyread'],
  ['update', 'onlyupdate'],
];
function onlyColumns(res, refused, { user, people, ignoreMemos }) {
  const found = [];
  const above = [];
  for (const rule of liveRules(res, ignoreMemos)) {
    const split = splitWho(rule.aclFormula, people);
    const hit = applies(rule, user, split);
    const decided = decidedAbove(above, user);
    above.push(prepare(rule));
    if (!hit) continue;
    const own = lenientPermissions(rule.permissionsText);
    for (const [bit, effect] of COLUMN_RIGHTS) {
      if (own[bit] !== 'allow' || !refused.has(bit) || decided[bit] === 'deny') continue;
      const rest = refused.get(bit);
      const source = {
        choiceId: rule.choiceId || null,
        ruleId: rule.id || null,
        origin: rule.origin,
        baselineRuleId: restIsOurs(rest) ? rest.id : null,
      };
      const partial = Boolean(split.cond) || hit === 'maybe';
      found.push({ bit, items: res.colIds.map(colId => ({ scope: 'column', effect, tableId: res.tableId, colId, partial, ...source })) });
    }
  }
  return found;
}

function columnOnly(next, options) {
  const out = new Map();
  for (const res of next.resources) {
    if (res.tableId === '*' || res.tableId === '*SPECIAL' || res.colIds === '*') continue;
    const wide = next.resources.find(r => r.tableId === res.tableId && r.colIds === '*');
    const refused = wide ? refusedEverywhere(wide, options) : new Map();
    for (const { bit, items } of onlyColumns(res, refused, options)) {
      if (!out.has(res.tableId)) out.set(res.tableId, { items: [], shield: new Set() });
      const found = out.get(res.tableId);
      found.shield.add(bit);
      found.items.push(...items);
    }
  }
  return out;
}

// Le refus du reste est-il celui que le widget a posé (« Rien d'autre sur la table… ») ? Alors rétablir la colonne le retire aussi ; une règle écrite à la main reste en place.
const restIsOurs = rule => Boolean(rule && rule.id && String(rule.memo || '').startsWith(REST_MEMO));
const REST_MEMO = "Permissions+ : Rien d'autre sur ";

// Les droits que les règles d'une table entière refusent à cette personne, quelle que soit la ligne (la première règle qui la vise sans condition et qui dit le droit décide) :
// droit -> la règle qui le refuse.
function refusedEverywhere(res, { user, people, ignoreMemos }) {
  const decided = new Set();
  const refused = new Map();
  for (const rule of liveRules(res, ignoreMemos)) {
    const split = splitWho(rule.aclFormula, people);
    if (split.cond || applies(rule, user, split) !== true) continue;
    for (const [bit, value] of Object.entries(lenientPermissions(rule.permissionsText))) {
      if (!value || decided.has(bit)) continue;
      decided.add(bit);
      if (value === 'deny') refused.set(bit, rule);
    }
  }
  return refused;
}

const DENIED_BIT = { hide: 'read', nocreate: 'create', noupdate: 'update', nodelete: 'delete' };
// Les refus de la table entière sans ceux qui ne sont que le « reste » d'un « rien sauf ça » : quand la lecture en fait partie, la règle entière n'est que ce reste (comme « Cacher », qui retire tout).
const unshielded = (effects, shield) =>
  shield.has('read') && effects.includes('hide') ? [] : effects.filter(effect => !shield.has(DENIED_BIT[effect]));

// Ce qu'une seule règle retire à la personne : { flags, items }, deux listes vides si la règle ne la vise pas.
// `granted` : ce que les règles du dessus décident déjà pour cette personne, droit par droit (voir decidedAbove) : un droit qu'elles accordent n'est pas retiré par ce refus (mesuré dans Grist :
// l'ordre décide, la première règle qui vise la personne l'emporte).
function ruleDenials(res, rule, { user, people, words, wordsOf, choiceOf = new Map(), shield = new Set(), granted = {} }) {
  const split = splitWho(rule.aclFormula, people);
  const hit = applies(rule, user, split);
  if (!hit) return { flags: [], items: [] };
  const own = lenientPermissions(rule.permissionsText);
  const rights = Object.fromEntries(
    Object.entries(own).map(([bit, value]) => [bit, value === 'deny' && granted[bit] === 'allow' ? '' : value]),
  );
  const source = { choiceId: rule.choiceId || null, ruleId: rule.id || null, origin: rule.origin };
  if (res.colIds !== '*')
    return { flags: [], items: columnItems(res, rights, { partial: Boolean(split.cond) || hit === 'maybe', source }) };
  if (!split.cond && hit === true)
    return {
      flags: unshielded(denials(rights, true), shield).map(effect => ({ scope: 'table', effect, tableId: res.tableId, ...source })),
      items: [],
    };
  return { flags: [], items: rowItems(res, rule, rights, { split, words, wordsOf, choiceOf, source }) };
}

// Les colonnes cachées ou non modifiables par une règle de colonnes.
function columnItems(res, rights, { partial, source }) {
  return res.colIds.flatMap(colId =>
    denials(rights, false).map(effect => ({ scope: 'column', effect, tableId: res.tableId, colId, partial, ...source })),
  );
}

// Les lignes cachées, non modifiables ou non supprimables par une règle de table à condition sur la ligne.
function rowItems(res, rule, rights, { split, words, wordsOf, choiceOf, source }) {
  const condition = split.cond || rule.aclFormula;
  const inner = unwrapNot(condition);
  if (inner !== null) return onlyRowItems(res, rule, rights, { inner, words, choiceOf, source });
  const conditionText = wordsOf.get(rule.choiceId) || rowConditionSentence(condition, res, words) || '';
  return rowDenials(rights).map(effect => rowItem(res, effect, condition, conditionText, source));
}

const rowItem = (res, effect, condition, conditionText, source) => {
  const id = ID_CONDITION.exec(condition);
  return { scope: 'rows', effect, tableId: res.tableId, condition, conditionText, rowId: id ? Number(id[1]) : null, ...source };
};

// « Rien sauf ça » sur des lignes (voir only.js) : la règle refuse le contraire de `inner`, donc ces lignes seules gardent le droit. Une règle du brouillon qui rassemble plusieurs choix
// donne une pastille par choix (chacune se rétablit seule) ; une règle du document, une pastille pour la condition entière.
function onlyRowItems(res, rule, rights, { inner, words, choiceOf, source }) {
  const group = (rule.choiceIds || []).map(id => choiceOf.get(id)).filter(Boolean);
  return rowDenials(rights)
    .filter(effect => ONLY_OF_DENIAL[effect])
    .flatMap(effect => {
      const only = ONLY_OF_DENIAL[effect];
      if (group.length)
        return group.map(c =>
          rowItem(res, only, c.condition, c.conditionText || rowConditionSentence(c.condition, res, words) || '', {
            ...source,
            choiceId: c.id,
          }),
        );
      return [rowItem(res, only, inner, rowConditionSentence(inner, res, words) || '', source)];
    });
}

const EFFECT_WORD = { hide: 'cachées', noupdate: 'non modifiables', nodelete: 'non supprimables', nocreate: 'sans ajout' };
const EFFECT_ONE = { hide: 'cachée', noupdate: 'non modifiable', nodelete: 'non supprimable', nocreate: 'sans ajout' };

const ONLY_WORD = { onlyread: 'Visible seulement', onlyupdate: 'Modifiable seulement', onlydelete: 'Supprimable seulement' };

// La phrase d'une pastille : « Colonne Salaire cachée », « Ligne n° 2 non modifiable », « Lignes où Statut = « Secret » cachées » ; « Modifiable seulement : colonne Note » pour un « rien sauf ça ».
export function itemText(item) {
  if (ONLY_WORD[item.effect]) {
    const where =
      item.scope === 'column'
        ? `colonne ${item.colId}${item.partial ? ' (sur certaines lignes)' : ''}`
        : item.rowId
          ? `ligne n° ${item.rowId}`
          : `lignes où ${item.conditionText || item.condition}`;
    return `${ONLY_WORD[item.effect]} : ${where}`;
  }
  if (item.scope === 'column') return `Colonne ${item.colId} ${EFFECT_ONE[item.effect]}${item.partial ? ' (sur certaines lignes)' : ''}`;
  if (item.rowId) return `Ligne n° ${item.rowId} ${EFFECT_ONE[item.effect]}`;
  return `Lignes où ${item.conditionText || item.condition} ${EFFECT_WORD[item.effect]}`;
}
export { EFFECT_ONE, EFFECT_WORD };

// Les identifiants des lignes qui répondent à une condition (« les lignes où Statut = Secret »), pour les montrer avant de poser la règle.
// `rows` : lignes telles que fetchRows les rend. Rend null si la condition ne se lit pas ou a besoin d'autre chose que de la ligne.
export function matchingRows(condition, rows, user) {
  let test;
  try {
    test = compileFormula(parseFormula(condition));
  } catch (e) {
    return null;
  }
  const ids = [];
  for (const row of rows) {
    try {
      if (test({ user, rec: new RowView(row), newRec: new RowView(row) })) ids.push(row.id);
    } catch (e) {
      return null;
    }
  }
  return ids;
}
