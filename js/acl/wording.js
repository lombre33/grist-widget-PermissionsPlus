// Les petits mots du français que les phrases du widget ont en commun : le pluriel, les guillemets, les énumérations.
// Rien d'autre ici : pas de règle, pas de document, pas de DOM.

// « 1 ligne », « 3 lignes » : le nombre et le mot accordé.
export const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

export const quote = text => `« ${text} »`;
export const quoted = names => names.map(quote);

// « a, b et c » (ou « a, b ni c » pour une négation) ; un seul élément se dit tel quel.
export function listed(items, joiner = 'et') {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${joiner} ${items[items.length - 1]}`;
}

// « la colonne « A » », « les colonnes « A » et « B » ».
export const columnsPhrase = names => `${names.length > 1 ? 'les colonnes' : 'la colonne'} ${listed(quoted(names))}`;

// Un texte coupé à `size` caractères au plus, avec « … » quand il a été raccourci.
export const clip = (text, size) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);
