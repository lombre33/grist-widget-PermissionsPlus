// Le chemin d'une colonne calculée qui montre ce qui est fermé, pour la relecture de sécurité : trois cases reliées (ce qui est fermé → les colonnes qui le recopient → ceux qui les lisent), puis,
// colonne par colonne, la formule en face de sa source, avec ce qui est fermé marqué dans le texte. Les noms de colonnes ne se lisent plus comme ceux de la table fermée : « Va chercher dans
// « Postes2 » » est le titre, les colonnes dessous sont celles de la table qui les recopie.
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';
import { plural } from '../../acl/words/wording.js';
import { markFormula } from '../../acl/review/formula-words.js';

const SHOWN_ROWS = 8; // des colonnes montrées par source avant « Voir les N autres »
const SHOWN_SOURCES = 3;
const SHOWN_WHO = 4;
const OPEN_ALL_BELOW = 16; // sous ce nombre de colonnes, toutes les sources sont dépliées

// Les colonnes calculées d'un point, ou null : le point n'est pas de cette sorte.
export const flowOf = point => ((point.context && point.context.hides) || []).find(hide => hide.kind === 'formulas') || null;

const distinctNames = flow => [...new Set(flow.groups.flatMap(g => g.names))];

// Ce que sont les sources, en une ligne sous leur nom.
function closedCaption(sources) {
  if (!sources.length) return 'colonnes qui montrent déjà ce qui est fermé';
  const kinds = new Set(sources.map(g => g.kind));
  if (kinds.size === 1 && kinds.has('table'))
    return plural(sources.length, 'table que ces personnes ne peuvent pas ouvrir', 'tables que ces personnes ne peuvent pas ouvrir');
  if (kinds.size === 1 && kinds.has('rows'))
    return plural(sources.length, 'table dont des lignes leur sont cachées', 'tables dont des lignes leur sont cachées');
  if (kinds.size === 1 && kinds.has('column'))
    return plural(sources.length, 'colonne que les règles leur cachent', 'colonnes que les règles leur cachent');
  return 'ce que les règles leur ferment ou leur cachent';
}

const node = (cls, kind, icons, value, caption) =>
  h(
    'div',
    { class: `lf-node ${cls}` },
    h('span', { class: 'lf-k' }, icons, kind),
    h('div', { class: 'lf-v' }, value),
    h('p', { class: 'lf-c' }, caption),
  );

const arrow = text => h('div', { class: 'lf-arrow', 'aria-hidden': 'true' }, icon('right', { size: 22 }), h('span', {}, text));

// Une liste courte : les premiers noms, puis « + N autres ».
const shortList = (names, max) => [
  ...names.slice(0, max).map(name => h('span', { class: 'lf-name' }, name)),
  names.length > max ? h('span', { class: 'lf-name lf-more-names' }, `+ ${plural(names.length - max, 'autre', 'autres')}`) : null,
];

// Les trois cases : fermé → colonnes → qui.
function diagram(point, flow) {
  const sources = flow.groups.filter(g => g.kind !== 'via');
  const names = distinctNames(flow);
  const refs = flow.label === 'Références';
  const noun = refs ? ['référence', 'références'] : ['colonne', 'colonnes'];
  const where = point.tableId ? ` de « ${point.tableId} »` : '';
  return h(
    'div',
    {
      class: 'lf-flow',
      role: 'group',
      'aria-label': 'Le chemin de la donnée : de ce qui est fermé aux personnes qui la lisent',
      dataset: { part: 'flow' },
    },
    node(
      'is-closed',
      'Fermé',
      icon('lock', { size: 13 }),
      sources.length
        ? shortList(
            sources.map(g => g.name),
            SHOWN_SOURCES,
          )
        : h('span', { class: 'lf-name' }, 'Une colonne déjà concernée'),
      closedCaption(sources),
    ),
    arrow(refs ? 'affiché par la référence' : 'recopié par une formule'),
    node(
      'is-cols',
      refs ? 'Références' : 'Colonnes',
      icon('custom', { size: 13 }),
      `${plural(names.length, ...noun)}${where}`,
      refs ? 'Grist garde le texte affiché dans la colonne' : 'Grist garde le résultat dans la colonne',
    ),
    arrow('lues par'),
    node('is-who', 'Qui', icon('people', { size: 13 }), shortList(point.who || [], SHOWN_WHO), 'ces personnes lisent la colonne'),
  );
}

