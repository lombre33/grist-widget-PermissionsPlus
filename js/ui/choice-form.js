// Le formulaire « Masquer ceci » : l'effet, les conditions (pour des lignes) et le public. Un seul clic sur
// une table, une colonne ou une cellule l'ouvre déjà rempli.
import { h } from '../../kit/js/dom.js';
import { OPERATORS, columnKind, combineConditions, conditionSentence, needsValue, operatorLabel } from '../acl/condition.js';
import { decodeCell } from '../acl/formula-eval.js';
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

// Les fiches qu'une colonne référence, pour les proposer par leur vraie valeur (celle que la référence montre) et non par leur numéro :
// [{ value: numéro, label }] ; rien si la table visée n'est pas chargée.
export function refOptions(store, column) {
  const type = String(column.type || '');
  const target = type.startsWith('Ref:') || type.startsWith('RefList:') ? type.split(':')[1] : null;
  if (!target || !store.state.rows.has(target)) return null;
  const labelCol = column.visible;
  return store.rowsOf(target).map(r => {
    const shown = labelCol && r[labelCol] !== undefined ? decodeCell(r[labelCol]) : null;
    return { value: String(r.id), label: shown !== null && shown !== '' && shown !== undefined ? String([].concat(shown).join(', ')) : `#${r.id}` };
  });
}

// Une ligne de condition : colonne, opérateur, valeur (pour une référence : une liste des vraies valeurs de la table visée).
function conditionRow(columns, initial, onRemove, refsOf = () => null) {
  const col = h('select', { 'aria-label': 'Colonne' }, ...columns.map(c => h('option', { value: c.colId }, c.label)));
  const op = h('select', { 'aria-label': 'Condition' });
  const value = h('input', { type: 'text', 'aria-label': 'Valeur', placeholder: 'valeur' });
  const pick = h('select', { 'aria-label': 'Valeur', hidden: true });
  const columnOf = () => columns.find(c => c.colId === col.value);
  const kindOf = () => columnKind(columnOf().type);
  const refs = () => ((kindOf() === 'ref' || kindOf() === 'reflist') ? refsOf(columnOf()) : null);
  const showValue = () => {
    const list = needsValue(op.value) ? refs() : null;
    if (list && list.length) { pick.replaceChildren(...list.map(o => h('option', { value: o.value }, o.label))); if (value.value && list.some(o => o.value === value.value)) pick.value = value.value; }
    pick.hidden = !(list && list.length);
    value.hidden = !needsValue(op.value) || !pick.hidden;
  };
  const fillOps = () => {
    const previous = op.value;
    op.replaceChildren(...OPERATORS[kindOf()].map(o => h('option', { value: o }, operatorLabel(o))));
    if ([...op.options].some(o => o.value === previous)) op.value = previous;
    showValue();
  };
  col.addEventListener('change', () => { value.value = ''; fillOps(); });
  op.addEventListener('change', showValue);
  if (initial) { col.value = initial.colId; fillOps(); op.value = initial.op; value.value = initial.value ?? ''; showValue(); } else fillOps();
  const remove = onRemove ? h('button', { type: 'button', class: 'btn link', on: { click: onRemove }, 'aria-label': 'Retirer cette condition' }, 'Retirer') : null;
  const node = h('div', { class: 'inline' }, col, op, value, pick, remove);
  const read = () => {
    const picked = !pick.hidden && pick.selectedOptions[0];
    return { colId: col.value, op: op.value, value: picked ? pick.value : value.value, kindOf: kindOf(), ...(picked ? { valueLabel: picked.textContent } : {}) };
  };
  return { node, read, colLabel: () => columnOf().label };
}

function conditionsField(columns, firstCondition, refsOf) {
  const rows = [];
  const holder = h('div', { class: 'pp-form' });
  const join = h('select', { 'aria-label': 'Relier les conditions' }, h('option', { value: 'and' }, 'Toutes ces conditions'), h('option', { value: 'or' }, 'Au moins une de ces conditions'));
  const add = h('button', { type: 'button', class: 'btn link', on: { click: () => addRow() } }, '+ Ajouter une condition');
  function addRow(initial) {
    const row = conditionRow(columns, initial, rows.length ? () => { rows.splice(rows.indexOf(row), 1); row.node.remove(); sync(); } : null, refsOf);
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
  // Les valeurs des références se proposent par leur vraie valeur : on charge les tables visées avant d'ouvrir le formulaire.
  if (target.scope === 'rows') await store.wantRows(columns.filter(c => /^Ref(List)?:/.test(c.type)).map(c => c.type.split(':')[1]));
  const first = target.cell ? { colId: target.cell.colId, op: 'eq', value: target.cell.value === null || target.cell.value === undefined ? '' : String(target.cell.value) } : null;
  const conditions = target.scope === 'rows' ? conditionsField(columns, first, column => refOptions(store, column)) : null;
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
