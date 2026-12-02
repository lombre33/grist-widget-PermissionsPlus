// Les pages de tutoriel : le thème (le même choix que le widget, `pp_theme`, un confort gardé par le navigateur) et les animations qui ne démarrent que sur demande.
// Un GIF qui bouge tout seul gêne la lecture et pèse plusieurs mégaoctets : la page montre d'abord une image fixe, et le bouton « Lancer l'animation » met le GIF à la place
// (un second clic remet l'image fixe). Sans ce script, la page reste lisible : l'image fixe est là, et chaque animation a aussi son lien direct.
import { Theme } from '../kit/js/theme.js';
import { h } from '../kit/js/dom.js';

Theme.init({ storageKey: 'pp_theme' });

// Les textes de la page, dans la langue de la page (`<html lang>`) : français par défaut, anglais pour tuto/en/.
const TEXTS = {
  fr: {
    theme: { system: 'Thème : celui de votre système', light: 'Thème : clair', dark: 'Thème : sombre' },
    change: 'cliquer pour changer',
    play: "▶ Lancer l'animation",
    stop: "⏸ Arrêter l'animation",
    running: 'Animation en cours (elle se répète).',
    size: size => `Animation de ${size}, chargée seulement à votre demande.`,
  },
  en: {
    theme: { system: "Theme: your system's", light: 'Theme: light', dark: 'Theme: dark' },
    change: 'click to change',
    play: '▶ Play the animation',
    stop: '⏸ Stop the animation',
    running: 'Animation playing (it loops).',
    size: size => `Animation of ${size}, loaded only when you ask.`,
  },
};
const TX = TEXTS[document.documentElement.lang === 'en' ? 'en' : 'fr'];
const LABELS = TX.theme;
const ORDER = ['system', 'light', 'dark'];

function themeButton() {
  const slot = document.getElementById('theme-slot');
  if (!slot) return;
  let current = Theme.choice;
  const button = h('button', { type: 'button', class: 'theme-btn' });
  const paint = () => {
    button.textContent = LABELS[current];
    button.setAttribute('aria-label', `${LABELS[current]} (${TX.change})`);
  };
  button.addEventListener('click', () => {
    current = ORDER[(ORDER.indexOf(current) + 1) % ORDER.length];
    Theme.set(current);
    paint();
  });
  paint();
  slot.replaceChildren(button);
}

// <figure class="anim" data-gif="img/x.gif" data-size="1,8 Mo"> (« 1.8 MB » en anglais) contient l'image fixe (<img>) ; on y ajoute le bouton.
function animations() {
  for (const figure of document.querySelectorAll('figure.anim')) {
    const img = figure.querySelector('img');
    const gif = figure.dataset.gif;
    if (!img || !gif) continue;
    const poster = img.getAttribute('src');
    const status = h('span', { class: 'size', role: 'status' });
    const button = h('button', { type: 'button', class: 'play', 'aria-pressed': 'false' }, TX.play);
    let playing = false;
    const set = on => {
      playing = on;
      img.setAttribute('src', on ? gif : poster);
      button.setAttribute('aria-pressed', String(on));
      button.textContent = on ? TX.stop : TX.play;
      status.textContent = on ? TX.running : figure.dataset.size ? TX.size(figure.dataset.size) : '';
    };
    button.addEventListener('click', () => set(!playing));
    figure.querySelector('.anim-bar')?.prepend(button, status);
    set(false);
  }
}

themeButton();
animations();
