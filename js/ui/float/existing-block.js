// Le bloc « Déjà posé pour ce public » de la fenêtre « Condition… » : les règles du document qui limitent déjà ce public sur cette table (ou cette colonne), chacune en une phrase.
// Une règle écrite par ce widget a « Modifier », qui la reprend dans la fenêtre (effet, lignes de condition) pour la remplacer ; une règle écrite autrement (à la main, pour un autre public)
// a « Voir la règle », qui ouvre le panneau des règles sur elle. Rien n'est montré quand il n'y en a pas.
import { h } from '../../../kit/js/dom.js';
import { existingConditionRules } from '../../acl/rules/existing-conditions.js';
import { personaOfAudience } from '../../app/state/persona.js';
import { closeWindow } from '../parts/window.js';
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
  // Aller lire la règle : la fenêtre se ferme, le panneau des règles s'ouvre sur elle.
  const show = entry => {
    closeWindow();
    store.showRule({ rule: String(entry.ruleId), tableId: target.tableId });
  };
  function refresh() {
    const who = audience.read();
    const people = store.people();
    // Ce que les règles font à ce public se lit sur une personne qui le représente (la personne regardée quand c'est son public).
    const persona = personaOfAudience(who, people, store.state.persona);
    const list = existingConditionRules(store.state.model, store.state.draft, target, who, {
      people,
      columns,
      labelOf,
      user: persona ? store.userOf(persona) : null,
      words: store.words,
    });
    if (editing && !list.some(e => e.ruleId === editing.ruleId)) editing = null;
    node.hidden = !list.length;
    node.replaceChildren(
      h('span', { class: 'label' }, list.length > 1 ? `Déjà posé pour ce public (${list.length} règles)` : 'Déjà posé pour ce public'),
      h(
        'ul',
        {},
        ...list.map(entry =>
          h(
            'li',
            { class: editing && editing.ruleId === entry.ruleId ? 'is-editing' : '' },
            h('span', {}, entry.text),
            entry.reusable
              ? h(
                  'button',
                  { type: 'button', class: 'btn link', dataset: { reuse: String(entry.ruleId) }, on: { click: () => take(entry) } },
                  'Modifier',
                )
              : h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn link',
                    title: 'Cette règle est écrite autrement que par la fenêtre : on la lit dans le panneau des règles',
                    dataset: { show: String(entry.ruleId) },
                    on: { click: () => show(entry) },
                  },
                  'Voir la règle',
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
