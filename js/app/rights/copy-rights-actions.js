// « Donner à B les mêmes droits que A » : le plan (ce qui se copie, ce qui ne se copie pas), puis la copie au brouillon, en un seul geste à annuler. Le moteur est dans
// js/acl/rules/copy-rights.js ; ici on lit le type regardé, on construit le bilan et on pose les règles. Aucun DOM.
import { Ruler } from '../../acl/simulate/ruler.js';
import { MEMO_PREFIX } from '../../acl/rules/model.js';
import { newRawId } from '../../acl/rules/draft-rules.js';
import { copyRules } from '../../acl/rules/copy-rights.js';
import { copiedNotice, copyMemo, copyReport } from '../../acl/words/copy-rights-words.js';
import { audienceOf } from '../state/persona.js';
import { STORAGE_MEMO } from '../actions/storage.js';
import { auditUser } from './document-rights-actions.js';

// Les tables où deux publics n'ont pas les mêmes droits (table, colonnes), vus comme le ferait Grist.
function differingTables(model, schema, users) {
  const ruler = new Ruler(model);
  const key = (tableId, table, user) =>
    JSON.stringify([ruler.rowsAccess(tableId, { user }), table.columns.map(c => ruler.columnAccess(tableId, c.colId, { user }))]);
  return [...schema.tables]
    .filter(([tableId, table]) => key(tableId, table, users.a) !== key(tableId, table, users.b))
    .map(([tableId]) => tableId);
}

export function createCopyRightsActions(ctx) {
  const { state, set, record, people, effectiveModel, userOf } = ctx;
  const warn = text => set({ notice: { kind: 'warn', text } });

  // Les types dont on peut copier les droits vers le type regardé : les groupes de la table des personnes, sauf le groupe regardé.
  function copySources() {
    const mine = audienceOf(state.persona, people());
    if (!mine || !people()) return [];
    return people()
      .groups.map(g => ({ kind: 'group', value: g.value }))
      .filter(audience => !(mine.kind === 'group' && String(mine.value) === String(audience.value)));
  }

  // Le plan de la copie des droits de `from` (un public) vers le type regardé : { plan, report, to } ; null quand le type regardé n'a pas de règle propre (propriétaire, personne choisie).
  function copyPlan(from) {
    const to = audienceOf(state.persona, people());
    if (!to) return null;
    const memo = `${MEMO_PREFIX} : ${copyMemo(from, to, people())}`;
    const plan = copyRules(effectiveModel(), { from, to, people: people(), memo, ignoreMemos: [STORAGE_MEMO] });
    if (!plan) return null;
    const added = plan.copies.map(c => ({ rawId: newRawId(), ...c.rule }));
    const model = effectiveModel({ ...state.draft, rules: [...added, ...state.draft.rules] });
    const users = {
      a: auditUser({ audience: from, people: people(), current: state.persona, userOf }),
      b: auditUser({ audience: to, people: people(), current: state.persona, userOf }),
    };
    const differing = plan.copies.length ? differingTables(model, state.schema, users) : [];
    return { plan, to, added, report: copyReport(plan, { from, to, people: people(), differing }) };
  }

  // La copie : les règles s'ajoutent au brouillon, chacune juste après sa règle source. Rend 'blocked' (rien à copier ou type sans règle propre) ou 'done'.
  function copyRights(from) {
    const found = copyPlan(from);
    if (!found) {
      warn(
        state.persona.kind === 'owner'
          ? "Les propriétaires gardent tous les droits : on ne copie pas de droits vers eux. Choisissez, en haut, un groupe ou un type d'utilisateur."
          : "Choisissez d'abord, en haut, le groupe qui doit recevoir ces droits.",
      );
      return 'blocked';
    }
    if (!found.added.length) {
      set({ notice: { kind: 'good', text: found.report.summary } });
      return 'blocked';
    }
    record();
    state.draft.rules = [...found.added, ...state.draft.rules];
    set({ notice: copiedNotice(found.plan, { from, to: found.to, people: people() }) });
    return 'done';
  }

  return { copySources, copyPlan, copyRights };
}
