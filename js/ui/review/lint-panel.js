// La relecture de sécurité à l'écran : une pastille dans la barre du bas (« Points à vérifier (3) ») qui ouvre un plein écran par-dessus le widget, pour profiter de toute la place :
// à gauche la liste des points (du plus grave au moins grave), à droite le point choisi (lint-detail.js). Un correctif n'est qu'un choix du brouillon : rien ne change avant « Valider ».
import { h } from '../../../kit/js/dom.js';
import { WORDS, twoWords } from '../parts/basics.js';
import { icon } from '../parts/icons.js';
import { listed, plural, tight } from '../../acl/words/wording.js';
import { familyOf } from '../../acl/review/lint-context.js';
import { LEVEL_WORD, renderPointDetail } from './lint-detail.js';

const LEVELS = ['danger', 'warn', 'info'];
const GROUP_WORD = { danger: 'Danger', warn: 'À vérifier', info: 'Conseils' };
const COUNT_WORD = { danger: ['danger', 'dangers'], warn: ['à vérifier', 'à vérifier'], info: ['conseil', 'conseils'] };

// La gravité la plus haute des points (null s'il n'y en a pas) : la couleur de la pastille.
const topLevel = points => LEVELS.find(level => points.some(p => p.level === level)) || null;

// Le libellé de la pastille, et sa forme courte quand la barre du bas manque de place.
const lintLabel = points =>
  points.length ? [`Points à vérifier (${points.length})`, `À vérifier (${points.length})`] : ['Relecture : rien à signaler', 'Relecture'];

export function lintButton(store, points) {
  const open = store.state.lintOpen;
  const level = topLevel(points);
  const [label, short] = lintLabel(points);
  return h(
    'button',
    {
      type: 'button',
      class: `lintbtn ${level ? `lv-${level}` : 'lv-none'}`,
      id: 'pp-open-lint',
      'aria-expanded': String(Boolean(open)),
      'aria-controls': 'pp-lint',
      'aria-label': label,
      title: "Relecture de sécurité des règles : ce qui expose des données ou ne fait pas ce qu'on croit",
      on: { click: () => store.set({ lintOpen: !open }) },
    },
    icon('shield', { size: 14 }),
    twoWords(label, short),
  );
}

// « 2 dangers · 1 à vérifier · 3 conseils » : le compte de chaque gravité.
const summary = points =>
  LEVELS.map(level => [level, points.filter(p => p.level === level).length])
    .filter(([, n]) => n)
    .map(([level, n]) => plural(n, ...COUNT_WORD[level]))
    .join(' · ');

function header(store, points) {
  const level = topLevel(points);
  return h(
    'header',
    { class: 'ls-head' },
    h('span', { class: `ls-shield lv-${level || 'none'}` }, icon('shield', { size: 22 })),
    h(
      'div',
      { class: 'ls-title' },
      h(
        'h2',
        { id: 'pp-lint-title', title: 'Les règles du document avec le brouillon, relues à chaque changement' },
        'Relecture de sécurité',
      ),
      h('p', { class: 'ls-sub' }, points.length ? summary(points) : 'Rien à signaler'),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'btn',
        id: 'pp-lint-close',
        title: 'Revient aux règles (Échap)',
        on: { click: () => store.set({ lintOpen: false }) },
      },
      icon('close', { size: 14 }),
      WORDS.close,
    ),
  );
}

// Un point de la liste : sa gravité (un repère de couleur, dite aux lecteurs d'écran), sa famille, son titre court, puis combien et pour qui (ou pour qui ou dans quelle table).
function listItem(store, p, picked) {
  const who = p.who && p.who.length ? listed(p.who.map(part => part.replace(/^les /, ''))) : '';
  const sub = p.meta || [p.tableId ? `table « ${p.tableId} »` : '', who].filter(Boolean).join(' · ');
  const family = familyOf(p.code);
  return h(
    'li',
    { class: `lintpt lv-${p.level}${picked ? ' is-picked' : ''}`, dataset: { code: p.code } },
    h(
      'button',
      {
        type: 'button',
        class: 'ls-item',
        title: p.title,
        'aria-current': picked ? 'true' : null,
        dataset: { restore: `lint:${p.id}` },
        on: { click: () => store.pickLintPoint(p.id) },
      },
      h('span', { class: 'sr' }, `${LEVEL_WORD[p.level]} : `),
      family ? h('span', { class: 'ls-kind' }, family) : null,
      h('span', { class: 'ttl' }, tight(p.short || p.head || p.title)),
      sub ? h('span', { class: 'ls-sub' }, sub) : null,
    ),
  );
}

