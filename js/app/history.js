// L'historique du brouillon (Annuler / Rétablir) : une photo avant chaque changement, gardée en mémoire seulement.
import { emptyDraft } from '../acl/draft.js';

const LIMIT = 60;

export function createHistory(state, emit) {
  const stacks = { undo: [], redo: [] };
  const photo = () => JSON.stringify(state.draft);
  function step(from, to) {
    if (!from.length) return false;
    to.push(photo());
    state.draft = { ...emptyDraft(), ...JSON.parse(from.pop()) };
    emit();
    return true;
  }
  return {
    // À appeler avant chaque changement du brouillon.
    record() {
      stacks.undo.push(photo());
      if (stacks.undo.length > LIMIT) stacks.undo.shift();
      stacks.redo = [];
    },
    undo: () => step(stacks.undo, stacks.redo),
    redo: () => step(stacks.redo, stacks.undo),
    canUndo: () => stacks.undo.length > 0,
    canRedo: () => stacks.redo.length > 0,
  };
}
