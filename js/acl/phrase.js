// Une phrase pour chaque règle d'accès, écrite à la main ou posée par le widget : « Le groupe « Stagiaires » ne voit pas la colonne « Budget » de « Projets ». ».
// On lit la formule comme Grist (l'analyseur de formule-parse.js), on la découpe en « qui » (ce qui ne parle que de `user`) et en « quand » (ce qui lit la ligne, `rec`),
// et on dit les droits. Ce qu'on ne sait pas dire n'est pas inventé : la règle est donnée pour « règle que je ne sais pas expliquer », avec ce qu'elle refuse ou autorise.
import { parseFormula } from './formula-parse.js';
import { emptySet, parsePermissions } from './permissions.js';

const ROLE = { OWNER: ['propriétaires', 'propriétaire'], EDITOR: ['éditeurs', 'éditeur'], VIEWER: ['lecteurs', 'lecteur'] };
const q = text => `« ${text} »`;
const cap = text => text.charAt(0).toUpperCase() + text.slice(1);

// ---- Lire un arbre -------------------------------------------------------------------------------------------------------------------------------------------------

const isName = (node, name) => Array.isArray(node) && node[0] === 'Name' && node[1] === name;
const isUserAttr = node => Array.isArray(node) && node[0] === 'Attr' && isName(node[1], 'user');
const isRec = node => Array.isArray(node) && node[0] === 'Attr' && (isName(node[1], 'rec') || isName(node[1], 'newRec'));
const lowered = node =>
  Array.isArray(node) && node[0] === 'Call' && Array.isArray(node[1]) && node[1][0] === 'Attr' && node[1][2] === 'lower'
    ? node[1][1]
    : node;
const touchesRow = node => Array.isArray(node) && (isRec(node) || node.some(touchesRow));
const conjuncts = node => (Array.isArray(node) && node[0] === 'And' ? node.slice(1).flatMap(conjuncts) : [node]);

// `user.<Attribut>.<Colonne>` (la fiche de la personne dans la table des personnes) : { attr, col }, ou null.
const personField = node =>
  Array.isArray(node) &&
  node[0] === 'Attr' &&
  isUserAttr(node[1]) &&
  !['Access', 'Email', 'IsLoggedIn', 'Name', 'UserID', 'LinkKey', 'Origin'].includes(node[1][2])
    ? { attr: node[1][2], col: node[2] }
    : null;
const roleNames = node => {
  if (isName(node, 'OWNER') || isName(node, 'EDITOR') || isName(node, 'VIEWER')) return [node[1]];
  if (Array.isArray(node) && node[0] === 'List' && node.slice(1).every(n => ROLE[n[1]] && isName(n, n[1])))
    return node.slice(1).map(n => n[1]);
  return null;
};

// ---- Qui -----------------------------------------------------------------------------------------------------------------------------------------------------------

const groupLabel = (value, people) => {
  const found = people && (people.groups || []).find(g => String(g.value) === String(value));
  return found ? found.label : String(value);
};

// Le type d'un nœud de formule (« Eq », « Not »…), ou null quand ce n'est pas un nœud.
const head = node => (Array.isArray(node) ? node[0] : null);
const WHO_COMPARISONS = new Set(['Eq', 'NotEq', 'In', 'NotIn']);

// `user.IsLoggedIn` : connectée ; `not user.IsLoggedIn` : une visiteuse sans compte.
function loginPart(node) {
  if (head(node) === 'Attr') return isName(node[1], 'user') && node[2] === 'IsLoggedIn' ? { loggedIn: true } : null;
  if (head(node) === 'Not') return isUserAttr(node[1]) && node[1][2] === 'IsLoggedIn' ? { anon: true } : null;
  return null;
}

// `not (… in user.Personne.Groupes)` : une personne qui n'est pas dans le groupe.
function notGroupPart(node, people) {
  if (!['In', 'Eq'].includes(head(node))) return null;
  const inner = groupPart(node, people);
  return inner && inner.group !== undefined ? { notGroup: inner.group } : null;
}

