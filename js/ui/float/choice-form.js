// Le formulaire « Masquer ceci » : l'effet, les conditions (pour des lignes, ou pour une colonne seulement sur certaines lignes) et le public. Un seul clic sur
// une table, une colonne ou une cellule l'ouvre déjà rempli ; « Condition… » sur une table ou sur l'en-tête d'une colonne l'ouvre pour poser une condition.
import { h } from '../../../kit/js/dom.js';
import { combineConditions, missingValue, notANumber, numberProblem } from '../../acl/formula/condition.js';
import { sameExistingRule } from '../../acl/rules/existing-conditions.js';
import { choiceLabel } from '../../acl/words/wording.js';
import { findChoice } from '../../app/actions/effects.js';
import { audienceField, suggestAudience } from './audience.js';
import { conditionsField, previewField } from './condition-editor.js';
import { refOptions } from './condition-row.js';
import { existingBlock } from './existing-block.js';
import { openWindow } from '../parts/window.js';

// Un mot par droit, les mêmes que dans la barre d'icônes et dans les phrases : voir, ajouter, modifier, supprimer.
const EFFECTS = {
  table: [
    ['hide', 'Masquer la table'],
    ['readonly', "Interdire d'y ajouter, de la modifier et d'y supprimer"],
  ],
  column: [
    ['hide', 'Masquer cette colonne'],
    ['noupdate', 'Interdire de la modifier'],
  ],
  rows: [
    ['hide', 'Masquer ces lignes'],
    ['noupdate', 'Interdire de les modifier'],
    ['nodelete', 'Interdire de les supprimer'],
    ['readonly', 'Interdire de les modifier et de les supprimer'],
  ],
};

function effectField(scope) {
  const name = `effect-${Math.random().toString(36).slice(2, 6)}`;
  const inputs = EFFECTS[scope].map(([value, label], i) => ({
    value,
    input: h('input', { type: 'radio', name, value, checked: i === 0 }),
    label,
  }));
  const node = h(
    'div',
    { class: 'pp-form', role: 'radiogroup', 'aria-label': 'Effet' },
    ...inputs.map(({ input, label }) => h('label', { class: 'radio' }, input, h('span', {}, label))),
  );
  return {
    node,
    read: () => inputs.find(i => i.input.checked).value,
    set: value => (inputs.find(i => i.value === value) || inputs[0]).input.click(),
  };
}

// Les lignes de condition d'une fenêtre : pour des lignes, ou pour une colonne seulement sur celles où la condition est vraie. Une table se règle d'un bloc : pas de condition.
const CONDITION_LABEL = { rows: 'Lignes concernées : celles où', column: 'Sur les lignes où' };

// La condition de départ : celle d'une case cliquée (« cette colonne vaut comme ici »), ou rien.
const startCondition = cell =>
  cell ? { colId: cell.colId, op: 'eq', value: cell.value === null || cell.value === undefined ? '' : String(cell.value) } : null;

const titleOf = target =>
  target.scope === 'table'
    ? `Table « ${target.tableId} »`
    : target.scope === 'column'
      ? `Colonne « ${target.colId} » de « ${target.tableId} »`
      : `Lignes de « ${target.tableId} »`;

// Le choix que la fenêtre pose, ou le texte de ce qui manque (une adresse invalide, une condition incomplète).
function readChoice(store, target, { effect, audience, conditions }) {
  const people = store.people();
  const who = audience.read();
  if (who.kind === 'email' && !/^\S+@\S+$/.test(who.value)) return 'Saisissez une adresse e-mail valide.';
  const choice = { effect: effect.read(), scope: target.scope, tableId: target.tableId, colId: target.colId, audience: who };
  if (conditions) {
    const group = conditions.read();
    const formula = combineConditions(group, people && people.attrName);
    if (missingValue(group)) return 'Complétez la condition : une valeur manque.';
    const bad = notANumber(group);
    if (bad) return numberProblem(bad);
    if (!formula)
      return "Cette condition ne peut pas s'écrire : « désigne la personne connectée » demande une table des personnes reliée (panneau « Types d'utilisateurs »). Reliez-la, ou choisissez une autre condition.";
    choice.condition = formula;
    choice.conditionText = group.sentence;
  }
  return choice;
}

