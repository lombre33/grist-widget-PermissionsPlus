// Les gestes qui changent le brouillon : poser ou retirer un choix, retirer ou rétablir une règle du document, changer les droits d'une règle, relier la table des personnes,
// réserver la structure. Chaque geste garde d'abord l'état pour pouvoir l'annuler (`record`), change `state.draft`, puis prévient l'interface (`emit`). Aucun DOM.
import { draftWithRestored, emptyDraft, newChoiceId } from '../../acl/rules/draft.js';
import { OPPOSITE, isOnly } from '../../acl/rules/only.js';
import { certainlyMissing, problemRuleIds } from '../../acl/rules/model.js';
import { structureState } from '../../acl/rules/structure.js';
import { createCopyRightsActions } from '../rights/copy-rights-actions.js';
import { createDocumentRightsActions } from '../rights/document-rights-actions.js';
import { DEFAULT_PERSONA, audienceOf, personaStale } from '../state/persona.js';
import { effectState, findChoice } from './effects.js';

const NOT_FOR_OWNERS =
  "Les propriétaires gardent tous les droits : on ne peut pas leur en retirer. Choisissez un autre type d'utilisateur.";
const PICK_SOMEONE = "Choisissez d'abord, en haut, qui vous voulez regarder : les règles que vous posez visent ce type d'utilisateur.";

const STALE_PERSONA =
  "Ce type d'utilisateur n'existe plus (la table des personnes n'est plus reliée) : vous regardez de nouveau les éditeurs.";

// Le type regardé a perdu sa table des personnes (brouillon abandonné, geste annulé, autre table reliée) : on regarde de nouveau les éditeurs, et on le dit, au lieu de laisser
// une pastille qui ne mène nulle part (les icônes diraient « choisissez d'abord qui regarder » devant un type qui s'affiche pourtant choisi).
function settlePersona({ state, set, people }) {
  if (!personaStale(state.persona, people())) return;
  set({ persona: { ...DEFAULT_PERSONA }, cell: null, pin: null, notice: { kind: 'warn', text: STALE_PERSONA } });
}

// Un clic sur une icône : pose le choix pour le type d'utilisateur regardé, ou le retire s'il est déjà au brouillon.
// Rend 'added', 'removed' ou 'blocked' (une règle existante, ou un autre choix, le produit déjà : on le dit).
function toggle({ state, emit, set, record, people, simulate }, spec, label = '') {
  const warn = text => set({ notice: { kind: 'warn', text } });
  const audience = audienceOf(state.persona, people());
  if (!audience) {
    warn(state.persona.kind === 'owner' ? NOT_FOR_OWNERS : PICK_SOMEONE);
    return 'blocked';
  }
  const found = findChoice(state.draft, spec, audience);
  if (found) {
    record();
    state.draft.choices = state.draft.choices.filter(c => c !== found);
    emit();
    return 'removed';
  }
  const placed = spec.rowId !== undefined || spec.scope !== 'rows' || (isOnly(spec.effect) && Boolean(spec.condition)); // un endroit que l'état sait situer
  if (placed && effectState(simulate(), spec) === 'on') {
    const already = isOnly(spec.effect) ? 'est déjà le seul endroit gardé' : 'est déjà bloqué';
    warn(
      `${label || 'Ceci'} ${already} pour cette personne par une règle du document : ` +
        "touchez la pastille sous la table (ou le panneau « Règles d'accès ») pour la retirer.",
    );
    return 'blocked';
  }
  const { rowId, ...rest } = spec;
  record();
  // « Cacher » et « Voir seulement ici » (et leurs pareils) se contredisent sur le même endroit : le dernier choix remplace l'autre, et on le dit.
  const clash = OPPOSITE[spec.effect] ? findChoice(state.draft, { ...spec, effect: OPPOSITE[spec.effect] }, audience) : null;
  if (clash) {
    state.draft.choices = state.draft.choices.filter(c => c !== clash);
    const replaced = isOnly(spec.effect) ? 'Le choix précédent sur cet endroit' : 'Le « Rien sauf ça » sur cet endroit';
    state.notice = { kind: 'good', text: `${replaced} a été remplacé : les deux se contredisent.` };
  }
  state.draft.choices.push({ ...rest, audience, id: newChoiceId() });
  emit();
  return 'added';
}

// Une colonne « rien sauf ça » du document qu'on rétablit : le refus du reste que le widget avait posé avec elle part aussi, sauf si une autre colonne en a encore besoin.
function dropUnneededRests({ state, simulate }, items) {
  const { removed } = state.draft;
  const stillNeeded = id =>
    [...simulate().applied.values()].some(({ items: left }) => left.some(i => i.baselineRuleId === id && !removed.includes(i.ruleId)));
  for (const id of new Set(items.map(i => i.baselineRuleId).filter(Boolean))) {
    if (!removed.includes(id) && !stillNeeded(id)) removed.push(id);
  }
}

// Rétablit des éléments cachés ou limités : retire le choix du brouillon, ou la règle du document qui les produit.
function restoreItems(ctx, items) {
  const { state, emit, record } = ctx;
  record();
  Object.assign(state.draft, draftWithRestored(state.draft, items));
  dropUnneededRests(ctx, items);
  emit();
}

