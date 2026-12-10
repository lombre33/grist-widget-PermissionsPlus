// « Tout donner » / « tout retirer » un droit à un public sur tout le document : le geste du brouillon. Le moteur (règles, remise à zéro, vérification) est dans js/acl/rules/document-rights.js
// et document-reach.js ; ici on lit l'état, on fait le geste sur une copie du brouillon, on vérifie ce que Grist en ferait, puis on pose le tout en un seul geste à annuler. Aucun DOM.
import { MEMO_PREFIX } from '../../acl/rules/model.js';
import { audienceFormula } from '../../acl/rules/draft.js';
import { newRawId } from '../../acl/rules/draft-rules.js';
import { audienceKey, bitsOf, documentRule, documentState, resetBits, resetPlan } from '../../acl/rules/document-rights.js';
import { cappedBits, reachRules, unmet } from '../../acl/rules/document-reach.js';
import { alreadyText, gestureLabel, gestureNotice } from '../../acl/words/document-rights-words.js';
import { audienceLabel } from '../../acl/words/wording.js';
import { audienceOf, personaOfAudience } from '../state/persona.js';

const NOT_FOR_OWNERS =
  "Les propriétaires gardent tous les droits : on ne peut pas leur en retirer. Choisissez un autre type d'utilisateur.";
const PICK_SOMEONE = "Choisissez d'abord, en haut, qui vous voulez regarder : le geste vise ce type d'utilisateur.";
const copyOf = draft => JSON.parse(JSON.stringify(draft));

// Le brouillon dit-il la même chose ? (les identifiants des règles posées par un geste changent à chaque geste : on ne les compare pas)
const gist = draft =>
  JSON.stringify([
    draft.choices.map(c => c.id).sort(),
    [...draft.removed].sort(),
    Object.entries(draft.edits).sort(),
    draft.rules.map(({ rawId, ...rule }) => JSON.stringify(rule)).sort(),
  ]);

// Une personne de ce public, pour vérifier ce que les règles lui font. Un groupe, une personne ou une adresse se vérifient comme éditeur (le rôle regardé en haut n'est qu'un essai
// de l'aperçu : les règles s'appliquent à ses membres quel que soit leur rôle) ; un rôle, ou des visiteurs, gardent le leur.
export function auditUser({ audience, people, current, userOf }) {
  const persona = personaOfAudience(audience, people, current);
  const own = ['group', 'person', 'email', 'all', 'outsider'].includes(persona.kind) ? 'editors' : persona.role;
  return userOf({ ...persona, role: own });
}

// Le plan appliqué à une copie du brouillon : règles du document retirées ou changées, choix retirés, règles de gestes précédents amputées.
function applyPlan(draft, plan) {
  for (const id of plan.removed) if (!draft.removed.includes(id)) draft.removed.push(id);
  Object.assign(draft.edits, plan.edits);
  draft.choices = draft.choices.filter(choice => !plan.choiceIds.includes(choice.id));
  draft.rules = draft.rules.flatMap(rule => {
    if (!plan.rawEdits.has(rule.rawId)) return [rule];
    const text = plan.rawEdits.get(rule.rawId);
    return text ? [{ ...rule, permissionsText: text }] : [];
  });
}

export function createDocumentRightsActions(ctx) {
  const { state, set, record, people, effectiveModel, userOf } = ctx;
  const warn = text => set({ notice: { kind: 'warn', text } });

  // Ce que les règles (document et brouillon) disent déjà, droit par droit, du type regardé : { audience, states: { create, read, update, delete } } ; null pour un propriétaire.
  function documentRights() {
    const audience = audienceOf(state.persona, people());
    if (!audience) return null;
    return {
      audience,
      who: audienceLabel(audience, people()),
      states: documentState(effectiveModel(), audience, people()),
      saved: documentState(state.model, audience, people()),
      note: state.rightsNote && state.rightsNote.key === audienceKey(audience) ? state.rightsNote : null,
    };
  }

  // Le geste : `goal` vaut 'give' (tout donner), 'take' (tout retirer) ou 'clear' (comme avant : ne plus rien régler pour tout le document). Rend { status, notice }.
  function setDocumentRight(right, goal) {
    const audience = audienceOf(state.persona, people());
    if (!audience) {
      warn(state.persona.kind === 'owner' ? NOT_FOR_OWNERS : PICK_SOMEONE);
      return { status: 'blocked' };
    }
    const memo = `${MEMO_PREFIX} : ${gestureLabel(right, goal, audience, people())}`;
    const user = auditUser({ audience, people: people(), current: state.persona, userOf });
    const wanted = bitsOf(right, goal);
    const capped = cappedBits(wanted, user);
    const bits = { allow: wanted.allow.filter(key => !capped.includes(key)), deny: wanted.deny };
    const docRule = documentRule({ audience, people: people(), bits, memo });
    const plan = resetPlan(effectiveModel(), {
      audience,
      people: people(),
      bits: resetBits(right, goal),
      keepText: docRule ? docRule.permissionsText : '',
    });
    const draft = copyOf(state.draft);
    applyPlan(draft, plan);
    const who = audienceFormula(audience, people());
    const reach = goal === 'clear' ? [] : reachRules(effectiveModel(draft), { docRule: plan.kept ? null : docRule, bits, user, who, memo });
    const fresh = [...(plan.kept || !docRule ? [] : [docRule]), ...reach].map(rule => ({ rawId: newRawId(), gesture: true, ...rule }));
    draft.rules = [...fresh, ...draft.rules];
    if (gist(draft) === gist(state.draft)) {
      const kind = capped.length ? 'warn' : 'good';
      const text = capped.length
        ? gestureNotice({ right, goal, audience, people: people(), plan, reach, unmet: [], capped }).text
        : alreadyText(right, goal, audience, people());
      set({ notice: { kind, text }, rightsNote: { key: audienceKey(audience), kind, text, lines: [] } });
      return { status: 'same' };
    }
    const left = goal === 'clear' ? [] : unmet(effectiveModel(draft), { bits, user, schema: state.schema });
    const notice = gestureNotice({ right, goal, audience, people: people(), plan, reach, unmet: left, capped });
    record();
    state.draft = draft;
    set({ notice: { kind: notice.kind, text: notice.text }, rightsNote: { key: audienceKey(audience), ...notice } });
    return { status: 'done', notice, plan, reach, unmet: left };
  }

  return { documentRights, setDocumentRight };
}
