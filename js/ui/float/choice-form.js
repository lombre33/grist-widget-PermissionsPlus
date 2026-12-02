// Le formulaire « Masquer ceci » : l'effet, les conditions (pour des lignes) et le public. Un seul clic sur
// une table, une colonne ou une cellule l'ouvre déjà rempli.
import { h } from '../../../kit/js/dom.js';
import { OPERATORS, columnKind, combineConditions, conditionSentence, needsValue, operatorLabel } from '../../acl/formula/condition.js';
import { matchingRows } from '../../acl/simulate/rules-applied.js';
import { refRowLabel, refTarget } from '../../acl/formula/ref-labels.js';
import { audienceField, suggestAudience } from './audience.js';
import { openWindow } from '../parts/window.js';

// Un mot par droit, les mêmes que dans la barre d'icônes et dans les phrases : voir, ajouter, modifier, supprimer.
const EFFECTS = {
  table: [
    ['hide', 'Masquer la table'],
    ['readonly', "Interdire d'y ajouter, de la modifier et d'y supprimer"],
  ],
  column: [
    ['hide', 'Masquer la colonne'],
    ['readonly', 'Interdire de la modifier'],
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
  return { node, read: () => inputs.find(i => i.input.checked).value };
}

// Les fiches qu'une colonne référence, pour les proposer par leur vraie valeur (celle que la référence montre) et non par leur numéro :
// [{ value: numéro, label }] ; rien si la table visée n'est pas chargée.
function refOptions(store, column) {
  const target = refTarget(column);
  if (!target || !store.state.rows.has(target)) return null;
  return store.rowsOf(target).map(r => ({ value: String(r.id), label: refRowLabel(column, r) }));
}

// Les valeurs qu'une colonne peut prendre quand la liste est connue : les choix d'une colonne à choix, les fiches d'une référence (par leur vraie valeur). null sinon (saisie libre).
function valueOptions(column, refsOf = () => null) {
  const kind = columnKind(column.type);
  if (kind === 'ref' || kind === 'reflist') return refsOf(column);
  if ((kind === 'choice' || kind === 'list') && (column.choices || []).length)
    return column.choices.map(c => ({ value: String(c), label: String(c) }));
  return null;
}

// La colonne qu'on propose d'abord : la première dont les valeurs se choisissent dans une liste (choix, référence, case à cocher), sinon la première.
const defaultColumn = columns => columns.find(c => ['choice', 'list', 'ref', 'reflist', 'bool'].includes(columnKind(c.type))) || columns[0];

// Une ligne de condition : colonne, opérateur, valeur (une liste des valeurs possibles quand on les connaît, sinon une saisie libre).
function conditionRow(columns, initial, onRemove, refsOf = () => null) {
  const col = h('select', { 'aria-label': 'Colonne' }, ...columns.map(c => h('option', { value: c.colId }, c.label)));
  const op = h('select', { 'aria-label': 'Condition' });
  const value = h('input', { type: 'text', 'aria-label': 'Valeur', placeholder: 'valeur' });
  const pick = h('select', { 'aria-label': 'Valeur', hidden: true });
  const columnOf = () => columns.find(c => c.colId === col.value);
  const kindOf = () => columnKind(columnOf().type);
  const refs = () => valueOptions(columnOf(), refsOf);
  const showValue = () => {
    const list = needsValue(op.value) ? refs() : null;
    // Une valeur de départ absente de la liste (une case cliquée) reste proposée : on ne la perd pas.
    if (list && list.length && value.value && !list.some(o => o.value === value.value))
      list.push({ value: value.value, label: value.value });
    if (list && list.length) {
      pick.replaceChildren(...list.map(o => h('option', { value: o.value }, o.label)));
      if (value.value && list.some(o => o.value === value.value)) pick.value = value.value;
    }
    pick.hidden = !(list && list.length);
    value.hidden = !needsValue(op.value) || !pick.hidden;
  };
  const fillOps = () => {
    const previous = op.value;
    op.replaceChildren(...OPERATORS[kindOf()].map(o => h('option', { value: o }, operatorLabel(o))));
    if ([...op.options].some(o => o.value === previous)) op.value = previous;
    showValue();
  };
  col.addEventListener('change', () => {
    value.value = '';
    fillOps();
  });
  op.addEventListener('change', showValue);
  if (initial) {
    col.value = initial.colId;
    fillOps();
    op.value = initial.op;
    value.value = initial.value ?? '';
    showValue();
  } else {
    col.value = defaultColumn(columns).colId;
    fillOps();
  }
  const remove = onRemove
    ? h('button', { type: 'button', class: 'btn link', on: { click: onRemove }, 'aria-label': 'Retirer cette condition' }, 'Retirer')
    : null;
  const node = h('div', { class: 'inline' }, col, op, value, pick, remove);
  const read = () => {
    const picked = !pick.hidden && pick.selectedOptions[0];
    return {
      colId: col.value,
      op: op.value,
      value: picked ? pick.value : value.value,
      kindOf: kindOf(),
      ...(picked ? { valueLabel: picked.textContent } : {}),
    };
  };
  return { node, read, colLabel: () => columnOf().label };
}

function conditionsField(columns, firstCondition, refsOf) {
  const rows = [];
  const holder = h('div', { class: 'pp-form' });
  const join = h(
    'select',
    { 'aria-label': 'Relier les conditions' },
    h('option', { value: 'and' }, 'Toutes ces conditions'),
    h('option', { value: 'or' }, 'Au moins une de ces conditions'),
  );
  const add = h('button', { type: 'button', class: 'btn link', on: { click: () => addRow() } }, '+ Ajouter une condition');
  function addRow(initial) {
    const row = conditionRow(
      columns,
      initial,
      rows.length
        ? () => {
            rows.splice(rows.indexOf(row), 1);
            row.node.remove();
            sync();
          }
        : null,
      refsOf,
    );
    rows.push(row);
    holder.insertBefore(row.node, add);
    sync();
  }
  const sync = () => {
    join.hidden = rows.length < 2;
  };
  holder.append(h('span', { class: 'label' }, 'Lignes concernées : celles où'), join, add);
  addRow(firstCondition);
  return {
    node: holder,
    read: () => ({
      join: join.value,
      items: rows.map(r => r.read()),
      sentence: rows.map(r => conditionSentence(r.read(), r.colLabel())).join(join.value === 'or' ? ' ou ' : ' et '),
    }),
  };
}

// L'aperçu sous les conditions : combien de lignes elles retiennent, ou le dire quand aucune ne correspond (une faute de frappe pose une règle qui ne touche rien).
function previewField(store, target, conditions) {
  const node = h('p', { class: 'hint preview', id: 'pp-cond-preview', role: 'status', 'aria-live': 'polite' });
  const update = () => {
    const people = store.people();
    const formula = combineConditions(conditions.read(), people && people.attrName);
    const rows = store.rowsOf(target.tableId);
    if (!formula || !store.state.rows.has(target.tableId)) {
      node.textContent = '';
      node.classList.remove('is-empty');
      return;
    }
    const ids = matchingRows(formula, rows, store.userOf());
    node.classList.toggle('is-empty', Boolean(ids) && !ids.length);
    if (!ids) {
      node.textContent = 'Impossible de compter les lignes pour cette condition.';
      return;
    }
    const scope = rows.length >= 2000 ? ` (parmi les ${rows.length} premières lignes)` : '';
    node.textContent = ids.length
      ? `${ids.length} ligne${ids.length > 1 ? 's' : ''} sur ${rows.length}${scope}.`
      : `Aucune ligne sur ${rows.length} ne correspond : la règle ne changerait rien.`;
  };
  conditions.node.addEventListener('input', update);
  conditions.node.addEventListener('change', update);
  conditions.node.addEventListener('click', () => setTimeout(update, 0));
  update();
  return node;
}

// Ouvre le formulaire. `target` : { scope: 'table' | 'column' | 'rows', tableId, colId?, cell?: { colId, value } }.
export async function askChoice(store, target) {
  const { state } = store;
  const table = state.schema.tables.get(target.tableId);
  const people = store.people();
  const effect = effectField(target.scope);
  const audience = audienceField(people, store.audience() || suggestAudience(state.persona, people, state.lastAudience));
  const columns = table.columns;
  // Les valeurs des références se proposent par leur vraie valeur : on charge les tables visées avant d'ouvrir le formulaire.
  if (target.scope === 'rows')
    await store.wantRows([target.tableId, ...columns.filter(c => /^Ref(List)?:/.test(c.type)).map(c => c.type.split(':')[1])]);
  const first = target.cell
    ? {
        colId: target.cell.colId,
        op: 'eq',
        value: target.cell.value === null || target.cell.value === undefined ? '' : String(target.cell.value),
      }
    : null;
  const conditions = target.scope === 'rows' ? conditionsField(columns, first, column => refOptions(store, column)) : null;
  const title =
    target.scope === 'table'
      ? `Table « ${target.tableId} »`
      : target.scope === 'column'
        ? `Colonne « ${target.colId} »`
        : `Lignes de « ${target.tableId} »`;
  const content = h(
    'div',
    { class: 'pp-form' },
    effect.node,
    conditions && conditions.node,
    conditions && previewField(store, target, conditions),
    audience.node,
    !people && h('p', { class: 'hint' }, "Pour viser un groupe, reliez d'abord une table de personnes (onglet « Personnes »)."),
  );
  let added = false;
  await openWindow({
    title,
    content,
    okLabel: 'Ajouter au brouillon',
    onOk() {
      const who = audience.read();
      if (who.kind === 'email' && !/^\S+@\S+$/.test(who.value)) return 'Saisissez une adresse e-mail valide.';
      const choice = { effect: effect.read(), scope: target.scope, tableId: target.tableId, colId: target.colId, audience: who };
      if (conditions) {
        const group = conditions.read();
        const formula = combineConditions(group, people && people.attrName);
        if (!formula) return 'Complétez la condition.';
        choice.condition = formula;
        choice.conditionText = group.sentence;
      }
      state.lastAudience = who;
      store.addChoice(choice);
      added = true;
      return true;
    },
  });
  return added;
}
