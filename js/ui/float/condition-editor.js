// L'éditeur de conditions des fenêtres « Lignes de… » et « Colonne… » : des lignes (colonne, opérateur, valeur) reliées par « Et » ou « Ou » (un clic sur le mot change le lien de tout le
// niveau), des groupes entre parenthèses pour mêler les deux (« A et (B ou C) », un seul niveau de groupe), un « Retirer » sur chaque ligne et chaque groupe, et, sous les conditions, ce que la
// condition retient : combien de lignes, ou qu'aucune ne correspond. Les fonctions sont celles de Publipostage+ (Et / Ou, groupes) ; l'écran est celui de ce widget. La ligne seule est dans condition-row.js.
import { h } from '../../../kit/js/dom.js';
import { combineConditions, groupSentence, isGroup } from '../../acl/formula/condition.js';
import { matchingRows } from '../../acl/simulate/rules-applied.js';
import { firstRows, plural } from '../../acl/words/wording.js';
import { conditionRow, leadWord, removeButton } from './condition-row.js';

const WORD = { and: 'Et', or: 'Ou' };
const OTHER = { and: 'or', or: 'and' };

// Le mot qui relie un élément au précédent, et ce que son info-bulle dit.
function showJoin(item, at, join) {
  const next = WORD[OTHER[join]];
  item.first.hidden = at > 0;
  item.join.hidden = at === 0;
  item.join.textContent = WORD[join];
  item.join.title = `Relier les conditions par « ${WORD[join]} ». Cliquez pour passer à « ${next} »`;
  item.join.setAttribute('aria-label', `Les conditions sont reliées par « ${WORD[join]} ». Cliquer pour passer à « ${next} »`);
}

// Un niveau : une pile de lignes et de groupes reliés par un seul mot. `onEmpty` : ce qu'on fait quand il n'a plus rien (la fenêtre garde une ligne neuve, un groupe vide disparaît).
function createLevel({ columns, refsOf, join = 'and', onEmpty }) {
  const items = [];
  const state = { join };
  const node = h('div', { class: 'clevel' });
  const sync = () => items.forEach((item, at) => showJoin(item, at, state.join));
  const put = item => {
    items.push(item);
    node.append(item.node);
    item.join.addEventListener('click', () => {
      state.join = OTHER[state.join];
      sync();
    });
    sync();
    return item;
  };
  const level = {
    node,
    state,
    read: () => ({ join: state.join, items: items.map(item => item.read()) }),
    focusAt: at => items[Math.min(at, items.length - 1)]?.focus(),
    remove(item) {
      const at = items.indexOf(item);
      items.splice(at, 1);
      item.node.remove();
      if (!items.length) onEmpty();
      sync();
      level.focusAt(at);
    },
    addRow(initial) {
      const row = conditionRow(columns, initial, { onRemove: () => level.remove(row), refsOf });
      return put(row);
    },
    addGroup: () => put(conditionGroup(level, { columns, refsOf })),
    // Remplace tout par une condition relue d'une règle posée : ses lignes, ses groupes et leur lien Et / Ou.
    load(group) {
      items.splice(0).forEach(item => item.node.remove());
      state.join = group.join;
      for (const item of group.items) {
        if (isGroup(item)) put(conditionGroup(level, { columns, refsOf }, item));
        else level.addRow(item);
      }
      sync();
    },
  };
  return level;
}

// Un groupe : ses propres lignes entre parenthèses, reliées par l'autre mot que le niveau du dessus (« A et (B ou C) »), deux lignes neuves au départ.
function conditionGroup(parent, { columns, refsOf }, initial = null) {
  const lead = leadWord();
  const inner = createLevel({
    columns,
    refsOf,
    join: initial ? initial.join : OTHER[parent.state.join],
    onEmpty: () => parent.remove(group),
  });
  const add = h('button', { type: 'button', class: 'btn link', on: { click: () => inner.addRow() } }, '+ Ajouter une condition');
  const box = h('div', { class: 'cbox' }, inner.node, h('div', { class: 'cfoot' }, add));
  const node = h(
    'div',
    { class: 'cgroup' },
    lead.node,
    box,
    removeButton('Retirer ce groupe', () => parent.remove(group)),
  );
  const group = { node, first: lead.first, join: lead.join, read: () => inner.read(), focus: () => inner.focusAt(0) };
  if (initial) initial.items.forEach(item => inner.addRow(item));
  else {
    inner.addRow();
    inner.addRow();
  }
  return group;
}

const GROUP_TIP = "Un groupe réunit des conditions entre parenthèses, reliées par l'autre mot : « A et (B ou C) »";

// Les conditions d'une fenêtre : { node, read(), load(group) } (`load` reprend une condition posée), `read` rend { join, items, sentence } (les éléments sont des conditions { colId, op, value, … } et des groupes { join, items }).
// `firstCondition` : la condition de départ (une case cliquée), ou rien ; `label` : la phrase au-dessus des lignes.
export function conditionsField(columns, firstCondition, refsOf, label = 'Lignes concernées : celles où') {
  const level = createLevel({ columns, refsOf, onEmpty: () => level.addRow() });
  const add = h('button', { type: 'button', class: 'btn link', on: { click: () => level.addRow() } }, '+ Ajouter une condition');
  const group = h('button', { type: 'button', class: 'btn link', title: GROUP_TIP, on: { click: () => level.addGroup() } }, '+ Groupe');
  const node = h(
    'div',
    { class: 'pp-form conds' },
    h('span', { class: 'label' }, label),
    level.node,
    h('div', { class: 'cfoot' }, add, group),
  );
  level.addRow(firstCondition);
  const read = () => {
    const all = level.read();
    return { ...all, sentence: groupSentence(all) };
  };
  return { node, read, load: group => level.load(group) };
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
    // Une table plus longue que ce que le widget lit : le compte porte sur les premières lignes, et le dit (« ne changerait rien » ne serait pas sûr).
    const inDocument = store.state.rowTotals.get(target.tableId);
    if (inDocument) {
      const read = firstRows(rows.length, inDocument);
      node.textContent = ids.length
        ? `${plural(ids.length, 'ligne', 'lignes')} parmi ${read}.`
        : `Aucune ligne parmi ${read} ne correspond (les autres ne sont pas lues).`;
      return;
    }
    node.textContent = ids.length
      ? `${plural(ids.length, 'ligne', 'lignes')} sur ${rows.length}.`
      : `Aucune ligne sur ${rows.length} ne correspond : la règle ne changerait rien.`;
  };
  conditions.node.addEventListener('input', update);
  conditions.node.addEventListener('change', update);
  conditions.node.addEventListener('click', () => setTimeout(update, 0));
  update();
  return node;
}
