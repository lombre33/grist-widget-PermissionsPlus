// Une fiche ou une liste de fiches telle que Grist les dessine dans la page : chaque champ est une étiquette au-dessus d'une case encadrée, rangés comme la vue les range
// (rangées de deux par défaut, ou le texte `layoutSpec` de la vue ; les trois thèmes de Grist : « form », « blocks » et « compact »). La fiche seule a ses flèches (« 1 OF 5 ») ;
// la liste empile les fiches, chacune avec son « ROW n ». Les champs dont la colonne est cachée à la personne regardée disparaissent (Grist les retire aussi), une case cachée
// se dit « masqué », une case en lecture seule est hachurée, et l'étiquette comme la case ouvrent la barre des droits de la colonne et des lignes comme dans le tableau.
import { h } from '../../../kit/js/dom.js';
import { flexSize } from '../../app/pages/page-layout.js';
import { cardFields, cardTree, cellState, visibleCards } from '../../app/views/card-model.js';
import { alignOf, cellView } from '../stage/cell.js';
import { cellContent, marks } from '../stage/grid.js';
import { cellTarget, focusable, keyOf } from '../float/float.js';
import { icon } from '../parts/icons.js';

const CARDS_SHOWN = 8;
const CARDS_STEP = 10;

// Une case : la valeur comme Grist l'écrit (jamais du HTML), ou « masqué » quand une règle la cache à cette personne ; vide quand on ne lit pas les lignes.
function valueBox(store, ctx, field, row) {
  const { table, view } = ctx;
  const col = field.column;
  const state = row ? cellState(view, col.colId, row.id) : { censored: false, locked: false };
  const sel = store.state.cell;
  const selected = row && sel && sel.tableId === table.tableId && sel.colId === col.colId && sel.rowId === row.id;
  const shown = row ? cellView(col, row, store.state.docSettings) : null;
  const wrap = String(col.widgetOptions || '').includes('"wrap":true');
  const body = state.censored
    ? h('em', {}, 'masqué')
    : shown
      ? [shown.kind === 'text' && /^Ref/.test(col.type) ? icon('link', { size: 12 }) : null, cellContent(shown)]
      : null;
  return h(
    'div',
    {
      class: [
        'cv-value',
        `al-${alignOf(col.type)}`,
        wrap ? 'wrap' : '',
        state.censored ? 'censored' : '',
        state.locked ? 'ro' : '',
        selected ? 'is-selected' : '',
      ]
        .filter(Boolean)
        .join(' '),
      dataset: row
        ? {
            cc: `${table.tableId}|${col.colId}`,
            cell: `${table.tableId}|${col.colId}|${row.id}`,
            ...(selected ? { fk: keyOf.cell(sel) } : {}),
          }
        : { cc: `${table.tableId}|${col.colId}` },
      title: row ? 'Cliquez pour viser les lignes comme celle-ci' : null,
      on: row ? { click: () => store.selectCell(cellTarget(table, col, row)) } : {},
    },
    body,
  );
}

// Un champ : son étiquette (elle ouvre la barre des droits de la colonne) puis sa case.
function fieldBox(store, ctx, field, row) {
  const { table } = ctx;
  const col = field.column;
  const locked = ctx.view.colState[col.colId] && ctx.view.colState[col.colId].update === 'deny' && ctx.view.table.update !== 'deny';
  return h(
    'div',
    { class: 'cv-field', dataset: { col: col.colId } },
    h(
      'div',
      focusable(
        { class: 'cv-label', title: `${col.label} (${col.type.replace(/:.*/, '')})` },
        keyOf.column(table.tableId, col.colId),
        `Régler la colonne ${col.label}`,
      ),
      col.label,
      locked ? icon('lock', { size: 12 }) : null,
    ),
    valueBox(store, ctx, field, row),
  );
}

// La disposition : des boîtes qui empilent (« col ») ou rangent côte à côte (« row »), comme les widgets d'une page ; une feuille est un champ.
function boxOf(store, ctx, node, row) {
  const vars = { '--cv-size': String(flexSize(node)) };
  if (node.widget) return h('div', { class: 'cv-leaf', vars }, fieldBox(store, ctx, node.widget, row));
  return h(
    'div',
    { class: `cv-box cv-${node.dir}`, vars },
    node.children.map(child => boxOf(store, ctx, child, row)),
  );
}

