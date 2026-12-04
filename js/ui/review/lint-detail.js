// Le point choisi de la relecture de sécurité, en grand. Toujours dans cet ordre : le problème en une phrase (qui lit quoi, où), d'où ça vient, pour qui, pourquoi, la règle en cause et,
// toujours à l'écran, l'action : le correctif sûr (un simple choix du brouillon, rien ne change avant « Valider »), ce qu'il faut faire à la main, ou aller voir le résultat comme la personne.
// Une colonne calculée qui montre ce qui est fermé se raconte en trois temps (lint-flow.js) : ce qui est fermé, la colonne qui le recopie avec sa formule, ceux qui la lisent.
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';
import { withTip } from '../parts/tips.js';
import { plural, tight } from '../../acl/words/wording.js';
import { familyOf } from '../../acl/review/lint-context.js';
import { flowOf, renderFlow } from './lint-flow.js';

export const LEVEL_WORD = { danger: 'Danger', warn: 'À vérifier', info: 'Conseil' };
const SHOWN = 6; // des pastilles montrées avant « + N autres »

const block = (title, props, ...children) => h('section', { class: 'ls-block', ...props }, h('h4', {}, title), ...children);

// Des noms en pastilles ; au-delà de SHOWN, le reste se déplie d'un clic (`key` : de quoi se souvenir qu'il est déplié).
function chips(store, key, names) {
  const open = store.state.lintMore.has(key);
  const shown = open ? names : names.slice(0, SHOWN);
  return h(
    'div',
    { class: 'ls-chips' },
    shown.map(name => h('span', { class: 'ls-chip' }, name)),
    names.length > SHOWN
      ? h(
          'button',
          { type: 'button', class: 'ls-more', 'aria-expanded': String(open), on: { click: () => store.toggleLintMore(key) } },
          open ? 'Réduire' : `+ ${plural(names.length - SHOWN, 'autre', 'autres')}`,
        )
      : null,
  );
}

