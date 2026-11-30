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
const lowered = node => (Array.isArray(node) && node[0] === 'Call' && Array.isArray(node[1]) && node[1][0] === 'Attr' && node[1][2] === 'lower' ? node[1][1] : node);
const touchesRow = node => Array.isArray(node) && (isRec(node) || node.some(touchesRow));
const conjuncts = node => (Array.isArray(node) && node[0] === 'And' ? node.slice(1).flatMap(conjuncts) : [node]);

// `user.<Attribut>.<Colonne>` (la fiche de la personne dans la table des personnes) : { attr, col }, ou null.
const personField = node => (Array.isArray(node) && node[0] === 'Attr' && isUserAttr(node[1]) && !['Access', 'Email', 'IsLoggedIn', 'Name', 'UserID', 'LinkKey', 'Origin'].includes(node[1][2]) ? { attr: node[1][2], col: node[2] } : null);
const roleNames = node => {
  if (isName(node, 'OWNER') || isName(node, 'EDITOR') || isName(node, 'VIEWER')) return [node[1]];
  if (Array.isArray(node) && node[0] === 'List' && node.slice(1).every(n => ROLE[n[1]] && isName(n, n[1]))) return node.slice(1).map(n => n[1]);
  return null;
};

// ---- Qui -----------------------------------------------------------------------------------------------------------------------------------------------------------

const groupLabel = (value, people) => {
  const found = people && (people.groups || []).find(g => String(g.value) === String(value));
  return found ? found.label : String(value);
};

// Un morceau de la partie « qui » : { access?, notOwner?, loggedIn?, anon?, email?, group?, notGroup?, outsider? }, ou null si on ne sait pas le dire.
function whoPart(node, people) {
  const not = Array.isArray(node) && node[0] === 'Not' ? node[1] : null;
  if (Array.isArray(node) && node[0] === 'Attr' && isName(node[1], 'user') && node[2] === 'IsLoggedIn') return { loggedIn: true };
  if (not && isUserAttr(not) && not[2] === 'IsLoggedIn') return { anon: true };
  if (Array.isArray(node) && ['Eq', 'NotEq', 'In', 'NotIn'].includes(node[0])) return accessPart(node) || emailPart(node) || groupPart(node, people) || outsiderPart(node);
  if (not && Array.isArray(not) && ['In', 'Eq'].includes(not[0])) {
    const inner = groupPart(not, people);
    return inner && inner.group !== undefined ? { notGroup: inner.group } : null;
  }
  if (Array.isArray(node) && node[0] === 'Is') return outsiderPart(node);
  return null;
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
  if (isUserAttr(mine) && mine[2] === 'Email' && Array.isArray(right) && right[0] === 'Const') return { email: String(right[1]).toLowerCase() };
  return null;
}

function groupPart(node, people) {
  const [op, left, right] = node;
  if (op === 'Eq' && personField(left) && Array.isArray(right) && right[0] === 'Const') return { group: groupLabel(right[1], people) };
  if (op === 'In' && Array.isArray(left) && left[0] === 'Const' && personField(right)) return { group: groupLabel(left[1], people) };
  return null;
}

// `user.Personne.Email is None` : connectée mais absente de la table des personnes.
const outsiderPart = node => (Array.isArray(node) && node[0] === 'Is' && personField(node[1]) && Array.isArray(node[2]) && node[2][1] === null ? { outsider: true } : null);

// La partie « qui » : { text, plural } ; `parts` : les morceaux reconnus. « Tout le monde » et « toute personne qui… » s'accordent au singulier.
function whoText(parts) {
  const has = key => parts.find(p => p[key] !== undefined);
  const mods = [];
  if (has('outsider')) mods.push('connectées mais absentes de la table des personnes');
  else if (has('loggedIn')) mods.push('connectées');
  if (has('group')) mods.push(`du groupe ${q(has('group').group)}`);
  if (has('notGroup')) mods.push(`qui ne sont pas dans le groupe ${q(has('notGroup').notGroup)}`);
  if (has('email')) return { text: `la personne ${has('email').email}`, plural: false };
  if (has('anon')) return { text: 'les visiteurs sans compte', plural: true };
  const roles = has('access');
  if (roles) return { text: `les ${roles.access.map(r => ROLE[r][0]).join(' et les ')}${mods.length ? ` ${mods.join(', ')}` : ''}`, plural: true };
  const notAccess = has('notAccess');
  if (notAccess) return { text: `toute personne qui n'est pas ${notAccess.notAccess.map(r => ROLE[r][1]).join(' ni ')}${mods.length ? `, ${mods.join(', ')}` : ''}`, plural: false };
  if (mods.length) return { text: `les personnes ${mods.join(', ')}`, plural: true };
  return { text: has('notOwner') ? 'tout le monde sauf les propriétaires' : 'tout le monde', plural: false };
}

