// Les colonnes de « Qui voit quoi » : lesquelles la grille montre, et dans quel ordre. La personne coche les types d'utilisateurs qu'elle veut comparer et range les colonnes
// côte à côte (glisser un en-tête, ou les flèches du menu « Colonnes »). Le choix se garde par identifiant (`owner`, `group:RH`, `person:3`…) : il survit à un groupe ajouté ou retiré,
// et une colonne qu'elle n'a jamais rangée se place après les autres, dans l'ordre d'origine (types d'utilisateurs, puis personnes).

// La grille montre les types d'utilisateurs, et les personnes (les premières) si on le demande : au-delà, la grille deviendrait trop large pour se lire.
export const MATRIX_PEOPLE = 30;

// Les colonnes possibles dans l'ordre choisi, chacune avec `on` (cochée ou non). `order` : les identifiants dans l'ordre rangé ; `off` : ceux qui sont décochés.
// `peopleTotal` : combien de personnes la table en compte ; `peopleShown` : combien sont proposées (les premières seulement).
export function arrangeColumns(list, { order = [], off = [], withPeople = false, max = MATRIX_PEOPLE } = {}) {
  const types = list.filter(s => s.group !== 'person');
  const people = list.filter(s => s.group === 'person');
  const offered = [...types, ...(withPeople ? people.slice(0, max) : [])];
  const rank = new Map(order.map((id, i) => [id, i]));
  const placed = offered.filter(s => rank.has(s.id)).sort((a, b) => rank.get(a.id) - rank.get(b.id));
  const unplaced = offered.filter(s => !rank.has(s.id));
  const unchecked = new Set(off);
  return {
    columns: [...placed, ...unplaced].map(s => ({ ...s, on: !unchecked.has(s.id) })),
    peopleTotal: people.length,
    peopleShown: withPeople ? Math.min(people.length, max) : 0,
  };
}

// Les identifiants avec `id` avancé ou reculé de `by` places (négatif : vers la gauche) ; sans effet au bout de la liste.
export function movedBy(ids, id, by) {
  const from = ids.indexOf(id);
  const to = Math.min(ids.length - 1, Math.max(0, from + by));
  if (from < 0 || to === from) return ids;
  const next = ids.filter(x => x !== id);
  next.splice(to, 0, id);
  return next;
}

// Les identifiants avec `id` posé juste avant (ou juste après, si `after`) `targetId` : ce que fait un en-tête lâché sur un autre.
export function movedNear(ids, id, targetId, after = false) {
  if (id === targetId || !ids.includes(id) || !ids.includes(targetId)) return ids;
  const next = ids.filter(x => x !== id);
  next.splice(next.indexOf(targetId) + (after ? 1 : 0), 0, id);
  return next;
}

// Cocher ou décocher `id` : la liste des décochés change, sauf si la dernière colonne cochée allait disparaître (une grille sans colonne ne dit rien).
export function toggledOff(off, columns, id, on) {
  const set = new Set(off);
  if (on) set.delete(id);
  else if (columns.filter(c => c.on && c.id !== id).length > 0) set.add(id);
  return [...set];
}
