// La pastille d'un niveau d'accès : un œil (barré quand on ne voit rien) ou un crayon (on modifie), et son libellé. Même pastille dans l'impact avant validation et dans la grille.
import { h } from '../../kit/js/dom.js';
import { icon } from './icons.js';

const TONE_ICON = { none: ['eye', true], read: ['eye', false], edit: ['pencil', false] };

export function toneChip(tone, label) {
  const [glyph, slash] = TONE_ICON[tone] || TONE_ICON.read;
  return h('span', { class: `imp-chip tone-${tone}` }, icon(glyph, { size: 12, slash }), label);
}
