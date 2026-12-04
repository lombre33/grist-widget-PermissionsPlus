// Les règles déjà posées dans le document que la fenêtre « Condition… » montre : toutes celles qui limitent ce public sur des lignes d'une table (ou sur une colonne seulement
// sur certaines lignes), comme les pastilles « Limité » les comptent, qu'elles viennent de ce widget ou d'une main dans la page des règles de Grist. Une règle `(public) and (condition)`
// écrite par ce widget se relit en lignes de condition : la fenêtre peut la reprendre (« Modifier »). Les autres se disent en phrase, sans être reprises.
// On refuse aussi d'en poser une deuxième identique.
import { groupSentence, isGroup } from '../formula/condition.js';
import { readCondition } from '../formula/condition-read.js';
import { appliedByTable } from '../simulate/rules-applied.js';
import { rowConditionSentence, whoSentence } from '../words/phrase.js';
import { splitWho } from '../words/rules-who.js';
import { choiceLabel } from '../words/wording.js';
import { audienceFormula, choicePermissions } from './draft.js';
import { lenientPermissions, permissionsToText } from './permissions.js';

const EFFECTS = { rows: ['hide', 'noupdate', 'nodelete', 'readonly'], column: ['hide', 'noupdate'] };
const normal = text => permissionsToText(lenientPermissions(text));

// La ressource qui porte ces règles : celle de la table entière (« * »), ou celle de la colonne seule.
const resourceOf = (model, target) =>
  (model ? model.resources : []).find(
    r =>
      r.tableId === target.tableId &&
      (target.scope === 'column' ? r.colIds !== '*' && r.colIds.length === 1 && r.colIds[0] === target.colId : r.colIds === '*'),
  );

// La condition avec ses libellés (colonne, valeur) pour la dire en mots comme à l'écran.
function labelled(group, columns, labelOf) {
  return {
    ...group,
    items: group.items.map(item => {
      if (isGroup(item)) return labelled(item, columns, labelOf);
      const column = columns.find(c => c.colId === item.colId);
      const valueLabel = item.value === undefined ? undefined : labelOf(column, item.value);
      return { ...item, colLabel: column.label, ...(valueLabel === undefined ? {} : { valueLabel }) };
    }),
  };
}

// Le même public ? (une adresse se compare sans tenir compte de la casse ni des espaces.)
const clean = audience =>
  audience.kind === 'email'
    ? String(audience.value ?? '')
        .trim()
        .toLowerCase()
    : String(audience.value ?? '');
const sameAudience = (a, b) => Boolean(a) && a.kind === b.kind && clean(a) === clean(b);

// Ce que chaque règle du document retire à la personne qui représente ce public, lu comme les pastilles le lisent : ruleId -> { effects, conditionText }.
// Rien quand on n'a pas de personne pour ce public (`user` absent).
function limitsOf(resource, target, { user, people, words }) {
  const out = new Map();
  if (!user) return out;
  const found = appliedByTable({ next: { resources: [resource] }, user, people, words }).get(target.tableId);
  for (const item of found ? found.items : []) {
    const here = item.scope === target.scope && (target.scope === 'rows' || item.colId === target.colId);
    // Sur une colonne, seule une règle qui ne vise que certaines lignes est de cette fenêtre : celle de toute la colonne se règle par les icônes.
    if (!here || !item.ruleId || item.origin !== 'existing' || !EFFECTS[target.scope].includes(item.effect)) continue;
    if (target.scope === 'column' && !item.conditionText) continue;
    const limit = out.get(item.ruleId) || { effects: [], conditionText: '' };
    limit.effects.push(item.effect);
    limit.conditionText = limit.conditionText || item.conditionText || '';
    out.set(item.ruleId, limit);
  }
  return out;
}

// Le droit que dit un ensemble d'effets : « masquer », « interdire de modifier »… ; « lecture seule » quand modifier et supprimer sont refusés ensemble.
function effectOf(effects) {
  if (effects.includes('hide')) return 'hide';
  const update = effects.includes('noupdate');
  const remove = effects.includes('nodelete');
  return update && remove ? 'readonly' : update ? 'noupdate' : remove ? 'nodelete' : null;
}

// Les règles du document pour ce public sur cette cible : [{ ruleId, effect, group, text, reusable }]. `target` : { scope: 'rows' | 'column', tableId, colId? } ; `draft` : celui du store
// (les règles qu'il retire ou dont il change les droits n'y figurent plus) ; `labelOf(column, value)` : le libellé d'une valeur de référence, ou undefined ;
// `user` : la personne qui représente ce public (store.userOf), `words` : les mots des conditions (store.words).
// `reusable` : la règle est de la forme du widget pour ce public, `group` ses lignes de condition ; sinon `group` est null et la règle n'est que dite.
export function existingConditionRules(
  model,
  draft,
  target,
  audience,
  { people, columns, labelOf = () => undefined, user = null, words = null },
) {
  const who = audienceFormula(audience, people);
  const resource = resourceOf(model, target);
  if (!who || !resource) return [];
  const limits = limitsOf(resource, target, { user, people, words });
  return resource.rules.flatMap(rule => {
    if (!rule.id || rule.origin !== 'existing' || (draft.removed || []).includes(rule.id) || (draft.edits || {})[rule.id] !== undefined)
      return [];
    const split = splitWho(rule.aclFormula, people);
    const own = sameAudience(split.audience, audience);
    const limit = limits.get(rule.id);
    if (!own && !limit) return [];
    const matched = EFFECTS[target.scope].find(
      e => normal(choicePermissions({ effect: e, scope: target.scope })) === normal(rule.permissionsText),
    );
    const group = own && matched ? readCondition(split.cond, columns) : null;
    // Une règle qui ne se relit pas n'est montrée que si elle limite vraiment ce public sur ces lignes (« masquer la table » ou « rien sauf ça » ne sont pas des lignes à condition).
    const effect = group ? matched : limit && effectOf(limit.effects);
    if (!effect) return [];
    if (group) {
      const text = choiceLabel({ ...target, effect, audience, conditionText: groupSentence(labelled(group, columns, labelOf)) }, people);
      return [{ ruleId: rule.id, effect, group, reusable: true, text: `${text}.` }];
    }
    // Une règle écrite autrement : on la dit avec ses mots, et le public qu'elle vise (celui de la fenêtre quand c'est le même).
    const conditionText =
      (limit && limit.conditionText) || rowConditionSentence(split.cond || rule.aclFormula, resource, words) || 'selon sa formule';
    const said = own ? {} : { who: whoSentence(rule.aclFormula, people) || 'ce public' };
    const text = choiceLabel({ ...target, effect, audience, conditionText }, people, said);
    return [{ ruleId: rule.id, effect, group: null, reusable: false, text: `${text}.` }];
  });
}

// La règle du document qui dit déjà exactement ce choix (même droit, même condition, même public), ou undefined : on n'en pose pas une deuxième.
export function sameExistingRule(model, draft, choice, people) {
  const who = audienceFormula(choice.audience, people);
  const resource = resourceOf(model, choice);
  const permissions = choicePermissions(choice);
  if (!who || !resource || !permissions || !choice.condition) return undefined;
  const formula = `(${who}) and (${choice.condition})`;
  return resource.rules.find(
    rule =>
      rule.id &&
      rule.origin === 'existing' &&
      !(draft.removed || []).includes(rule.id) &&
      (draft.edits || {})[rule.id] === undefined &&
      rule.aclFormula === formula &&
      normal(rule.permissionsText) === normal(permissions),
  );
}
