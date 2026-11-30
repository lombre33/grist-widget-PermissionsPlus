// La relecture de sécurité à l'écran : une pastille dans la barre du bas (« Points à vérifier (3) ») et un volet qui liste les points, un par ligne (le détail est dans l'info-bulle
// et dit aux lecteurs d'écran), avec « Corriger » quand le correctif est sûr. Un correctif n'est qu'un choix du brouillon : rien ne change avant « Valider ».
import { h } from '../../kit/js/dom.js';
import { icon } from './icons.js';

const LEVEL_WORD = { danger: 'Danger', warn: 'À vérifier', info: 'Conseil' };

// La gravité la plus haute des points (null s'il n'y en a pas) : la couleur de la pastille.
export const topLevel = points => ['danger', 'warn', 'info'].find(level => points.some(p => p.level === level)) || null;

export function lintLabel(points) {
  return points.length ? `Points à vérifier (${points.length})` : 'Relecture : rien à signaler';
}

export function lintButton(store, points) {
  const open = store.state.lintOpen;
  const level = topLevel(points);
  return h('button', {
    type: 'button', class: `lintbtn ${level ? `lv-${level}` : 'lv-none'}`, id: 'pp-open-lint', 'aria-expanded': String(Boolean(open)), 'aria-controls': 'pp-lint',
    title: 'Relecture de sécurité des règles : ce qui expose des données ou ne fait pas ce qu\'on croit',
    on: { click: () => store.set({ lintOpen: !open }) },
  }, icon('shield', { size: 14 }), lintLabel(points));
}

function pointRow(store, p) {
  return h('li', { class: `lintpt lv-${p.level}`, dataset: { code: p.code }, title: p.detail },
    h('span', { class: 'lvl' }, LEVEL_WORD[p.level]),
    h('span', { class: 'ttl' }, p.title),
    h('span', { class: 'sr' }, p.detail),
    p.fix ? h('button', { type: 'button', class: 'btn fix', title: 'Ajoute ce changement au brouillon ; rien n\'est appliqué avant « Valider ».', on: { click: () => store.fixPoint(p) } }, icon('lock', { size: 13 }), p.fix.label) : null);
}

export function renderLintPanel(store, points) {
  return h('section', { class: 'spanel lintp', id: 'pp-lint', 'aria-label': 'Relecture de sécurité' },
    h('div', { class: 'uph' }, h('h3', { title: 'Les règles du document avec le brouillon, relues à chaque changement' }, 'Relecture de sécurité'),
      h('button', { type: 'button', class: 'lk', on: { click: () => store.set({ lintOpen: false }) } }, 'Fermer')),
    points.length
      ? h('ul', { class: 'lintlist' }, points.map(p => pointRow(store, p)))
      : h('p', { class: 'fnote good' }, 'Rien à signaler : la table des personnes et les sauvegardes sont réservées, aucune règle ne cache les propriétaires ni n\'ouvre de ligne vide.'));
}