// Un morceau de la partie « qui » : { access?, notOwner?, loggedIn?, anon?, email?, group?, notGroup?, outsider? }, ou null si on ne sait pas le dire.
function whoPart(node, people) {
  const op = head(node);
  if (WHO_COMPARISONS.has(op)) return accessPart(node) || emailPart(node) || groupPart(node, people) || outsiderPart(node);
  if (op === 'Is') return outsiderPart(node);
  if (op === 'Not') return loginPart(node) || notGroupPart(node[1], people);
  if (op === 'Or') return anyPart(node, people);
  return loginPart(node);
}

// `A or B` (rien qui lise la ligne) : { any: [morceaux] } quand chaque côté se dit seul, sinon null.
function anyPart(node, people) {
  const sides = node.slice(1).map(side => whoPart(side, people));
  return sides.every(side => side && !side.any) ? { any: sides } : null;
}

// Les morceaux « qui » d'une formule ; null si l'un ne se dit pas, ou si un « ou » se mêle à d'autres conditions (« connectée et (A ou B) » ne se dit pas simplement).
function whoParts(nodes, people) {
  const parts = nodes.map(node => whoPart(node, people));
  return parts.every(Boolean) && (parts.length === 1 || !parts.some(part => part.any)) ? parts : null;
}

// « A ou B » : les groupes se rejoignent (« les personnes du groupe « A » ou du groupe « B » »), le reste se dit côté par côté.
function anyText(sides) {
  if (sides.every(side => side.group !== undefined)) return `les personnes ${sides.map(side => `du groupe ${q(side.group)}`).join(' ou ')}`;
  return sides.map(side => whoText([side]).text).join(' ou ');
}

function accessPart(node) {
  const [op, left, right] = node;
  if (!(isUserAttr(left) && left[2] === 'Access')) return null;
  const roles = roleNames(right);
  if (!roles) return null;
  if (op === 'Eq' || op === 'In') return { access: roles };
  if (op === 'NotEq' || op === 'NotIn') return roles.length === 1 && roles[0] === 'OWNER' ? { notOwner: true } : { notAccess: roles };
  return null;
}

function emailPart(node) {
  const [op, left, right] = node;
  if (op !== 'Eq') return null;
  const mine = lowered(left);
  if (isUserAttr(mine) && mine[2] === 'Email' && Array.isArray(right) && right[0] === 'Const')
    return { email: String(right[1]).toLowerCase() };
  return null;
}

function groupPart(node, people) {
  const [op, left, right] = node;
  if (op === 'Eq' && personField(left) && Array.isArray(right) && right[0] === 'Const') return { group: groupLabel(right[1], people) };
  if (op === 'In' && Array.isArray(left) && left[0] === 'Const' && personField(right)) return { group: groupLabel(left[1], people) };
  return null;
}

// `user.Personne.Email is None` : connectée mais absente de la table des personnes.
const outsiderPart = node =>
  Array.isArray(node) && node[0] === 'Is' && personField(node[1]) && Array.isArray(node[2]) && node[2][1] === null
    ? { outsider: true }
    : null;

