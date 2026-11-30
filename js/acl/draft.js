// Le brouillon : la liste des choix de la personne (« masquer la colonne Salaire pour le groupe Stagiaires »),
// traduite en règles Grist. Un choix ne connaît que des mots simples ; ce module écrit les formules.
//
// Un choix : { id, effect: 'hide' | 'readonly' | 'nocreate' | 'noupdate' | 'nodelete', scope: 'table' | 'column' | 'rows', tableId, colId?,
//   condition? (formule sur la ligne, pour scope 'rows'), audience: { kind, value? } }.
// Publics (audience.kind) : 'all' (tout le monde sauf les propriétaires), 'anon' (personnes non connectées),
//   'outsider' (connectées mais absentes de la table des personnes), 'group', 'notgroup', 'email', 'role'.
// Le brouillon garde aussi les règles existantes que la personne veut retirer (`removed` : identifiants) et celles dont elle change les
// droits (`edits` : identifiant -> nouveau texte de droits, comme « -U » ou « +R-CUD »).
import { pyLiteral } from './formula-parse.js';
import { MEMO_PREFIX, cloneModel, columnResource, ensureResource, treeOf } from './model.js';
import { lockRule, structureState } from './structure.js';

// Les droits retirés par chaque effet, selon ce qu'il vise. Une colonne n'a que la lecture et la modification : ajouter et
// supprimer concernent des lignes, donc la table ou des lignes choisies par une condition.
export const PERMS = {
  hide: { table: '-CRUD', column: '-RU', rows: '-CRUD' },
  readonly: { table: '-CUD', column: '-U', rows: '-UD' },
  nocreate: { table: '-C' },
  noupdate: { table: '-U', column: '-U', rows: '-U' },
  nodelete: { table: '-D', rows: '-D' },
};

// `structure` : 'lock' pour réserver la structure aux propriétaires (voir structure.js) ; null sinon.
export const emptyDraft = () => ({ choices: [], removed: [], edits: {}, link: null, restore: null, structure: null });

// Formule « qui » d'un public. `people` : la table des personnes (voir people.js), ou null.
export function audienceFormula(audience, people) {
  const attr = people && people.attrName;
  switch (audience.kind) {
    case 'all': return 'user.Access != OWNER';
    case 'anon': return 'not user.IsLoggedIn';
    case 'role': return `user.Access == ${audience.value === 'editors' ? 'EDITOR' : 'VIEWER'}`;
    case 'email': return `user.Access != OWNER and user.Email.lower() == ${pyLiteral(String(audience.value || '').trim().toLowerCase())}`;
    case 'outsider':
      if (!attr) return null;
      return `user.Access != OWNER and user.IsLoggedIn and user.${attr}.${people.lookupColId} is None`;
    case 'group':
    case 'notgroup': {
      if (!attr || !people.groupsColId) return null;
      const member = groupTest(audience.value, people);
      return audience.kind === 'group' ? `user.Access != OWNER and ${member}` : `user.Access != OWNER and not (${member})`;
    }
    default: return null;
  }
}

// « La personne est dans ce groupe », selon le type de la colonne des groupes.
function groupTest(value, people) {
  const field = `user.${people.attrName}.${people.groupsColId}`;
  switch (people.groupsType) {
    case 'Choice': return `${field} == ${pyLiteral(value)}`;
    case 'Ref': return `${field} == ${Number(value)}`;
    case 'RefList': return `${Number(value)} in ${field}`;
    default: return `${pyLiteral(value)} in ${field}`; // ChoiceList
  }
}

export function choiceFormula(choice, people) {
  if (!choicePermissions(choice)) return null;
  const who = audienceFormula(choice.audience, people);
  if (!who) return null;
  if (choice.scope !== 'rows') return who;
  const cond = String(choice.condition || '').trim();
  return cond ? `(${who}) and (${cond})` : null;
}

export const choicePermissions = choice => (PERMS[choice.effect] || {})[choice.scope] || null;

// Applique le brouillon à une copie du modèle. Les règles du brouillon passent avant les règles
// existantes de leur ressource (la première règle qui dit un droit décide), dans l'ordre des choix.
// `memoOf(choice)` : le texte lisible du choix (mémo de la règle, que Grist montre lors d'un refus).
export function applyDraft(model, draft, { people, memoOf, extraRules = [] }) {
  const out = cloneModel(model);
  const removed = new Set(draft.removed || []);
  applyUserAttributes(out, draft, removed);
  applyRemovalsAndEdits(out, draft, removed);
  for (const [res, rules] of draftAdditions(out, draft, { people, memoOf, extraRules })) res.rules = [...rules, ...res.rules];
  return out;
}

// « Propriétés de l'utilisateur » : une propriété retirée disparaît ; le lien du brouillon s'ajoute, ou prend la place (même nom, même rang) de celui du document
// quand on change de table des personnes.
function applyUserAttributes(out, draft, removed) {
  out.userAttributes = out.userAttributes.filter(u => !(u.id && removed.has(u.id)));
  if (!draft.link) return;
  const spec = { name: draft.link.attrName, tableId: draft.link.tableId, lookupColId: draft.link.lookupColId, charId: draft.link.charId };
  const at = out.userAttributes.findIndex(u => u.name === spec.name);
  if (at < 0) { out.userAttributes.push({ id: null, ...spec }); return; }
  const current = out.userAttributes[at];
  if (current.tableId !== spec.tableId || current.lookupColId !== spec.lookupColId || current.broken) {
    out.userAttributes[at] = { id: current.id, rulePos: current.rulePos, ...spec };
  }
}

// Les règles retirées disparaissent, les règles modifiées prennent leur nouveau texte de droits.
function applyRemovalsAndEdits(out, draft, removed) {
  const edits = draft.edits || {};
  for (const res of out.resources) {
    res.rules = res.rules.filter(r => !(r.id && removed.has(r.id)))
      .map(r => (r.id && edits[r.id] !== undefined && edits[r.id] !== r.permissionsText ? { ...r, permissionsText: edits[r.id], origin: 'edited' } : r));
  }
}

// Les règles que le brouillon ajoute, rangées par ressource : celles des choix, celles des modèles, puis le verrou de la structure.
function draftAdditions(out, draft, { people, memoOf, extraRules }) {
  const additions = new Map(); // ressource -> [règles]
  const add = (res, rule) => {
    if (!additions.has(res)) additions.set(res, []);
    additions.get(res).push(rule);
  };
  for (const choice of draft.choices) {
    const aclFormula = choiceFormula(choice, people);
    if (!aclFormula) continue;
    const res = choice.scope === 'column'
      ? columnResource(out, choice.tableId, choice.colId)
      : ensureResource(out, choice.tableId, '*');
    add(res, {
      id: null, aclFormula, permissionsText: choicePermissions(choice), tree: treeOf(aclFormula),
      memo: `${MEMO_PREFIX} : ${memoOf ? memoOf(choice) : ''}`.trim(), origin: 'draft', choiceId: choice.id,
    });
  }
  for (const extra of extraRules) {
    const res = ensureResource(out, extra.tableId, extra.colIds || '*');
    if (!res.rules.some(r => r.memo === extra.memo && r.aclFormula === extra.aclFormula)) {
      add(res, { id: null, tree: treeOf(extra.aclFormula), origin: 'draft', ...extra });
    }
  }
  if (draft.structure === 'lock' && !structureState(out).standard) add(ensureResource(out, '*', '*'), lockRule());
  return additions;
}

// Un identifiant pour un choix nouveau.
export const newChoiceId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
