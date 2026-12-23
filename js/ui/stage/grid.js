// Le tableau, à la façon de Grist : une colonne de numéros, des en-têtes, des lignes. Les icônes ne sont pas dans le tableau : elles
// apparaissent au survol d'un en-tête ou d'un numéro de ligne (float.js), et un clic sur une case propose de viser toutes les lignes qui lui
// ressemblent. Ce qui est caché n'est pas dessiné : il est rappelé sous la table (strip.js), d'où on le rétablit.
import { h } from '../../../kit/js/dom.js';
import { alignOf, cellView } from './cell.js';
import { cellTarget, focusable, keyOf } from '../float/float.js';
import { firstRows, plural } from '../../acl/words/wording.js';
import { btn } from '../parts/basics.js';
import { icon } from '../parts/icons.js';
import { leakNote } from '../review/leaks.js';
import { cellState } from '../../app/views/card-model.js';
import { ROW_LIMIT } from '../../app/state/store-load.js';

const ROWS_SHOWN = 15;

// Les pastilles d'une cellule à choix, aux couleurs que le document leur a données (cell.js ne laisse passer que des couleurs #rrggbb).
function chips(list, colors = []) {
  return h(
    'span',
    { class: 'chips' },
    list.map((c, i) => {
      const color = colors[i];
      return h(
        'span',
        {
          class: 'cellchip',
          vars: color ? { ...(color.fill ? { '--chip-bg': color.fill } : {}), ...(color.text ? { '--chip-fg': color.text } : {}) } : {},
        },
        c,
      );
    }),
  );
}

export function cellContent(view) {
  if (view.kind === 'bool')
    return h('span', { class: `box ${view.checked ? 'checked' : ''}`, role: 'img', 'aria-label': view.checked ? 'coché' : 'décoché' });
  if (view.kind === 'chips') return chips(view.chips, view.colors);
  return view.text;
}

// `leaks` : ce que la colonne montre de fermé à ce type d'utilisateur (voir leaks.js), ou rien.
function headCell(table, col, { locked, leaks }) {
  const note = leaks.length ? leakNote(leaks) : '';
  return h(
    'th',
    focusable(
      {
        class: `col ${leaks.length ? 'has-leak' : ''}`,
        dataset: { col: col.colId, ...(leaks.length ? { leak: leaks[0].level } : {}) },
        title: `${col.label} (${col.type.replace(/:.*/, '')})${note ? ` : ${note}` : ''}`,
      },
      keyOf.column(table.tableId, col.colId),
      `Régler la colonne ${col.label}`,
    ),
    col.label,
    locked ? icon('lock', { size: 12 }) : null,
    leaks.length ? h('span', { class: 'leakmark', role: 'img', 'aria-label': note }) : null,
  );
}

// Les petits repères d'une ligne : modification ou suppression interdites (sauf si toute la table l'est déjà).
export function marks(view, access) {
  const out = [];
  if (access.update === 'deny' && view.table.update !== 'deny')
    out.push(h('span', { class: 'mk', title: 'Modification interdite' }, icon('pencil', { slash: true, size: 11 })));
  if (access.delete === 'deny' && view.table.delete !== 'deny')
    out.push(h('span', { class: 'mk', title: 'Suppression interdite' }, icon('trash', { slash: true, size: 11 })));
  return out;
}

function bodyRow(store, table, view, cols, row, index) {
  const access = view.rowAccess[row.id] || {};
  const sel = store.state.cell;
  return h(
    'tr',
    { class: 'row', dataset: { row: row.id } },
    h(
      'td',
      focusable({ class: 'rn' }, keyOf.row(table.tableId, row.id), `Régler la ligne ${index + 1}`),
      String(index + 1),
      marks(view, access),
    ),
    cols.map((c, at) => {
      const { censored, locked } = cellState(view, c.colId, row.id);
      const selected = sel && sel.tableId === table.tableId && sel.colId === c.colId && sel.rowId === row.id;
      return h(
        'td',
        {
          class: ['cell', `al-${alignOf(c.type)}`, censored ? 'censored' : '', selected ? 'is-selected' : '', locked ? 'ro' : '']
            .filter(Boolean)
            .join(' '),
          dataset: {
            cc: `${table.tableId}|${c.colId}`,
            cell: `${table.tableId}|${c.colId}|${row.id}`,
            ...(selected ? { fk: keyOf.cell(sel) } : {}),
          },
          tabindex: index === 0 && at === 0 ? 0 : -1, // une seule case dans l'ordre de tabulation ; les flèches font le reste (grid-keys.js)
          title: 'Cliquez (ou Entrée) pour viser les lignes comme celle-ci',
          on: { click: () => store.selectCell(cellTarget(table, c, row)) },
        },
        censored ? h('em', {}, 'masqué') : cellContent(cellView(c, row, store.state.docSettings)),
      );
    }),
  );
}

