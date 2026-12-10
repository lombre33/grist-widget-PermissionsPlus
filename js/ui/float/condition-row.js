// Une ligne de condition : le mot qui la relie à la précédente (« Si », « Et », « Ou »), colonne, opérateur, valeur, « Retirer ». La valeur est une liste des valeurs possibles quand on les
// connaît (choix, fiches d'une référence par leur vraie valeur : aucune faute de frappe possible), sinon une saisie libre. Les groupes et le tout sont dans condition-editor.js.
import { h } from '../../../kit/js/dom.js';
import { OPERATORS, columnKind, needsValue, operatorLabel } from '../../acl/formula/condition.js';
import { refRowLabel, refTarget } from '../../acl/formula/ref-labels.js';
import { icon } from '../parts/icons.js';

// Le mot qui relie un élément au précédent : « Si » devant le premier, un bouton « Et » / « Ou » devant les autres (le niveau le fait basculer, voir condition-editor.js).
export function leadWord() {
  const first = h('span', { class: 'cword' }, 'Si');
  const join = h('button', { type: 'button', class: 'cconn' });
  return { node: h('span', { class: 'clead' }, first, join), first, join };
}

// Le bouton « Retirer » d'une ligne ou d'un groupe : une croix, nommée pour les lecteurs d'écran.
export function removeButton(label, onClick) {
  return h(
    'button',
    { type: 'button', class: 'cdel', title: label, 'aria-label': label, on: { click: onClick } },
    icon('close', { size: 14 }),
  );
}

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

// La valeur d'une ligne : une liste des valeurs possibles quand on les connaît, sinon une saisie libre (une seule des deux se montre).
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

// `initial` : { colId, op, value } pour partir d'une condition (une case cliquée), sinon rien. Rend { node, read, first, join, focus }.
export function conditionRow(columns, initial, { onRemove, refsOf }) {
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
  const lead = leadWord();
  const node = h(
    'div',
    { class: 'crow' },
    lead.node,
    col,
    op,
    h('div', { class: 'cval' }, value, pick),
    removeButton('Retirer cette condition', onRemove),
  );
  const read = () => {
    const picked = !pick.hidden && pick.selectedOptions[0];
    return {
      colId: col.value,
      op: op.value,
      value: picked ? pick.value : value.value,
      kindOf: kindOf(),
      colLabel: columnOf().label,
      colType: columnOf().type,
      ...(picked ? { valueLabel: picked.textContent } : {}),
    };
  };
  return { node, read, first: lead.first, join: lead.join, focus: () => col.focus() };
}
