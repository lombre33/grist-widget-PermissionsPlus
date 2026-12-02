// La lecture du document : les tables internes de Grist (structure, règles, liens publics), puis les lignes de la table des personnes et des tables de groupes qu'elle désigne.
import { missingEntities, readModel } from '../acl/model.js';
import { buildSchema, findPeopleLink, groupColumnCandidates } from '../grist/schema.js';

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
    // Les tables système telles que Grist les a rendues : un widget à accès complet lancé dans l'aperçu les lit (voir js/ui/widget-data.js, systemTable).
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
    await storage.refresh();
    await loadLinked();
    state.groupsColId = state.groupsColId || (await port.getOption('groupsColId')) || null;
    state.loaded = true;
    emit();
  }

  return { load, loadLinked };
}
