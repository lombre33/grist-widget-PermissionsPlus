// Les règles déjà posées dans le document que la fenêtre « Condition… » peut montrer : pour des lignes d'une table (ou pour une colonne seulement sur certaines lignes), une règle
// `(public) and (condition)` écrite par ce widget. On les relit pour les montrer, les reprendre dans la fenêtre et refuser d'en poser une deuxième identique.
import { groupSentence, isGroup } from '../formula/condition.js';
import { readCondition } from '../formula/condition-read.js';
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

// Les règles du document pour ce public sur cette cible : [{ ruleId, effect, group, text }]. `target` : { scope: 'rows' | 'column', tableId, colId? } ; `draft` : celui du store
// (les règles qu'il retire ou dont il change les droits n'y figurent plus) ; `labelOf(column, value)` : le libellé d'une valeur de référence, ou undefined.
export function existingConditionRules(model, draft, target, audience, { people, columns, labelOf = () => undefined }) {
  const who = audienceFormula(audience, people);
  const resource = resourceOf(model, target);
  if (!who || !resource) return [];
  const head = `(${who}) and (`;
  return resource.rules.flatMap(rule => {
    if (!rule.id || rule.origin !== 'existing' || (draft.removed || []).includes(rule.id) || (draft.edits || {})[rule.id] !== undefined)
      return [];
    if (!rule.aclFormula.startsWith(head) || !rule.aclFormula.endsWith(')')) return [];
    const effect = EFFECTS[target.scope].find(
      e => normal(choicePermissions({ effect: e, scope: target.scope })) === normal(rule.permissionsText),
    );
    const group = effect && readCondition(rule.aclFormula.slice(head.length, -1), columns);
    if (!group) return [];
    const text = choiceLabel({ ...target, effect, audience, conditionText: groupSentence(labelled(group, columns, labelOf)) }, people);
    return [{ ruleId: rule.id, effect, group, text: `${text}.` }];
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