// ---- Quand : la condition sur la ligne ------------------------------------------------------------------------------------------------------------------------------

const COMPARE = { Eq: 'est égal à', NotEq: 'est différent de', Lt: 'est inférieur à', LtE: 'est au plus', Gt: 'est supérieur à', GtE: 'est au moins' };
const NEGATE = { In: 'NotIn', NotIn: 'In', Eq: 'NotEq', NotEq: 'Eq', Is: 'IsNot', IsNot: 'Is' };
const SWAP = { Lt: 'Gt', LtE: 'GtE', Gt: 'Lt', GtE: 'LtE', Eq: 'Eq', NotEq: 'NotEq' };
// `cx` : { colLabels?, ref? } : les libellés des colonnes de la table visée et, pour une colonne Référence, `ref(colId, numéro)` qui dit la valeur de la fiche (voir ref-labels.js).
const colName = (node, cx) => { const id = node[2]; return id === 'id' ? 'le numéro de ligne' : ((cx && cx.colLabels && cx.colLabels[id]) || id); };
const constText = node => (node[1] === null ? 'vide' : typeof node[1] === 'string' ? q(node[1]) : String(node[1]));
// La valeur comparée à une colonne : pour une référence, la valeur de la fiche désignée plutôt que son numéro.
const valueText = (colNode, node, cx) => { const said = cx && cx.ref && colNode[2] !== 'id' ? cx.ref(colNode[2], node[1]) : null; return said ?? constText(node); };
const isMeEmail = node => { const n = lowered(node); return isUserAttr(n) && n[2] === 'Email'; };
const isMeId = node => { const f = personField(node); return Boolean(f) && f.col === 'id'; };

// Une comparaison ou un test sur la ligne, dit avec des mots ; null si on ne sait pas.
function rowTest(node, cx) {
  if (!Array.isArray(node)) return null;
  const [op, a, b] = node;
  if (isRec(node)) return `${colName(node, cx)} est rempli`;
  if (op === 'Not' && isRec(a)) return `${colName(a, cx)} est vide`;
  if (op === 'Not' && Array.isArray(a) && NEGATE[a[0]]) return rowTest([NEGATE[a[0]], a[1], a[2]], cx);
  if ((op === 'Is' || op === 'IsNot') && isRec(a) && Array.isArray(b) && b[0] === 'Const' && b[1] === null) return `${colName(a, cx)} ${op === 'Is' ? 'est vide' : 'est rempli'}`;
  if (COMPARE[op]) return compareText(op, a, b, cx);
  if (op === 'In' || op === 'NotIn') return membershipText(op, a, b, cx);
  return null;
}

function compareText(op, a, b, cx) {
  if (isRec(a) && isMeEmail(b)) return `${colName(a, cx)} ${op === 'Eq' ? 'est l\'adresse de la personne connectée' : 'n\'est pas l\'adresse de la personne connectée'}`;
  if (isRec(lowered(a)) && isMeEmail(b)) return compareText(op, lowered(a), b, cx);
  if (isRec(a) && isMeId(b)) return `${colName(a, cx)} ${op === 'Eq' ? 'désigne la personne connectée' : 'ne désigne pas la personne connectée'}`;
  if (isRec(a) && Array.isArray(b) && b[0] === 'Const') return `${colName(a, cx)} ${COMPARE[op]} ${valueText(a, b, cx)}`;
  if (isRec(b) && Array.isArray(a) && a[0] === 'Const') return compareText(SWAP[op], b, a, cx);
  if (isRec(a) && isRec(b)) return `${colName(a, cx)} ${COMPARE[op]} ${colName(b, cx)}`;
  return null;
}

function membershipText(op, a, b, cx) {
  const negative = op === 'NotIn';
  if (Array.isArray(a) && a[0] === 'Const' && isRec(b)) return `${colName(b, cx)} ${negative ? 'ne contient pas' : 'contient'} ${valueText(b, a, cx)}`;
  if (isMeId(a) && isRec(b)) return `${colName(b, cx)} ${negative ? 'ne contient pas' : 'contient'} la personne connectée`;
  if (isRec(a) && Array.isArray(b) && b[0] === 'List' && b.slice(1).every(n => n[0] === 'Const')) return `${colName(a, cx)} ${negative ? 'n\'est aucune de ces valeurs' : 'est l\'une de ces valeurs'} : ${b.slice(1).map(n => valueText(a, n, cx)).join(', ')}`;
  return null;
}

