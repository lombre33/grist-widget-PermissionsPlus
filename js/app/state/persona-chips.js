// La barre des types d'utilisateurs : des pastilles à un clic (les rôles de Grist, les groupes, les visiteurs d'un document public), plutôt qu'une liste.
// Le type choisi (persona.js) est celui que le faux Grist montre et dont les icônes posent les règles.
import { personaLabel, personaValue } from './persona.js';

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
            sub: '', // la pastille reste courte : l'infobulle dit « dont l'adresse n'est pas dans la table… »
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
