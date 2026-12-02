// Les pages du document et leurs vues : ce que la personne regardée en voit. Une vue montre une table et certaines de ses colonnes ;
// un formulaire demande en plus le droit d'ajouter des lignes ; un widget personnalisé dépend de son niveau d'accès.
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';
import { cellView } from './cell.js';
import { renderGrid } from './grid.js';
import { renderForm } from './form-view.js';
import { renderCustomWidget } from '../widget/widget-frame.js';

const KINDS = {
  record: 'Tableau',
  single: 'Fiche',
  detail: 'Fiche',
  chart: 'Graphique',
  form: 'Formulaire',
  custom: 'Widget personnalisé',
  'custom.calendar': 'Calendrier',
  calendar: 'Calendrier',
};
export const kindLabel = kind => KINDS[kind] || String(kind);

// L'état d'une vue pour la personne regardée : { text, cls, notes } (les notes se lisent sous la vue). Un formulaire et un widget personnalisé disent
// eux-mêmes ce que les droits leur font (form-view.js, widget-frame.js) : leurs notes n'y sont pas répétées.
export function widgetState(widget, view, table) {
  if (!view) return { text: 'Inconnue', cls: '', notes: [] };
  if (view.hidden) return { text: 'Table masquée : la vue est vide', cls: 'bad', notes: [] };
  const hiddenCols = hiddenColumnsOf(widget, view, table);
  const notes = visibilityNotes(widget, view, hiddenCols);
  const form = widget.kind === 'form' ? formState(widget, view, notes) : null;
  if (form) return form;
  if (view.table.update === 'deny' && view.table.create === 'deny') return { text: 'Lecture seule', cls: 'warn', notes };
  const partial = hiddenCols.length || notes.length;
  return { text: partial ? 'Partiellement visible' : 'Visible', cls: partial ? 'warn' : 'good', notes };
}

// Les colonnes que montre le widget et que les droits cachent à la personne regardée.
function hiddenColumnsOf(widget, view, table) {
  const shown = widget.fields.length ? widget.fields : table.columns.map(c => c.colId);
  return shown.filter(c => view.hiddenColumns.includes(c));
}

// Les remarques sous une vue ordinaire : colonnes masquées, lignes peut-être masquées. Un formulaire et un widget personnalisé les disent eux-mêmes.
function visibilityNotes(widget, view, hiddenCols) {
  if (widget.kind === 'form' || widget.custom) return [];
  const notes = [];
  if (hiddenCols.length) notes.push(`Colonnes masquées : ${hiddenCols.join(', ')}`);
  // « mixedColumns » : seules des colonnes sont limitées (les lignes restent toutes visibles) ; « mixed » : des lignes dépendent d'une condition.
  if (view.table.read === 'mixed') notes.push('Certaines lignes peuvent être masquées');
  return notes;
}

// L'état d'un formulaire publié (son lien public ignore les règles) ou inutilisable (pas le droit d'ajouter) ; null sinon.
function formState(widget, view, notes) {
  if (widget.published) return { text: 'Formulaire publié : le lien public ignore les règles du document', cls: 'warn', notes };
  if (view.table.create === 'deny') return { text: "Formulaire inutilisable : pas le droit d'ajouter", cls: 'bad', notes };
  return null;
}

// Les pages, dans l'ordre du document et avec leur retrait : [{ viewId, name, indentation, widgets }] (schema.js les lit dans `_grist_Pages`).
export const pagesOf = schema => schema.pages;

// Les colonnes que montre un widget : celles de ses champs, dans l'ordre ; toutes si la vue n'a pas de champs.
export const columnsOf = (widget, table) =>
  widget.fields.length ? widget.fields.map(id => table.columns.find(c => c.colId === id)).filter(Boolean) : table.columns;

const placeholder = (glyph, text, note) =>
  h('div', { class: 'placeholder' }, icon(glyph, { size: 22 }), h('div', {}, h('strong', {}, text), note ? h('small', {}, note) : null));

function fiche(store, table, view, cols, showData) {
  const row = showData ? store.rowsOf(table.tableId).find(r => !view.removedRows.includes(r.id)) : null;
  return h(
    'dl',
    { class: 'fiche' },
    cols
      .filter(c => !view.hiddenColumns.includes(c.colId))
      .map(c => [h('dt', {}, c.label), h('dd', {}, row ? cellView(c, row, store.state.docSettings).text || '' : '')]),
  );
}

// Le contenu d'un widget de page, selon son genre et le niveau de détail demandé (`level` : 'tables' | 'columns' | 'data').
export function widgetBody(store, sim, widget, table, view, level) {
  if (level === 'tables') return null;
  const cols = columnsOf(widget, table);
  const showData = level === 'data';
  switch (widget.kind) {
    case 'single':
    case 'detail':
      return fiche(store, table, view, cols, showData);
    case 'form':
      return renderForm(store, sim, widget, table, view);
    case 'custom':
      return renderCustomWidget(store, sim, widget, table, view, level);
    case 'chart':
      return placeholder('table', `Graphique sur « ${table.tableId} »`, "Les données qu'il résume suivent les droits de la personne.");
    case 'record':
      return renderGrid(store, sim, table, view, { columns: cols, showData });
    default:
      return placeholder(
        'page',
        kindLabel(widget.kind),
        widget.custom ? "Un widget voit ce que son niveau d'accès lui donne ; les règles s'appliquent à la personne qui l'ouvre." : null,
      );
  }
}