// Un « ou » de conditions : « A ou B » ; null si l'un des termes est inconnu.
function rowCondition(node, cx) {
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

const SPECIAL = { SeeAccessRules: 'voir les règles d\'accès', FullCopies: 'copier le document en entier', AccessRules: 'changer les règles d\'accès' };

// Ce que la règle vise : { object, table, onDoc?, onRows?, onColumns? } ; `table` : comment nommer la table pour « ajouter à… » et « supprimer dans… ».
const quoted = ids => (ids.length > 1 ? `${ids.slice(0, -1).map(q).join(', ')} et ${q(ids[ids.length - 1])}` : q(ids[0]));
function objectOf({ tableId, colIds }, condition) {
  if (tableId === '*') return { object: 'les tables du document', table: 'toutes les tables du document', onDoc: true };
  if (tableId === '*SPECIAL') return { object: 'une fonction spéciale', table: 'une fonction spéciale', special: true };
  if (colIds !== '*') return { object: `${colIds.length > 1 ? 'les colonnes' : 'la colonne'} ${quoted(colIds)} de ${q(tableId)}${condition ? ` (quand ${condition})` : ''}`, onColumns: true, table: q(tableId) };
  if (condition) return { object: `les lignes de ${q(tableId)} où ${condition}`, onRows: true, table: q(tableId) };
  return { object: `la table ${q(tableId)}`, table: q(tableId) };
}

const listWith = (items, last) => (items.length < 3 ? items.join(` ${last} `) : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`);

// Les droits dits à la forme « ne voit pas… », « ne peut pas modifier… », « a tous les droits sur… » : `set` les droits, `target` ce que vise la règle, `plural` l'accord.
function rightsPhrase(set, target, plural) {
  const [noSee, cannot] = plural ? ['ne voient pas', 'ne peuvent pas'] : ['ne voit pas', 'ne peut pas'];
  const [can, have] = plural ? ['peuvent', 'ont'] : ['peut', 'a'];
  const crud = ['read', 'create', 'update', 'delete'].map(k => set[k]);
  const structure = set.schemaEdit ? `${set.schemaEdit === 'deny' ? cannot : can} changer la structure du document (tables, colonnes, pages)` : '';
  if (target.onDoc && !crud.some(Boolean)) return structure || null;
  if (target.onDoc && crud.every(v => v === 'allow') && set.schemaEdit === 'allow') return `${have} tous les droits sur le document, structure comprise`;
  if (target.onDoc && crud.every(v => v === 'deny') && set.schemaEdit === 'deny') return `${plural ? 'n\'ont' : 'n\'a'} aucun droit sur le document, structure comprise`;
  if (crud.every(v => v === 'allow')) return `${have} tous les droits sur ${target.object}${structure ? `, et ${structure}` : ''}`;
  if (crud.every(v => v === 'deny')) return `${plural ? 'n\'ont' : 'n\'a'} aucun droit sur ${target.object}${structure ? `, et ${structure}` : ''}`;
  if (set.read === 'deny') return `${noSee} ${target.object}${structure ? `, et ${structure}` : ''}`;
  const out = [];
  if (set.update === 'deny' && set.create === 'deny' && set.delete === 'deny') out.push(`${plural ? 'ne peuvent que' : 'ne peut que'} voir ${target.object}`);
  else {
    const deny = [];
    if (set.update === 'deny') deny.push(`modifier ${target.object}`);
    if (set.create === 'deny' && !target.onColumns) deny.push(`ajouter des lignes à ${target.table}`);
    if (set.delete === 'deny' && !target.onColumns) deny.push(`supprimer des lignes de ${target.table}`);
    if (deny.length) out.push(`${cannot} ${listWith(deny, 'ni')}`);
  }
  const denied = out.length > 0; // « peuvent voir » va de soi quand la règle retire autre chose
  const allow = [['read', 'voir', target.object], ['update', 'modifier', target.object], ['create', 'ajouter des lignes à', target.table], ['delete', 'supprimer des lignes de', target.table]]
    .filter(([k]) => set[k] === 'allow' && !(denied && k === 'read') && !(target.onColumns && (k === 'create' || k === 'delete')));
  if (allow.length) out.push(`${can} ${listWith(allow.map(([, verb, what]) => `${verb} ${what}`), 'et')}`);
  const said = out.join(' ; mais ');
  return said ? `${said}${structure ? `, et ${structure}` : ''}` : structure || null;
}

const impersonal = (set, target) => {
  const deny = [['read', 'voir'], ['update', 'modifier'], ['create', 'ajouter à'], ['delete', 'supprimer dans']].filter(([k]) => set[k] === 'deny').map(([, v]) => v);
  const allow = [['read', 'voir'], ['update', 'modifier'], ['create', 'ajouter à'], ['delete', 'supprimer dans']].filter(([k]) => set[k] === 'allow').map(([, v]) => v);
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
  try { set = parsePermissions(rule.permissionsText); } catch (e) { return { text: 'Règle que je ne sais pas expliquer : ses droits sont illisibles.', understood: false }; }
  if (res.tableId === '*SPECIAL') return specialSentence(res, set);
  let tree = null;
  try { tree = parseFormula(rule.aclFormula); } catch (e) { return { text: 'Règle que je ne sais pas expliquer : sa formule est invalide.', understood: false }; }
  const parts = tree ? conjuncts(tree) : [];
  const userParts = parts.filter(p => !touchesRow(p));
  const rowParts = parts.filter(touchesRow);
  const who = userParts.map(p => whoPart(p, people));
  const condition = rowParts.length ? rowCondition(rowParts.length === 1 ? rowParts[0] : ['And', ...rowParts], wordsOf(res, words)) : '';
  const target = objectOf(res, condition);
  if (who.some(w => !w) || (rowParts.length && !condition)) {
    const clause = impersonal(set, objectOf(res, ''));
    return { text: `Règle que je ne sais pas expliquer${clause ? ` : elle ${clause}` : ''} (voir la formule).`, understood: false };
  }
  const subject = whoText(who);
  const predicate = rightsPhrase(set, target, subject.plural);
  if (!predicate) return { text: 'Règle sans effet : aucun droit n\'est précisé.', understood: true };
  return { text: `${cap(subject.text)} ${predicate}.`, understood: true };
}

// Les mots de la table `res` : libellés des colonnes, valeur des références.
const wordsOf = (res, words) => (words ? { colLabels: words.colLabels(res.tableId), ref: (colId, value) => words.refText(res.tableId, colId, value) } : null);

// La condition sur les lignes d'une formule seule, dite avec des mots (« Statut est égal à « Secret » »), pour les pastilles : null si on ne sait pas la dire.
export function rowConditionSentence(formula, res, words = null) {
  let tree;
  try { tree = parseFormula(formula); } catch (e) { return null; }
  const rowParts = tree ? conjuncts(tree).filter(touchesRow) : [];
  if (!rowParts.length) return null;
  return rowCondition(rowParts.length === 1 ? rowParts[0] : ['And', ...rowParts], wordsOf(res, words));
}

// La condition entière d'une formule dite avec des mots (« tout le monde sauf les propriétaires quand Statut est égal à « Secret » »), ou null si on ne sait pas la dire en entier.
export function formulaSentence(formula, res, { people = null, words = null } = {}) {
  let tree;
  try { tree = parseFormula(formula); } catch (e) { return null; }
  if (!tree) return 'toujours';
  const parts = conjuncts(tree);
  const who = parts.filter(p => !touchesRow(p)).map(p => whoPart(p, people));
  const rowParts = parts.filter(touchesRow);
  const when = rowParts.length ? rowCondition(rowParts.length === 1 ? rowParts[0] : ['And', ...rowParts], wordsOf(res, words)) : '';
  if (who.some(w => !w) || (rowParts.length && !when)) return null;
  return [who.length ? whoText(who).text : '', when].filter(Boolean).join(' quand ');
}

// Les lignes que vise une règle, dites avec des mots (« Statut est « Secret » ») : '' si la règle ne lit pas la ligne, null si on ne sait pas la dire. `colLabels` : { colId: libellé } ;
// `ref(colId, value)` : la valeur d'une référence (js/acl/ref-labels.js), pour dire « Structure est égal à « Direction » » plutôt que « == 2 ».
export function rowConditionText(rule, colLabels = null, ref = null) {
  let tree;
  try { tree = parseFormula(rule.aclFormula); } catch (e) { return null; }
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
  try { tree = parseFormula(formula); } catch (e) { return null; }
  if (!tree) return 'tout le monde';
  const parts = conjuncts(tree).filter(p => !touchesRow(p)).map(p => whoPart(p, people));
  return parts.every(Boolean) ? whoText(parts).text : null;
}

export { emptySet };
