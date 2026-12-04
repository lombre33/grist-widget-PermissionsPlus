// Une règle d'accès sur une ligne du panneau « Règles d'accès » : un repère, la condition (en code, avec son bouton « copier ») et la phrase qui la dit en mots,
// les quatre droits en pastilles R U C D comme dans Grist, l'état de la règle (nouvelle, existante, modifiée, supprimée) et le geste qui la retire ou la remet.
import { h } from '../../../kit/js/dom.js';
import { RIGHTS } from '../../acl/words/rules-view.js';
import { emptySet, permissionsToText } from '../../acl/rules/permissions.js';
import { STRUCTURE_MEMO } from '../../acl/rules/structure.js';
import { copyText } from '../parts/export-menu.js';
import { highlight } from '../parts/basics.js';
import { icon } from '../parts/icons.js';

const STATUS = { new: 'Nouveau', keep: 'Existant', mod: 'Modifié', del: 'Supprimé' };
const MARK = { new: '+', keep: '+', mod: '~', del: '−' };
const RIGHT_SAYS = { allow: 'autorisé', deny: 'refusé', '': 'non défini' };
const RIGHT_CLASS = { allow: 'yes', deny: 'no', '': 'undef' };
const NEXT_RIGHT = { '': 'deny', deny: 'allow', allow: '' };
const NO_SENTENCE = 'Pas de phrase pour cette règle : la condition fait foi.';

export const pill = status => h('span', { class: `bub b-${status}` }, STATUS[status]);

const rightSays = (label, letter, value) => `${label} (${letter}) : ${RIGHT_SAYS[value]}`;

// Les quatre droits d'une règle qu'on ne peut pas changer ici (les règles par défaut de Grist) : une pastille par droit, avec le mot entier dans l'infobulle.
export const fixedRights = rights =>
  h(
    'span',
    { class: 'rights', role: 'group', 'aria-label': 'Droits' },
    RIGHTS.map(([key, label, letter]) => {
      const says = rightSays(label, letter, rights[key]);
      return h('span', { class: `rt-chip ${RIGHT_CLASS[rights[key]]}`, role: 'img', 'aria-label': says, title: says }, letter);
    }),
  );

// Sur une règle du document, un clic sur un droit le fait tourner « non défini, refusé, autorisé » (c'est ce qui la rend « Modifiée »).
function rightChips(store, row) {
  const editable = ['keep', 'mod'].includes(row.status) && row.ruleId;
  return h(
    'span',
    { class: 'rights', role: 'group', 'aria-label': 'Droits' },
    RIGHTS.map(([key, label, letter]) => {
      const value = row.rights[key] || '';
      const says = rightSays(label, letter, value);
      const cls = `rt-chip ${RIGHT_CLASS[value]}`;
      if (!editable) return h('span', { class: cls, title: says, 'aria-label': says, role: 'img' }, letter);
      const change = () => store.editRule(row.ruleId, permissionsToText({ ...emptySet(), ...row.rights, [key]: NEXT_RIGHT[value] }));
      const hint = `${says}. Cliquez pour changer.`;
      return h(
        'button',
        { type: 'button', class: `${cls} pmb`, title: hint, 'aria-label': hint, dataset: { right: key }, on: { click: change } },
        letter,
      );
    }),
  );
}

// Un mot par geste : « Retirer » une règle qu'on vient de poser (elle n'existe pas encore dans le document), « Supprimer » une règle du document (elle part à
// « Valider »), « Remettre » une règle modifiée ou supprimée dans son état du document.
function rowAction(store, row) {
  const act = (label, title, run) =>
    h('button', { type: 'button', class: 'lk', title, dataset: { act: label }, on: { click: run } }, label);
  if (row.status === 'new' && row.choiceIds.length) {
    const several = row.baseline || row.choiceIds.length > 1;
    const title = several
      ? 'Retire du brouillon cette règle et les choix « Rien sauf ça » qui la posent'
      : 'Retire cette règle du brouillon';
    return act('Retirer', title, () => store.removeChoices(row.choiceIds));
  }
  // La règle qui réserve la structure aux propriétaires, posée au brouillon : elle ne vient d'aucun choix des icônes, mais elle se retire aussi d'ici.
  if (row.status === 'new' && !row.ruleId && row.memo === STRUCTURE_MEMO)
    return act('Retirer', 'Retire cette règle du brouillon : la structure reste comme dans le document', () =>
      store.setStructureLock(false),
    );
  if (!row.ruleId) return null;
  if (row.status === 'keep')
    return act('Supprimer', 'Supprime cette règle du document (à « Valider »)', () => store.removeExisting(row.ruleId));
  if (row.status === 'mod') return act('Remettre', 'Remet cette règle comme elle est dans le document', () => store.revertRule(row.ruleId));
  if (row.status === 'del') return act('Remettre', 'Garde cette règle dans le document', () => store.revertRule(row.ruleId));
  return null;
}

// Copier une condition pour ne pas la retaper. Grist peut refuser l'accès au presse-papiers à un widget : on essaie, puis on le dit.
async function copyCondition(store, formula) {
  const ok = await copyText(formula);
  store.set({
    notice: ok
      ? { kind: 'good', text: 'Condition copiée.' }
      : { kind: 'warn', text: "Grist n'a pas permis de copier : sélectionnez la condition et copiez-la à la main." },
  });
}

// Le texte d'une règle : la condition telle que Grist la lit (en code, avec son bouton « copier »), puis une phrase qui la dit en mots. Une règle qu'on ne sait pas dire en phrase
// n'a que sa condition : le texte entier est dans l'infobulle. `note` : ce que l'auteur de la règle y a écrit.
export function ruleText(store, { sentence, understood = true, formula = '', note = '', was = '' }) {
  const copy = h(
    'button',
    {
      type: 'button',
      class: 'copy',
      title: 'Copier la condition',
      'aria-label': 'Copier la condition',
      on: { click: () => copyCondition(store, formula) },
    },
    icon('copy', { size: 13 }),
  );
  return h(
    'div',
    { class: 'cond' },
    h(
      'div',
      { class: 'cond-line' },
      formula ? h('code', { class: 'fx' }, highlight(formula)) : h('code', { class: 'others' }, 'Tous les autres'),
      formula ? copy : null,
    ),
    h('div', { class: `sent ${understood ? '' : 'unk'}`, title: understood ? null : sentence }, understood ? sentence : NO_SENTENCE),
    note ? h('div', { class: 'why' }, icon('note', { size: 13 }), note) : null,
    was ? h('div', { class: 'why was' }, icon('note', { size: 13 }), was) : null,
  );
}

// La note de l'auteur d'une règle : son commentaire dans Grist, sauf ceux que le widget écrit lui-même (la phrase les dit déjà).
const noteOf = row => (row.memo && !row.memo.startsWith('Permissions+') ? row.memo : '');

// La ligne d'une règle : repère, phrase (formule repliée), droits en icônes, état. `mine` : la règle vise la personne regardée.
export function ruleLine(store, row, mine) {
  return h(
    'div',
    {
      class: `rr st-${row.status} ${mine ? 'me' : ''}`,
      role: 'row',
      dataset: { status: row.status, rule: row.ruleId || row.choiceId || '' },
    },
    h('span', { class: 'mk', 'aria-hidden': 'true' }, MARK[row.status]),
    ruleText(store, { sentence: row.sentence, understood: row.understood, formula: row.formula, note: noteOf(row), was: row.was }),
    rightChips(store, row),
    h('div', { class: 'state' }, pill(row.status), rowAction(store, row)),
  );
}
