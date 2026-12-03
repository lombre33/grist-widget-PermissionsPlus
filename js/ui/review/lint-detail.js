// Le point choisi de la relecture de sécurité, en grand : ce qu'il a de risqué en une phrase, pour qui, pourquoi, ce qui est caché (colonnes en pastilles, repliables), la règle en cause
// et, toujours à l'écran, l'action : le correctif sûr (un simple choix du brouillon, rien ne change avant « Valider ») ou ce qu'il faut faire à la main.
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';
import { withTip } from '../parts/tips.js';
import { plural } from '../../acl/words/wording.js';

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

// Les colonnes calculées, rangées par ce qu'elles vont chercher : « Postes2 · table fermée » puis les colonnes qui la lisent.
function formulasBlock(store, point, hide) {
  const noun = hide.label === 'Références' ? ['référence', 'références'] : ['colonne', 'colonnes'];
  const total = new Set(hide.groups.flatMap(g => g.names)).size;
  return block(
    `${hide.label} concernées (${total})`,
    { dataset: { hides: hide.kind } },
    hide.groups.map(group =>
      h(
        'div',
        { class: 'ls-src' },
        h(
          'p',
          { class: 'ls-src-h' },
          icon('lock', { size: 14 }),
          h('b', {}, group.source),
          h('span', { class: 'ls-note' }, group.note),
          h('span', { class: 'ls-n' }, plural(group.names.length, ...noun)),
        ),
        chips(store, `${point.id}|${group.kind}|${group.source}`, group.names),
      ),
    ),
  );
}

function hideBlock(store, point, hide) {
  if (hide.kind === 'formulas') return formulasBlock(store, point, hide);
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

function causesBlock(store, point) {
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
    ctx.causes.length > 1 ? 'Règles en cause' : 'Règle en cause',
    {},
    ctx.causes.map(cause => causeRow(store, cause, ctx.tableId)),
    ctx.more ? h('p', { class: 'ls-quiet' }, `et ${plural(ctx.more, 'autre règle', 'autres règles')} : voir les règles de la table`) : null,
  );
}

// L'action, toujours à l'écran : le correctif sûr (un choix du brouillon), sinon ce qu'il faut faire à la main.
function actionBar(store, point, onFix) {
  if (point.fix)
    return h(
      'footer',
      { class: 'ls-act' },
      h(
        'button',
        { type: 'button', class: 'btn primary fix', dataset: { act: 'fix' }, on: { click: onFix } },
        icon('lock', { size: 14 }),
        point.fix.label,
      ),
      h('p', { class: 'ls-act-note' }, "S'ajoute au brouillon : rien n'est appliqué avant « Valider »."),
    );
  if (!point.advice) return null;
  return h('footer', { class: 'ls-act' }, h('p', { class: 'ls-todo' }, h('b', {}, 'À faire'), point.advice));
}

// `onFix` : ce que fait le bouton du correctif (le choix du brouillon, puis le point suivant à l'écran).
export function renderPointDetail(store, point, { onFix, onBack }) {
  const ctx = point.context;
  const hides = (ctx && ctx.hides) || [];
  return h(
    'article',
    { class: `ls-detail lv-${point.level}`, dataset: { code: point.code }, 'aria-label': point.head || point.title },
    h(
      'div',
      { class: 'ls-scroll', dataset: { scrollKey: point.id } },
      onBack
        ? h('button', { type: 'button', class: 'ls-back', on: { click: onBack } }, icon('chevron', { size: 14 }), 'Tous les points')
        : null,
      h(
        'header',
        { class: 'ls-dh' },
        h(
          'div',
          { class: 'ls-tags' },
          h('span', { class: 'lvl' }, LEVEL_WORD[point.level]),
          point.tableId ? h('span', { class: 'ls-tag' }, icon('table', { size: 13 }), point.tableId) : null,
        ),
        h('h3', { class: 'ls-h' }, point.head || point.title),
      ),
      point.who && point.who.length
        ? block(
            'Personnes concernées',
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
      causesBlock(store, point),
    ),
    actionBar(store, point, onFix),
  );
}