// Une fiche : le numéro de la ligne (liste seulement ; il ouvre la barre des droits de la ligne) et les champs de cette ligne (vides sans ligne).
function cardOf(store, ctx, row, index, list) {
  const access = row ? ctx.view.rowAccess[row.id] || {} : {};
  const num = list
    ? h(
        'div',
        row ? focusable({ class: 'cv-num' }, keyOf.row(ctx.table.tableId, row.id), `Régler la ligne ${index + 1}`) : { class: 'cv-num' },
        String(index + 1),
        row ? marks(ctx.view, access) : null,
      )
    : null;
  const inner = ctx.tree ? h('div', { class: 'cv-root' }, boxOf(store, ctx, ctx.tree, row)) : null;
  return h('div', { class: `cv-card theme-${ctx.widget.theme || 'form'}`, dataset: row ? { row: row.id } : {} }, num, inner);
}

// Les flèches de la fiche seule : « 1 OF 5 », précédente, suivante, ajout (la ligne vide) ; dites à gauche des droits quand la ligne a une marque.
function navBar(store, ctx, at, total) {
  const adding = at >= total;
  const go = to => store.moveCard(ctx.widget.id, to);
  const button = (name, label, disabled, to) =>
    h(
      'button',
      { type: 'button', class: 'cv-go', 'aria-label': label, title: label, disabled, on: { click: () => go(to) } },
      icon(name, { size: 16 }),
    );
  const row = adding ? null : ctx.rows[at];
  return h(
    'div',
    { class: 'cv-nav' },
    row ? marks(ctx.view, ctx.view.rowAccess[row.id] || {}) : null,
    h('span', { class: 'cv-count' }, adding ? 'Add record' : `${at + 1} of ${total}`),
    button('left', 'Fiche précédente', at <= 0, at - 1),
    button('right', 'Fiche suivante', adding || at >= total - 1, at + 1),
    button(
      'plus',
      ctx.view.table.create === 'deny' ? 'Ajout interdit pour cette personne' : 'Ajouter une fiche',
      ctx.view.table.create === 'deny' || adding,
      total,
    ),
  );
}

// Combien de fiches de la liste on montre, de quoi en voir plus.
function moreLine(store, key, total, shown) {
  if (shown >= total) return null;
  return h(
    'p',
    { class: 'more' },
    h('span', {}, `${shown} fiches affichées sur ${total}.`),
    h(
      'button',
      { type: 'button', class: 'btn link', dataset: { more: key }, on: { click: () => store.showMoreRows(key, CARDS_STEP, CARDS_SHOWN) } },
      `Afficher ${Math.min(CARDS_STEP, total - shown)} de plus`,
    ),
  );
}

// La fiche seule (`list` faux) ou la liste de fiches : `showData` faux = les champs sans lignes (« Cochez Données pour voir les lignes »).
export function renderCards(store, sim, widget, table, view, { showData, list }) {
  const { fields } = cardFields(widget, table, view);
  if (!fields.length) return h('p', { class: 'hint' }, "Tous les champs de cette vue sont cachés pour ce type d'utilisateur.");
  const loaded = showData && store.state.rows.has(table.tableId);
  const rows = loaded ? visibleCards(store.rowsOf(table.tableId), view) : [];
  const ctx = { widget, table, view, rows, tree: cardTree(widget, fields) };
  if (list) {
    const key = `card|${widget.id}`;
    const shown = Math.min(store.state.rowsShown.get(key) || CARDS_SHOWN, rows.length);
    const cards = rows.length ? rows.slice(0, shown).map((r, i) => cardOf(store, ctx, r, i, true)) : [cardOf(store, ctx, null, 0, true)];
    // Grist ajoute au bout de la liste une fiche vide pour la ligne à ajouter, quand la personne peut en ajouter.
    if (rows.length && shown >= rows.length && view.table.create !== 'deny') cards.push(cardOf(store, ctx, null, rows.length, true));
    return [h('div', { class: 'cv-pane is-list' }, cards), moreLine(store, key, rows.length, shown)];
  }
  const at = Math.max(0, Math.min(store.state.cardAt.get(widget.id) || 0, rows.length));
  const row = rows[at] || null;
  return [loaded ? navBar(store, ctx, at, rows.length) : null, h('div', { class: 'cv-pane' }, cardOf(store, ctx, row, at, false))];
}
