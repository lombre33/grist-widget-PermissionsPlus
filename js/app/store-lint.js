// La relecture de sécurité vue par l'état du widget : relit les règles du document avec le brouillon (js/acl/lint.js) pour la personne qui regarde, et pose le correctif d'un point au brouillon.
// Une relecture qui échoue ne casse pas l'interface : elle devient un point « à titre d'information ».
import { lintRules } from '../acl/lint.js';
import { STORAGE_TABLE } from './storage.js';
import { canReadRules } from './role.js';
import { userForPersona } from './simulated-user.js';

export function createLint({ state, link, people, effectiveModel, addChoice }) {
  function points() {
    const ppl = people();
    return lintRules({ model: effectiveModel(), schema: state.schema, people: ppl, userOf: persona => userForPersona(persona, link(), ppl), publicAccess: state.publicAccess, storageTable: STORAGE_TABLE });
  }
  const failure = e => ({ id: 'lint-failed', code: 'lint-failed', level: 'info', title: 'La relecture n\'a pas pu se faire', detail: `Une règle du document n'a pas pu être lue : ${String((e && e.message) || e).slice(0, 200)}` });
  // Un éditeur ne lit pas les règles du document (voir role.js) : relire ce qu'il voit ne dirait rien de vrai, la relecture n'est alors pas proposée.
  const lintAvailable = () => canReadRules(state.role);
  const lint = () => { if (!lintAvailable()) return []; try { return points(); } catch (e) { return [failure(e)]; } };
  // Le correctif d'un point : son choix s'ajoute au brouillon (rien n'est appliqué avant « Valider »).
  const fixPoint = point => { if (point.fix) addChoice(point.fix.choice); };
  return { lint, lintAvailable, fixPoint };
}
