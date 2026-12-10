// Le brouillon : la liste des choix de la personne (« masquer la colonne Salaire pour le groupe Stagiaires »),
// traduite en règles Grist. Un choix ne connaît que des mots simples ; ce module écrit les formules.
//
// Un choix : { id, effect: 'hide' | 'readonly' | 'nocreate' | 'noupdate' | 'nodelete' | 'onlyread' | 'onlyupdate' | 'onlydelete', scope: 'table' | 'column' | 'rows', tableId, colId?,
//   condition? (formule sur la ligne, pour scope 'rows'), audience: { kind, value? } }. Les trois derniers effets sont « rien sauf ça » (voir only.js) : le droit n'existe que
//   sur cette colonne ou ces lignes, il est refusé partout ailleurs sur la table.
// Publics (audience.kind) : 'all' (tout le monde sauf les propriétaires), 'anon' (personnes non connectées),
//   'outsider' (connectées mais absentes de la table des personnes), 'group', 'notgroup', 'email', 'role'.
// Le brouillon garde aussi les règles existantes que la personne veut retirer (`removed` : identifiants) et celles dont elle change les
// droits (`edits` : identifiant -> nouveau texte de droits, comme « -U » ou « +R-CUD »).
import { pyLiteral } from '../formula/formula-parse.js';
import { MEMO_PREFIX, appendRules, cloneModel, columnResource, ensureResource, treeOf } from './model.js';
import { ONLY, baselinePermissions, complementOf, isOnlyChoice, unwrapNot } from './only.js';
import { parsePermissions } from './permissions.js';
import { restoredRules, placeCopies } from './draft-rules.js';
import { lockRule, structureState } from './structure.js';

// Les droits retirés par chaque effet, selon ce qu'il vise. Une colonne n'a que la lecture et la modification : ajouter et
// supprimer concernent des lignes, donc la table ou des lignes choisies par une condition.
const PERMS = {
  hide: { table: '-CRUD', column: '-RU', rows: '-CRUD' },
  readonly: { table: '-CUD', column: '-U', rows: '-UD' },
  nocreate: { table: '-C' },
  noupdate: { table: '-U', column: '-U', rows: '-U' },
  nodelete: { table: '-D', rows: '-D' },
};

// `structure` : 'lock' pour réserver la structure aux propriétaires (voir structure.js) ; null sinon.
// `rules` : des règles posées telles quelles par un geste sur tout le document ou une copie de droits (document-rights.js, copy-rights.js) : { rawId, tableId, colIds, aclFormula,
// permissionsText, memo } ; la plus récente en tête (la première règle qui dit un droit décide).
export const emptyDraft = () => ({ choices: [], removed: [], edits: {}, link: null, restore: null, structure: null, rules: [] });

// Formule « qui » d'un public. `people` : la table des personnes (voir people.js), ou null.
export function audienceFormula(audience, people) {
  const attr = people && people.attrName;
  switch (audience.kind) {
    case 'all':
      return 'user.Access != OWNER';
    case 'anon':
      return 'not user.IsLoggedIn';
    case 'role':
      return `user.Access == ${audience.value === 'editors' ? 'EDITOR' : 'VIEWER'}`;
    case 'email':
      return `user.Access != OWNER and user.Email.lower() == ${pyLiteral(
        String(audience.value || '')
          .trim()
          .toLowerCase(),
      )}`;
    case 'outsider':
      if (!attr) return null;
      return `user.Access != OWNER and user.IsLoggedIn and user.${attr}.${people.lookupColId} is None`;
    case 'group':
    case 'notgroup': {
      if (!attr || !people.groupsColId) return null;
      const member = groupTest(audience.value, people);
      return audience.kind === 'group' ? `user.Access != OWNER and ${member}` : `user.Access != OWNER and not (${member})`;
    }
    default:
      return null;
  }
}

