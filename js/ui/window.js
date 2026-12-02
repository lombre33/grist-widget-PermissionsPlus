// Une seule fenêtre de saisie du widget (sur la base du kit : titre et boutons fixes, Tab et Échap tenus), réutilisée pour tous les formulaires.
import { ModalBase } from '../../kit/js/modal-base.js';

let win = null;
let buttons = null;
let current = null;

function ensure() {
  if (win) return;
  win = ModalBase.create({ id: 'pp-form-modal', titleId: 'pp-form-title', size: 'md', onEscape: () => current && current.finish(false) });
  buttons = win.addButtons();
}

// open({ title, content, okLabel, cancelLabel, size, onOk }) -> Promise<boolean>.
// `onOk()` rend true pour fermer, ou un texte d'erreur à montrer sans fermer (la saisie reste).
export function openWindow({
  title,
  content,
  okLabel = 'Valider',
  cancelLabel = 'Annuler',
  size = 'md',
  onOk = () => true,
  hideOk = false,
}) {
  ensure();
  if (current) current.finish(false);
  win.title.textContent = title;
  win.body.replaceChildren(content);
  win.box.dataset.size = size;
  buttons.ok.textContent = okLabel;
  buttons.ok.hidden = hideOk;
  buttons.cancel.textContent = cancelLabel;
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

export const closeWindow = () => current && current.finish(false);
