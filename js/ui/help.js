// Les liens vers les tutoriels (dossier tuto/ du dépôt, servi à côté du widget, à la même adresse). Un lien est une simple navigation : il s'ouvre dans un autre onglet, sans
// `opener` ni référent, et rien n'est chargé depuis le tutoriel tant qu'on ne clique pas (le widget n'intègre ni cadre ni image venus de ces pages). L'adresse est relative à celle
// du widget et ne vient jamais du document : pas de texte du document dans un lien.
import { h } from '../../kit/js/dom.js';

// `page` : un fichier de tuto/ avec son ancre éventuelle (« widget.html#valider »).
export function helpLink(label, page, { id = null, title = 'Le tutoriel s\'ouvre dans un nouvel onglet' } = {}) {
  return h('a', { class: 'lk help', href: `tuto/${page}`, target: '_blank', rel: 'noopener noreferrer', id, title }, label);
}
