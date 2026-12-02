// La personne telle que les règles la voient (`user`) pour le type d'utilisateur regardé : un rôle, un visiteur, une personne de la table des personnes, une adresse saisie,
// un membre d'un groupe, ou quelqu'un de connecté mais absent de cette table.
import { buildUser } from '../acl/people.js';
import { groupMember } from './persona.js';

// Ce que les règles savent de la personne, selon le type regardé (l'adresse et le rôle ; `member` : la personne fictive d'un groupe).
const IDENTITY_OF = {
  owner: () => ({ access: 'owners', email: null }),
  anon: ({ persona }) => ({ access: persona.role || 'viewers', email: null, loggedIn: false }),
  person: ({ persona, people, role }) => {
    const row = people && people.rows.find(r => r.id === persona.personId);
    return {
      access: role,
      email: row ? row.values[people.lookupColId] : null,
      name: row ? row.values.Nom || row.values.Name || null : null,
    };
  },
  email: ({ persona, role }) => ({ access: role, email: persona.email }),
  group: ({ member, role, stranger }) => (member ? { access: role, email: member.email } : stranger),
  role: ({ persona, stranger }) => ({ ...stranger, access: persona.value === 'viewers' ? 'viewers' : 'editors' }),
};

// `link` : le lien vers la table des personnes (ou null) ; `people` : les personnes et leurs groupes (ou null), tels que `store.people()` les rend.
export function userForPersona(persona, link, people) {
  const member = persona.kind === 'group' ? groupMember(persona, people) : null;
  const rows = tableId => (tableId === (link && link.tableId) ? [...people.rows, ...(member ? [member] : [])] : []);
  const role = persona.role || 'editors';
  const stranger = { access: role, email: 'inconnu@exemple.invalid' };
  const identityOf = Object.hasOwn(IDENTITY_OF, persona.kind) ? IDENTITY_OF[persona.kind] : () => stranger;
  return buildUser(identityOf({ persona, people, member, role, stranger }), link, rows);
}
