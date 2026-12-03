// L'éditeur de conditions des fenêtres « Lignes de… » et « Colonne… » : une ligne par condition (colonne, opérateur, valeur), reliées par « Et » ou « Ou » (un clic sur le mot change
// le lien de toutes les lignes, comme dans Publipostage+), un bouton « Retirer » sur chaque ligne (la dernière retirée laisse une ligne neuve : la fenêtre ne se vide jamais) et, sous
// les lignes, ce que la condition retient : combien de lignes, ou qu'aucune ne correspond. Les lignes sont rangées en colonnes alignées (css/app.css, `.crow`).
import { h } from '../../../kit/js/dom.js';
import { OPERATORS, columnKind, combineConditions, conditionSentence, needsValue, operatorLabel } from '../../acl/formula/condition.js';
import { matchingRows } from '../../acl/simulate/rules-applied.js';
import { refRowLabel, refTarget } from '../../acl/formula/ref-labels.js';
import { icon } from '../parts/icons.js';

// Les fiches qu'une colonne référence, pour les proposer par leur vraie valeur (celle que la référence montre) et non par leur numéro :
// [{ value: numéro, label }] ; rien si la table visée n'est pas chargée.
export function refOptions(store, column) {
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

// La valeur d'une ligne : une liste des valeurs possibles quand on les connaît (aucune faute de frappe possible), sinon une saisie libre.
function valueFields(columnOf, opOf, refsOf) {
  const value = h('input', { type: 'text', 'aria-label': 'Valeur', placeholder: 'valeur' });
  const pick = h('select', { 'aria-label': 'Valeur', hidden: true });
  const show = () => {
    const list = needsValue(opOf()) ? valueOptions(columnOf(), refsOf) : null;
    // Une valeur de départ absente de la liste (une case cliquée) reste proposée : on ne la perd pas.
    if (list && list.length && value.value && !list.some(o => o.value === value.value))
      list.push({ value: value.value, label: value.value });
    if (list && list.length) {
      pick.replaceChildren(...list.map(o => h('option', { value: o.value }, o.label)));
      if (value.value && list.some(o => o.value === value.value)) pick.value = value.value;
    }
    pick.hidden = !(list && list.length);
    value.hidden = !needsValue(opOf()) || !pick.hidden;
  };
  return { value, pick, show };
}

// Une ligne de condition : le mot qui la relie à la précédente (« Si », « Et », « Ou »), colonne, opérateur, valeur, « Retirer ».
function conditionRow(columns, initial, { onRemove, onJoin, refsOf }) {
  const col = h('select', { 'aria-label': 'Colonne' }, ...columns.map(c => h('option', { value: c.colId }, c.label)));
  const op = h('select', { 'aria-label': 'Condition' });
  const columnOf = () => columns.find(c => c.colId === col.value);
  const kindOf = () => columnKind(columnOf().type);
  const { value, pick, show } = valueFields(columnOf, () => op.value, refsOf);
  const fillOps = () => {
    const previous = op.value;
    op.replaceChildren(...OPERATORS[kindOf()].map(o => h('option', { value: o }, operatorLabel(o))));
    if ([...op.options].some(o => o.value === previous)) op.value = previous;
    show();
  };
  col.addEventListener('change', () => {
    value.value = '';
    fillOps();
  });
  op.addEventListener('change', show);
  col.value = (initial ? columns.find(c => c.colId === initial.colId) || defaultColumn(columns) : defaultColumn(columns)).colId;
  fillOps();
  if (initial) {
    if ([...op.options].some(o => o.value === initial.op)) op.value = initial.op;
    value.value = initial.value ?? '';
    show();
  }
  const first = h('span', { class: 'cword' }, 'Si');
  const join = h('button', { type: 'button', class: 'cconn', on: { click: onJoin } });
  const remove = h(
    'button',
    { type: 'button', class: 'cdel', title: 'Retirer cette condition', 'aria-label': 'Retirer cette condition', on: { click: onRemove } },
    icon('close', { size: 14 }),
  );
  const node = h(
    'div',
    { class: 'crow' },
    h('span', { class: 'clead' }, first, join),
    col,
    op,
    h('div', { class: 'cval' }, value, pick),
    remove,
  );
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
  return { node, read, first, join, focus: () => col.focus(), colLabel: () => columnOf().label };
}

const WORD = { and: 'Et', or: 'Ou' };
const OTHER = { and: 'or', or: 'and' };

// Les lignes de condition d'une fenêtre : { node, read() }, `read` rend { join: 'and' | 'or', items, sentence }. `firstCondition` : la condition de départ (une case cliquée), ou rien.
// `label` : la phrase au-dessus des lignes.
export function conditionsField(columns, firstCondition, refsOf, label = 'Lignes concernées : celles où') {
  const rows = [];
  const state = { join: 'and' };
  const holder = h('div', { class: 'pp-form conds' });
  const add = h('button', { type: 'button', class: 'btn link', on: { click: () => addRow() } }, '+ Ajouter une condition');
  const sync = () => {
    rows.forEach((row, i) => {
      row.first.hidden = i > 0;
      row.join.hidden = i === 0;
      row.join.textContent = WORD[state.join];
      const next = WORD[OTHER[state.join]];
      row.join.title = `Relier les conditions par « ${WORD[state.join]} ». Cliquez pour passer à « ${next} »`;
      row.join.setAttribute('aria-label', `Les conditions sont reliées par « ${WORD[state.join]} ». Cliquer pour passer à « ${next} »`);
    });
  };
  function removeRow(row) {
    const at = rows.indexOf(row);
    rows.splice(at, 1);
    row.node.remove();
    if (!rows.length) addRow();
    sync();
    rows[Math.min(at, rows.length - 1)].focus();
  }
  function addRow(initial) {
    const row = conditionRow(columns, initial, {
      onRemove: () => removeRow(row),
      onJoin: () => {
        state.join = OTHER[state.join];
        sync();
      },
      refsOf,
    });
    rows.push(row);
    holder.insertBefore(row.node, add);
    sync();
  }
  holder.append(h('span', { class: 'label' }, label), add);
  addRow(firstCondition);
  const read = () => ({
    join: state.join,
    items: rows.map(r => r.read()),
    sentence: rows.map(r => conditionSentence(r.read(), r.colLabel())).join(state.join === 'or' ? ' ou ' : ' et '),
  });
  return { node: holder, read };
}

// L'aperçu sous les conditions : combien de lignes elles retiennent, ou le dire quand aucune ne correspond (une faute de frappe pose une règle qui ne touche rien).
export function previewField(store, target, conditions) {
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
