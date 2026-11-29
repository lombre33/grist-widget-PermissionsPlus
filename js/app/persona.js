// Le type d'utilisateur qu'on regarde : un seul choix, tout en haut. Ce type est aussi le public des règles que les icônes posent :
// regarder le document comme le groupe « Stagiaires », puis cliquer sur « masquer », pose une règle pour ce groupe.
import { groupCell } from './people-setup.js';

export const DEFAULT_PERSONA = { kind: 'all', role: 'editors' };

const ROLE_WORD = { editors: 'éditeur', viewers: 'lecteur' };

// Les choix de la liste « Voir en tant que ». `people` : voir store.people() (null tant qu'aucune table de personnes n'est reliée).
export function personaOptions(people) {
  const out = [
    { group: null, value: 'all', label: 'Tout le monde (sauf les propriétaires)' },
    { group: null, value: 'anon', label: 'Une personne non connectée' },
  ];
  if (people) {
    out.push({ group: null, value: 'outsider', label: 'Une personne connectée mais absente de la table des personnes' });
    for (const g of people.groups) out.push({ group: 'Un groupe', value: `group:${g.value}`, label: g.label });
  }
  out.push({ group: 'Selon le rôle dans le document', value: 'role:editors', label: 'Les éditeurs' });
  out.push({ group: 'Selon le rôle dans le document', value: 'role:viewers', label: 'Les lecteurs' });
  if (people) for (const r of people.rows) out.push({ group: 'Une personne précise', value: `person:${r.id}`, label: String(r.values[people.lookupColId] || `#${r.id}`) });
  out.push({ group: null, value: 'email', label: 'Une autre adresse e-mail…' });
  out.push({ group: null, value: 'owner', label: 'Moi, propriétaire (aucune règle à poser)' });
  return out;
}

export function personaValue(p) {
  switch (p.kind) {
    case 'group': return `group:${p.value}`;
    case 'role': return `role:${p.value}`;
    case 'person': return `person:${p.personId}`;
    default: return p.kind;
  }
}

// L'inverse : la valeur de la liste devient une « persona » (garde le rôle déjà choisi quand il a un sens).
export function personaFromValue(value, people, previous = {}) {
  const role = previous.role || 'editors';
  if (value.startsWith('group:')) {
    const text = value.slice(6);
    const found = people && people.groups.find(g => String(g.value) === text);
    return { kind: 'group', value: found ? found.value : text, role };
  }
  if (value.startsWith('role:')) return { kind: 'role', value: value.slice(5), role: value.slice(5) };
  if (value.startsWith('person:')) return { kind: 'person', personId: Number(value.slice(7)), role };
  if (value === 'anon') return { kind: 'anon', role: 'viewers' };
  if (value === 'email') return { kind: 'email', email: '', role };
  return { kind: value, role };
}

// Le public des règles posées en regardant comme cette persona (null : aucun, les propriétaires gardent toujours la main).
export function audienceOf(persona, people) {
  switch (persona.kind) {
    case 'all': return { kind: 'all' };
    case 'anon': return { kind: 'anon' };
    case 'outsider': return people ? { kind: 'outsider' } : { kind: 'all' };
    case 'group': return people ? { kind: 'group', value: persona.value } : null;
    case 'role': return { kind: 'role', value: persona.value };
    case 'person': {
      const row = people && people.rows.find(r => r.id === persona.personId);
      return row && row.values[people.lookupColId] ? { kind: 'email', value: String(row.values[people.lookupColId]).toLowerCase() } : null;
    }
    case 'email': return /^\S+@\S+$/.test(persona.email || '') ? { kind: 'email', value: persona.email.trim().toLowerCase() } : null;
    default: return null;
  }
}

// Le rôle a un sens pour tous sauf le propriétaire et « les éditeurs / les lecteurs » (qui sont déjà un rôle).
export const hasRoleChoice = persona => !['owner', 'role', 'anon'].includes(persona.kind);

export function personaLabel(persona, people) {
  const role = ROLE_WORD[persona.role] || 'éditeur';
  switch (persona.kind) {
    case 'owner': return 'vous, propriétaire (tout est visible)';
    case 'all': return `tout le monde, hors propriétaires (${role})`;
    case 'anon': return 'une personne non connectée';
    case 'outsider': return `une personne connectée mais absente de la table des personnes (${role})`;
    case 'group': return `une personne du groupe « ${(people && people.groups.find(g => String(g.value) === String(persona.value))?.label) || persona.value} » (${role})`;
    case 'role': return persona.value === 'viewers' ? 'les lecteurs' : 'les éditeurs';
    case 'email': return `${persona.email || 'une adresse à saisir'} (${role})`;
    default: {
      const row = people && people.rows.find(r => r.id === persona.personId);
      return `${row ? row.values[people.lookupColId] : 'cette personne'} (${role})`;
    }
  }
}

// La personne tout juste inventée pour représenter un groupe : une fiche qui n'a que ce groupe (adresse impossible à confondre avec une vraie).
export function groupMember(persona, people) {
  if (!people || !people.column) return null;
  const email = 'membre-du-groupe@exemple.invalid';
  return { id: -1, values: { id: -1, [people.lookupColId]: email, [people.groupsColId]: groupCell(people.column, [persona.value]) }, email };
}
