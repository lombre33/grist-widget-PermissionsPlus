// Un calcul gardé tant que ce dont il dépend ne change pas. La page se redessine à chaque geste (ouvrir un panneau, replier une zone, poser une pastille de survol…), et la simulation comme la
// relecture de sécurité relisent toutes les règles pour toutes les tables : sur un document chargé (des centaines de règles, des dizaines de tables), c'est de l'ordre de la demi-seconde,
// que rien de ce geste ne change. Rien ne se recalcule donc que si la clé change ; un calcul qui échoue n'est jamais gardé.
const ids = new WeakMap();
let issued = 0;

// Un numéro pour un objet : deux objets ont le même numéro si et seulement si ce sont les mêmes.
export function idOf(value) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return String(value);
  if (!ids.has(value)) ids.set(value, ++issued);
  return `#${ids.get(value)}`;
}

// Les lignes lues, une liste par table (une liste lue n'est jamais modifiée : on la relit en entier, voir store-load.js).
export const rowsKey = rows => [...rows].map(([tableId, list]) => `${tableId}:${idOf(list)}`).join(',');

// Ce dont dépendent la simulation et la relecture : les règles, le schéma, le lien et les réglages du document (remplacés d'un bloc à chaque lecture : comparés par identité), les lignes lues,
// et le brouillon (modifié en place : comparé par son contenu). `draft` : un autre brouillon que celui de la personne, pour dire ce qu'un geste changerait.
export function documentKey(state, draft = state.draft) {
  return [
    idOf(state.model),
    idOf(state.schema),
    idOf(state.link),
    idOf(state.docSettings),
    state.groupsColId,
    state.role,
    state.publicAccess,
    JSON.stringify(state.draft),
    draft === state.draft ? '' : JSON.stringify(draft),
    rowsKey(state.rows),
  ].join('\u0001');
}

// La simulation dépend en plus du type d'utilisateur regardé (modifié en place lui aussi : comparé par son contenu) ; la relecture, non : elle regarde chaque type à son tour.
export const inputsKey = (state, draft = state.draft) => `${documentKey(state, draft)}\u0001${JSON.stringify(state.persona)}`;

// `keyOf(...args)` dit ce dont le calcul dépend (voir `inputsKey`) ; `size` : combien de résultats on garde (un par brouillon essayé, du plus récent au plus ancien).
export function memoized(keyOf, compute, size = 1) {
  const kept = new Map();
  return (...args) => {
    const key = keyOf(...args);
    if (kept.has(key)) {
      const result = kept.get(key);
      kept.delete(key); // le plus récemment lu passe en dernier : c'est le plus ancien qui part
      kept.set(key, result);
      return result;
    }
    const result = compute(...args);
    kept.set(key, result);
    if (kept.size > size) kept.delete(kept.keys().next().value);
    return result;
  };
}
