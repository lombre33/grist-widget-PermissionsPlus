// Les personnes de l'aperçu : le lien vers la table des personnes, les personnes avec leurs groupes (tels que les audiences et la simulation les lisent), et la personne regardée
// telle que les règles la voient. Aucun DOM : on lit l'état (`state`) et les lignes déjà chargées (`rowsOf`).
import { groupColumnCandidates, groupsOf } from '../grist/schema.js';
import { userForPersona } from './simulated-user.js';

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
