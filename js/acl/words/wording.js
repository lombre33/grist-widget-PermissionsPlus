// Les petits mots du français que les phrases du widget ont en commun : le pluriel, les guillemets, les énumérations.
// Rien d'autre ici : pas de règle, pas de document, pas de DOM.
import { parsePermissions } from '../rules/permissions.js';

// « 1 ligne », « 3 lignes » : le nombre et le mot accordé.
export const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

// Ce que fait « Enregistrer » dans la fenêtre des personnes d'un groupe : « 2 personnes ajoutées, 1 personne retirée ».
export const membersSummary = (added, removed) =>
  [added && plural(added, 'personne ajoutée', 'personnes ajoutées'), removed && plural(removed, 'personne retirée', 'personnes retirées')]
    .filter(Boolean)
    .join(', ');

// Une table plus longue que ce que le widget lit : « les 2000 premières lignes sur 30000 » (les nombres s'écrivent partout sans séparateur).
export const firstRows = (read, total) => `les ${read} premières lignes sur ${total}`;

// Les tables plus longues que ce que le widget lit (`totals` : nom → vrai nombre de lignes) : leurs lignes sont comptées sur les premières seulement. Vide quand il n'y en a pas.
export const partialTablesText = (totals, limit) => {
  const list = [...totals].map(([id, total]) => `« ${id} » (${firstRows(limit, total)})`);
  return list.length ? `Tables lues en partie, leurs lignes sont comptées sur les premières seulement : ${list.join(', ')}.` : '';
};

export const quote = text => `« ${text} »`;

// Une phrase dont les guillemets français tiennent à leur mot (espaces insécables) : un titre ne se coupe pas entre « et le nom.
export const tight = text => text.replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»');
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

// Les règles dites avec des mots : ce que le brouillon contient et ce que le document contient déjà.
// Tout est en français pour l'instant ; les textes restent ici, à un seul endroit, pour la traduction.
function groupName(value, people) {
  const found = people && people.groups && people.groups.find(g => String(g.value) === String(value));
  return found ? found.label : String(value);
}

export function audienceLabel(audience, people) {
  switch (audience.kind) {
    case 'all':
      return 'tout le monde (sauf les propriétaires)';
    case 'anon':
      return 'les personnes non connectées';
    case 'outsider':
      return 'les personnes connectées mais absentes de la table des personnes';
    case 'group':
      return `le groupe « ${groupName(audience.value, people)} »`;
    case 'notgroup':
      return `tous sauf le groupe « ${groupName(audience.value, people)} »`;
    case 'email':
      return audience.value;
    case 'role':
      return audience.value === 'editors' ? 'les éditeurs' : 'les lecteurs';
    default:
      return '?';
  }
}

const SCOPE = {
  table: c => `la table « ${c.tableId} »`,
  column: c => `la colonne « ${c.colId} » de « ${c.tableId} »`,
  rows: c => `des lignes de « ${c.tableId} »`,
};

// `said.who` : le public déjà dit en mots (une règle écrite à la main, dont le public n'est pas un de ceux du widget), à la place du public du choix.
export function choiceLabel(choice, people, said = {}) {
  const what = SCOPE[choice.scope](choice);
  const who = said.who || audienceLabel(choice.audience, people);
  // Des lignes se disent par leur condition ; une colonne sous condition, par les lignes où elle s'applique (« sur les lignes où Statut est égal à « Secret » »).
  const cond = !choice.conditionText
    ? ''
    : choice.scope === 'rows'
      ? ` (${choice.conditionText})`
      : choice.scope === 'column'
        ? ` (sur les lignes où ${choice.conditionText})`
        : '';
  const sentence =
    {
      hide: `Masquer ${what}${cond}`,
      readonly: `Mettre en lecture seule ${what}${cond}`,
      nocreate: `Empêcher d'ajouter des lignes dans ${what}`,
      noupdate: `Empêcher de modifier ${what}${cond}`,
      nodelete: choice.scope === 'rows' ? `Empêcher de supprimer ${what}${cond}` : `Empêcher de supprimer des lignes de ${what}`,
      // « Rien sauf ça » : le droit n'existe qu'ici ; `rest` est le refus du même droit pour tout le reste de la table, posé en même temps.
      onlyread: `Ne laisser voir que ${what}${cond}`,
      onlyupdate: `Ne laisser modifier que ${what}${cond}`,
      onlydelete: `Ne laisser supprimer que ${what}${cond}`,
      rest: `Rien d'autre sur ${what}`,
    }[choice.effect] || `${choice.effect} ${what}`;
  return `${sentence} pour ${who}`;
}

// Les droits d'une règle existante : « ne peuvent pas lire », « peuvent modifier »…
const VERBS = { read: 'lire', create: 'ajouter', update: 'modifier', delete: 'supprimer', schemaEdit: 'changer la structure' };
export function permissionsLabel(text) {
  let set;
  try {
    set = parsePermissions(text);
  } catch (e) {
    return text;
  }
  const yes = Object.keys(VERBS)
    .filter(k => set[k] === 'allow')
    .map(k => VERBS[k]);
  const no = Object.keys(VERBS)
    .filter(k => set[k] === 'deny')
    .map(k => VERBS[k]);
  const out = [];
  if (no.length) out.push(`ne peuvent pas ${no.join(', ')}`);
  if (yes.length) out.push(`peuvent ${yes.join(', ')}`);
  return out.join(' ; ') || 'aucun droit précisé';
}
