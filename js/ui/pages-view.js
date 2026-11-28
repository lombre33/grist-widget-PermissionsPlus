// Le niveau « Pages » de l'aperçu : les pages du document avec leurs vues (tableau, fiche, graphique, formulaire,
// widget personnalisé), et ce que la personne simulée en voit. Une vue montre une table et certaines de ses colonnes ;
// un formulaire demande en plus le droit d'ajouter des lignes ; un widget personnalisé dépend de son niveau d'accès.
import { h } from '../../kit/js/dom.js';

const KINDS = { record: 'Tableau', single: 'Fiche', detail: 'Fiche', chart: 'Graphique', form: 'Formulaire', custom: 'Widget personnalisé', 'custom.calendar': 'Calendrier', calendar: 'Calendrier' };
const kindLabel = kind => KINDS[kind] || String(kind);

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

export function renderPages(store, sim) {
  const { state } = store;
  const pages = new Map();
  for (const w of state.schema.widgets.filter(x => x.onPage)) {
    if (!pages.has(w.viewId)) pages.set(w.viewId, { name: w.pageName, widgets: [] });
    pages.get(w.viewId).widgets.push(w);
  }
  if (!pages.size) return [h('p', { class: 'empty' }, 'Ce document n\'a pas encore de page.')];
  return [...pages.values()].map(page => h('section', { class: 'card' },
    h('div', { class: 'card-head' }, h('h3', {}, page.name)),
    h('ul', { class: 'list pagelist' }, page.widgets.map(w => {
      const table = state.schema.tables.get(w.tableId);
      const st = widgetState(w, sim.tables.get(w.tableId), table);
      return h('li', { class: 'item' }, h('div', { class: 'row' },
        h('span', {}, `${w.title || kindLabel(w.kind)} `, h('small', {}, `${kindLabel(w.kind)} · table ${w.tableId}`)),
        h('span', { class: `chip ${st.cls}` }, st.text)), ...st.notes.map(n => h('small', {}, n)));
    }))));
}
