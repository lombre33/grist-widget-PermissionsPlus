// Un faux Grist piloté pour les essais de pannes : le script d'API des widgets (`window.grist`) remplacé par un document de poche (deux tables, une page, aucune règle)
// dont on peut faire échouer les lectures et les écritures, et dont on compte les appels. Il se sérialise (`.toString()`) dans la page : il ne doit rien lire d'autre que ses propres variables.
// `window.__faux` : { failFetch: { table: message }, failApply: message | null, delay: ms, fetchCount: { table: n }, applied: [lots d'actions] }.
export function fauxGrist() {
  const col = (id, parentId, colId, type, pos) => ({
    id,
    parentId,
    colId,
    type,
    parentPos: pos,
    label: colId,
    isFormula: false,
    formula: '',
  });
  const meta = {
    _grist_Tables: [
      { id: 1, tableId: 'Projets' },
      { id: 2, tableId: 'Personnes' },
    ],
    _grist_Tables_column: [
      col(1, 1, 'Nom', 'Text', 1),
      col(2, 1, 'Salaire', 'Numeric', 2),
      col(3, 2, 'Email', 'Text', 1),
      col(4, 2, 'Groupe', 'Choice', 2),
    ],
    _grist_Views: [
      { id: 10, name: 'Projets' },
      { id: 11, name: 'Widget' },
    ],
    _grist_Views_section: [
      { id: 20, parentId: 10, tableRef: 1, parentKey: 'record', rawViewSectionRef: 90, title: '' },
      { id: 21, parentId: 11, tableRef: 1, parentKey: 'custom', rawViewSectionRef: 91, options: '{}' },
    ],
    _grist_Views_section_field: [],
    _grist_Pages: [
      { id: 1, viewRef: 10, pagePos: 1, indentation: 0 },
      { id: 2, viewRef: 11, pagePos: 2, indentation: 0 },
    ],
    _grist_ACLResources: [],
    _grist_ACLRules: [],
    _grist_Shares: [],
    _grist_DocInfo: [{ id: 1, documentSettings: '{}' }],
    Projets: [
      { id: 1, Nom: 'Alpha', Salaire: 100 },
      { id: 2, Nom: 'Beta', Salaire: 200 },
    ],
    Personnes: [
      { id: 1, Email: 'a@exemple.fr', Groupe: 'Stagiaires' },
      { id: 2, Email: 'b@exemple.fr', Groupe: 'RH' },
    ],
  };
  const toColumns = rows => {
    const out = { id: rows.map(r => r.id) };
    const names = new Set();
    rows.forEach(r => Object.keys(r).forEach(k => k !== 'id' && names.add(k)));
    for (const n of names) out[n] = rows.map(r => r[n] ?? null);
    return out;
  };
  const faux = { failFetch: {}, failApply: null, delay: 0, fetchCount: {}, applied: [], token: !!window.__fauxToken };
  window.__faux = faux;
  // La sonde du rôle : une écriture que Grist refuse toujours ; un propriétaire reçoit « invalid ACLResource ».
  const isProbe = actions =>
    actions.length === 1 && actions[0][1] === '_grist_ACLRules' && actions[0][3] && actions[0][3].resource[0] === 2147483000;
  window.grist = {
    ready() {},
    getOption: async () => undefined,
    setOption: async () => {},
    getTable: () => ({ getTableId: async () => 'Projets' }),
    docApi: {
      fetchTable: async tableId => {
        faux.fetchCount[tableId] = (faux.fetchCount[tableId] || 0) + 1;
        if (faux.failFetch[tableId]) throw new Error(faux.failFetch[tableId]);
        if (!(tableId in meta)) throw new Error(`Table inconnue : ${tableId}`);
        return toColumns(meta[tableId]);
      },
      applyUserActions: async actions => {
        if (isProbe(actions)) throw new Error('ACLRule 1 refers to an invalid ACLResource 2147483000');
        faux.applied.push(actions);
        if (faux.delay) await new Promise(resolve => setTimeout(resolve, faux.delay));
        if (faux.failApply) throw new Error(faux.failApply);
        return {};
      },
      getDocName: async () => 'faux',
      getAccessToken: async () => {
        if (faux.token) return { token: 'jeton', baseUrl: location.origin + '/api/docs/test', ttlMsecs: 300000 };
        throw new Error('pas de jeton');
      },
    },
  };
}