// « La personne est dans ce groupe », selon le type de la colonne des groupes.
function groupTest(value, people) {
  const field = `user.${people.attrName}.${people.groupsColId}`;
  switch (people.groupsType) {
    case 'Choice':
      return `${field} == ${pyLiteral(value)}`;
    case 'Ref':
      return `${field} == ${Number(value)}`;
    case 'RefList':
      return `${Number(value)} in ${field}`;
    default:
      return `${pyLiteral(value)} in ${field}`; // ChoiceList
  }
}

function choiceFormula(choice, people) {
  if (!choicePermissions(choice)) return null;
  const who = audienceFormula(choice.audience, people);
  if (!who) return null;
  const cond = String(choice.condition || '').trim();
  if (choice.scope === 'rows') return cond ? `(${who}) and (${cond})` : null;
  // Une colonne peut n'être visée que sur les lignes où la condition est vraie (Grist lit alors la ligne : la case est masquée ou en lecture seule pour ces lignes) ; sans condition, c'est toute la colonne.
  return choice.scope === 'column' && cond ? `(${who}) and (${cond})` : who;
}

export const choicePermissions = choice => (PERMS[choice.effect] || {})[choice.scope] || null;

// Les choix du brouillon qu'aucune règle n'exprime : un choix qui vise un groupe quand la table des personnes (ou sa colonne de groupes) n'est plus reliée, une condition vide. Ils n'écrivent
// rien ; `Valider` doit le dire plutôt que de poser moins que ce que la liste des changements annonce.
export function unwritableChoices(draft, people) {
  return draft.choices.filter(choice =>
    isOnlyChoice(choice) ? !audienceFormula(choice.audience, people) : !choiceFormula(choice, people),
  );
}

// Le brouillon une fois ces éléments rétablis (voir rules-applied.js : chacun garde `choiceId`, le choix du brouillon qui le produit, ou `ruleId`, la règle du document à retirer) :
// une copie, le brouillon lui-même ne change pas. Sert à rétablir, et à dire d'avance ce que rétablir changerait.
export function draftWithRestored(draft, items) {
  const choiceIds = new Set(items.map(i => i.choiceId).filter(Boolean));
  const removed = [...draft.removed];
  for (const item of items) if (!item.choiceId && item.ruleId && !removed.includes(item.ruleId)) removed.push(item.ruleId);
  return { ...draft, choices: draft.choices.filter(c => !choiceIds.has(c.id)), removed, rules: restoredRules(draft.rules || [], items) };
}

// Applique le brouillon à une copie du modèle. Les règles du brouillon passent avant les règles
// existantes de leur ressource (la première règle qui dit un droit décide), dans l'ordre des choix.
// Seul un droit accordé à une colonne (« rien sauf ça ») passe après : il ne doit pas rouvrir ce qu'une règle déjà posée sur cette colonne ferme. Il reste pourtant avant la règle « tous les
// autres » de la colonne, si elle en a une : Grist refuse toute règle placée après elle.
// `memoOf(choice)` : le texte lisible du choix (mémo de la règle, que Grist montre lors d'un refus).
export function applyDraft(model, draft, { people, memoOf, extraRules = [] }) {
  const out = cloneModel(model);
  const removed = new Set(draft.removed || []);
  applyUserAttributes(out, draft, removed);
  applyRemovalsAndEdits(out, draft, removed);
  const { before, after } = draftAdditions(out, draft, { people, memoOf, extraRules });
  for (const [res, rules] of before) res.rules = [...rules, ...res.rules];
  for (const [res, rules] of after) res.rules = appendRules(res.rules, rules);
  placeCopies(out, draft);
  return out;
}

