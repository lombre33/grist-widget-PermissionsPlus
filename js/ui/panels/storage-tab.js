// L'onglet « Sauvegardes » : les sauvegardes faites avant chaque application (leur description, ce qu'elles ont changé, et « Simuler »), et les modèles de règles enregistrés.
import { h } from '../../../kit/js/dom.js';
import { choiceLabel } from '../../acl/words/wording.js';
import { plural } from '../../acl/words/wording.js';
import { NO_DESCRIPTION, backupsOf, recordedChanges, recordedCount } from '../../app/actions/backups.js';
import { btn, dateText, helpLink } from '../parts/basics.js';
import { tipMark } from '../parts/tips.js';

const SIMULATE_TIP = "Montre le document avec les règles de cette sauvegarde : rien n'est appliqué tant que vous ne validez pas.";

// Les règles d'une sauvegarde : sans la ligne vide que Grist met dans tout document (la règle par défaut, sans formule ni droits).
const ruleCount = s => s.content.rules.filter(r => r.aclFormula || r.permissionsText).length;

// Ce que cette application a changé, en une liste. Une sauvegarde faite avant que le widget garde ses changements les retrouve à l'ouverture, en comparant ses règles à celles
// de la sauvegarde suivante (`newer`, ou du document pour la plus récente) : plus vague que les mots du brouillon, mais jamais faux.
function changesBlock(store, save, newer) {
  const recorded = recordedChanges(save.content);
  const body = h('div', { class: 'recap-body' });
  const show = list =>
    body.append(
      list.length
        ? h(
            'ul',
            { class: 'recap-list' },
            list.map(c => h('li', { class: `k-${c.kind}` }, c.text)),
          )
        : h('p', { class: 'stoempty' }, 'Aucun changement gardé.'),
    );
  const details = h('details', { class: 'recap', dataset: { recap: String(save.id) } }, h('summary', {}, 'Voir ce qui a changé'), body);
  if (recorded) show(recorded);
  else {
    details.addEventListener('toggle', () => {
      if (!details.open || body.firstChild) return;
      body.append(
        h(
          'p',
          { class: 'hint recap-how' },
          newer ? 'Déduit en comparant avec la sauvegarde suivante.' : 'Déduit en comparant avec les règles actuelles.',
        ),
      );
      try {
        show(store.changesBetween(save.content, newer && newer.content));
      } catch (e) {
        body.append(h('p', { class: 'stoempty' }, 'Cette sauvegarde ne se lit pas.'));
      }
    });
  }
  return details;
}

// Une sauvegarde : sa description (ou « Sans description »), sa date, ses règles, ce qu'elle a changé, puis « Simuler » et « Supprimer ».
function saveRow(store, actions, save, newer) {
  const kept = recordedCount(save.content);
  const facts = [dateText(save.date), plural(ruleCount(save), 'règle', 'règles')];
  if (kept !== null) facts.push(plural(kept, 'changement', 'changements'));
  return h(
    'li',
    { class: 'item', dataset: { save: String(save.id) } },
    h(
      'div',
      { class: 'row' },
      h('span', {}, h('b', { class: save.name === NO_DESCRIPTION ? 'nodesc' : 'ttl' }, save.name), h('small', {}, facts.join(' · '))),
      btn('Simuler', () => actions.simulateBackup(save), 'btn', { title: SIMULATE_TIP }),
      btn('Supprimer', () => actions.removeItem(save)),
    ),
    changesBlock(store, save, newer),
  );
}

function modelRow(m, people, actions) {
  return h(
    'li',
    { class: 'item' },
    h(
      'div',
      { class: 'row' },
      h('span', {}, m.name, h('small', {}, `${plural(m.content.choices.length, 'changement', 'changements')} · ${dateText(m.date)}`)),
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
  );
}

// Un non-propriétaire ne lit pas la table « PermissionsPlus » (une règle la réserve aux propriétaires) : une liste vide n'y dirait pas « aucune sauvegarde », elle dirait faux.
const OWNERS_ONLY =
  "Les sauvegardes et les modèles sont réservés aux propriétaires : vous ne les voyez pas d'ici, mais ils existent peut-être. Demandez à un propriétaire du document de les ouvrir, ou de vous donner ce rôle.";

export function renderStorage(store, actions) {
  if (!store.canApply()) return [h('p', { class: 'banner warn', id: 'pp-saves-owners-only' }, OWNERS_ONLY)];
  const { storage } = store;
  const people = store.people();
  const models = storage.items.filter(i => i.type === 'modele');
  const saves = backupsOf(storage.items);
  return [
    h(
      'p',
      { class: 'hint' },
      'Rangés dans la table « PermissionsPlus », réservée aux propriétaires.',
      tipMark("La table « PermissionsPlus » du document garde les sauvegardes et les modèles. Elle n'est créée qu'avec votre accord."),
      ' ',
      helpLink('Revenir en arrière (tutoriel)', 'widget.html#retour'),
    ),
    storage.unreadable
      ? h(
          'p',
          { class: 'banner warn', id: 'pp-saves-unreadable' },
          `${storage.unreadable === 1 ? '1 ligne' : `${storage.unreadable} lignes`} de la table « PermissionsPlus » ne se ${storage.unreadable === 1 ? 'lit' : 'lisent'} pas (contenu abîmé) : ${storage.unreadable === 1 ? 'elle n’est pas montrée' : 'elles ne sont pas montrées'} ici. Ouvrez la table dans Grist pour ${storage.unreadable === 1 ? 'la corriger ou la supprimer' : 'les corriger ou les supprimer'}.`,
        )
      : null,
    h('h4', {}, 'Modèles de règles'),
    models.length
      ? h(
          'ul',
          { class: 'list' },
          models.map(m => modelRow(m, people, actions)),
        )
      : h('p', { class: 'stoempty' }, 'Aucun modèle : enregistrez un brouillon pour le réutiliser.'),
    h('h4', {}, 'Sauvegardes avant application'),
    saves.length
      ? h(
          'ul',
          { class: 'list' },
          saves.map((s, i) => saveRow(store, actions, s, i ? saves[i - 1] : null)),
        )
      : h('p', { class: 'stoempty' }, 'Aucune sauvegarde : une est faite à chaque validation.'),
  ];
}
