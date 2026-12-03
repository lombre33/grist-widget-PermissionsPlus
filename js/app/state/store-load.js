// La lecture du document : les tables internes de Grist (structure, règles, liens publics), puis les lignes de la table des personnes et des tables de groupes qu'elle désigne.
import { missingEntities, readModel } from '../../acl/rules/model.js';
import { buildSchema, findPeopleLink, groupColumnCandidates } from '../../grist/schema.js';

const META = {
  tables: '_grist_Tables',
  columns: '_grist_Tables_column',
  views: '_grist_Views',
  sections: '_grist_Views_section',
  pages: '_grist_Pages',
  fields: '_grist_Views_section_field',
};
const RULE_TABLES = ['_grist_ACLResources', '_grist_ACLRules'];

// La langue et la devise du document (`documentSettings` de _grist_DocInfo, du JSON) : { locale?, currency? }, {} si elles manquent.
export function documentSettings(docInfo) {
  try {
    const settings = JSON.parse((docInfo && docInfo[0] && docInfo[0].documentSettings) || '{}');
    return settings && typeof settings === 'object' ? settings : {};
  } catch (e) {
    return {};
  }
}

export function createLoader({ state, port, emit, storage, loadRows, link }) {
  // Les lignes de la table des personnes et des tables de groupes qu'elle désigne.
  async function loadLinked() {
    const l = link();
    const table = l && state.schema.tables.get(l.tableId);
    if (!table) return;
    await loadRows(l.tableId);
    const targets = groupColumnCandidates(table, state.schema)
      .filter(c => c.type.includes(':'))
      .map(c => c.type.split(':')[1]);
    for (const t of targets.filter(x => state.schema.tables.has(x))) await loadRows(t);
  }

  async function load() {
    const [tables, columns, views, sections, pages, fields, resources, rules, shares, docInfo] = await Promise.all([
      ...Object.values(META).map(t => port.fetchRows(t)),
      ...RULE_TABLES.map(t => port.fetchRows(t)),
      port.fetchRows('_grist_Shares').catch(() => []), // les liens publics (formulaires publiés) : absents des Grist anciens
      port.fetchRows('_grist_DocInfo').catch(() => []), // la langue et la devise du document : les nombres s'écrivent comme Grist les écrit
    ]);
    // Le rôle ne change pas pendant la session : une seule vérification (une écriture que Grist refuse toujours, rien n'est écrit).
    if (!state.role) state.role = port.probeRole ? await port.probeRole() : 'owner';
    state.schema = buildSchema({ tables, columns, views, sections, pages, fields, shares });
    // Les pages repliées par défaut dans le document le sont aussi dans le volet de gauche, au premier chargement seulement (ensuite, ce qu'on plie ou déplie reste).
    if (!state.foldsRead) {
      state.foldsRead = true;
      for (const p of state.schema.pages) if (p.collapsed) state.collapsed.add(p.viewId);
    }
    state.docSettings = documentSettings(docInfo);
    // Les tables système telles que Grist les a rendues : un widget à accès complet lancé dans l'aperçu les lit (voir js/ui/widget/widget-data.js, systemTable).
    state.meta = new Map(
      [...Object.values(META), ...RULE_TABLES, '_grist_Shares'].map((id, i) => [
        id,
        [tables, columns, views, sections, pages, fields, resources, rules, shares][i],
      ]),
    );
    state.rules = { resources, rules };
    state.model = readModel(resources, rules);
    state.link = findPeopleLink(state.model);
    state.problems = missingEntities(state.model, state.schema);
    state.rows = new Map();
    state.rowTotals = new Map();
    state.rowsFailed = new Set(); // une lecture qui a échoué se retente après chaque relecture du document, pas à chaque dessin
    await storage.refresh();
    await loadLinked();
    state.groupsColId = state.groupsColId || (await port.getOption('groupsColId')) || null;
    state.loaded = true;
    emit();
  }

  return { load, loadLinked };
}

// Les lignes des tables, lues dans Grist à la demande et gardées dans `state.rows` (une liste par table, au plus ROW_LIMIT lignes).
export const ROW_LIMIT = 2000;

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
          if (rows.length > ROW_LIMIT)
            state.rowTotals.set(tableId, rows.length); // le widget n'en lit qu'une partie : on garde de quoi le dire
          else state.rowTotals.delete(tableId);
          return kept;
        })
        .catch(e => {
          // Noté pour que l'interface ne redemande pas la table à chaque dessin : l'échec est dit une fois (voir main.js, loadWantedRows).
          state.rowsFailed.add(tableId);
          throw e;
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
