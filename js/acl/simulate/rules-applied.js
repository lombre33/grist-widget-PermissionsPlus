// Ce qu'une personne a de caché ou de limité, par table : les pastilles sous chaque table du faux Grist et la liste des tables cachées, d'après les règles du document et le brouillon.
// Aucune interface ici : de simples listes, essayables sans navigateur.
import { compileFormula } from '../formula/formula-eval.js';
import { treeOf } from '../rules/model.js';
import { lenientPermissions } from '../rules/permissions.js';
import { ONLY_OF_DENIAL, unwrapNot } from '../rules/only.js';
import { decidedAbove, prepare } from './shadow.js';
import { rowConditionSentence, whoSentence } from '../words/phrase.js';
import { liveRules } from '../words/rules-view.js';
import { splitWho } from '../words/rules-who.js';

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

// Qui la règle vise, en mots (« les éditeurs du groupe « RH » », « tout le monde »), pour dire à qui s'adresse chaque élément caché ou limité : '' quand la partie « qui » de la formule ne se lit pas.
const whoOf = (rule, people) => whoSentence(rule.aclFormula, people) || '';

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
export function appliedByTable({ next, user, people = null, words = null, choices = [], ignoreMemos = [], tableIds = [] }) {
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
  for (const [tableId, flags] of docWideFlags(next, tableIds, { user, people, ignoreMemos })) entry(tableId).flags.push(...flags);
  return out;
}

const LETTER = { create: 'C', read: 'R', update: 'U', delete: 'D' };

// Ce que les règles du document entier (`*:*`) retirent à cette personne sur chaque table, sauf quand une règle de la table (ou de queue, qui la rouvre) lui accorde ce droit avant elles ; si une règle de
// la table le lui refuse déjà, la pastille du document entier s'y ajoute (rouvrir lève les deux). Chaque flag est `docWide` : on rouvre la table pour ce public (`grant`, `aclFormula`), voir draftWithRestored.
function docWideFlags(next, tableIds, { user, people, ignoreMemos }) {
  const out = new Map();
  const docRes = next.resources.find(r => r.tableId === '*' && r.colIds === '*');
  if (!docRes) return out;
  const docRules = liveRules(docRes, ignoreMemos);
  for (const tableId of tableIds) {
    const above = next.resources
      .filter(r => r.tableId === tableId && r.colIds === '*')
      .flatMap(r => liveRules(r, ignoreMemos))
      .map(prepare);
    const flags = [];
    for (const rule of docRules) {
      const split = splitWho(rule.aclFormula, people);
      const hit = !split.cond && applies(rule, user, split) === true;
      const decided = decidedAbove(above, user);
      above.push(prepare(rule));
      if (!hit) continue;
      const refused = Object.entries(lenientPermissions(rule.permissionsText)).filter(
        ([bit, value]) => value === 'deny' && LETTER[bit] && decided[bit] !== 'allow',
      );
      const rights = Object.fromEntries(refused.map(([bit]) => [bit, 'deny']));
      const all = [...'CRUD'].filter(letter => refused.some(([bit]) => LETTER[bit] === letter)).join('');
      for (const effect of denials(rights, true))
        flags.push({
          scope: 'table',
          effect,
          tableId,
          docWide: true,
          origin: rule.origin,
          who: whoOf(rule, people),
          aclFormula: rule.aclFormula,
          grant: effect === 'hide' ? all : LETTER[DENIED_BIT[effect]],
        });
    }
    if (flags.length) out.set(tableId, flags);
  }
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
        who: whoOf(rule, people),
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
  const source = {
    choiceId: rule.choiceId || null,
    ruleId: rule.id || null,
    origin: rule.origin,
    who: whoOf(rule, people),
    ...(rule.rawId ? { rawId: rule.rawId, gesture: Boolean(rule.gesture), aclFormula: rule.aclFormula } : {}),
  };
  if (res.colIds !== '*')
    return {
      flags: [],
      items: columnItems(res, rights, {
        partial: Boolean(split.cond) || hit === 'maybe',
        source,
        when: whenOf(res, rule, split, { words, wordsOf }),
      }),
    };
  if (!split.cond && hit === true)
    return {
      flags: unshielded(denials(rights, true), shield).map(effect => ({ scope: 'table', effect, tableId: res.tableId, ...source })),
      items: [],
    };
  return { flags: [], items: rowItems(res, rule, rights, { split, words, wordsOf, choiceOf, source }) };
}

// Les lignes où une règle de colonne s'applique, dites avec des mots (« Statut est égal à « Secret » »), avec la formule : rien quand la règle vise toute la colonne.
// Le choix du brouillon garde ses propres mots (ceux de la fenêtre).
function whenOf(res, rule, split, { words, wordsOf }) {
  if (!split.cond) return {};
  const conditionText = wordsOf.get(rule.choiceId) || rowConditionSentence(split.cond, res, words) || '';
  return { condition: split.cond, conditionText };
}

// Les colonnes cachées ou non modifiables par une règle de colonnes.
function columnItems(res, rights, { partial, source, when = {} }) {
  return res.colIds.flatMap(colId =>
    denials(rights, false).map(effect => ({ scope: 'column', effect, tableId: res.tableId, colId, partial, ...when, ...source })),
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

export { EFFECT_ONE, EFFECT_WORD, itemText } from './rules-applied-words.js';

export { matchingRows } from './matching-rows.js';
