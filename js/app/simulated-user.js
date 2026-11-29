// La personne telle que les règles la voient (`user`) pour le type d'utilisateur regardé : un rôle, un visiteur, une personne de la table des personnes, une adresse saisie,
// un membre d'un groupe, ou quelqu'un de connecté mais absent de cette table.
import { buildUser } from '../acl/people.js';
import { groupMember } from './persona.js';

// `link` : le lien vers la table des personnes (ou null) ; `people` : les personnes et leurs groupes (ou null), tels que `store.people()` les rend.
export function userForPersona(persona, link, people) {
  const member = persona.kind === 'group' ? groupMember(persona, people) : null;
  const rows = tableId => (tableId === (link && link.tableId) ? [...people.rows, ...(member ? [member] : [])] : []);
  const role = persona.role || 'editors';
  const stranger = { access: role, email: 'inconnu@exemple.invalid' };
  switch (persona.kind) {
    case 'owner': return buildUser({ access: 'owners', email: null }, link, rows);
    case 'anon': return buildUser({ access: persona.role || 'viewers', email: null, loggedIn: false }, link, rows);
    case 'person': {
      const row = people && people.rows.find(r => r.id === persona.personId);
      return buildUser({ access: role, email: row ? row.values[people.lookupColId] : null, name: row ? (row.values.Nom || row.values.Name || null) : null }, link, rows);
    }
    case 'email': return buildUser({ access: role, email: persona.email }, link, rows);
    case 'group': return member ? buildUser({ access: role, email: member.email }, link, rows) : buildUser(stranger, link, rows);
    case 'role': return buildUser({ ...stranger, access: persona.value === 'viewers' ? 'viewers' : 'editors' }, link, rows);
    default: return buildUser(stranger, link, rows);
  }
}
