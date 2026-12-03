// Ce que Grist remet à un widget personnalisé qui s'exécute dans le faux Grist (le « fond » du protocole de widget-rpc.js) : sa table, ses colonnes associées, les lignes que le type
// d'utilisateur regardé peut lire, les tables système, et le jugement de ses écritures. Tout est calculé à l'instant de la demande, pour la personne regardée à ce moment.
import {
  accessOf,
  columnar,
  hiddenMapped,
  isSystemTable,
  mappingOf,
  needsAllRows,
  readableTables,
  receivedColumns,
  simulateWrites,
  systemTable,
  unmappedColumns,
} from './widget-data.js';

const hiddenError = () => new Error('Blocked by table read access rules');

export function createBackend({ store, key, widget }) {
  const def = widget.customView || {};
  const note = patch => {
    store.noteWidget(key, patch);
  };
  const schema = () => store.state.schema;
  const table = () => schema().tables.get(widget.tableId);
  const viewOf = (sim, id) => sim.tables.get(id);
  return {
    access: () => accessOf(def),
    tableId: () => widget.tableId,
    ready: () => note({ status: 'ready' }),
    configured: (declared, info) => note({ declared, asked: info.asked, level: info.level, blocked: info.blocked }),
    mappings: () => mappingOf(def, table()),
    dataState(declared) {
      const sim = store.simulate();
      const view = viewOf(sim, widget.tableId);
      if (!view || view.hidden) {
        note({ missing: [], hiddenTable: true });
        return { ok: false };
      }
      const missing = unmappedColumns(declared, mappingOf(def, table(), view));
      const hidden = hiddenMapped(def, table(), view).filter(name => missing.includes(name));
      note({ missing, hiddenMapped: hidden.length > 0, hiddenTable: false });
      if (missing.length) return { ok: false };
      const gone = new Set(view.removedRows);
      const first = store.rowsOf(widget.tableId).find(r => !gone.has(r.id));
      return { ok: true, firstRow: first ? first.id : null };
    },
    async selectedTable() {
      await store.wantRows([widget.tableId]);
      const sim = store.simulate();
      const view = viewOf(sim, widget.tableId);
      if (!view || view.hidden) throw hiddenError();
      const columns = receivedColumns({
        table: table(),
        view,
        declared: store.state.widgetRuns.get(key).declared,
        mapping: mappingOf(def, table(), view),
      });
      return columnar({ rows: store.rowsOf(widget.tableId), view, columns });
    },
    async selectedRecord(rowId) {
      const all = await this.selectedTable();
      const at = all.id.indexOf(rowId);
      if (at < 0) return {};
      return Object.fromEntries(Object.keys(all).map(c => [c, all[c][at]]));
    },
    docName: () => 'Aperçu de Permissions+',
    listTables: () => readableTables(schema(), store.simulate()),
    async fetchTable(tableId) {
      if (isSystemTable(tableId)) {
        // Les règles ne sont lues en entier que par qui n'est limité en rien : pour le savoir, toutes les lignes doivent être là (une règle de lignes peut en cacher).
        if (needsAllRows(tableId)) await store.wantRows([...schema().tables.keys()]);
        const sim = store.simulate();
        return systemTable(tableId, { meta: store.state.meta, sim, user: sim.user });
      }
      const target = schema().tables.get(tableId);
      if (!target) throw new Error(`Table not found "${tableId}"`);
      const first = viewOf(store.simulate(), tableId);
      if (!first || first.hidden) throw hiddenError();
      // Les lignes d'abord, la simulation ensuite : les lignes que les règles cachent ne se connaissent qu'une fois les lignes lues (avant, rien n'est retiré).
      await store.wantRows([tableId]);
      const view = viewOf(store.simulate(), tableId);
      if (!view || view.hidden) throw hiddenError();
      return columnar({
        rows: store.rowsOf(tableId),
        view,
        columns: target.columns.map(c => c.colId).filter(c => !view.hiddenColumns.includes(c)),
      });
    },
    applyUserActions(actions) {
      const sim = store.simulate();
      const result = simulateWrites(actions, { schema: schema(), sim, user: sim.user });
      note({ writes: result.log });
      if (result.error) throw Object.assign(new Error(result.error), { code: 'ACL_DENY' });
      return { retValues: result.retValues, isModification: false };
    },
  };
}
