// Lire la formule d'une règle d'accès et dire « qui » : les personnes que vise la règle (rôles, groupes, adresses, visiteurs sans compte).
// L'arbre vient de formule-parse.js ; les phrases entières sont assemblées par phrase.js.
import { quote } from './wording.js';

const ROLE = { OWNER: ['propriétaires', 'propriétaire'], EDITOR: ['éditeurs', 'éditeur'], VIEWER: ['lecteurs', 'lecteur'] };
export const cap = text => text.charAt(0).toUpperCase() + text.slice(1);

// ---- Lire un arbre -------------------------------------------------------------------------------------------------------------------------------------------------

const isName = (node, name) => Array.isArray(node) && node[0] === 'Name' && node[1] === name;
export const isUserAttr = node => Array.isArray(node) && node[0] === 'Attr' && isName(node[1], 'user');
export const isRec = node => Array.isArray(node) && node[0] === 'Attr' && (isName(node[1], 'rec') || isName(node[1], 'newRec'));
export const lowered = node =>
  Array.isArray(node) && node[0] === 'Call' && Array.isArray(node[1]) && node[1][0] === 'Attr' && node[1][2] === 'lower'
    ? node[1][1]
    : node;
export const touchesRow = node => Array.isArray(node) && (isRec(node) || node.some(touchesRow));
export const conjuncts = node => (Array.isArray(node) && node[0] === 'And' ? node.slice(1).flatMap(conjuncts) : [node]);

// `user.<Attribut>.<Colonne>` (la fiche de la personne dans la table des personnes) : { attr, col }, ou null.
export const personField = node =>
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
export const head = node => (Array.isArray(node) ? node[0] : null);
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
export function whoParts(nodes, people) {
  const parts = nodes.map(node => whoPart(node, people));
  return parts.every(Boolean) && (parts.length === 1 || !parts.some(part => part.any)) ? parts : null;
}

// « A ou B » : les groupes se rejoignent (« les personnes du groupe « A » ou du groupe « B » »), le reste se dit côté par côté.
function anyText(sides) {
  if (sides.every(side => side.group !== undefined))
    return `les personnes ${sides.map(side => `du groupe ${quote(side.group)}`).join(' ou ')}`;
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
export function whoText(parts) {
  const has = key => parts.find(p => p[key] !== undefined);
  if (has('any')) return { text: anyText(has('any').any), plural: true };
  const mods = [];
  if (has('outsider')) mods.push('connectées mais absentes de la table des personnes');
  else if (has('loggedIn')) mods.push('connectées');
  if (has('group')) mods.push(`du groupe ${quote(has('group').group)}`);
  if (has('notGroup')) mods.push(`qui ne sont pas dans le groupe ${quote(has('notGroup').notGroup)}`);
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
