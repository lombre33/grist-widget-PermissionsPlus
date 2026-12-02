// Les motifs risqués qu'on repère dans l'arbre d'une formule de règle (arbre de formula-parse.js : ['Eq', a, b], ['Attr', objet, nom], ['Name', nom], ['Const', valeur]…).
// Chaque fonction lit l'arbre sans rien changer et rend ce qu'elle a trouvé ; la relecture de sécurité (lint.js) en fait des points.

// Les champs de `user` que Grist connaît ; tout autre nom doit être un attribut déclaré (« Propriétés de l'utilisateur »).
const USER_FIELDS = ['Access', 'Email', 'Name', 'UserID', 'UserRef', 'IsLoggedIn', 'SessionID', 'ShareRef', 'LinkKey', 'Origin', 'Type'];

const nodes = tree => (Array.isArray(tree) ? tree.slice(1).filter(Array.isArray) : []);
const isName = (n, ...names) => Array.isArray(n) && n[0] === 'Name' && names.includes(n[1]);
const isRec = n => Array.isArray(n) && n[0] === 'Attr' && isName(n[1], 'rec', 'newRec');
const isUserField = (n, ...fields) =>
  Array.isArray(n) && n[0] === 'Attr' && isName(n[1], 'user') && (!fields.length || fields.includes(n[2]));
const isConst = (n, value) => Array.isArray(n) && n[0] === 'Const' && (value === undefined || n[1] === value);
const isViewer = n => isConst(n, 'viewers') || isName(n, 'VIEWER');

// `x.lower()` et `x.upper()` valent x pour savoir si une valeur peut être vide.
const unwrap = n =>
  Array.isArray(n) && n[0] === 'Call' && Array.isArray(n[1]) && n[1][0] === 'Attr' && ['lower', 'upper'].includes(n[1][2]) ? n[1][1] : n;
const keyOf = n => JSON.stringify(unwrap(n));
export const dotted = n => (n[0] === 'Attr' ? `${dotted(n[1])}.${n[2]}` : n[1]);

// « La personne » : un champ de sa fiche dans la table des personnes (`user.Personne.Service`), pas un champ de `user` lui-même.
function isPersonField(n, attrs) {
  const u = unwrap(n);
  return Array.isArray(u) && u[0] === 'Attr' && Array.isArray(u[1]) && u[1][0] === 'Attr' && isName(u[1][1], 'user') && attrs.has(u[1][2]);
}

// La valeur testée par un terme d'un « et » qui l'écarte quand elle est vide : `x`, `x is not None`, `x != ""`.
function guardedBy(term) {
  if (!Array.isArray(term)) return null;
  if (term[0] === 'Attr' || term[0] === 'Call') return keyOf(term);
  if (term[0] === 'IsNot' && isConst(term[2], null)) return keyOf(term[1]);
  if (term[0] === 'NotEq' && [null, '', 0].some(v => isConst(term[2], v))) return keyOf(term[1]);
  return null;
}

// Parcourt l'arbre en profondeur et appelle `onNode(node)` sur chaque nœud.
function walk(tree, onNode) {
  const visit = node => {
    if (!Array.isArray(node)) return;
    onNode(node);
    nodes(node).forEach(visit);
  };
  visit(tree);
}

// Les comparaisons `ligne == personne` qu'aucun terme voisin n'écarte quand l'une des deux valeurs est vide : [{ rec: colonne, person: arbre }].
export function emptyComparisons(tree, attrs) {
  const found = [];
  const visit = (node, guards) => {
    if (!Array.isArray(node)) return;
    if (node[0] === 'And') {
      const own = new Set([...guards, ...nodes(node).map(guardedBy).filter(Boolean)]);
      nodes(node).forEach(term => visit(term, own));
      return;
    }
    if (node[0] === 'Eq') {
      const [, a, b] = node;
      const [recSide, personSide] = isRec(unwrap(a)) ? [unwrap(a), b] : [unwrap(b), a];
      const mixed = isRec(recSide) && isPersonField(personSide, attrs);
      if (mixed && !guards.has(keyOf(a)) && !guards.has(keyOf(b))) found.push({ rec: recSide[2], person: unwrap(personSide) });
    }
    nodes(node).forEach(child => visit(child, guards));
  };
  visit(tree, new Set());
  return found;
}

// Les attributs de `user` qui n'existent pas (`user.Acces`) ou la colonne d'une fiche de personne qui n'existe pas : Grist les lit « vide », la condition est alors fausse sans bruit.
export function unknownNames(tree, attrs, columnsOf) {
  const found = [];
  walk(tree, node => {
    if (node[0] !== 'Attr') return;
    if (isName(node[1], 'user') && !USER_FIELDS.includes(node[2]) && !attrs.has(node[2])) found.push(`user.${node[2]}`);
    if (isUserField(node[1]) && attrs.has(node[1][2])) {
      const columns = columnsOf(node[1][2]);
      if (columns && !columns.includes(node[2]) && !['id', 'get'].includes(node[2])) found.push(`user.${node[1][2]}.${node[2]}`);
    }
  });
  return [...new Set(found)];
}

// `x in "texte"` teste une partie du texte, pas l'égalité : `"a@x.fr" in "ba@x.fr"` est vrai.
export function substringTests(tree, typeOf) {
  const found = [];
  walk(tree, node => {
    if (node[0] !== 'In' && node[0] !== 'NotIn') return;
    const right = node[2];
    if (isConst(right) && typeof right[1] === 'string') found.push(JSON.stringify(right[1]));
    else if (isRec(right) && typeOf(right[2]) === 'Text') found.push(`rec.${right[2]}`);
  });
  return found;
}

// La règle ne vise que les lecteurs : `user.Access == VIEWER` ou `user.Access in [VIEWER]`.
export function targetsViewers(tree) {
  if (!Array.isArray(tree)) return false;
  if (tree[0] === 'Eq') return isUserField(tree[1], 'Access') && isViewer(tree[2]);
  if (tree[0] === 'In')
    return isUserField(tree[1], 'Access') && Array.isArray(tree[2]) && tree[2][0] === 'List' && nodes(tree[2]).every(isViewer);
  return false;
}

// La formule lit-elle l'attribut `user.<name>.…` (une table des personnes reliée) ?
export function readsUserAttribute(tree, name) {
  let found = false;
  walk(tree, node => {
    if (node[0] === 'Attr' && isUserField(node[1]) && node[1][2] === name) found = true;
  });
  return found;
}
