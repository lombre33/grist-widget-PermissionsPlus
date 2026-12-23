// L'onglet « Sauvegardes » : les sauvegardes faites avant chaque application (leur description, ce qu'elles ont changé, et « Simuler »), et les modèles de règles enregistrés.
import { h } from '../../../kit/js/dom.js';
import { choiceLabel } from '../../acl/words/wording.js';
import { plural } from '../../acl/words/wording.js';
import { NO_DESCRIPTION, backupsOf, recordedChanges, recordedCount } from '../../app/actions/backups.js';
import { btn, dateText, emptyBlock, helpLink } from '../parts/basics.js';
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

// Les deux listes ; quand une seule est vide, une phrase le dit sous son titre.
function keptLists(store, actions, { models, saves, people }) {
  const none = text => h('p', { class: 'stoempty' }, text);
  const list = rows => h('ul', { class: 'list' }, rows);
  return [
    h('h4', {}, 'Modèles de règles'),
    models.length
      ? list(models.map(m => modelRow(m, people, actions)))
      : none('Aucun modèle : enregistrez un brouillon pour le réutiliser.'),
    h('h4', {}, 'Sauvegardes avant application'),
    saves.length
      ? list(saves.map((s, i) => saveRow(store, actions, s, i ? saves[i - 1] : null)))
      : none('Aucune sauvegarde : une est faite à chaque validation.'),
  ];
}

// Un non-propriétaire ne lit pas la table « PermissionsPlus » (une règle la réserve aux propriétaires) : une liste vide n'y dirait pas « aucune sauvegarde », elle dirait faux.
const OWNERS_ONLY =
  "Les sauvegardes et les modèles sont réservés aux propriétaires : il en existe peut-être, que vous ne voyez pas d'ici. Demandez à un propriétaire de les ouvrir, ou de vous donner ce rôle.";

// Des lignes de la table des sauvegardes que le widget ne sait pas lire. Le nom de la table est dit : c'est elle qu'on ouvre dans Grist.
const unreadableText = n =>
  n === 1
    ? '1 sauvegarde ou modèle ne se lit pas (contenu abîmé) et n’est pas montré ici. Corrigez ou supprimez sa ligne dans Grist, table « PermissionsPlus ».'
    : `${n} sauvegardes ou modèles ne se lisent pas (contenu abîmé) et ne sont pas montrés ici. Corrigez ou supprimez leurs lignes dans Grist, table « PermissionsPlus ».`;

// Rien de gardé, ni sauvegarde ni modèle : un seul bloc, avec le bouton qui garde le brouillon.
const nothingKept = save =>
  emptyBlock({
    glyph: 'archive',
    title: "Rien n'est encore gardé",
    text: 'Une sauvegarde est faite à chaque validation. Un modèle est un brouillon gardé pour le rejouer.',
    action: save,
  });

// `save` : le bouton « Enregistrer le brouillon comme modèle » et, quand il est éteint, sa raison (rules-panel.js).
export function renderStorage(store, actions, save) {
  if (!store.canApply()) return [...save, h('p', { class: 'banner warn', id: 'pp-saves-owners-only' }, OWNERS_ONLY)];
  const { storage } = store;
  const people = store.people();
  const models = storage.items.filter(i => i.type === 'modele');
  const saves = backupsOf(storage.items);
  const empty = !models.length && !saves.length;
  return [
    ...(empty ? [] : save),
    h(
      'p',
      { class: 'hint' },
      'Rangés dans la table des sauvegardes, réservée aux propriétaires.',
      tipMark(
        "Elle s'appelle « PermissionsPlus » dans Grist et garde les sauvegardes et les modèles. Elle n'est créée qu'avec votre accord.",
      ),
      ' ',
      helpLink('Revenir en arrière (tutoriel)', 'widget.html#retour'),
    ),
    storage.unreadable ? h('p', { class: 'banner warn', id: 'pp-saves-unreadable' }, unreadableText(storage.unreadable)) : null,
    ...(empty ? [nothingKept(save)] : keptLists(store, actions, { models, saves, people })),
  ];
}