// Les lignes que ce type d'utilisateur voit, et que le filtre garde : un mot cherché, sans tenir compte de la casse, dans le texte de n'importe quelle colonne.
function visibleRows(store, table, view, cols, rows) {
  const word = (store.state.rowFilters.get(table.tableId) || '').toLowerCase();
  const kept = rows.filter(r => !view.removedRows.includes(r.id));
  if (!word) return kept;
  return kept.filter(r =>
    cols.some(
      c =>
        !(view.censored[r.id] || []).includes(c.colId) &&
        [cellView(c, r, store.state.docSettings)].some(v => `${v.text || ''} ${(v.chips || []).join(' ')}`.toLowerCase().includes(word)),
    ),
  );
}

// La ligne « Nouvelle ligne » (sauf quand ce type d'utilisateur ne peut pas créer) après les lignes visibles.
function gridBody(store, table, view, cols, rows) {
  const shown = rows.slice(0, store.state.rowsShown.get(table.tableId) || ROWS_SHOWN);
  const blank =
    view.table.create === 'deny'
      ? null
      : h('tr', { class: 'row newrow' }, h('td', { class: 'rn' }, '+'), h('td', { colspan: cols.length }, 'Nouvelle ligne'));
  return [...shown.map((r, i) => bodyRow(store, table, view, cols, r, i)), blank];
}

// À la place des lignes : elles arrivent, ou elles ne sont pas demandées et le bouton les demande (le même réglage que la case « Données », en haut).
const placeholderRow = (cols, ...content) =>
  h('tr', {}, h('td', { class: 'rn' }), h('td', { colspan: cols.length, class: 'soft' }, ...content));
const ROWS_TIP = 'Charge les lignes du document, comme la case « Données » : peut ralentir un gros document.';
const askRows = (store, cols) =>
  placeholderRow(
    cols,
    btn('Voir les lignes', () => store.setDetail('data'), 'lk', { title: ROWS_TIP, dataset: { act: 'rows' } }),
  );

// Combien de lignes on montre sur combien, de quoi en voir plus (« Afficher 50 de plus ») et un filtre simple ; rien quand tout est montré et qu'il n'y en a pas beaucoup.
// Les lignes cachées sont dites une fois, par la bande rouge sous la table (strip.js).
function rowsInfo(store, table, total, kept) {
  const { state } = store;
  const inDocument = state.rowTotals.get(table.tableId); // plus long que ce que le widget lit : le vrai nombre de lignes
  const shown = Math.min(state.rowsShown.get(table.tableId) || ROWS_SHOWN, kept);
  const word = state.rowFilters.get(table.tableId) || '';
  if (total <= ROWS_SHOWN && !word && !inDocument) return null;
  const filter = h('input', {
    type: 'search',
    class: 'rowfilter',
    id: `pp-filter-${table.tableId}`,
    placeholder: 'Filtrer les lignes',
    'aria-label': `Filtrer les lignes de « ${table.tableId} »`,
    value: word,
    on: { change: e => store.setRowFilter(table.tableId, e.target.value) },
  });
  const text = word ? `${plural(kept, 'ligne', 'lignes')} sur ${total} contiennent « ${word} »` : plural(total, 'ligne', 'lignes');
  const limit = inDocument ? ` (le widget lit ${firstRows(ROW_LIMIT, inDocument)})` : '';
  return h(
    'div',
    { class: 'more' },
    h('span', {}, `${text}${limit}${kept > shown ? ` : ${shown} affichées` : ''}.`),
    kept > shown
      ? h(
          'button',
          { type: 'button', class: 'btn link', 'data-more': table.tableId, on: { click: () => store.showMoreRows(table.tableId) } },
          `Afficher ${Math.min(50, kept - shown)} de plus`,
        )
      : null,
    filter,
  );
}

// `columns` : les colonnes de la vue (toutes ou celles d'un widget) ; `showData` : avec les lignes, ou seulement les en-têtes.
export function renderGrid(store, sim, table, view, { columns, showData }) {
  const cols = columns.filter(c => !view.hiddenColumns.includes(c.colId));
  if (!cols.length) return h('p', { class: 'hint' }, "Toutes les colonnes de cette vue sont cachées pour ce type d'utilisateur.");
  const head = h(
    'tr',
    {},
    h('th', { class: 'rn' }),
    cols.map(c =>
      headCell(table, c, {
        locked: view.table.update !== 'deny' && view.colState[c.colId] && view.colState[c.colId].update === 'deny',
        leaks: sim.leaks.get(`${table.tableId}|${c.colId}`) || [],
      }),
    ),
  );
  const loaded = store.state.rows.has(table.tableId);
  const rows = showData ? store.rowsOf(table.tableId) : [];
  const kept = showData && loaded ? visibleRows(store, table, view, cols, rows) : [];
  const body =
    showData && loaded
      ? gridBody(store, table, view, cols, kept)
      : [showData ? placeholderRow(cols, 'Chargement des lignes…') : askRows(store, cols)];
  const info = showData && loaded ? rowsInfo(store, table, rows.filter(r => !view.removedRows.includes(r.id)).length, kept.length) : null;
  return [h('div', { class: 'gridwrap' }, h('table', { class: 'grid' }, h('thead', {}, head), h('tbody', {}, body))), info];
}
