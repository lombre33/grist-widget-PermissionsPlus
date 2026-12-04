// Toutes les fenêtres du widget (sur la base du kit : titre et boutons fixes, Tab et Échap tenus) : les formulaires (`openWindow`), les confirmations (`confirmWindow`) et la saisie
// d'un nom (`promptWindow`). Elles se ressemblent exactement : un titre, du contenu, puis « Annuler » à gauche et le bouton qui fait l'action à droite, en bleu. Les mots des deux boutons
// de base sont ceux de `WORDS` : le kit en met d'autres (en anglais) quand on n'en donne pas. Les fenêtres de ce dépôt n'appellent jamais le kit directement.
import { Dialogs } from '../../../kit/js/dialogs.js';
import { ModalBase } from '../../../kit/js/modal-base.js';
import { WORDS } from './basics.js';

let win = null;
let buttons = null;
let current = null;

function ensure() {
  if (win) return;
  win = ModalBase.create({ id: 'pp-form-modal', titleId: 'pp-form-title', size: 'md', onEscape: () => current && current.finish(false) });
  buttons = win.addButtons();
}

// openWindow({ title, content, okLabel, size, onOk, hideOk }) -> Promise<boolean>. Le bouton de gauche est toujours « Annuler ».
// `onOk()` rend true pour fermer, ou un texte d'erreur à montrer sans fermer (la saisie reste).
export function openWindow({ title, content, okLabel = WORDS.ok, size = 'md', onOk = () => true, hideOk = false }) {
  ensure();
  if (current) current.finish(false);
  win.title.textContent = title;
  win.body.replaceChildren(content);
  win.box.dataset.size = size;
  buttons.ok.textContent = okLabel;
  buttons.ok.hidden = hideOk;
  buttons.cancel.textContent = WORDS.cancel;
  return new Promise(resolve => {
    let done = false;
    const finish = value => {
      if (done) return;
      done = true;
      current = null;
      win.hide();
      resolve(value);
    };
    current = { finish };
    buttons.cancel.onclick = () => finish(false);
    buttons.ok.onclick = async () => {
      const result = await onOk();
      if (result === true) {
        finish(true);
        return;
      }
      showError(content, typeof result === 'string' ? result : '');
    };
    win.show();
  });
}

// Referme la fenêtre ouverte, sans rien valider (comme « Annuler »).
export const closeWindow = () => current && current.finish(false);

function showError(content, text) {
  let box = content.querySelector('.err');
  if (!box) {
    box = document.createElement('p');
    box.className = 'err';
    box.setAttribute('role', 'alert');
    content.append(box);
  }
  box.textContent = text;
}

// Une question qui demande un oui : `message` tient en une phrase. Avec `danger` (suppression, perte), le focus arrive sur « Annuler » : un Entrée distrait ne fait rien.
// Rend vrai si la personne confirme.
export const confirmWindow = ({ title, message, okLabel = WORDS.ok, danger = false }) =>
  Dialogs.confirm({ title, message, confirmLabel: okLabel, cancelLabel: WORDS.cancel, danger });

// Un nom à saisir. Rend le texte saisi, ou null si la personne annule.
export const promptWindow = ({ title, label, okLabel = WORDS.ok, value }) =>
  Dialogs.prompt({ title, label, value, confirmLabel: okLabel, cancelLabel: WORDS.cancel });
