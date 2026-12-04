// Le type d'utilisateur qu'on regarde : un seul choix, tout en haut. Ce type est aussi le public des règles que les icônes posent :
// regarder le document comme le groupe « Stagiaires », puis cliquer sur « masquer », pose une règle pour ce groupe. Les pastilles de la barre : persona-chips.js.
import { groupCell } from '../actions/people-setup.js';

// Au départ on regarde le document comme un éditeur : le rôle le plus courant, et celui que les règles visent le plus souvent.
export const DEFAULT_PERSONA = { kind: 'role', value: 'editors', role: 'editors' };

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
  if (people)
    for (const r of people.rows)
      out.push({ group: 'Une personne précise', value: `person:${r.id}`, label: String(r.values[people.lookupColId] || `#${r.id}`) });
  out.push({ group: null, value: 'email', label: 'Une autre adresse e-mail…' });
  out.push({ group: null, value: 'owner', label: 'Moi, propriétaire (aucune règle à poser)' });
  return out;
}

export function personaValue(p) {
  switch (p.kind) {
    case 'group':
      return `group:${p.value}`;
    case 'role':
      return `role:${p.value}`;
    case 'person':
      return `person:${p.personId}`;
    default:
      return p.kind;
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

// Le type regardé n'existe plus quand la table des personnes qui le portait n'est plus reliée (brouillon abandonné, geste annulé, autre table reliée) : un groupe, une personne ou « Autres connectés »
// n'ont de sens qu'avec elle. `people` : voir store.people().
export function personaStale(persona, people) {
  if (persona.kind === 'group') return !people || !people.groups.some(g => String(g.value) === String(persona.value));
  if (persona.kind === 'person') return !people || !people.rows.some(r => r.id === persona.personId);
  return persona.kind === 'outsider' && !people;
}

// Le public des règles posées en regardant comme cette persona (null : aucun, les propriétaires gardent toujours la main).
export function audienceOf(persona, people) {
  switch (persona.kind) {
    case 'all':
      return { kind: 'all' };
    case 'anon':
      return { kind: 'anon' };
    case 'outsider':
      return people ? { kind: 'outsider' } : { kind: 'all' };
    case 'group':
      return people ? { kind: 'group', value: persona.value } : null;
    case 'role':
      return { kind: 'role', value: persona.value };
    case 'person': {
      const row = people && people.rows.find(r => r.id === persona.personId);
      return row && row.values[people.lookupColId] ? { kind: 'email', value: String(row.values[people.lookupColId]).toLowerCase() } : null;
    }
    case 'email':
      return /^\S+@\S+$/.test(persona.email || '') ? { kind: 'email', value: persona.email.trim().toLowerCase() } : null;
    default:
      return null;
  }
}

// L'inverse : le type d'utilisateur qui représente un public, pour lire ce que les règles lui font (null : pas de type pour ce public, comme « tous sauf un groupe »).
// Le rôle regardé est gardé quand le public est celui du type regardé.
export function personaOfAudience(audience, people, current = null) {
  if (current) {
    const mine = audienceOf(current, people);
    if (mine && mine.kind === audience.kind && String(mine.value ?? '') === String(audience.value ?? '')) return current;
  }
  switch (audience.kind) {
    case 'all':
    case 'outsider':
      return { kind: audience.kind, role: 'editors' };
    case 'anon':
      return { kind: 'anon', role: 'viewers' };
    case 'group':
      return { kind: 'group', value: audience.value, role: 'editors' };
    case 'role':
      return { kind: 'role', value: audience.value, role: audience.value };
    case 'email':
      return /^\S+@\S+$/.test(String(audience.value || '').trim())
        ? { kind: 'email', email: String(audience.value).trim(), role: 'editors' }
        : null;
    default:
      return null;
  }
}

// Le rôle a un sens pour tous sauf le propriétaire et « les éditeurs / les lecteurs » (qui sont déjà un rôle).
export const hasRoleChoice = persona => !['owner', 'role', 'anon'].includes(persona.kind);

export function personaLabel(persona, people) {
  const role = ROLE_WORD[persona.role] || 'éditeur';
  switch (persona.kind) {
    case 'owner':
      return 'vous, propriétaire (tout est visible)';
    case 'all':
      return `tout le monde, hors propriétaires (${role})`;
    case 'anon':
      return 'une personne non connectée';
    case 'outsider':
      return `une personne connectée mais absente de la table des personnes (${role})`;
    case 'group':
      return `une personne du groupe « ${(people && people.groups.find(g => String(g.value) === String(persona.value))?.label) || persona.value} » (${role})`;
    case 'role':
      return persona.value === 'viewers' ? 'les lecteurs' : 'les éditeurs';
    case 'email':
      return `${persona.email || 'une adresse à saisir'} (${role})`;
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
  return {
    id: -1,
    values: { id: -1, [people.lookupColId]: email, [people.groupsColId]: groupCell(people.column, [persona.value]) },
    email,
  };
}

// La teinte du cadre du faux Grist : une couleur de la charte par famille de types (le texte du bandeau dit toujours qui on regarde).
export function toneOf(persona) {
  switch (persona.kind) {
    case 'owner':
      return 'good';
    case 'anon':
      return 'danger';
    case 'role':
      return persona.value === 'viewers' ? 'muted' : 'accent';
    case 'all':
    case 'outsider':
      return 'muted';
    default:
      return 'accent';
  }
}

// Ce que le rôle interdit déjà, quoi qu'on pose : un lecteur ne modifie jamais, un propriétaire garde tout.
export function lockedEffects(persona) {
  if (persona.kind === 'owner')
    return {
      all: true,
      effects: ['hide', 'nocreate', 'noupdate', 'nodelete', 'onlyread', 'onlyupdate', 'onlydelete'],
      why: 'Les propriétaires gardent tous les droits : on ne peut pas leur en retirer.',
    };
  const viewer =
    (persona.kind === 'anon' && persona.role !== 'editors') ||
    persona.role === 'viewers' ||
    (persona.kind === 'role' && persona.value === 'viewers');
  if (viewer)
    return {
      all: false,
      effects: ['nocreate', 'noupdate', 'nodelete', 'onlyupdate', 'onlydelete'],
      why: 'Déjà interdit par le rôle : un lecteur ne modifie jamais les données.',
    };
  return { all: false, effects: [], why: '' };
}

// Le bandeau du faux Grist : « Vue du rôle Éditeur », « Vue du groupe RH »…
export function viewTitle(persona, people) {
  switch (persona.kind) {
    case 'owner':
      return 'Vue du rôle Propriétaire';
    case 'anon':
      return 'Vue des Visiteurs';
    case 'role':
      return persona.value === 'viewers' ? 'Vue du rôle Lecture seule' : 'Vue du rôle Éditeur';
    case 'all':
      return 'Vue de tout le monde (sauf les propriétaires)';
    case 'outsider':
      return 'Vue des connectés inconnus';
    case 'group':
      return `Vue du groupe ${((people && people.groups.find(g => String(g.value) === String(persona.value))) || { label: persona.value }).label}`;
    default:
      return `Vue de ${personaLabel(persona, people)}`;
  }
}

// « pour les éditeurs », « pour le groupe RH » : à qui s'adresse ce qu'on pose en regardant comme ce type.
export function viewFor(persona, people) {
  switch (persona.kind) {
    case 'owner':
      return 'les propriétaires';
    case 'anon':
      return 'les Visiteurs';
    case 'role':
      return persona.value === 'viewers' ? 'les lecteurs' : 'les éditeurs';
    case 'all':
      return 'tout le monde (sauf les propriétaires)';
    case 'outsider':
      return 'les connectés inconnus';
    case 'group':
      return `le groupe ${((people && people.groups.find(g => String(g.value) === String(persona.value))) || { label: persona.value }).label}`;
    default:
      return personaLabel(persona, people).replace(/ \(.*\)$/, '');
  }
}

// Deux « voir en tant que » désignent-ils le même type d'utilisateur ? (le rôle de simulation d'un groupe ne compte pas)
export const samePersona = (a, b) =>
  a.kind === b.kind &&
  String(a.value ?? '') === String(b.value ?? '') &&
  (a.personId ?? null) === (b.personId ?? null) &&
  (a.email || '') === (b.email || '');

const ADDRESS = /^\S+@\S+$/;
const sameAddress = (a, b) =>
  String(a || '')
    .trim()
    .toLowerCase() ===
  String(b || '')
    .trim()
    .toLowerCase();

// Ce que la personne a saisi pour « voir comme une personne » : une adresse de la table des personnes (sa fiche est retrouvée sans tenir compte de la casse),
// sinon n'importe quelle adresse e-mail ; null si ce n'est pas une adresse.
export function personaFromAddress(text, people, role = 'editors') {
  const email = String(text || '').trim();
  if (!ADDRESS.test(email)) return null;
  const row = people && people.rows.find(r => sameAddress(r.values[people.lookupColId], email));
  return row ? { kind: 'person', personId: row.id, role } : { kind: 'email', email, role };
}

// L'inverse : l'adresse de la personne qu'on regarde (une personne de la table, ou une adresse saisie), vide pour tout autre type d'utilisateur.
export function addressOf(persona, people) {
  if (persona.kind === 'email') return persona.email || '';
  if (persona.kind !== 'person') return '';
  const row = people && people.rows.find(r => r.id === persona.personId);
  return row ? String(row.values[people.lookupColId] || '') : '';
}