// « Propriétés de l'utilisateur » : une propriété retirée disparaît ; le lien du brouillon s'ajoute, ou prend la place (même nom, même rang) de celui du document
// quand on change de table des personnes.
function applyUserAttributes(out, draft, removed) {
  out.userAttributes = out.userAttributes.filter(u => !(u.id && removed.has(u.id)));
  if (!draft.link) return;
  const spec = { name: draft.link.attrName, tableId: draft.link.tableId, lookupColId: draft.link.lookupColId, charId: draft.link.charId };
  const at = out.userAttributes.findIndex(u => u.name === spec.name);
  if (at < 0) {
    out.userAttributes.push({ id: null, ...spec });
    return;
  }
  const current = out.userAttributes[at];
  if (current.tableId !== spec.tableId || current.lookupColId !== spec.lookupColId || current.broken) {
    out.userAttributes[at] = { id: current.id, rulePos: current.rulePos, ...spec };
  }
}

// Les règles retirées disparaissent, les règles modifiées prennent leur nouveau texte de droits.
function applyRemovalsAndEdits(out, draft, removed) {
  const edits = draft.edits || {};
  for (const res of out.resources) {
    res.rules = res.rules
      .filter(r => !(r.id && removed.has(r.id)))
      .map(r =>
        r.id && edits[r.id] !== undefined && edits[r.id] !== r.permissionsText
          ? { ...r, permissionsText: edits[r.id], origin: 'edited' }
          : r,
      );
  }
}

// Les règles que le brouillon ajoute, rangées par ressource : celles des choix, celles des modèles, puis le verrou de la structure.
function draftAdditions(out, draft, { people, memoOf, extraRules }) {
  const before = new Map(); // ressource -> [règles] à mettre au-dessus de celles du document
  const after = new Map(); // ressource -> [règles] à mettre au-dessous
  const put = (map, res, rule) => {
    if (!map.has(res)) map.set(res, []);
    map.get(res).push(rule);
  };
  const add = (res, rule) => put(before, res, rule);
  const label = choice => `${MEMO_PREFIX} : ${memoOf ? memoOf(choice) : ''}`.trim();
  for (const choice of draft.choices) {
    if (isOnlyChoice(choice)) continue;
    const aclFormula = choiceFormula(choice, people);
    if (!aclFormula) continue;
    const res = choice.scope === 'column' ? columnResource(out, choice.tableId, choice.colId) : ensureResource(out, choice.tableId, '*');
    add(res, {
      id: null,
      aclFormula,
      permissionsText: choicePermissions(choice),
      tree: treeOf(aclFormula),
      memo: label(choice),
      origin: 'draft',
      choiceId: choice.id,
    });
  }
  onlyAdditions(out, draft.choices.filter(isOnlyChoice), { people, label, add, append: (res, rule) => put(after, res, rule) });
  // Une règle de queue (`tail`) passe après les règles propres de sa liste (avant « tous les autres », s'il y en a une) : les autres passent avant.
  for (const rule of (draft.rules || []).filter(r => r.afterId === undefined || r.afterId === null)) {
    const res = ensureResource(out, rule.tableId, rule.colIds || '*');
    put(rule.tail ? after : before, res, { id: null, tree: treeOf(rule.aclFormula), origin: 'draft', ...rule });
  }
  for (const extra of extraRules) {
    const res = ensureResource(out, extra.tableId, extra.colIds || '*');
    if (!res.rules.some(r => r.memo === extra.memo && r.aclFormula === extra.aclFormula)) {
      add(res, { id: null, tree: treeOf(extra.aclFormula), origin: 'draft', ...extra });
    }
  }
  if (draft.structure === 'lock' && !structureState(out).standard) add(ensureResource(out, '*', '*'), lockRule());
  return { before, after };
}

// Une règle du document qui est déjà « rien sauf ça » sur des lignes pour ce public et ce droit : `(qui) and not (…)` avec les droits que ce choix refuse.
const sameOnlyRule = (rule, who, effect) =>
  Boolean(rule.id) &&
  rule.origin === 'existing' &&
  rule.permissionsText === ONLY[effect].rows &&
  rule.aclFormula.startsWith(`(${who}) and `) &&
  unwrapNot(rule.aclFormula.slice(`(${who}) and `.length)) !== null;