// La partie « qui » : { text, plural } ; `parts` : les morceaux reconnus. « Tout le monde » et « toute personne qui… » s'accordent au singulier.
function whoText(parts) {
  const has = key => parts.find(p => p[key] !== undefined);
  if (has('any')) return { text: anyText(has('any').any), plural: true };
  const mods = [];
  if (has('outsider')) mods.push('connectées mais absentes de la table des personnes');
  else if (has('loggedIn')) mods.push('connectées');
  if (has('group')) mods.push(`du groupe ${q(has('group').group)}`);
  if (has('notGroup')) mods.push(`qui ne sont pas dans le groupe ${q(has('notGroup').notGroup)}`);
  if (has('email')) return { text: `la personne ${has('email').email}`, plural: false };
  if (has('anon')) return { text: 'les visiteurs sans compte', plural: true };
  const roles = has('access');
  if (roles)
    return { text: `les ${roles.access.map(r => ROLE[r][0]).join(' et les ')}${mods.length ? ` ${mods.join(', ')}` : ''}`, plural: true };
  const notAccess = has('notAccess');
  if (notAccess)
    return {
      text: `toute personne qui n'est pas ${notAccess.notAccess.map(r => ROLE[r][1]).join(' ni ')}${mods.length ? `, ${mods.join(', ')}` : ''}`,
      plural: false,
    };
  if (mods.length) return { text: `les personnes ${mods.join(', ')}`, plural: true };
  return { text: has('notOwner') ? 'tout le monde sauf les propriétaires' : 'tout le monde', plural: false };
}

// ---- Quand : la condition sur la ligne ------------------------------------------------------------------------------------------------------------------------------

const COMPARE = {
  Eq: 'est égal à',
  NotEq: 'est différent de',
  Lt: 'est inférieur à',
  LtE: 'est au plus',
  Gt: 'est supérieur à',
  GtE: 'est au moins',
};
const NEGATE = { In: 'NotIn', NotIn: 'In', Eq: 'NotEq', NotEq: 'Eq', Is: 'IsNot', IsNot: 'Is', Lt: 'GtE', LtE: 'Gt', Gt: 'LtE', GtE: 'Lt' };
const SWAP = { Lt: 'Gt', LtE: 'GtE', Gt: 'Lt', GtE: 'LtE', Eq: 'Eq', NotEq: 'NotEq' };
// `cx` : { colLabels?, ref? } : les libellés des colonnes de la table visée et, pour une colonne Référence, `ref(colId, numéro)` qui dit la valeur de la fiche (voir ref-labels.js).
const colName = (node, cx) => {
  const id = node[2];
  return id === 'id' ? 'le numéro de ligne' : (cx && cx.colLabels && cx.colLabels[id]) || id;
};
const constText = node => (node[1] === null ? 'vide' : typeof node[1] === 'string' ? q(node[1]) : String(node[1]));
// La valeur comparée à une colonne : pour une référence, la valeur de la fiche désignée plutôt que son numéro.
const valueText = (colNode, node, cx) => {
  const said = cx && cx.ref && colNode[2] !== 'id' ? cx.ref(colNode[2], node[1]) : null;
  return said ?? constText(node);
};
const isMeEmail = node => {
  const n = lowered(node);
  return isUserAttr(n) && n[2] === 'Email';
};
const isMeId = node => {
  const field = personField(node);
  return Boolean(field) && field.col === 'id';
};

const isConst = node => head(node) === 'Const';

// « est vide » / « est rempli » : une colonne seule, son contraire, ou sa comparaison à « rien » (`is None`).
function emptinessTest(node, cx) {
  const [op, a, b] = node;
  if (op === 'Not' && isRec(a)) return `${colName(a, cx)} est vide`;
  if ((op === 'Is' || op === 'IsNot') && isRec(a) && isConst(b) && b[1] === null)
    return `${colName(a, cx)} ${op === 'Is' ? 'est vide' : 'est rempli'}`;
  return null;
}

// Une comparaison ou un test sur la ligne, dit avec des mots ; null si on ne sait pas.
function rowTest(node, cx) {
  if (!Array.isArray(node)) return null;
  const [op, a, b] = node;
  if (isRec(node)) return `${colName(node, cx)} est rempli`;
  const empty = emptinessTest(node, cx);
  if (empty) return empty;
  if (op === 'Not' && NEGATE[head(a)]) return rowTest([NEGATE[a[0]], a[1], a[2]], cx);
  if (COMPARE[op]) return compareText(op, a, b, cx);
  if (op === 'In' || op === 'NotIn') return membershipText(op, a, b, cx);
  return null;
}