// La formule d'une colonne, ce qui est fermé marqué ; à défaut de formule, ce que fait la colonne.
function formulaCell(row) {
  if (!row.formula) return h('span', { class: 'lf-says' }, row.says || 'Colonne calculée');
  return h(
    'code',
    { class: 'lf-code' },
    markFormula(row.formula, row.marks).map(part => (part.mark ? h('mark', {}, part.text) : part.text)),
  );
}

const SOURCE_TITLE = {
  table: name => `Va chercher dans « ${name} »`,
  rows: name => `Va chercher dans des lignes de « ${name} »`,
  column: name => `Va chercher dans la colonne « ${name} »`,
  via: name => `Reprend la colonne « ${name} »`,
};

// Une source : son titre (qui se plie), puis les colonnes qui la lisent, chacune avec sa formule.
function sourceCard(store, point, group, { open, key }) {
  const more = store.state.lintMore.has(`${key}|all`);
  const rows = open && !more ? group.rows.slice(0, SHOWN_ROWS) : group.rows;
  return h(
    'section',
    { class: 'lf-src', dataset: { kind: group.kind, source: group.name } },
    h(
      'button',
      {
        type: 'button',
        class: 'lf-src-h',
        'aria-expanded': String(open),
        title: open ? 'Replie les colonnes de cette source' : 'Déplie les colonnes de cette source',
        on: { click: () => store.toggleLintMore(key) },
      },
      h('span', { class: `chev${open ? ' open' : ''}` }, icon('chevron', { size: 14 })),
      group.kind === 'via' ? icon('right', { size: 14 }) : icon('lock', { size: 14 }),
      h('b', {}, SOURCE_TITLE[group.kind](group.name)),
      h('span', { class: 'ls-note' }, group.note),
      h('span', { class: 'ls-n' }, plural(group.rows.length, 'colonne', 'colonnes')),
    ),
    open
      ? h(
          'ul',
          { class: 'lf-rows' },
          rows.map(row => h('li', { class: 'lf-row' }, h('span', { class: 'lf-col' }, row.label), formulaCell(row))),
          group.rows.length > SHOWN_ROWS
            ? h(
                'li',
                { class: 'lf-rest' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'ls-more',
                    'aria-expanded': String(more),
                    on: { click: () => store.toggleLintMore(`${key}|all`) },
                  },
                  more ? 'Réduire' : `Voir les ${group.rows.length - SHOWN_ROWS} autres`,
                ),
              )
            : null,
        )
      : null,
  );
}

// Par défaut les sources sont dépliées quand il y a peu de colonnes ; sinon la première seulement ; ce qui reprend une colonne déjà concernée est replié. Un clic inverse l'état.
function isOpen(store, flow, group, index, key) {
  const total = distinctNames(flow).length;
  const byDefault = group.kind !== 'via' && (index === 0 || total <= OPEN_ALL_BELOW);
  return byDefault !== store.state.lintMore.has(key);
}

export function renderFlow(store, point, flow) {
  const refs = flow.label === 'Références';
  return [
    diagram(point, flow),
    h(
      'section',
      { class: 'ls-block lf-cols', dataset: { hides: 'formulas' } },
      h('h4', {}, refs ? 'Référence par référence' : 'Colonne par colonne'),
      h(
        'p',
        { class: 'lf-intro' },
        refs
          ? 'Chaque référence affiche un texte pris dans une autre table.'
          : 'Chaque colonne est une formule qui va chercher la donnée ailleurs ; le nom marqué est ce qui est fermé.',
      ),
      flow.groups.map((group, index) => {
        const key = `${point.id}|fold|${group.kind}|${group.name}`;
        return sourceCard(store, point, group, { open: isOpen(store, flow, group, index, key), key });
      }),
    ),
  ];
}
