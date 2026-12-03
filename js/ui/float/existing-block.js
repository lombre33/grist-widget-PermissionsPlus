// Le bloc « Déjà posé pour ce public » de la fenêtre « Condition… » : les règles du document qui disent déjà quelque chose, pour ce public, sur cette table (ou cette colonne),
// chacune en une phrase avec « Modifier » qui la reprend dans la fenêtre (effet, lignes de condition) pour la remplacer. Rien n'est montré quand il n'y en a pas.
import { h } from '../../../kit/js/dom.js';
import { existingConditionRules } from '../../acl/rules/existing-conditions.js';
import { refOptions } from './condition-row.js';

// `audience` : le champ « Pour qui ? » (la liste suit le public choisi) ; `onReuse(entry)` : la fenêtre reprend la règle. Rend { node, editing() } (la règle en cours de modification, ou null).
export function existingBlock(store, target, { audience, columns, onReuse }) {
  const node = h('div', { class: 'already', id: 'pp-already', hidden: true });
  let editing = null;
  // Une référence se dit par la valeur de sa fiche, pas par son numéro.
  const labelOf = (column, value) => {
    const options = column && refOptions(store, column);
    return options ? (options.find(o => o.value === String(value)) || {}).label : undefined;
  };
  const take = entry => {
    editing = entry;
    onReuse(entry);
    refresh();
  };
  function refresh() {
    const list = existingConditionRules(store.state.model, store.state.draft, target, audience.read(), {
      people: store.people(),
      columns,
      labelOf,
    });
    if (editing && !list.some(e => e.ruleId === editing.ruleId)) editing = null;
    node.hidden = !list.length;
    node.replaceChildren(
      h('span', { class: 'label' }, 'Déjà posé pour ce public'),
      h(
        'ul',
        {},
        ...list.map(entry =>
          h(
            'li',
            { class: editing && editing.ruleId === entry.ruleId ? 'is-editing' : '' },
            h('span', {}, entry.text),
            h(
              'button',
              { type: 'button', class: 'btn link', dataset: { reuse: String(entry.ruleId) }, on: { click: () => take(entry) } },
              'Modifier',
            ),
          ),
        ),
      ),
      ...(editing ? [h('p', { class: 'hint' }, 'Vous modifiez cette règle : « Ajouter au brouillon » la remplace.')] : []),
    );
  }
  audience.node.addEventListener('change', refresh);
  refresh();
  return { node, editing: () => editing };
}
