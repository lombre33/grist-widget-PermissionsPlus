// Les lignes des tables, lues dans Grist à la demande et gardées dans `state.rows` (une liste par table, au plus ROW_LIMIT lignes).
const ROW_LIMIT = 2000;

export function createRowLoader(state, port, emit) {
  // Les lectures en cours, par table : une table demandée pendant qu'elle se lit attend cette lecture (elle n'est lue qu'une fois).
  const reading = new Map();
  let busy = 0; // combien de demandes de lignes attendent encore (l'interface dit « Lecture… » tant qu'il en reste)

  function loadRows(tableId) {
    if (state.rows.has(tableId)) return Promise.resolve(state.rows.get(tableId));
    if (!reading.has(tableId)) {
      const read = port
        .fetchRows(tableId)
        .then(rows => {
          const kept = rows.slice(0, ROW_LIMIT);
          state.rows.set(tableId, kept);
          return kept;
        })
        .finally(() => reading.delete(tableId));
      reading.set(tableId, read);
    }
    return reading.get(tableId);
  }

  return {
    loadRows,
    async loadAllRows() {
      for (const t of state.schema.tables.keys()) await loadRows(t);
    },
    // Les lignes à la demande : seulement celles des tables que le centre montre, et seulement quand « Données » est coché (charger un
    // gros document peut ralentir). Rend vrai si quelque chose a été chargé (l'interface se redessine alors).
    // Une demande faite pendant qu'une autre lit encore ne rend jamais « rien à lire » : elle attend ses propres tables. Un widget lancé dans l'aperçu lit toutes ses
    // tables d'un coup, et chacune doit arriver avec ses lignes (sinon le widget reçoit une table vide, comme si elle n'avait aucune ligne).
    async wantRows(tableIds) {
      const missing = [...new Set(tableIds)].filter(t => state.schema.tables.has(t) && !state.rows.has(t));
      if (!missing.length) return false;
      const started = missing.some(t => !reading.has(t)); // cette demande lance une lecture (sinon elle n'en attend que d'autres, qui redessinent)
      if (busy++ === 0) {
        state.loading = true;
        emit();
      }
      try {
        for (const t of missing) await loadRows(t);
      } catch (e) {
        if (--busy === 0) state.loading = false;
        throw e;
      }
      const last = --busy === 0;
      if (last) state.loading = false;
      if (started || last) emit();
      return true;
    },
    rowsOf: tableId => state.rows.get(tableId) || [],
  };
}