// Une colonne comparée à la personne connectée : son adresse, ou sa fiche dans la table des personnes.
function meComparison(op, a, b, cx) {
  const same = op === 'Eq';
  if (isMeEmail(b))
    return `${colName(a, cx)} ${same ? "est l'adresse de la personne connectée" : "n'est pas l'adresse de la personne connectée"}`;
  if (isMeId(b)) return `${colName(a, cx)} ${same ? 'désigne la personne connectée' : 'ne désigne pas la personne connectée'}`;
  return null;
}

function compareText(op, a, b, cx) {
  const me = isRec(a) ? meComparison(op, a, b, cx) : null;
  if (me) return me;
  if (isRec(lowered(a)) && isMeEmail(b)) return compareText(op, lowered(a), b, cx);
  if (isRec(a) && isConst(b)) return `${colName(a, cx)} ${COMPARE[op]} ${valueText(a, b, cx)}`;
  if (isRec(b) && isConst(a)) return compareText(SWAP[op], b, a, cx);
  if (isRec(a) && isRec(b)) return `${colName(a, cx)} ${COMPARE[op]} ${colName(b, cx)}`;
  return null;
}

function membershipText(op, a, b, cx) {
  const negative = op === 'NotIn';
  if (Array.isArray(a) && a[0] === 'Const' && isRec(b))
    return `${colName(b, cx)} ${negative ? 'ne contient pas' : 'contient'} ${valueText(b, a, cx)}`;
  if (isMeId(a) && isRec(b)) return `${colName(b, cx)} ${negative ? 'ne contient pas' : 'contient'} la personne connectée`;
  if (isRec(a) && Array.isArray(b) && b[0] === 'List' && b.slice(1).every(n => n[0] === 'Const'))
    return `${colName(a, cx)} ${negative ? "n'est aucune de ces valeurs" : "est l'une de ces valeurs"} : ${b
      .slice(1)
      .map(n => valueText(a, n, cx))
      .join(', ')}`;
  return null;
}

// Le contraire d'un « et » ou d'un « ou » de conditions, dit terme par terme (« pas (A ou B) » = « pas A et pas B ») : `not (…)` est ce que « rien sauf ça » écrit sur des lignes.
const negated = ([op, ...terms]) => [op === 'And' ? 'Or' : 'And', ...terms.map(term => (head(term) === 'Not' ? term[1] : ['Not', term]))];

// Un « ou » de conditions : « A ou B » ; null si l'un des termes est inconnu.
function rowCondition(node, cx) {
  if (head(node) === 'Not' && ['And', 'Or'].includes(head(node[1]))) return rowCondition(negated(node[1]), cx);
  if (Array.isArray(node) && node[0] === 'Or') {
    const parts = node.slice(1).map(n => rowCondition(n, cx));
    return parts.every(Boolean) ? parts.map(p => (p.includes(' ou ') || p.includes(' et ') ? `(${p})` : p)).join(' ou ') : null;
  }
  if (Array.isArray(node) && node[0] === 'And') {
    const parts = node.slice(1).map(n => rowCondition(n, cx));
    return parts.every(Boolean) ? parts.map(p => (p.includes(' ou ') ? `(${p})` : p)).join(' et ') : null;
  }
  return rowTest(node, cx);
}

// ---- Les droits ----------------------------------------------------------------------------------------------------------------------------------------------------

const SPECIAL = {
  SeeAccessRules: "voir les règles d'accès",
  FullCopies: 'copier le document en entier',
  AccessRules: "changer les règles d'accès",
};