function hideBlock(store, point, hide) {
  const loading = Boolean(store.state.loading);
  const tableId = point.context.tableId;
  return block(
    hide.label,
    { dataset: { hides: hide.kind } },
    hide.kind === 'columns'
      ? chips(store, `${point.id}|columns`, hide.names)
      : h('p', { class: 'ls-line' }, hide.text, hide.stat ? h('b', { class: 'ls-count' }, ` · ${hide.stat}`) : null),
    hide.note ? h('p', { class: 'ls-quiet' }, hide.note) : null,
    hide.needsRows
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn',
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

const showRuleButton = (store, ref, tableId, props = {}) =>
  h(
    'button',
    {
      type: 'button',
      class: 'btn',
      dataset: { act: 'show-rule' },
      title: ref.rule ? "Ouvre les règles d'accès sur cette règle" : "Ouvre les règles d'accès sur cette table",
      on: { click: () => store.showRule({ rule: ref.rule, tableId: ref.tableId || tableId }) },
      ...props,
    },
    ref.rule ? 'Voir la règle' : 'Voir les règles',
  );

// Une règle en cause : sa phrase (sa formule dans l'info-bulle, dépliée quand on n'a pas su la dire) et un clic pour aller la voir dans le panneau des règles.
function causeRow(store, cause, tableId) {
  const formula = cause.formula || 'aucune condition (toujours vraie)';
  const role = cause.label ? `${cause.label}${cause.status === 'new' ? ' (brouillon)' : ''}` : cause.status === 'new' ? 'Brouillon' : null;
  return h(
    'div',
    { class: 'ls-rule', dataset: { cause: cause.ref.rule || '' } },
    h(
      'div',
      { class: 'ls-rule-t' },
      role ? h('small', { class: 'ls-role' }, role) : null,
      h('span', withTip({ class: 'ls-rule-s' }, `Formule : ${formula}`), cause.sentence),
      cause.understood ? null : h('code', {}, formula),
    ),
    showRuleButton(store, cause.ref, tableId),
  );
}

// `titles` : le titre du bloc au singulier puis au pluriel (« Règle en cause », ou « Ce qui ferme la source » pour une colonne calculée).
function causesBlock(store, point, titles) {
  const ctx = point.context;
  if (!ctx) return null;
  if (!ctx.causes.length)
    return ctx.tableId
      ? block(
          'Règles',
          {},
          h(
            'div',
            { class: 'ls-rule' },
            h('div', { class: 'ls-rule-t' }, h('span', {}, 'Aucune règle ne la ferme : ce sont celles de Grist par défaut.')),
            showRuleButton(store, { rule: null }, ctx.tableId),
          ),
        )
      : null;
  return block(
    titles[ctx.causes.length > 1 ? 1 : 0],
    {},
    ctx.causes.map(cause => causeRow(store, cause, ctx.tableId)),
    ctx.more ? h('p', { class: 'ls-quiet' }, `et ${plural(ctx.more, 'autre règle', 'autres règles')} : voir les règles de la table`) : null,
  );
}

// « Voir « Structures » comme un éditeur » : ferme la relecture et montre la table dans le faux Grist, regardée comme la personne que le point touche (les colonnes en cause y portent leur repère).
function lookButton(store, point) {
  if (!point.look) return null;
  const where = point.tableId ? `« ${point.tableId} » ` : '';
  return h(
    'button',
    {
      type: 'button',
      class: 'btn look',
      dataset: { act: 'look' },
      title: `Ferme la relecture et montre ${point.tableId ? `la table « ${point.tableId} »` : 'le document'} tel que ${point.look.label} le voit`,
      on: { click: () => store.lookFromLint(point) },
    },
    icon('eye', { size: 14 }),
    `Voir ${where}comme ${point.look.label}`,
  );
}

// L'action, toujours à l'écran : le correctif sûr (un choix du brouillon), sinon ce qu'il faut faire à la main ; et voir le point comme la personne qu'il touche.
function actionBar(store, point, onFix) {
  const look = lookButton(store, point);
  if (!point.fix && !point.advice && !look) return null;
  return h(
    'footer',
    { class: 'ls-act' },
    point.fix
      ? h(
          'button',
          { type: 'button', class: 'btn primary fix', dataset: { act: 'fix' }, on: { click: onFix } },
          icon('lock', { size: 14 }),
          point.fix.label,
        )
      : null,
    look,
    point.fix
      ? h('p', { class: 'ls-act-note' }, "S'ajoute au brouillon : rien n'est appliqué avant « Valider ».")
      : point.advice
        ? h('p', { class: 'ls-todo' }, h('b', {}, 'À faire'), point.advice)
        : null,
  );
}

function header(point) {
  const family = familyOf(point.code);
  return h(
    'header',
    { class: 'ls-dh' },
    h(
      'div',
      { class: 'ls-tags' },
      h('span', { class: 'lvl' }, LEVEL_WORD[point.level]),
      family ? h('span', { class: 'ls-tag ls-family' }, family) : null,
      point.tableId ? h('span', { class: 'ls-tag' }, icon('table', { size: 13 }), point.tableId) : null,
    ),
    h('h3', { class: 'ls-h' }, tight(point.head || point.title)),
    point.lead ? h('p', { class: 'ls-lead' }, tight(point.lead)) : null,
  );
}

// Un point qui ne tient pas à une formule : pour qui, pourquoi, ce que ça cache, la règle en cause.
function plainBody(store, point, hides) {
  return [
    point.who && point.who.length
      ? block(
          'Qui est concerné',
          {},
          h(
            'div',
            { class: 'ls-chips' },
            point.who.map(part => h('span', { class: 'ls-chip' }, part)),
          ),
        )
      : null,
    point.why ? block('Pourquoi', {}, h('p', { class: 'ls-why' }, point.why)) : null,
    hides.map(hide => hideBlock(store, point, hide)),
    causesBlock(store, point, ['Règle en cause', 'Règles en cause']),
  ];
}

// Une colonne calculée : le chemin de la donnée, colonne par colonne avec sa formule, ce qui ferme la source, pourquoi.
function flowBody(store, point, flow) {
  return [
    renderFlow(store, point, flow),
    causesBlock(store, point, ['Ce qui ferme la source', 'Ce qui ferme les sources']),
    point.why ? block('Pourquoi', {}, h('p', { class: 'ls-why' }, point.why)) : null,
  ];
}

// `onFix` : ce que fait le bouton du correctif (le choix du brouillon, puis le point suivant à l'écran).
export function renderPointDetail(store, point, { onFix }) {
  const ctx = point.context;
  const hides = (ctx && ctx.hides) || [];
  const flow = flowOf(point);
  return h(
    'article',
    { class: `ls-detail lv-${point.level}`, dataset: { code: point.code }, 'aria-label': point.head || point.title },
    h(
      'div',
      { class: 'ls-scroll', dataset: { scrollKey: point.id } },
      header(point),
      flow ? flowBody(store, point, flow) : plainBody(store, point, hides),
    ),
    actionBar(store, point, onFix),
  );
}