// La phrase du résultat, sous les conditions : ce que le choix fera, dit comme dans la liste des changements. Elle suit la saisie.
function sentenceField(store, target, fields) {
  const node = h('p', { class: 'hint said', id: 'pp-cond-sentence', 'aria-live': 'polite' });
  const update = () => {
    const choice = readChoice(store, target, fields);
    node.textContent = typeof choice === 'string' ? '' : `${choiceLabel(choice, store.people())}.`;
  };
  fields.node.addEventListener('input', update);
  fields.node.addEventListener('change', update);
  fields.node.addEventListener('click', () => setTimeout(update, 0));
  update();
  return node;
}

// Ouvre le formulaire. `target` : { scope: 'table' | 'column' | 'rows', tableId, colId?, cell?: { colId, value } }. Rend vrai quand un choix est ajouté au brouillon.
export async function askChoice(store, target) {
  const { state } = store;
  const table = state.schema.tables.get(target.tableId);
  const people = store.people();
  const effect = effectField(target.scope);
  const audience = audienceField(people, store.audience() || suggestAudience(state.persona, people, state.lastAudience));
  const columns = table.columns;
  const withRows = target.scope === 'rows' || target.scope === 'column';
  // Les valeurs des références se proposent par leur vraie valeur : on charge les tables visées avant d'ouvrir le formulaire.
  if (withRows) await store.wantRows([target.tableId, ...columns.filter(c => /^Ref(List)?:/.test(c.type)).map(c => c.type.split(':')[1])]);
  const conditions = withRows
    ? conditionsField(columns, startCondition(target.cell), column => refOptions(store, column), CONDITION_LABEL[target.scope])
    : null;
  const fields = { effect, audience, conditions, node: h('div', { class: 'pp-form' }) };
  // Les règles déjà posées pour ce public : « Modifier » en reprend une dans la fenêtre (effet et lignes de condition).
  const already = withRows ? existingBlock(store, target, { audience, columns, onReuse: entry => reuse(entry) }) : null;
  const reuse = entry => {
    effect.set(entry.effect);
    conditions.load(entry.group);
    conditions.node.dispatchEvent(new Event('change', { bubbles: true }));
  };
  fields.node.append(
    ...(already ? [already.node] : []),
    effect.node,
    ...(conditions ? [conditions.node, previewField(store, target, conditions)] : []),
    audience.node,
    ...(people
      ? []
      : [h('p', { class: 'hint' }, "Pour viser un groupe, reliez d'abord une table de personnes (« Types d'utilisateurs »).")]),
  );
  fields.node.append(sentenceField(store, target, fields));
  // Une erreur dite à la validation (« une valeur manque ») disparaît dès qu'on change la saisie : elle ne reste pas affichée sous une condition devenue complète.
  const clearError = () => fields.node.querySelector('.err')?.remove();
  fields.node.addEventListener('input', clearError);
  fields.node.addEventListener('change', clearError);
  let added = false;
  await openWindow({
    title: titleOf(target),
    content: fields.node,
    okLabel: 'Ajouter au brouillon',
    size: withRows ? 'cond' : 'md',
    onOk() {
      const choice = readChoice(store, target, fields);
      if (typeof choice === 'string') return choice;
      state.lastAudience = choice.audience;
      const replacing = already && already.editing();
      // Une règle du document qui dit déjà exactement cela n'est pas posée une deuxième fois (si on la modifie sans rien changer, la fenêtre se referme).
      const same = sameExistingRule(state.model, state.draft, choice, store.people());
      if (same && replacing && same.id === replacing.ruleId) return true;
      if (same) return 'Déjà posée pour ce public : « Modifier », en haut, la reprend.';
      // Le même choix déjà au brouillon (même droit, même endroit, même condition, même public) n'est pas ajouté deux fois.
      const dup = findChoice(state.draft, choice, choice.audience);
      if (replacing) {
        if (dup) store.removeExisting(replacing.ruleId);
        else store.replaceExisting(replacing.ruleId, choice);
      } else if (!dup) store.addChoice(choice);
      added = true;
      return true;
    },
  });
  return added;
}
