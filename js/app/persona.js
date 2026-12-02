// Le type d'utilisateur qu'on regarde : un seul choix, tout en haut. Ce type est aussi le public des règles que les icônes posent :
// regarder le document comme le groupe « Stagiaires », puis cliquer sur « masquer », pose une règle pour ce groupe.
import { groupCell } from './people-setup.js';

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

// ---- La barre des types d'utilisateurs : des pastilles à un clic (rôles de Grist, groupes), plutôt qu'une liste.

// Les rôles de Grist proposés d'office, avec les mots de Grist en français (Propriétaire, Éditeur, Lecture seule ; le nom technique est dans l'infobulle), et les visiteurs sans compte.
export const ROLE_CHIPS = [
  {
    id: 'owner',
    persona: { kind: 'owner', role: 'owners' },
    name: 'Propriétaire',
    sub: '',
    ini: 'Pr',
    desc: 'Propriétaire du document (rôle « Owner » dans Grist). Garde tous les droits : on ne peut pas lui en retirer.',
  },
  {
    id: 'editors',
    persona: { kind: 'role', value: 'editors', role: 'editors' },
    name: 'Éditeur',
    sub: '',
    ini: 'Éd',
    desc: 'Peut modifier les données du document (rôle « Editor » dans Grist).',
  },
  {
    id: 'viewers',
    persona: { kind: 'role', value: 'viewers', role: 'viewers' },
    name: 'Lecture seule',
    sub: '',
    ini: 'Ls',
    desc: 'Peut seulement consulter : aucune modification (rôle « Viewer » dans Grist).',
  },
  {
    id: 'anon',
    persona: { kind: 'anon', role: 'viewers' },
    name: 'Visiteurs',
    sub: 'sans compte',
    ini: 'Vi',
    desc: "Personnes sans compte : elles n'existent que si le document est public (lecteurs ou éditeurs).",
  },
];
// Les autres types, à afficher si on veut : tous sauf les propriétaires, et les personnes connectées mais absentes de la table des personnes.
export const OTHER_CHIPS = [
  {
    id: 'all',
    persona: { kind: 'all', role: 'editors' },
    name: 'Tout le monde',
    sub: 'sauf propriétaires',
    ini: 'To',
    desc: "Tous les types d'utilisateurs, sauf les propriétaires.",
  },
  {
    id: 'outsider',
    persona: { kind: 'outsider', role: 'editors' },
    name: 'Autres connectés',
    sub: '',
    ini: 'Ac',
    desc: "Personnes connectées dont l'adresse n'est pas dans la table des personnes.",
    needsPeople: true,
  },
];
export const DEFAULT_TYPES = { owner: true, editors: true, viewers: true, anon: true, all: false, outsider: true };

// Le partage public du document (qui peut l'ouvrir sans compte) : un widget ne peut pas le lire, c'est un réglage du serveur et non du document. Par défaut : privé.
export const PUBLIC_ACCESS = { none: 'Privé', viewers: 'Public, en lecture', editors: 'Public, en modification' };
export const publicLabel = mode => PUBLIC_ACCESS[mode] || PUBLIC_ACCESS.none;
// Le libellé court de la pastille du haut ; l'explication est dans son infobulle.
const SHORT = { none: 'Document privé', viewers: 'Document public · lecture', editors: 'Document public · modification' };
export const publicShort = mode => SHORT[mode] || SHORT.none;

const initials = text => String(text).trim().slice(0, 2);

// Les pastilles à montrer : rôles et autres types cochés, puis un groupe par groupe reconnu, puis le type regardé s'il n'a pas de pastille
// (une personne précise, une adresse). `types` : voir DEFAULT_TYPES. `publicAccess` : 'none' (document privé : pas de visiteurs sans compte), 'viewers' ou 'editors'.
export function personaChips(people, types, current, groupRole = 'editors', publicAccess = 'none') {
  const shown = { ...DEFAULT_TYPES, ...(types || {}) };
  const open = publicAccess === 'viewers' || publicAccess === 'editors';
  const chips = [...ROLE_CHIPS, ...OTHER_CHIPS]
    .filter(c => shown[c.id] !== false && shown[c.id] && (!c.needsPeople || people) && (c.id !== 'anon' || open))
    .map(c =>
      c.id === 'anon'
        ? { ...c, persona: { kind: 'anon', role: publicAccess }, sub: `public · ${publicAccess === 'editors' ? 'éditeurs' : 'lecteurs'}` }
        : c,
    )
    .map(c =>
      c.id === 'outsider' && people
        ? {
            ...c,
            sub: `pas dans « ${people.tableId} »`,
            desc: `Personnes connectées dont l'adresse n'est pas dans la table « ${people.tableId} ».`,
          }
        : c,
    )
    .map(c => ({ ...c, value: personaValue(c.persona), kind: c.persona.kind }));
  for (const g of (people && people.groups) || []) {
    chips.push({
      id: `group:${g.value}`,
      value: `group:${g.value}`,
      kind: 'group',
      persona: { kind: 'group', value: g.value, role: groupRole },
      name: g.label,
      sub: '',
      ini: initials(g.label),
      desc: `Les personnes du groupe ${g.label}.`,
    });
  }
  if (current && !chips.some(c => c.value === personaValue(current))) {
    const label = personaLabel(current, people);
    chips.push({
      id: personaValue(current),
      value: personaValue(current),
      kind: current.kind,
      persona: current,
      name: current.kind === 'person' || current.kind === 'email' ? label.replace(/ \(.*\)$/, '') : label,
      sub: '',
      ini: initials(label),
      desc: label,
    });
  }
  return chips;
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
      return 'Vue de tout le monde (sauf les Owners)';
    case 'outsider':
      return 'Vue des connectés inconnus';
    case 'group':
      return `Vue du groupe ${((people && people.groups.find(g => String(g.value) === String(persona.value))) || { label: persona.value }).label}`;
    default:
      return `Vue de ${personaLabel(persona, people)}`;
  }
}

// « pour les Editors », « pour le groupe RH » : à qui s'adresse ce qu'on pose en regardant comme ce type.
export function viewFor(persona, people) {
  switch (persona.kind) {
    case 'owner':
      return 'les Owners';
    case 'anon':
      return 'les Visiteurs';
    case 'role':
      return persona.value === 'viewers' ? 'les Viewers' : 'les Editors';
    case 'all':
      return 'tout le monde (sauf les Owners)';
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
