// Les pages du document et leurs vues : ce que la personne regardée en voit. Une vue montre une table et certaines de ses colonnes ;
// un formulaire demande en plus le droit d'ajouter des lignes ; un widget personnalisé dépend de son niveau d'accès.
import { h } from '../../kit/js/dom.js';
import { icon } from './icons.js';
import { cellView } from './cell.js';
import { renderGrid } from './grid.js';

const KINDS = { record: 'Tableau', single: 'Fiche', detail: 'Fiche', chart: 'Graphique', form: 'Formulaire', custom: 'Widget personnalisé', 'custom.calendar': 'Calendrier', calendar: 'Calendrier' };
export const kindLabel = kind => KINDS[kind] || String(kind);

export function widgetState(widget, view, table) {
  if (!view) return { text: 'Inconnue', cls: '', notes: [] };
  if (view.hidden) return { text: 'Table masquée : la vue est vide', cls: 'bad', notes: [] };
  const notes = [];
  const shown = widget.fields.length ? widget.fields : table.columns.map(c => c.colId);
  const hiddenCols = shown.filter(c => view.hiddenColumns.includes(c));
  if (hiddenCols.length) notes.push(`Colonnes masquées : ${hiddenCols.join(', ')}`);
  if (view.table.read === 'mixed' || view.table.read === 'mixedColumns') notes.push('Certaines lignes peuvent être masquées');
  if (widget.kind === 'form') {
    if (view.table.create === 'deny') return { text: 'Formulaire inutilisable : pas le droit d\'ajouter', cls: 'bad', notes };
    const lockedCols = shown.filter(c => view.colState[c] && view.colState[c].update === 'deny' && view.table.create !== 'allow');
    if (lockedCols.length) notes.push(`Champs non modifiables : ${lockedCols.join(', ')}`);
  }
  if (widget.custom) notes.push('Ce que le widget voit dépend de son niveau d\'accès (lecture de table ou complet) : les règles s\'appliquent à la personne qui l\'ouvre.');
  if (view.table.update === 'deny' && view.table.create === 'deny') return { text: 'Lecture seule', cls: 'warn', notes };
  return { text: hiddenCols.length || notes.length ? 'Partiellement visible' : 'Visible', cls: hiddenCols.length || notes.length ? 'warn' : 'good', notes };
}

// Les pages, dans l'ordre du document : [{ viewId, name, widgets }]. Les vues « brutes » n'y sont pas (schema.js les écarte).
export function pagesOf(schema) {
  const pages = new Map();
  for (const w of schema.widgets.filter(x => x.onPage)) {
    if (!pages.has(w.viewId)) pages.set(w.viewId, { viewId: w.viewId, name: w.pageName, widgets: [] });
    pages.get(w.viewId).widgets.push(w);
  }
  return [...pages.values()];
}

// Les colonnes que montre un widget : celles de ses champs, dans l'ordre ; toutes si la vue n'a pas de champs.
export const columnsOf = (widget, table) => (widget.fields.length ? widget.fields.map(id => table.columns.find(c => c.colId === id)).filter(Boolean) : table.columns);

const placeholder = (glyph, text, note) => h('div', { class: 'placeholder' }, icon(glyph, { size: 22 }), h('div', {}, h('strong', {}, text), note ? h('small', {}, note) : null));

function fiche(store, table, view, cols, showData) {
  const row = showData ? store.rowsOf(table.tableId).find(r => !view.removedRows.includes(r.id)) : null;
  return h('dl', { class: 'fiche' }, cols.filter(c => store.state.ghost || !view.hiddenColumns.includes(c.colId)).map(c => [
    h('dt', { class: view.hiddenColumns.includes(c.colId) ? 'is-hidden' : '' }, c.label),
    h('dd', { class: view.hiddenColumns.includes(c.colId) ? 'is-hidden' : '' }, row ? cellView(c, row).text || '' : ''),
  ]));
}

function formMock(store, view, cols) {
  const shown = cols.filter(c => store.state.ghost || !view.hiddenColumns.includes(c.colId));
  return h('div', { class: 'formmock' }, shown.map(c => h('div', { class: `formfield ${view.hiddenColumns.includes(c.colId) ? 'is-hidden' : ''} ${view.colState[c.colId] && view.colState[c.colId].update === 'deny' ? 'is-locked' : ''}` },
    h('span', {}, c.label), h('span', { class: 'fakeinput' }))),
  h('span', { class: `btn primary ${view.table.create === 'deny' ? 'is-locked' : ''}` }, 'Envoyer'));
}

// Le contenu d'un widget de page, selon son genre et le niveau de détail demandé (`level` : 'tables' | 'columns' | 'data').
export function widgetBody(store, sim, widget, table, view, level) {
  if (level === 'tables') return null;
  const cols = columnsOf(widget, table);
  const showData = level === 'data';
  switch (widget.kind) {
    case 'single': case 'detail': return fiche(store, table, view, cols, showData);
    case 'form': return formMock(store, view, cols);
    case 'chart': return placeholder('table', `Graphique sur « ${table.tableId} »`, 'Les données qu\'il résume suivent les droits de la personne.');
    case 'record': return renderGrid(store, sim, table, view, { columns: cols, showData });
    default: return placeholder('page', kindLabel(widget.kind), widget.custom ? 'Un widget voit ce que son niveau d\'accès lui donne ; les règles s\'appliquent à la personne qui l\'ouvre.' : null);
  }
}
