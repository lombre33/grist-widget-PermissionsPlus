// Les lignes des tables, lues dans Grist à la demande et gardées dans `state.rows` (une liste par table, au plus ROW_LIMIT lignes).
const ROW_LIMIT = 2000;

export function createRowLoader(state, port, emit) {
  let loadingNow = null;
  async function loadRows(tableId) {
    if (!state.rows.has(tableId)) state.rows.set(tableId, (await port.fetchRows(tableId)).slice(0, ROW_LIMIT));
    return state.rows.get(tableId);
  }
  return {
    loadRows,
    async loadAllRows() { for (const t of state.schema.tables.keys()) await loadRows(t); },
    // Les lignes à la demande : seulement celles des tables que le centre montre, et seulement quand « Données » est coché (charger un
    // gros document peut ralentir). Rend vrai si quelque chose a été chargé (l'interface se redessine alors).
    async wantRows(tableIds) {
      const missing = tableIds.filter(t => state.schema.tables.has(t) && !state.rows.has(t));
      if (!missing.length || loadingNow) return false;
      loadingNow = (async () => {
        state.loading = true;
        emit();
        try { for (const t of missing) await loadRows(t); } finally { state.loading = false; loadingNow = null; }
      })();
      await loadingNow;
      emit();
      return true;
    },
    rowsOf: tableId => state.rows.get(tableId) || [],
  };
}