// ↑ ↓ passent d'un point au suivant ; le focus suit (le bouton existe déjà : la liste les montre tous).
function arrowKeys(store, points) {
  return e => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    const at = points.findIndex(p => e.target.dataset && e.target.dataset.restore === `lint:${p.id}`);
    if (!step || at < 0 || !points[at + step]) return;
    e.preventDefault();
    const next = points[at + step];
    e.currentTarget.querySelector(`[data-restore="${CSS.escape(`lint:${next.id}`)}"]`)?.focus();
    store.pickLintPoint(next.id);
  };
}

function pointList(store, points, picked) {
  return h(
    'nav',
    { class: 'ls-list', 'aria-label': 'Points à vérifier', on: { keydown: arrowKeys(store, points) } },
    LEVELS.filter(level => points.some(p => p.level === level)).map(level => {
      const items = points.filter(p => p.level === level);
      return h(
        'section',
        { class: `ls-group lv-${level}` },
        h('h3', {}, GROUP_WORD[level], h('span', { class: 'ls-n' }, String(items.length))),
        h(
          'ul',
          { class: 'lintlist' },
          items.map(p => listItem(store, p, p === picked)),
        ),
      );
    }),
  );
}

// Le message en cours (une lecture qui échoue, une copie refusée…) : la relecture recouvre la barre du bas où il se dit d'habitude, il se dit donc aussi ici, avec ses gestes.
function noticeBar(store) {
  const { notice } = store.state;
  if (!notice) return null;
  return h(
    'p',
    { class: `banner ${notice.kind || ''}`.trim(), role: 'status', id: 'pp-lint-notice' },
    notice.title ? `${notice.title} : ${notice.text}` : notice.text,
    ...(notice.actions || []).map(a => h('button', { type: 'button', class: 'lk', on: { click: a.run } }, a.label)),
    h('button', { type: 'button', class: 'lk', on: { click: () => store.set({ notice: null }) } }, WORDS.close),
  );
}

const nothing = store =>
  h(
    'div',
    { class: 'ls-empty' },
    icon('shield', { size: 44 }),
    h('h3', {}, 'Rien à signaler'),
    h(
      'p',
      {},
      "La table des personnes et les sauvegardes sont réservées, aucune règle ne cache les propriétaires ni n'ouvre de ligne vide.",
    ),
    h('button', { type: 'button', class: 'btn primary', on: { click: () => store.set({ lintOpen: false }) } }, 'Revenir aux règles'),
  );

// Le plein écran. `points` : ceux de la relecture, du plus grave au moins grave. Le point choisi reste celui de la personne ; à défaut (ou s'il a disparu) le premier.
export function renderLintPanel(store, points) {
  const { state } = store;
  const picked = points.find(p => p.id === state.lintPoint) || points[0] || null;
  const following = picked && (points[points.indexOf(picked) + 1] || points[points.indexOf(picked) - 1]);
  const fix = () => {
    store.fixPoint(picked);
    store.pickLintPoint(following ? following.id : null);
  };
  return h(
    'section',
    {
      class: 'lintscreen',
      id: 'pp-lint',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'pp-lint-title',
    },
    header(store, points),
    noticeBar(store),
    picked
      ? h('div', { class: 'ls-body' }, pointList(store, points, picked), renderPointDetail(store, picked, { onFix: fix }))
      : nothing(store),
  );
}

// Le focus entre dans le plein écran quand il s'ouvre (le reste de la page est inerte) et revient à la pastille quand il se ferme. À appeler après chaque dessin.
export function createLintFocus(root) {
  let wasOpen = false;
  return () => {
    const screen = root.querySelector('#pp-lint');
    if (screen && !screen.contains(document.activeElement)) {
      (screen.querySelector('.ls-item[aria-current]') || screen.querySelector('#pp-lint-close'))?.focus({ preventScroll: true });
    }
    if (!screen && wasOpen) root.querySelector('#pp-open-lint')?.focus({ preventScroll: true });
    wasOpen = Boolean(screen);
  };
}
