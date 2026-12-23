// Sans table des personnes reliée, il n'y a ni groupes ni personne précise. Partout où cela manque, la même phrase et le même bouton, « Relier les personnes », qui ouvre le panneau
// « Types d'utilisateurs » à l'étape 1 : bas du panneau « Droits », étape 2 de « Types d'utilisateurs », bout de « Voir en tant que ».
import { h } from '../../../kit/js/dom.js';
import { btn } from '../parts/basics.js';

export const LINK_PEOPLE = 'Relier les personnes';
export const LINK_FIRST = "Il faut d'abord relier les personnes.";
export const NO_PEOPLE = 'Pas de table de personnes reliée : ni groupes ni personne précise.';
export const LINK_STEP = 'pp-link-step'; // l'identifiant de l'étape 1 (users-source.js)
const SHOWN_FOR = 2500;

// Ouvre le panneau et montre l'étape 1 : elle vient à l'écran, prend le focus (un lecteur d'écran la lit) et se détache un instant. Sans cela, cliquer depuis l'étape 2 du même panneau
// semblerait ne rien faire. Un « Pas de groupes » choisi avant est oublié : il ne laisserait rien à relier.
export function openLinkStep(store) {
  const { usersSource } = store.state;
  store.set({ usersOpen: true, moreOpen: false, usersSource: usersSource === 'none' ? null : usersSource });
  // Le panneau est dessiné à l'image suivante (js/main.js).
  requestAnimationFrame(() => requestAnimationFrame(showStep));
}

function showStep() {
  const step = document.getElementById(LINK_STEP);
  if (!step) return;
  step.scrollIntoView({ block: 'nearest' });
  step.focus({ preventScroll: true });
  step.classList.add('is-shown');
  setTimeout(() => step.classList.remove('is-shown'), SHOWN_FOR);
}

// La phrase et son bouton. `id` : celui de la phrase ; `cls` : son habillage.
export const linkFirst = (store, { id = null, cls = 'muted' } = {}) =>
  h(
    'p',
    { class: `linkfirst ${cls}`, id },
    LINK_FIRST,
    btn(LINK_PEOPLE, () => openLinkStep(store), 'btn', { title: NO_PEOPLE }),
  );
