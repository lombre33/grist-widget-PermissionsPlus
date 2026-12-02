// Les personnes de l'aperçu : le lien vers la table des personnes, les personnes avec leurs groupes (tels que les audiences et la simulation les lisent), et la personne regardée
// telle que les règles la voient. Aucun DOM : on lit l'état (`state`) et les lignes déjà chargées (`rowsOf`).
import { groupColumnCandidates, groupsOf } from '../../grist/schema.js';
import { buildUser } from '../../acl/rules/people.js';
import { groupMember } from './persona.js';

export function createPeopleView(state, rowsOf) {
  // Le lien vers la table des personnes : celui du brouillon, sinon celui du document (sauf si le brouillon le retire).
  const link = () => state.draft.link || (state.link && !state.draft.removed.includes(state.link.ruleId) ? state.link : null);

  function people() {
    const l = link();
    if (!l) return null;
    const table = state.schema.tables.get(l.tableId);
    const candidates = groupColumnCandidates(table, state.schema);
    const column = candidates.find(c => c.colId === state.groupsColId) || candidates[0] || null;
    const { type, groups, labelCol, target } = groupsOf(column, rowsOf);
    return {
      attrName: l.attrName,
      tableId: l.tableId,
      lookupColId: l.lookupColId,
      groupsColId: column ? column.colId : null,
      groupsType: type,
      groups,
      groupLabelCol: labelCol,
      groupTable: target,
      column,
      candidates,
      hasName: Boolean(table && table.columns.some(c => c.colId === 'Nom')),
      rows: rowsOf(l.tableId).map(r => ({ id: r.id, values: r })),
    };
  }

  const userOf = (persona = state.persona) => userForPersona(persona, link(), people());
  return { link, people, userOf };
}

// La personne telle que les règles la voient (`user`) pour le type d'utilisateur regardé : un rôle, un visiteur, une personne de la table des personnes, une adresse saisie,
// un membre d'un groupe, ou quelqu'un de connecté mais absent de cette table.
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
