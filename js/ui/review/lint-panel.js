// La relecture de sécurité à l'écran : une pastille dans la barre du bas (« Points à vérifier (3) ») et un volet qui liste les points, un par ligne (le détail est dans l'info-bulle
// et dit aux lecteurs d'écran), avec « Corriger » quand le correctif est sûr. Un correctif n'est qu'un choix du brouillon : rien ne change avant « Valider ».
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';
import { withTip } from '../parts/tips.js';

const LEVEL_WORD = { danger: 'Danger', warn: 'À vérifier', info: 'Conseil' };

// La gravité la plus haute des points (null s'il n'y en a pas) : la couleur de la pastille.
const topLevel = points => ['danger', 'warn', 'info'].find(level => points.some(p => p.level === level)) || null;

function lintLabel(points) {
  return points.length ? `Points à vérifier (${points.length})` : 'Relecture : rien à signaler';
}

export function lintButton(store, points) {
  const open = store.state.lintOpen;
  const level = topLevel(points);
  return h(
    'button',
    {
      type: 'button',
      class: `lintbtn ${level ? `lv-${level}` : 'lv-none'}`,
      id: 'pp-open-lint',
      'aria-expanded': String(Boolean(open)),
      'aria-controls': 'pp-lint',
      title: "Relecture de sécurité des règles : ce qui expose des données ou ne fait pas ce qu'on croit",
      on: { click: () => store.set({ lintOpen: !open }) },
    },
    icon('shield', { size: 14 }),
    lintLabel(points),
  );
}

// Le contexte d'un point (voir js/acl/review/lint-context.js) : la règle en cause en une phrase (sa formule dans l'info-bulle, dépliée quand on n'a pas su la dire), ce qu'elle cache à ces
// personnes (colonnes, lignes, cases, et combien quand les lignes sont chargées), et un clic pour aller à la règle dans le panneau des règles.
function causeLine(store, cause, tableId) {
  const formula = cause.formula || 'aucune condition (toujours vraie)';
  return h(
    'div',
    { class: 'cx', dataset: { cause: cause.ref.rule || '' } },
    h(
      'span',
      { class: 'cx-k' },
      cause.label
        ? `${cause.label}${cause.status === 'new' ? ' (brouillon)' : ''}`
        : cause.status === 'new'
          ? 'Règle (brouillon)'
          : 'Règle en cause',
    ),
    h('span', withTip({ class: 'cx-v' }, `Formule : ${formula}`), cause.sentence, cause.understood ? null : h('code', {}, formula)),
    h(
      'button',
      {
        type: 'button',
        class: 'lk',
        dataset: { act: 'show-rule' },
        title: "Ouvre les règles d'accès sur cette règle",
        on: { click: () => store.showRule({ rule: cause.ref.rule, tableId: cause.ref.tableId || tableId }) },
      },
      'Voir la règle',
    ),
  );
}

function hideLine(store, hide, tableId) {
  const loading = Boolean(store.state.loading);
  return h(
    'div',
    { class: 'cx', dataset: { hides: hide.kind } },
    h('span', { class: 'cx-k' }, hide.label),
    h(
      'span',
      { class: 'cx-v' },
      hide.text,
      hide.stat ? h('b', { class: 'cx-n' }, ` · ${hide.stat}`) : null,
      hide.note ? h('small', { class: 'cx-note' }, ` ${hide.note}`) : null,
    ),
    hide.needsRows
      ? h(
          'button',
          {
            type: 'button',
            class: 'lk',
            disabled: loading,
            dataset: { act: 'count-rows' },
            title: `Lit les lignes de « ${tableId} » pour dire combien sont concernées`,
            on: { click: () => store.countLintRows(tableId) },
          },
          loading ? 'Lecture…' : 'Compter les lignes',
        )
      : null,
  );
}

function contextBlock(store, point) {
  const ctx = point.context;
  if (!ctx || (!ctx.causes.length && !ctx.hides.length && !ctx.tableId)) return null;
  const lines = [
    ...ctx.causes.map(cause => causeLine(store, cause, ctx.tableId)),
    ...ctx.hides.map(hide => hideLine(store, hide, ctx.tableId)),
  ];
  if (ctx.more)
    lines.push(
      h(
        'p',
        { class: 'cx-more' },
        `et ${ctx.more} autre${ctx.more > 1 ? 's' : ''} règle${ctx.more > 1 ? 's' : ''} : voir les règles de la table`,
      ),
    );
  if (!ctx.causes.length)
    lines.push(
      h(
        'div',
        { class: 'cx' },
        h('span', { class: 'cx-k' }, 'Règles'),
        h('span', { class: 'cx-v' }, 'Aucune règle ne la ferme : ce sont celles de Grist par défaut.'),
        h(
          'button',
          {
            type: 'button',
            class: 'lk',
            dataset: { act: 'show-rule' },
            title: "Ouvre les règles d'accès sur cette table",
            on: { click: () => store.showRule({ rule: null, tableId: ctx.tableId }) },
          },
          'Voir les règles',
        ),
      ),
    );
  return h('div', { class: 'cxs' }, ...lines);
}

function pointRow(store, p) {
  return h(
    'li',
    { class: `lintpt lv-${p.level}`, dataset: { code: p.code }, title: p.detail },
    h('span', { class: 'lvl' }, LEVEL_WORD[p.level]),
    h('span', { class: 'ttl' }, p.title),
    h('span', { class: 'sr' }, p.detail),
    p.fix
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn fix',
            title: "Ajoute ce changement au brouillon ; rien n'est appliqué avant « Valider ».",
            on: { click: () => store.fixPoint(p) },
          },
          icon('lock', { size: 13 }),
          p.fix.label,
        )
      : null,
    contextBlock(store, p),
  );
}

export function renderLintPanel(store, points) {
  return h(
    'section',
    { class: 'spanel lintp', id: 'pp-lint', 'aria-label': 'Relecture de sécurité' },
    h(
      'div',
      { class: 'uph' },
      h('h3', { title: 'Les règles du document avec le brouillon, relues à chaque changement' }, 'Relecture de sécurité'),
      h('button', { type: 'button', class: 'lk', on: { click: () => store.set({ lintOpen: false }) } }, 'Fermer'),
    ),
    points.length
      ? h(
          'ul',
          { class: 'lintlist' },
          points.map(p => pointRow(store, p)),
        )
      : h(
          'p',
          { class: 'fnote good' },
          "Rien à signaler : la table des personnes et les sauvegardes sont réservées, aucune règle ne cache les propriétaires ni n'ouvre de ligne vide.",
        ),
  );
}
