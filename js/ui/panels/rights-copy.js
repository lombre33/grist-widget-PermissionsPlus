// La fenêtre « Donner à B les mêmes droits que A » : dit d'avance ce qui se copie, ce qui ne se copie pas et ce que B a déjà, puis « Copier au brouillon ».
import { h } from '../../../kit/js/dom.js';
import { copyTitle } from '../../acl/words/copy-rights-words.js';
import { openWindow } from '../parts/window.js';

// `from` : le public dont on copie les droits (un groupe). Rien n'est posé tant qu'on n'a pas cliqué sur « Copier au brouillon ».
export function openCopyWindow(store, from) {
  const found = store.copyPlan(from);
  if (!found) {
    store.copyRights(from); // dit pourquoi dans le message du bas
    return Promise.resolve(false);
  }
  const { report, plan, to } = found;
  const people = store.people();
  const content = h(
    'div',
    { class: 'pp-form copyrep', id: 'pp-copy-report' },
    h('p', { class: 'sstate' }, h('b', {}, report.summary)),
    plan.unread.length
      ? h(
          'div',
          { class: 'fnote warn', id: 'pp-copy-unread' },
          h('b', {}, `${plan.unread.length > 1 ? `${plan.unread.length} règles ne se copient pas` : '1 règle ne se copie pas'} :`),
          h(
            'ul',
            { class: 'snotes' },
            report.notCopied.map(line => h('li', {}, line)),
          ),
          h('span', {}, "Elles se lisent dans « Règles d'accès »."),
        )
      : null,
    report.already ? h('p', { class: 'fnote' }, report.already) : null,
    report.same ? h('p', { class: 'fnote muted' }, report.same) : null,
    report.after ? h('p', { class: 'fnote' }, report.after) : null,
    h(
      'p',
      { class: 'fnote muted' },
      "Rien n'est remplacé ni appliqué avant « Valider » : les règles s'ajoutent au brouillon, « Annuler le dernier » les retire.",
    ),
  );
  return openWindow({
    title: copyTitle(from, to, people),
    content,
    okLabel: 'Copier au brouillon',
    hideOk: !found.added.length,
    onOk: () => store.copyRights(from) === 'done' || 'Rien à copier : ce type a déjà toutes ces règles.',
  });
}
