// Les gestes qui changent le brouillon : poser ou retirer un choix, retirer ou rétablir une règle du document, changer les droits d'une règle, relier la table des personnes,
// réserver la structure. Chaque geste garde d'abord l'état pour pouvoir l'annuler (`record`), change `state.draft`, puis prévient l'interface (`emit`). Aucun DOM.
import { emptyDraft, newChoiceId } from '../acl/draft.js';
import { OPPOSITE, isOnly } from '../acl/only.js';
import { structureState } from '../acl/structure.js';
import { audienceOf } from './persona.js';
import { effectState, findChoice } from './effects.js';

const NOT_FOR_OWNERS =
  "Les propriétaires gardent tous les droits : on ne peut pas leur en retirer. Choisissez un autre type d'utilisateur.";
const PICK_SOMEONE = "Choisissez d'abord, en haut, qui vous voulez regarder : les règles que vous posez visent ce type d'utilisateur.";

export function createDraftActions({ state, emit, set, record, people, simulate, effectiveModel, loadLinked }) {
  const isDirty = () =>
    Boolean(
      state.draft.structure ||
        state.draft.choices.length ||
        state.draft.removed.length ||
        Object.keys(state.draft.edits).length ||
        state.draft.link ||
        state.draft.restore,
    );

  // Un clic sur une icône : pose le choix pour le type d'utilisateur regardé, ou le retire s'il est déjà au brouillon.
  // Rend 'added', 'removed' ou 'blocked' (une règle existante, ou un autre choix, le produit déjà : on le dit).
  function toggle(spec, label = '') {
    const audience = audienceOf(state.persona, people());
    if (!audience) {
      set({ notice: { kind: 'warn', text: state.persona.kind === 'owner' ? NOT_FOR_OWNERS : PICK_SOMEONE } });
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
      set({
        notice: {
          kind: 'warn',
          text: `${label || 'Ceci'} ${already} pour cette personne par une règle du document : touchez la pastille sous la table (ou le panneau « Règles d'accès ») pour la retirer.`,
        },
      });
      return 'blocked';
    }
    const { rowId, ...rest } = spec;
    record();
    // « Cacher » et « Voir seulement ici » (et leurs pareils) se contredisent sur le même endroit : le dernier choix remplace l'autre, et on le dit.
    const clash = OPPOSITE[spec.effect] ? findChoice(state.draft, { ...spec, effect: OPPOSITE[spec.effect] }, audience) : null;
    if (clash) {
      state.draft.choices = state.draft.choices.filter(c => c !== clash);
      state.notice = {
        kind: 'good',
        text: `${isOnly(spec.effect) ? 'Le choix précédent sur cet endroit' : 'Le « Rien sauf ça » sur cet endroit'} a été remplacé : les deux se contredisent.`,
      };
    }
    state.draft.choices.push({ ...rest, audience, id: newChoiceId() });
    emit();
    return 'added';
  }

  // Rétablit des éléments cachés ou limités : retire le choix du brouillon, ou la règle du document qui les produit.
  function restoreItems(items) {
    record();
    for (const item of items) {
      if (item.choiceId) state.draft.choices = state.draft.choices.filter(c => c.id !== item.choiceId);
      else if (item.ruleId && !state.draft.removed.includes(item.ruleId)) state.draft.removed.push(item.ruleId);
    }
    dropUnneededRests(items);
    emit();
  }

  // Une colonne « rien sauf ça » du document qu'on rétablit : le refus du reste que le widget avait posé avec elle part aussi, sauf si une autre colonne en a encore besoin.
  function dropUnneededRests(items) {
    const stillNeeded = id =>
      [...simulate().applied.values()].some(({ items: left }) =>
        left.some(i => i.baselineRuleId === id && !state.draft.removed.includes(i.ruleId)),
      );
    for (const id of new Set(items.map(i => i.baselineRuleId).filter(Boolean))) {
      if (!state.draft.removed.includes(id) && !stillNeeded(id)) state.draft.removed.push(id);
    }
  }

  // Réserver la structure aux propriétaires (true) ou la rouvrir aux éditeurs (false) : le brouillon pose la règle standard, ou retire celle du document.
  function setStructureLock(lock) {
    const saved = structureState(state.model);
    record();
    if (lock && saved.standard) state.draft.removed = state.draft.removed.filter(id => id !== saved.standard.id);
    else if (lock) state.draft.structure = 'lock';
    else {
      state.draft.structure = null;
      if (saved.standard && saved.standard.id && !state.draft.removed.includes(saved.standard.id))
        state.draft.removed.push(saved.standard.id);
    }
    emit();
  }

  return {
    toggle,
    restoreItems,
    setStructureLock,
    isDirty,
    addChoice(choice) {
      record();
      state.draft.choices.push({ ...choice, id: choice.id || newChoiceId() });
      emit();
    },
    removeChoice(id) {
      record();
      state.draft.choices = state.draft.choices.filter(c => c.id !== id);
      emit();
    },
    // Plusieurs choix d'un coup (une règle « rien sauf ça » qui en rassemble plusieurs) : un seul geste à annuler.
    removeChoices(ids) {
      record();
      state.draft.choices = state.draft.choices.filter(c => !ids.includes(c.id));
      emit();
    },
    removeExisting(ruleId) {
      if (!state.draft.removed.includes(ruleId)) {
        record();
        state.draft.removed.push(ruleId);
      }
      emit();
    },
    keepExisting(ruleId) {
      record();
      state.draft.removed = state.draft.removed.filter(id => id !== ruleId);
      emit();
    },
    // Change les droits d'une règle du document (« Modifié » dans le panneau) ; remettre les droits d'origine annule le changement.
    editRule(ruleId, permissionsText) {
      record();
      const original = state.model.resources.flatMap(r => r.rules).find(r => r.id === ruleId);
      if (!original || original.permissionsText === permissionsText) delete state.draft.edits[ruleId];
      else state.draft.edits[ruleId] = permissionsText;
      emit();
    },
    revertRule(ruleId) {
      record();
      delete state.draft.edits[ruleId];
      state.draft.removed = state.draft.removed.filter(id => id !== ruleId);
      emit();
    },
    restoreItem(item) {
      restoreItems([item]);
    },
    async setLink(l) {
      if (state.draft.link !== l) record();
      state.draft.link = l;
      state.usersChange = false;
      await loadLinked();
      emit();
    },
    discard() {
      if (isDirty()) record();
      state.draft = emptyDraft();
      emit();
    },
    // La structure : l'état dans le document, et dans le document avec le brouillon.
    structure: () => ({ saved: structureState(state.model), next: structureState(effectiveModel()) }),
  };
}
