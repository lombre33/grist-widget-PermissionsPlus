// L'onglet « Sauvegardes » : les sauvegardes faites avant chaque application, et les modèles de règles enregistrés.
import { h } from '../../kit/js/dom.js';
import { choiceLabel } from '../acl/describe.js';
import { helpLink } from './help.js';

const btn = (label, onClick, cls = 'btn link') => h('button', { type: 'button', class: cls, on: { click: onClick } }, label);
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
      "Les sauvegardes et les modèles sont rangés dans une table « PermissionsPlus » du document, réservée aux propriétaires. Elle n'est créée qu'avec votre accord. ",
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
                h('span', {}, m.name, h('small', {}, `${m.content.choices.length} choix · ${dateText(m.date)}`)),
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
      : h('p', { class: 'empty' }, 'Aucun modèle. Préparez un brouillon, puis « Enregistrer comme modèle » pour le réutiliser plus tard.'),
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
      : h('p', { class: 'empty' }, 'Aucune sauvegarde. Une est faite automatiquement à chaque validation.'),
  ];
}