// Le brouillon a-t-il quelque chose à valider ?
export function draftIsDirty({ structure, choices, removed, edits, link, restore, rules = [] }) {
  return Boolean(structure || choices.length || rules.length || removed.length || Object.keys(edits).length || link || restore);
}

// Les gestes sur les règles qui sont déjà dans le document : les retirer, les garder, les remplacer par un choix, changer leurs droits.
function existingRuleActions(ctx, change) {
  const { state, record, emit } = ctx;
  return {
    removeExisting(ruleId) {
      if (!state.draft.removed.includes(ruleId)) {
        record();
        state.draft.removed.push(ruleId);
      }
      emit();
      if (state.link && state.link.ruleId === ruleId) settlePersona(ctx); // retirer le lien du document retire aussi ses groupes
    },
    // « Réparer » : retire du document les règles qui visent une table ou une colonne disparue, et le lien vers une table de personnes disparue (celles de la table des sauvegardes
    // supprimée partent seules), en un seul geste à annuler.
    repairBroken() {
      const ids = state.problems.filter(p => certainlyMissing(p, state.schema)).flatMap(problemRuleIds);
      change(draft => draft.removed.push(...ids.filter(id => !draft.removed.includes(id))));
      if (state.link && ids.includes(state.link.ruleId)) settlePersona(ctx); // retirer le lien du document retire aussi ses groupes
    },
    keepExisting: ruleId => change(draft => (draft.removed = draft.removed.filter(id => id !== ruleId))),
    // Remplace une règle du document par un choix (la fenêtre « Condition… » reprend une règle posée et la modifie) : la règle part à « Valider », le choix prend sa place, un seul geste à annuler.
    replaceExisting: (ruleId, choice) =>
      change(draft => {
        if (!draft.removed.includes(ruleId)) draft.removed.push(ruleId);
        draft.choices.push({ ...choice, id: choice.id || newChoiceId() });
      }),
    // Change les droits d'une règle du document (« Modifié » dans le panneau) ; remettre les droits d'origine annule le changement.
    editRule: (ruleId, permissionsText) =>
      change(draft => {
        const original = state.model.resources.flatMap(r => r.rules).find(r => r.id === ruleId);
        if (!original || original.permissionsText === permissionsText) delete draft.edits[ruleId];
        else draft.edits[ruleId] = permissionsText;
      }),
    revertRule: ruleId =>
      change(draft => {
        delete draft.edits[ruleId];
        draft.removed = draft.removed.filter(id => id !== ruleId);
      }),
  };
}

export function createDraftActions(ctx) {
  const { state, emit, record, effectiveModel, loadLinked } = ctx;
  // Un geste du brouillon : garde l'état pour pouvoir l'annuler, change `state.draft`, puis prévient l'interface.
  const change = mutate => {
    record();
    mutate(state.draft);
    emit();
  };
  const isDirty = () => draftIsDirty(state.draft);

  return {
    isDirty,
    toggle: (spec, label) => toggle(ctx, spec, label),
    restoreItems: items => restoreItems(ctx, items),
    restoreItem: item => restoreItems(ctx, [item]),
    addChoice: choice => change(draft => draft.choices.push({ ...choice, id: choice.id || newChoiceId() })),
    removeChoice: id => change(draft => (draft.choices = draft.choices.filter(c => c.id !== id))),
    // Plusieurs choix d'un coup (une règle « rien sauf ça » qui en rassemble plusieurs) : un seul geste à annuler.
    removeChoices: ids => change(draft => (draft.choices = draft.choices.filter(c => !ids.includes(c.id)))),
    ...existingRuleActions(ctx, change),
    ...createDocumentRightsActions(ctx),
    ...createCopyRightsActions(ctx),
    // Réserver la structure aux propriétaires (true) ou la rouvrir aux éditeurs (false) : le brouillon pose la règle standard, ou retire celle du document.
    setStructureLock(lock) {
      const { standard } = structureState(state.model);
      change(draft => {
        if (lock && standard) draft.removed = draft.removed.filter(id => id !== standard.id);
        else if (lock) draft.structure = 'lock';
        else {
          draft.structure = null;
          if (standard && standard.id && !draft.removed.includes(standard.id)) draft.removed.push(standard.id);
        }
      });
    },
    async setLink(link) {
      if (state.draft.link !== link) record();
      state.draft.link = link;
      state.usersChange = false;
      await loadLinked();
      emit();
      settlePersona(ctx);
    },
    // `settle: false` : après l'application, le lien est dans le document et le type regardé reste.
    discard({ settle = true } = {}) {
      if (isDirty()) record();
      state.draft = emptyDraft();
      state.saveNote = '';
      emit();
      if (settle) settlePersona(ctx);
    },
    // Simuler une sauvegarde : ses règles prennent la place de celles du document dans le brouillon (rien n'est appliqué avant « Valider ») ; un brouillon en cours est remplacé.
    // Un seul geste à annuler.
    setRestore(restore) {
      change(draft => Object.assign(draft, emptyDraft(), { restore }));
      settlePersona(ctx);
    },
    settlePersona: () => settlePersona(ctx),
    // La structure : l'état dans le document, et dans le document avec le brouillon.
    structure: () => ({ saved: structureState(state.model), next: structureState(effectiveModel()) }),
  };
}
