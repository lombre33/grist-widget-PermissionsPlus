// L'onglet « Sauvegardes » : les sauvegardes faites avant chaque application, et les modèles de règles enregistrés.
import { h } from '../../../kit/js/dom.js';
import { choiceLabel } from '../../acl/words/wording.js';
import { plural } from '../../acl/words/wording.js';
import { btn, helpLink } from '../parts/basics.js';
import { tipMark } from '../parts/tips.js';

// Les règles d'une sauvegarde : sans la ligne vide que Grist met dans tout document (la règle par défaut, sans formule ni droits).
const ruleCount = s => s.content.rules.filter(r => r.aclFormula || r.permissionsText).length;
const dateText = iso => {
  try {
    return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  } catch (e) {
    return String(iso);
  }
};

export function renderStorage(store, actions) {
  const { storage } = store;
  const people = store.people();
  const models = storage.items.filter(i => i.type === 'modele');
  const saves = storage.items.filter(i => i.type === 'sauvegarde').sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return [
    h(
      'p',
      { class: 'hint' },
      'Rangés dans la table « PermissionsPlus », réservée aux propriétaires.',
      tipMark("La table « PermissionsPlus » du document garde les sauvegardes et les modèles. Elle n'est créée qu'avec votre accord."),
      ' ',
      helpLink('Revenir en arrière (tutoriel)', 'widget.html#retour'),
    ),
    h('h4', {}, 'Modèles de règles'),
    models.length
      ? h(
          'ul',
          { class: 'list' },
          models.map(m =>
            h(
              'li',
              { class: 'item' },
              h(
                'div',
                { class: 'row' },
                h(
                  'span',
                  {},
                  m.name,
                  h('small', {}, `${plural(m.content.choices.length, 'changement', 'changements')} · ${dateText(m.date)}`),
                ),
                btn('Appliquer au brouillon', () => actions.applyModel(m)),
                btn('Supprimer', () => actions.removeItem(m)),
              ),
              h(
                'details',
                { class: 'formula' },
                h('summary', {}, 'Voir le contenu'),
                h(
                  'div',
                  {},
                  m.content.choices.map(c => h('div', {}, choiceLabel(c, people))),
                ),
              ),
            ),
          ),
        )
      : h('p', { class: 'stoempty' }, 'Aucun modèle : enregistrez un brouillon pour le réutiliser.'),
    h('h4', {}, 'Sauvegardes avant application'),
    saves.length
      ? h(
          'ul',
          { class: 'list' },
          saves.map(s =>
            h(
              'li',
              { class: 'item' },
              h(
                'div',
                { class: 'row' },
                h('span', {}, s.name, h('small', {}, `${dateText(s.date)} · ${ruleCount(s)} règle${ruleCount(s) > 1 ? 's' : ''}`)),
                btn('Revenir à celle-ci', () => actions.restoreBackup(s)),
                btn('Supprimer', () => actions.removeItem(s)),
              ),
            ),
          ),
        )
      : h('p', { class: 'stoempty' }, 'Aucune sauvegarde : une est faite à chaque validation.'),
  ];
}
