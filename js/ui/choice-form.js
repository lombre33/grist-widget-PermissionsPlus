// Le formulaire « Masquer ceci » : l'effet, les conditions (pour des lignes) et le public. Un seul clic sur
// une table, une colonne ou une cellule l'ouvre déjà rempli.
import { h } from '../../kit/js/dom.js';
import { OPERATORS, columnKind, combineConditions, conditionSentence, needsValue, operatorLabel } from '../acl/condition.js';
import { audienceField, suggestAudience } from './audience.js';
import { openWindow } from './window.js';

const EFFECTS = {
  table: [['hide', 'Masquer la table'], ['readonly', 'La laisser visible mais en lecture seule']],
  column: [['hide', 'Masquer la colonne'], ['readonly', 'La laisser visible mais en lecture seule']],
  rows: [['hide', 'Masquer ces lignes'], ['noupdate', 'Empêcher de les modifier'], ['nodelete', 'Empêcher de les supprimer'], ['readonly', 'Les laisser visibles mais en lecture seule']],
};

function effectField(scope) {
  const name = `effect-${Math.random().toString(36).slice(2, 6)}`;
  const inputs = EFFECTS[scope].map(([value, label], i) => ({ value, input: h('input', { type: 'radio', name, value, checked: i === 0 }), label }));
  const node = h('div', { class: 'pp-form', role: 'radiogroup', 'aria-label': 'Effet' },
    ...inputs.map(({ input, label }) => h('label', { class: 'radio' }, input, h('span', {}, label))));
  return { node, read: () => inputs.find(i => i.input.checked).value };
}

// Une ligne de condition : colonne, opérateur, valeur.
function conditionRow(columns, initial, onRemove) {
  const col = h('select', { 'aria-label': 'Colonne' }, ...columns.map(c => h('option', { value: c.colId }, c.label)));
  const op = h('select', { 'aria-label': 'Condition' });
  const value = h('input', { type: 'text', 'aria-label': 'Valeur', placeholder: 'valeur' });
  const kindOf = () => columnKind(columns.find(c => c.colId === col.value).type);
  const fillOps = () => {
    const previous = op.value;
    op.replaceChildren(...OPERATORS[kindOf()].map(o => h('option', { value: o }, operatorLabel(o))));
    if ([...op.options].some(o => o.value === previous)) op.value = previous;
    value.hidden = !needsValue(op.value);
  };
  col.addEventListener('change', fillOps);
  op.addEventListener('change', () => { value.hidden = !needsValue(op.value); });
  if (initial) { col.value = initial.colId; fillOps(); op.value = initial.op; value.value = initial.value ?? ''; value.hidden = !needsValue(op.value); } else fillOps();
  const remove = onRemove ? h('button', { type: 'button', class: 'btn link', on: { click: onRemove }, 'aria-label': 'Retirer cette condition' }, 'Retirer') : null;
  const node = h('div', { class: 'inline' }, col, op, value, remove);
  return { node, read: () => ({ colId: col.value, op: op.value, value: value.value, kindOf: kindOf() }), colLabel: () => columns.find(c => c.colId === col.value).label };
}

function conditionsField(columns, firstCondition) {
  const rows = [];
  const holder = h('div', { class: 'pp-form' });
  const join = h('select', { 'aria-label': 'Relier les conditions' }, h('option', { value: 'and' }, 'Toutes ces conditions'), h('option', { value: 'or' }, 'Au moins une de ces conditions'));
  const add = h('button', { type: 'button', class: 'btn link', on: { click: () => addRow() } }, '+ Ajouter une condition');
  function addRow(initial) {
    const row = conditionRow(columns, initial, rows.length ? () => { rows.splice(rows.indexOf(row), 1); row.node.remove(); sync(); } : null);
    rows.push(row);
    holder.insertBefore(row.node, add);
    sync();
  }
  const sync = () => { join.hidden = rows.length < 2; };
  holder.append(h('span', { class: 'label' }, 'Lignes concernées : celles où'), join, add);
  addRow(firstCondition);
  return { node: holder, read: () => ({ join: join.value, items: rows.map(r => r.read()), sentence: rows.map(r => conditionSentence(r.read(), r.colLabel())).join(join.value === 'or' ? ' ou ' : ' et ') }) };
}

// Ouvre le formulaire. `target` : { scope: 'table' | 'column' | 'rows', tableId, colId?, cell?: { colId, value } }.
export async function askChoice(store, target) {
  const { state } = store;
  const table = state.schema.tables.get(target.tableId);
  const people = store.people();
  const effect = effectField(target.scope);
  const audience = audienceField(people, store.audience() || suggestAudience(state.persona, people, state.lastAudience));
  const columns = table.columns;
  const first = target.cell ? { colId: target.cell.colId, op: 'eq', value: target.cell.value === null || target.cell.value === undefined ? '' : String(target.cell.value) } : null;
  const conditions = target.scope === 'rows' ? conditionsField(columns, first) : null;
  const title = target.scope === 'table' ? `Table « ${target.tableId} »` : target.scope === 'column' ? `Colonne « ${target.colId} »` : `Lignes de « ${target.tableId} »`;
  const content = h('div', { class: 'pp-form' }, effect.node, conditions && conditions.node, audience.node,
    !people && h('p', { class: 'hint' }, 'Pour viser un groupe, reliez d\'abord une table de personnes (onglet « Personnes »).'));
  let added = false;
  await openWindow({
    title, content, okLabel: 'Ajouter au brouillon',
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