// Le texte de droits `have` refuse-t-il tout ce que refuse `wanted` ?
function deniesAll(have, wanted) {
  try {
    const owned = parsePermissions(have);
    return Object.entries(parsePermissions(wanted)).every(([bit, value]) => !value || owned[bit] === value);
  } catch (e) {
    return false;
  }
}

const groupBy = (items, keyOf) => {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.values()];
};

// Les choix « rien sauf ça » (voir only.js) :
//  - des lignes : une règle de refus par table, public et droit, sur le contraire des conditions (celles de plusieurs choix s'ajoutent : « ces lignes ou celles-là »). Une règle du
//    document qui dit déjà la même chose pour ce public (posée par un choix d'une autre séance) est reprise dans celle-ci, avec son identifiant : sinon les deux refus se cumuleraient
//    et plus aucune ligne ne resterait ouverte ;
//  - une colonne : le droit accordé à la colonne (au-dessous de ce que la colonne dit déjà) et, sur la table, un refus de ce droit pour le reste, une seule fois par table et public.
function onlyAdditions(out, choices, { people, label, add, append }) {
  const usable = choices.map(choice => ({ choice, who: audienceFormula(choice.audience, people) })).filter(x => x.who);
  const publicOf = ({ choice }) => `${choice.tableId}|${JSON.stringify(choice.audience)}`;
  const rows = usable.filter(({ choice }) => choice.scope === 'rows' && String(choice.condition || '').trim());
  for (const group of groupBy(rows, x => `${publicOf(x)}|${x.choice.effect}`)) {
    const { choice, who } = group[0];
    const res = ensureResource(out, choice.tableId, '*');
    const old = res.rules.find(rule => sameOnlyRule(rule, who, choice.effect));
    if (old) res.rules = res.rules.filter(rule => rule !== old);
    const kept = old ? unwrapNot(old.aclFormula.slice(`(${who}) and `.length)) : null;
    const aclFormula = `(${who}) and ${complementOf([...(kept === null ? [] : [kept]), ...group.map(x => x.choice.condition)])}`;
    const said = {
      ...choice,
      conditionText: group
        .map(x => x.choice.conditionText)
        .filter(Boolean)
        .join(' ou '),
    };
    add(res, {
      id: old ? old.id : null,
      aclFormula,
      permissionsText: ONLY[choice.effect].rows,
      tree: treeOf(aclFormula),
      memo: label(said),
      origin: 'draft',
      choiceId: choice.id,
      choiceIds: group.map(x => x.choice.id),
    });
  }
  const columns = usable.filter(({ choice }) => choice.scope === 'column');
  for (const { choice, who } of columns) {
    append(columnResource(out, choice.tableId, choice.colId), {
      id: null,
      aclFormula: who,
      permissionsText: `+${ONLY[choice.effect].letter}`,
      tree: treeOf(who),
      memo: label(choice),
      origin: 'draft',
      choiceId: choice.id,
    });
  }
  for (const group of groupBy(columns, publicOf)) {
    const { choice, who } = group[0];
    const res = ensureResource(out, choice.tableId, '*');
    const text = baselinePermissions(group.map(x => x.choice));
    if (res.rules.some(rule => rule.aclFormula === who && deniesAll(rule.permissionsText, text))) continue; // le document refuse déjà tout cela à ce public, sans condition
    add(res, {
      id: null,
      aclFormula: who,
      permissionsText: text,
      tree: treeOf(who),
      memo: label({ effect: 'rest', scope: 'table', tableId: choice.tableId, audience: choice.audience }),
      origin: 'draft',
      baseline: true,
      choiceIds: group.map(x => x.choice.id),
    });
  }
}

// Un identifiant pour un choix nouveau.
export const newChoiceId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
