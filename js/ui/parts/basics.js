// Les petits éléments d'interface que plusieurs panneaux partagent : le bouton de texte, le lien vers un tutoriel, la pastille d'un niveau d'accès et une condition en code colorée comme dans Grist.
import { h } from '../../../kit/js/dom.js';
import { splitDetails } from '../../acl/words/details.js';
import { icon } from './icons.js';

// Les mots que toute fenêtre et tout volet partagent : « Annuler » à gauche (on ne change rien), le bouton qui fait l'action à droite, en bleu ; « Fermer » en haut à droite d'un volet.
export const WORDS = { cancel: 'Annuler', ok: 'Valider', close: 'Fermer' };

// Une date et une heure courtes, comme on les lit en France (« 03/12/2026 18:39 ») ; un texte qui n'est pas une date est rendu tel quel.
export const dateText = iso => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? String(iso ?? '') : date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
};

// Un bouton de texte : `cls` dit son style (« btn », « btn link », « btn primary », « lk »), `extra` ses autres attributs (id, title, disabled…).
export const btn = (label, onClick, cls = 'btn link', extra = {}) =>
  h('button', { type: 'button', class: cls, on: { click: onClick }, ...extra }, label);

// « Fermer » : partout le même bouton neutre, en haut à droite d'un panneau (en bas à droite d'une bulle). `what` complète son nom pour les lecteurs d'écran (« Fermer la relecture »).
export const closeButton = (run, { id = null, what = '', title = null } = {}) =>
  btn(WORDS.close, run, 'btn close', { id, title, 'aria-label': what ? `${WORDS.close} ${what}` : null });

// « Détails » : ce qui se déplie sous une phrase courte.
export const detailsBlock = (...content) => h('details', { class: 'long' }, h('summary', {}, 'Détails'), h('div', {}, ...content));

// Un message à l'écran : l'essentiel, puis ses détails repliés s'il en a (js/acl/words/details.js).
export function longText(text) {
  const { said, more } = splitDetails(text);
  return [h('span', {}, said), more ? detailsBlock(more) : null];
}

// L'écran vide : partout le même bloc, une icône, un titre, une phrase et, quand il y a quelque chose à faire, le bouton qui le fait (`action`, une liste de nœuds).
export const emptyBlock = ({ glyph, slash = false, title, text = null, action = null, cls = '' }) =>
  h('div', { class: `empty ${cls}`.trim() }, icon(glyph, { size: 28, slash }), h('h3', {}, title), text ? h('p', {}, text) : null, action);

// Les liens vers les tutoriels (dossier tuto/ du dépôt, servi à côté du widget, à la même adresse). Un lien est une simple navigation : il s'ouvre dans un autre onglet, sans
// `opener` ni référent, et rien n'est chargé depuis le tutoriel tant qu'on ne clique pas (le widget n'intègre ni cadre ni image venus de ces pages). L'adresse est relative à celle
// du widget et ne vient jamais du document : pas de texte du document dans un lien.
// `page` : un fichier de tuto/ avec son ancre éventuelle (« widget.html#valider »). `fold` : son rang de repli dans la barre du haut (voir js/ui/bars/bar-fit.js).
export function helpLink(label, page, { id = null, title = "Le tutoriel s'ouvre dans un nouvel onglet", fold = null } = {}) {
  const dataset = fold ? { fold } : {};
  return h('a', { class: 'lk help', href: `tuto/${page}`, target: '_blank', rel: 'noopener noreferrer', id, title, dataset }, label);
}

// Un libellé et sa forme courte, montrée quand la barre du bas manque de place (js/ui/bars/bar-fit.js). Le bouton qui le porte garde le libellé entier en `aria-label`.
export const twoWords = (long, short) => [h('span', { class: 'w-long' }, long), h('span', { class: 'w-short' }, short)];

// La pastille d'un niveau d'accès : un œil (barré quand on ne voit rien) ou un crayon (on modifie), et son libellé. Même pastille dans l'impact avant validation et dans la grille.
const TONE_ICON = { none: ['eye', true], read: ['eye', false], edit: ['pencil', false] };

export function toneChip(tone, label) {
  const [glyph, slash] = TONE_ICON[tone] || TONE_ICON.read;
  return h('span', { class: `imp-chip tone-${tone}` }, icon(glyph, { size: 12, slash }), label);
}

// Une condition en code, colorée comme dans Grist : mots-clés en gras, propriétés en bleu penché, textes en vert.
// Un groupe par sorte de mot, dans l'ordre : texte, mot-clé, propriété (après un point), constante de rôle, champ (`$nom`) ; le dernier groupe prend tout le reste.
const TOKEN =
  /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b(and|or|not|in|is|None|True|False)\b|\.([A-Za-z_]\w*)|\b(OWNER|EDITOR|VIEWER)\b|(\$[A-Za-z_]\w*)|([\s\S])/g;
const CLASS_OF = ['tk-str', 'tk-kw', 'tk-attr', 'tk-const', 'tk-attr'];
const AFTER_DOT = 2;

export function highlight(formula) {
  const out = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push(plain);
    plain = '';
  };
  for (const match of String(formula).matchAll(TOKEN)) {
    const group = match.slice(1, 6).findIndex(Boolean);
    if (group < 0) {
      plain += match[0];
      continue;
    }
    flush();
    if (group === AFTER_DOT) out.push('.');
    out.push(h('span', { class: CLASS_OF[group] }, match[group + 1]));
  }
  flush();
  return out;
}
