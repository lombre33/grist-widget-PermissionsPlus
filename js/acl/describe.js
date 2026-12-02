// Les règles dites avec des mots : ce que le brouillon contient et ce que le document contient déjà.
// Tout est en français pour l'instant ; les textes restent ici, à un seul endroit, pour la traduction.
import { parsePermissions } from './permissions.js';

export function groupName(value, people) {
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

export function choiceLabel(choice, people) {
  const what = SCOPE[choice.scope](choice);
  const who = audienceLabel(choice.audience, people);
  const cond = choice.scope === 'rows' && choice.conditionText ? ` (${choice.conditionText})` : '';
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