// Ce que la règle vise : { object, table, onDoc?, onRows?, onColumns? } ; `table` : comment nommer la table pour « ajouter à… » et « supprimer dans… ».
const quoted = ids => (ids.length > 1 ? `${ids.slice(0, -1).map(q).join(', ')} et ${q(ids[ids.length - 1])}` : q(ids[0]));
function objectOf({ tableId, colIds }, condition) {
  if (tableId === '*') return { object: 'les tables du document', table: 'toutes les tables du document', onDoc: true };
  if (tableId === '*SPECIAL') return { object: 'une fonction spéciale', table: 'une fonction spéciale', special: true };
  if (colIds !== '*')
    return {
      object: `${colIds.length > 1 ? 'les colonnes' : 'la colonne'} ${quoted(colIds)} de ${q(tableId)}${condition ? ` (quand ${condition})` : ''}`,
      onColumns: true,
      table: q(tableId),
    };
  if (condition) return { object: `les lignes de ${q(tableId)} où ${condition}`, onRows: true, table: q(tableId) };
  return { object: `la table ${q(tableId)}`, table: q(tableId) };
}

const listWith = (items, last) =>
  items.length < 3 ? items.join(` ${last} `) : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`;

// Les verbes qui s'accordent avec le sujet (« les éditeurs ne peuvent pas… », « la personne ne peut pas… »).
const AGREEMENT = {
  plural: { noSee: 'ne voient pas', cannot: 'ne peuvent pas', can: 'peuvent', have: 'ont', none: "n'ont", onlySee: 'ne peuvent que' },
  singular: { noSee: 'ne voit pas', cannot: 'ne peut pas', can: 'peut', have: 'a', none: "n'a", onlySee: 'ne peut que' },
};
const CRUD = ['read', 'create', 'update', 'delete'];

// La structure du document, dite à part (« peut changer la structure du document (tables, colonnes, pages) »), ou ''.
const structureText = (set, w) =>
  set.schemaEdit ? `${set.schemaEdit === 'deny' ? w.cannot : w.can} changer la structure du document (tables, colonnes, pages)` : '';

// Les droits sur tout le document : rien de dit (seule la structure), ou tous accordés ou tous refusés, structure comprise ; undefined quand ce n'est pas aussi net.
function documentRights(set, w, structure) {
  const crud = CRUD.map(k => set[k]);
  if (!crud.some(Boolean)) return structure || null;
  if (crud.every(v => v === 'allow') && set.schemaEdit === 'allow') return `${w.have} tous les droits sur le document, structure comprise`;
  if (crud.every(v => v === 'deny') && set.schemaEdit === 'deny') return `${w.none} aucun droit sur le document, structure comprise`;
  return undefined;
}

// Les droits sans nuance : tous accordés, tous refusés, ou la lecture refusée ; undefined quand les droits se partagent.
function sweepingRights(set, target, w, structure) {
  const crud = CRUD.map(k => set[k]);
  const tail = structure ? `, et ${structure}` : '';
  if (crud.every(v => v === 'allow')) return `${w.have} tous les droits sur ${target.object}${tail}`;
  if (crud.every(v => v === 'deny')) return `${w.none} aucun droit sur ${target.object}${tail}`;
  if (set.read === 'deny') return `${w.noSee} ${target.object}${tail}`;
  return undefined;
}

// Ce qui est refusé alors que le reste est permis : « ne peut que voir… » ou « ne peut pas modifier… ni ajouter des lignes à… » ; '' si rien.
function deniedRights(set, target, w) {
  if (set.update === 'deny' && set.create === 'deny' && set.delete === 'deny') return `${w.onlySee} voir ${target.object}`;
  const rowsToo = !target.onColumns; // une règle sur des colonnes ne parle pas d'ajouter ni de supprimer des lignes
  const deny = [];
  if (set.update === 'deny') deny.push(`modifier ${target.object}`);
  if (set.create === 'deny' && rowsToo) deny.push(`ajouter des lignes à ${target.table}`);
  if (set.delete === 'deny' && rowsToo) deny.push(`supprimer des lignes de ${target.table}`);
  return deny.length ? `${w.cannot} ${listWith(deny, 'ni')}` : '';
}

// Ce qui est permis : « peut voir … et modifier … » ; `denied` : la règle retire déjà autre chose, « peut voir » va alors de soi.
function allowedRights(set, target, w, denied) {
  const verbs = [
    ['read', 'voir', target.object],
    ['update', 'modifier', target.object],
    ['create', 'ajouter des lignes à', target.table],
    ['delete', 'supprimer des lignes de', target.table],
  ];
  const allow = verbs.filter(
    ([k]) => set[k] === 'allow' && !(denied && k === 'read') && !(target.onColumns && (k === 'create' || k === 'delete')),
  );
  return allow.length
    ? `${w.can} ${listWith(
        allow.map(([, verb, what]) => `${verb} ${what}`),
        'et',
      )}`
    : '';
}

// Les droits dits à la forme « ne voit pas… », « ne peut pas modifier… », « a tous les droits sur… » : `set` les droits, `target` ce que vise la règle, `plural` l'accord.
function rightsPhrase(set, target, plural) {
  const w = plural ? AGREEMENT.plural : AGREEMENT.singular;
  const structure = structureText(set, w);
  const whole = target.onDoc ? documentRights(set, w, structure) : undefined;
  if (whole !== undefined) return whole;
  const sweeping = sweepingRights(set, target, w, structure);
  if (sweeping !== undefined) return sweeping;
  const denied = deniedRights(set, target, w);
  const said = [denied, allowedRights(set, target, w, Boolean(denied))].filter(Boolean).join(' ; mais ');
  return said ? `${said}${structure ? `, et ${structure}` : ''}` : structure || null;
}

const impersonal = (set, target) => {
  const deny = [
    ['read', 'voir'],
    ['update', 'modifier'],
    ['create', 'ajouter à'],
    ['delete', 'supprimer dans'],
  ]
    .filter(([k]) => set[k] === 'deny')
    .map(([, v]) => v);
  const allow = [
    ['read', 'voir'],
    ['update', 'modifier'],
    ['create', 'ajouter à'],
    ['delete', 'supprimer dans'],
  ]
    .filter(([k]) => set[k] === 'allow')
    .map(([, v]) => v);
  const out = [];
  if (deny.length) out.push(`refuse de ${deny.join(', ')} ${target.object}`);
  if (allow.length) out.push(`autorise à ${allow.join(', ')} ${target.object}`);
  return out.join(' et ');
};

// ---- La phrase -----------------------------------------------------------------------------------------------------------------------------------------------------

// `rule` : { aclFormula, permissionsText } ; `res` : { tableId, colIds } ; `ctx` : { people, words } (`words` : createWords de ref-labels.js, pour dire les colonnes par leur libellé et les références par leur valeur).
// Rend { text, understood } : `understood` est faux quand on n'a pas su dire la règle en entier (le texte le dit alors).
export function ruleSentence(rule, res, { people = null, words = null } = {}) {
  let set;
  try {
    set = parsePermissions(rule.permissionsText);
  } catch (e) {
    return { text: 'Règle que je ne sais pas expliquer : ses droits sont illisibles.', understood: false };
  }
  if (res.tableId === '*SPECIAL') return specialSentence(res, set);
  let tree = null;
  try {
    tree = parseFormula(rule.aclFormula);
  } catch (e) {
    return { text: 'Règle que je ne sais pas expliquer : sa formule est invalide.', understood: false };
  }
  const parts = tree ? conjuncts(tree) : [];
  const userParts = parts.filter(p => !touchesRow(p));
  const rowParts = parts.filter(touchesRow);
  const who = whoParts(userParts, people);
  const condition = rowParts.length ? rowCondition(rowParts.length === 1 ? rowParts[0] : ['And', ...rowParts], wordsOf(res, words)) : '';
  const target = objectOf(res, condition);
  if (!who || (rowParts.length && !condition)) {
    const clause = impersonal(set, objectOf(res, ''));
    return { text: `Règle que je ne sais pas expliquer${clause ? ` : elle ${clause}` : ''} (voir la formule).`, understood: false };
  }
  const subject = whoText(who);
  const predicate = rightsPhrase(set, target, subject.plural);
  if (!predicate) return { text: "Règle sans effet : aucun droit n'est précisé.", understood: true };
  return { text: `${cap(subject.text)} ${predicate}.`, understood: true };
}

// Les mots de la table `res` : libellés des colonnes, valeur des références.
const wordsOf = (res, words) =>
  words ? { colLabels: words.colLabels(res.tableId), ref: (colId, value) => words.refText(res.tableId, colId, value) } : null;

// La condition sur les lignes d'une formule seule, dite avec des mots (« Statut est égal à « Secret » »), pour les pastilles : null si on ne sait pas la dire.
export function rowConditionSentence(formula, res, words = null) {
  let tree;
  try {
    tree = parseFormula(formula);
  } catch (e) {
    return null;
  }
  const rowParts = tree ? conjuncts(tree).filter(touchesRow) : [];
  if (!rowParts.length) return null;
  return rowCondition(rowParts.length === 1 ? rowParts[0] : ['And', ...rowParts], wordsOf(res, words));
}

// La condition entière d'une formule dite avec des mots (« tout le monde sauf les propriétaires quand Statut est égal à « Secret » »), ou null si on ne sait pas la dire en entier.
export function formulaSentence(formula, res, { people = null, words = null } = {}) {
  let tree;
  try {
    tree = parseFormula(formula);
  } catch (e) {
    return null;
  }
  if (!tree) return 'toujours';
  const parts = conjuncts(tree);
  const who = whoParts(
    parts.filter(p => !touchesRow(p)),
    people,
  );
  const rowParts = parts.filter(touchesRow);
  const when = rowParts.length ? rowCondition(rowParts.length === 1 ? rowParts[0] : ['And', ...rowParts], wordsOf(res, words)) : '';
  if (!who || (rowParts.length && !when)) return null;
  return [who.length ? whoText(who).text : '', when].filter(Boolean).join(' quand ');
}

// Les lignes que vise une règle, dites avec des mots (« Statut est « Secret » ») : '' si la règle ne lit pas la ligne, null si on ne sait pas la dire. `colLabels` : { colId: libellé } ;
// `ref(colId, value)` : la valeur d'une référence (js/acl/ref-labels.js), pour dire « Structure est égal à « Direction » » plutôt que « == 2 ».
export function rowConditionText(rule, colLabels = null, ref = null) {
  let tree;
  try {
    tree = parseFormula(rule.aclFormula);
  } catch (e) {
    return null;
  }
  const rowParts = tree ? conjuncts(tree).filter(touchesRow) : [];
  if (!rowParts.length) return '';
  return rowCondition(rowParts.length === 1 ? rowParts[0] : ['And', ...rowParts], colLabels || ref ? { colLabels, ref } : null);
}

function specialSentence(res, set) {
  const names = (res.colIds === '*' ? [] : res.colIds).map(c => SPECIAL[c] || c);
  const what = names.length ? names.join(', ') : 'une fonction spéciale';
  const yes = ['read', 'create', 'update', 'delete'].some(k => set[k] === 'allow');
  return { text: `Règle spéciale : ${yes ? 'autorise à' : 'interdit de'} ${what}.`, understood: true };
}

// Les mots de la partie « qui » d'une formule seule, pour la colonne « Qui » (null si on ne sait pas la dire).
export function whoSentence(formula, people = null) {
  let tree;
  try {
    tree = parseFormula(formula);
  } catch (e) {
    return null;
  }
  if (!tree) return 'tout le monde';
  const parts = whoParts(
    conjuncts(tree).filter(p => !touchesRow(p)),
    people,
  );
  return parts ? whoText(parts).text : null;
}

export { emptySet };
