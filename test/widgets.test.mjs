// Les widgets personnalisés exécutés dans l'aperçu : ce qu'on leur remet (colonnes, lignes, cellules censurées), ce que Grist répondrait à leurs écritures, et le protocole
// que parle le script d'API des widgets. Sans navigateur ni Grist : le protocole est joué avec de faux messages ; le vrai script d'API, lui, est essayé dans
// test/reel/widgets-faux.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  columnar,
  hiddenMapped,
  mappingOf,
  readableTables,
  receivedColumns,
  receivedTables,
  simulateWrites,
  systemTable,
  unmappedColumns,
} from '../js/ui/widget/widget-data.js';
import { MSG, createRpc } from '../js/ui/widget/widget-rpc.js';
import { runnableUrl } from '../js/ui/widget/widget-host.js';
import { createBackend } from '../js/ui/widget/widget-backend.js';
import { createStore } from '../js/app/state/store.js';

const table = {
  tableId: 'T',
  columns: [
    { id: 1, colId: 'Nom' },
    { id: 2, colId: 'Salaire' },
    { id: 3, colId: 'Statut' },
  ],
};
const view = (o = {}) => ({
  hidden: false,
  hiddenColumns: [],
  removedRows: [],
  censored: {},
  colState: {},
  table: { read: 'allow', create: 'allow', update: 'allow', delete: 'allow' },
  ...o,
});
const rows = [
  { id: 1, Nom: 'a', Salaire: 10, Statut: 'Ok' },
  { id: 2, Nom: 'b', Salaire: 20, Statut: 'Secret' },
  { id: 3, Nom: 'c', Salaire: 30, Statut: 'Ok' },
];

test("données d'un widget : lignes cachées retirées, colonnes cachées absentes, cellules censurées en ['C']", () => {
  const v = view({ hiddenColumns: ['Salaire'], removedRows: [2], censored: { 3: ['Statut'] } });
  const columns = receivedColumns({ table, view: v });
  assert.deepEqual(columns, ['Nom', 'Statut']);
  assert.deepEqual(columnar({ rows, view: v, columns }), { id: [1, 3], Nom: ['a', 'c'], Statut: ['Ok', ['C']] });
  assert.deepEqual(columnar({ rows, view: view(), columns: ['Nom'] }), { id: [1, 2, 3], Nom: ['a', 'b', 'c'] });
});

test('colonne associée cachée à la personne : Grist ne l’associe plus et le widget obligatoire n’a rien à lire (« colonnes cachées faute d’accès »)', () => {
  const def = { mapping: { title: 1, values: [2, 3] } };
  const hidden = view({ hiddenColumns: ['Salaire'] });
  assert.deepEqual(mappingOf(def, table, hidden), { title: 'Nom', values: ['Statut'] });
  assert.deepEqual(hiddenMapped(def, table, hidden), ['values']);
  assert.deepEqual(hiddenMapped(def, table, view()), []);
  assert.deepEqual(hiddenMapped({}, table, hidden), []);
  const single = mappingOf({ mapping: { title: 2 } }, table, hidden);
  assert.deepEqual(single, { title: null });
  assert.deepEqual(unmappedColumns({ columns: ['title'] }, single), ['title'], 'la colonne obligatoire n’est plus associée');
});

test("données d'un widget : colonnes associées (numéros du document → noms), et colonnes obligatoires non associées", () => {
  const mapping = mappingOf({ mapping: { title: 1, values: [2, 3], extra: 99 } }, table);
  assert.deepEqual(mapping, { title: 'Nom', values: ['Salaire', 'Statut'], extra: null });
  assert.deepEqual(
    receivedColumns({ table, view: view({ hiddenColumns: ['Salaire'] }), declared: { columns: ['title', 'values'] }, mapping }),
    ['Nom', 'Statut'],
    'seules les colonnes associées et lisibles',
  );
  assert.deepEqual(
    receivedColumns({ table, view: view(), declared: null, mapping: null }),
    ['Nom', 'Salaire', 'Statut'],
    'sans colonnes demandées : toutes',
  );
  assert.deepEqual(unmappedColumns({ columns: ['title', { name: 'extra', optional: true }, 'values'] }, { title: 'Nom', values: null }), [
    'values',
  ]);
  assert.deepEqual(unmappedColumns({ columns: ['title'] }, null), ['title']);
  assert.deepEqual(unmappedColumns({}, null), []);
  assert.equal(mappingOf({}, table), null);
});

test('colonnes reçues rangées par table : celle du widget, puis (accès complet) les autres que la personne lit ; les fermées en premier', () => {
  const col = (colId, label = colId) => ({ colId, label });
  const schema = {
    tables: new Map([
      ['T', { tableId: 'T', columns: [col('Nom'), col('Salaire'), col('Statut')] }],
      ['U', { tableId: 'U', columns: [col('A'), col('B', 'Bé')] }],
      ['H', { tableId: 'H', columns: [col('X')] }],
      ['S', { tableId: 'S', summary: true, columns: [col('count')] }],
    ]),
  };
  const sim = {
    tables: new Map([
      ['T', view({ hiddenColumns: ['Salaire'] })],
      ['U', view({ hiddenColumns: ['B'] })],
      ['H', view({ hidden: true })],
      ['S', view()],
    ]),
  };
  const own = [col('Nom'), col('Salaire'), col('Statut')];
  const lecture = receivedTables({ schema, sim, tableId: 'T', columns: own, access: 'read table' });
  assert.equal(lecture.length, 1, '« lit cette table » : une seule table');
  assert.deepEqual(
    lecture[0],
    {
      tableId: 'T',
      columns: [
        { colId: 'Salaire', label: 'Salaire', closed: true },
        { colId: 'Nom', label: 'Nom', closed: false },
        { colId: 'Statut', label: 'Statut', closed: false },
      ],
      open: 2,
      closed: 1,
    },
    'la colonne fermée vient d’abord',
  );
  const complet = receivedTables({ schema, sim, tableId: 'T', columns: own, access: 'full' });
  assert.deepEqual(
    complet.map(t => [t.tableId, t.open, t.closed]),
    [
      ['T', 2, 1],
      ['U', 1, 1],
    ],
    'accès complet : les autres tables lues, sans la table cachée ni celle de synthèse',
  );
  assert.deepEqual(
    complet[1].columns.map(c => [c.label, c.closed]),
    [
      ['Bé', true],
      ['A', false],
    ],
  );
  const aucune = receivedTables({ schema, sim, tableId: 'T', columns: [], access: 'read table' });
  assert.deepEqual([aucune[0].open, aucune[0].closed, aucune[0].columns], [0, 0, []]);
});

test('tables lisibles par la personne : sans les tables cachées ni de synthèse', () => {
  const schema = {
    tables: new Map([
      ['T', { tableId: 'T' }],
      ['H', { tableId: 'H' }],
      ['S', { tableId: 'S', summary: true }],
    ]),
  };
  const sim = {
    tables: new Map([
      ['T', view()],
      ['H', view({ hidden: true })],
      ['S', view()],
    ]),
  };
  assert.deepEqual(readableTables(schema, sim), ['T']);
});

test("écritures d'un widget : jugées d'après les règles, avec les messages de Grist, et jamais écrites", () => {
  const schema = { tables: new Map([['T', table]]) };
  const simOf = (v, structure = 'deny') => ({ structure, tables: new Map([['T', v]]) });
  const editor = { Access: 'editors' };
  const ok = simulateWrites([['AddRecord', 'T', null, { Nom: 'z' }]], { schema, sim: simOf(view()), user: editor });
  assert.equal(ok.error, null);
  assert.equal(typeof ok.retValues[0], 'number', 'un ajout rend un numéro de ligne');
  assert.match(ok.log[0].text, /rien n'est écrit dans le document/);
  const noCreate = simOf(view({ table: { read: 'allow', create: 'deny', update: 'allow', delete: 'allow' } }));
  assert.equal(
    simulateWrites([['AddRecord', 'T', null, {}]], { schema, sim: noCreate, user: editor }).error,
    'Blocked by table create access rules',
  );
  assert.equal(
    simulateWrites([['BulkAddRecord', 'T', [null, null], {}]], { schema, sim: noCreate, user: editor }).error,
    'Blocked by table create access rules',
  );
  const noDelete = simOf(view({ table: { read: 'allow', create: 'allow', update: 'allow', delete: 'deny' } }));
  assert.equal(
    simulateWrites([['RemoveRecord', 'T', 1]], { schema, sim: noDelete, user: editor }).error,
    'Blocked by table delete access rules',
  );
  const noSalaire = simOf(view({ colState: { Salaire: { update: 'deny' } } }));
  assert.equal(
    simulateWrites([['UpdateRecord', 'T', 1, { Salaire: 9 }]], { schema, sim: noSalaire, user: editor }).error,
    'Blocked by column update access rules',
  );
  assert.equal(
    simulateWrites([['UpdateRecord', 'T', 1, { Nom: 'm' }]], { schema, sim: noSalaire, user: editor }).error,
    null,
    'une autre colonne reste modifiable',
  );
  assert.equal(
    simulateWrites([['AddColumn', 'T', 'N', {}]], { schema, sim: simOf(view(), 'deny'), user: editor }).error,
    'Blocked by full structure access rules',
  );
  assert.equal(simulateWrites([['AddColumn', 'T', 'N', {}]], { schema, sim: simOf(view(), 'allow'), user: editor }).error, null);
  assert.equal(
    simulateWrites([['UpdateRecord', '_grist_ACLRules', 1, {}]], { schema, sim: simOf(view()), user: editor }).error,
    "Aperçu : les règles et la structure du document ne sont jamais modifiées d'ici",
    "les tables de Grist ne sont pas modifiées depuis l'aperçu",
  );
  assert.match(
    simulateWrites([['AddRecord', 'Inconnue', null, {}]], { schema, sim: simOf(view()), user: editor }).error,
    /Table not found/,
  );
  const batch = simulateWrites(
    [
      ['AddRecord', 'T', null, {}],
      ['RemoveRecord', 'T', 1],
    ],
    { schema, sim: noDelete, user: editor },
  );
  assert.equal(batch.error, 'Blocked by table delete access rules', 'une action refusée refuse tout le lot');
  assert.equal(batch.log.length, 2);
  const viewer = simulateWrites(
    [
      ['AddRecord', 'T', null, {}],
      ['AddColumn', 'T', 'N', {}],
    ],
    { schema, sim: simOf(view(), 'allow'), user: { Access: 'viewers' } },
  );
  assert.equal(viewer.error, 'No write access', 'un lecteur ou un visiteur ne modifie rien, quoi que disent les règles');
  assert.equal(viewer.log.length, 2);
  const owner = simulateWrites([['AddRecord', 'T', null, {}]], { schema, sim: noCreate, user: { Access: 'owners' } });
  assert.equal(owner.error, null, "un propriétaire n'est jamais refusé");
});

// Un widget joué à la main : ce que le script d'API envoie et attend.
function widgetSide(access, extra = {}) {
  const sent = [];
  const events = [];
  const backend = {
    access: () => access,
    tableId: () => 'T',
    ready() {
      events.push('ready');
    },
    configured: (declared, info) => events.push(['configured', info]),
    mappings: () => ({ title: 'Nom' }),
    dataState: declared => ({ ok: !(declared && declared.columns && declared.columns.length && extra.unmapped), firstRow: 1 }),
    selectedTable: async () => ({ id: [1], Nom: ['a'] }),
    selectedRecord: async () => ({ id: 1 }),
    docName: () => 'doc',
    listTables: () => ['T'],
    fetchTable: async id => ({ id: [1], tableId: id }),
    applyUserActions: actions => ({ retValues: actions.map(() => null) }),
  };
  const rpc = createRpc({ send: m => sent.push(m), backend });
  let reqId = 0;
  const call = async (iface, meth, ...args) => {
    const id = ++reqId;
    rpc.receive({ mtype: MSG.call, reqId: id, iface, meth, args });
    await new Promise(r => setTimeout(r, 0));
    return sent.find(m => m.reqId === id);
  };
  return { rpc, sent, events, call };
}

test('protocole : « prêt » → réglages, puis « les données ont changé » ; les appels du widget reçoivent leur réponse', async () => {
  const w = widgetSide('read table');
  w.rpc.receive({ mtype: MSG.ready });
  assert.deepEqual(w.sent[0], { mtype: MSG.custom, data: { settings: { accessLevel: 'read table' }, options: null } });
  const configured = await w.call('CustomSectionAPI', 'configure', { requiredAccess: 'read table', columns: ['title'] });
  assert.equal(configured.mtype, MSG.ok);
  const data = w.sent.filter(m => m.mtype === MSG.custom && m.data.dataChange);
  assert.equal(data.length, 1, "configure déclenche l'envoi, la minuterie n'en ajoute pas un second");
  assert.deepEqual(data[0].data, { tableId: 'T', dataChange: true, mappingsChange: true });
  assert.deepEqual(w.sent.find(m => m.mtype === MSG.custom && m.data.rowId !== undefined).data, { tableId: 'T', rowId: 1 });
  assert.deepEqual((await w.call('GristView', 'fetchSelectedTable', { keepEncoded: true })).data, { id: [1], Nom: ['a'] });
  assert.deepEqual((await w.call('CustomSectionAPI', 'mappings')).data, { title: 'Nom' });
  assert.equal((await w.call('WidgetAPI', 'setOption', 'k', 5)).mtype, MSG.ok);
  assert.equal((await w.call('WidgetAPI', 'getOption', 'k')).data, 5);
  assert.equal((await w.call('GristView', 'setCursorPos', { rowId: 1 })).mtype, MSG.ok);
  w.rpc.stop();
});

test("protocole : l'accès accordé décide ce que le widget lit, avec les messages de Grist", async () => {
  const none = widgetSide('none');
  none.rpc.receive({ mtype: MSG.ready });
  const refused = await none.call('GristView', 'fetchSelectedTable', {});
  assert.deepEqual([refused.mtype, refused.mesg], [MSG.err, 'Access not granted. Current access level none']);
  const read = widgetSide('read table');
  read.rpc.receive({ mtype: MSG.ready });
  assert.equal((await read.call('GristView', 'fetchSelectedTable', {})).mtype, MSG.ok);
  const other = await read.call('GristDocAPI@grist', 'fetchTable', 'Autre');
  assert.deepEqual(
    [other.mtype, other.mesg],
    [MSG.err, 'Access not granted. Current access level read table'],
    '« lit cette table » ne lit pas une autre table',
  );
  const full = widgetSide('full');
  full.rpc.receive({ mtype: MSG.ready });
  assert.deepEqual(
    (await full.call('GristDocAPI@grist', 'fetchTable', 'Autre')).data,
    { id: [1], tableId: 'Autre' },
    'accès complet : les autres tables',
  );
  assert.deepEqual((await full.call('GristDocAPI@grist', 'listTables')).data, ['T']);
  const token = await full.call('GristDocAPI@grist', 'getAccessToken', {});
  assert.deepEqual([token.mtype, /jeton/.test(token.mesg)], [MSG.err, true], "jamais de jeton d'accès, même en accès complet");
  const unknown = await full.call('Inconnue', 'x');
  assert.equal(unknown.mtype, MSG.err);
  // Seuls les noms propres de la table des appels existent : ni `constructor` ni `__proto__` (ni leurs méthodes) ne sont des appels.
  for (const [iface, meth] of [
    ['constructor', 'name'],
    ['__proto__', 'toString'],
    ['GristView', 'constructor'],
    ['GristDocAPI', '__proto__'],
    ['WidgetAPI', 'hasOwnProperty'],
    ['CustomSectionAPI', 'toString'],
  ]) {
    const refused = await full.call(iface, meth);
    assert.deepEqual([refused.mtype, refused.mesg], [MSG.err, `Appel inconnu : ${iface}.${meth}`], `${iface}.${meth} n'est pas un appel`);
  }
  assert.equal(
    (await full.call('WidgetAPI', 'getOption', 'constructor')).data,
    null,
    "un réglage jamais posé vaut null, même s'il porte le nom d'une propriété de Object",
  );
  assert.equal((await full.call('CommandAPI', 'quelconque')).mtype, MSG.ok, 'les commandes sont acceptées sans effet');
  for (const w of [none, read, full]) w.rpc.stop();
});

test("protocole : un widget qui demande plus d'accès que la page n'en donne ne reçoit rien ; des colonnes non associées non plus", async () => {
  const greedy = widgetSide('read table');
  greedy.rpc.receive({ mtype: MSG.ready });
  await greedy.call('CustomSectionAPI', 'configure', { requiredAccess: 'full' });
  assert.equal(
    greedy.sent.some(m => m.mtype === MSG.custom && m.data.dataChange),
    false,
    'aucun « données changées »',
  );
  const blocked = await greedy.call('GristView', 'fetchSelectedTable', {});
  assert.equal(blocked.mtype, MSG.err);
  assert.ok(
    greedy.events.some(e => Array.isArray(e) && e[1].blocked === true),
    'le widget est dit bloqué',
  );
  const unmapped = widgetSide('read table', { unmapped: true });
  unmapped.rpc.receive({ mtype: MSG.ready });
  await unmapped.call('CustomSectionAPI', 'configure', { requiredAccess: 'read table', columns: ['title'] });
  assert.equal(
    unmapped.sent.some(m => m.mtype === MSG.custom && m.data.dataChange),
    false,
    'colonnes obligatoires non associées : pas de données',
  );
  for (const w of [greedy, unmapped]) w.rpc.stop();
});

test("protocole : les messages mal formés sont ignorés, et rien n'est dit à un widget qui n'est pas prêt", async () => {
  const w = widgetSide('read table');
  w.rpc.receive("n'importe quoi");
  w.rpc.receive(null);
  w.rpc.receive({ mtype: 'x' });
  assert.equal(w.sent.length, 0, "rien à dire à un widget qui n'est pas prêt");
  w.rpc.receive({ mtype: MSG.ready });
  await w.call('CustomSectionAPI', 'configure', {});
  assert.equal(
    w.sent.filter(m => m.mtype === MSG.custom && m.data.dataChange).length,
    1,
    'prêt et configuré : les données sont annoncées une seule fois',
  );
  w.rpc.stop();
});

test("adresse d'un widget : seulement https, jamais javascript:, data:, http: ni adresse relative", () => {
  assert.equal(
    runnableUrl('https://gristlabs.github.io/grist-widget/calendar/index.html'),
    'https://gristlabs.github.io/grist-widget/calendar/index.html',
  );
  for (const bad of [
    'javascript:alert(1)',
    'data:text/html,<script>1</script>',
    'http://exemple.fr/w',
    '//exemple.fr/w',
    '/w/index.html',
    'w/index.html',
    '',
    null,
    undefined,
    'https://',
  ])
    assert.equal(runnableUrl(bad), null, String(bad));
});

test("tables système lues par un widget à accès complet : structure pour tous, règles seulement à qui n'est pas limité en lecture", () => {
  const meta = new Map([
    [
      '_grist_Tables',
      [
        { id: 1, tableId: 'A' },
        { id: 2, tableId: 'B' },
      ],
    ],
    ['_grist_ACLRules', [{ id: 5, aclFormula: 'x', permissionsText: 'all' }]],
  ]);
  const sim = (tables = {}) => ({ tables: new Map(Object.entries(tables)) });
  const free = sim({ A: view() });
  const limited = sim({ A: view({ hiddenColumns: ['Salaire'] }) });
  assert.deepEqual(
    systemTable('_grist_Tables', { meta, sim: limited, user: { Access: 'editors' } }),
    { id: [1, 2], tableId: ['A', 'B'] },
    'la structure est lue en entier, même par une personne limitée',
  );
  assert.deepEqual(
    systemTable('_grist_ACLRules', { meta, sim: free, user: { Access: 'editors' } }),
    { id: [5], aclFormula: ['x'], permissionsText: ['all'] },
    'non limité : les règles sont lues',
  );
  assert.deepEqual(
    systemTable('_grist_ACLRules', { meta, sim: limited, user: { Access: 'editors' } }),
    { id: [], aclFormula: [], permissionsText: [] },
    'limité en lecture : vides, sans erreur',
  );
  assert.equal(
    systemTable('_grist_ACLRules', { meta, sim: limited, user: { Access: 'owners' } }).id.length,
    1,
    'un propriétaire lit toujours les règles',
  );
  assert.equal(
    systemTable('_grist_ACLRules', { meta, sim: sim({ A: view({ removedRows: [2] }) }), user: { Access: 'viewers' } }).id.length,
    0,
    'des lignes cachées limitent aussi',
  );
  assert.throws(() => systemTable('_grist_DocInfo', { meta, sim: free, user: null }), /non servie par l'aperçu/);
  // Les règles et la structure ne sont jamais modifiées depuis l'aperçu, même par un propriétaire.
  const done = simulateWrites([['AddRecord', '_grist_ACLRules', null, { aclFormula: '' }]], {
    schema: { tables: new Map() },
    sim: free,
    user: { Access: 'owners' },
  });
  assert.match(done.error, /ne sont jamais modifiées d'ici/);
});

// Un faux Grist en mémoire : trois tables lues avec un peu de retard (comme par le réseau), dont une avec des lignes « Secret ».
function suiviPort() {
  const column = (id, parentId, colId, type, parentPos) => ({ id, parentId, colId, type, parentPos });
  const meta = {
    _grist_Tables: [
      { id: 1, tableId: 'Preferences' },
      { id: 2, tableId: 'Projets' },
      { id: 3, tableId: 'Programmes' },
    ],
    _grist_Tables_column: [
      column(1, 1, 'Email', 'Text', 1),
      column(2, 2, 'Nom', 'Text', 1),
      column(3, 2, 'Statut', 'Text', 2),
      column(4, 3, 'Programme', 'Text', 1),
    ],
    _grist_Views: [],
    _grist_Views_section: [],
    _grist_Pages: [],
    _grist_Views_section_field: [],
    _grist_ACLResources: [],
    _grist_ACLRules: [],
    Preferences: [{ id: 1, Email: 'a@example.com' }],
    Projets: [
      { id: 1, Nom: 'Alpha', Statut: 'En cours' },
      { id: 2, Nom: 'Beta', Statut: 'Secret' },
      { id: 3, Nom: 'Gamma', Statut: 'En cours' },
    ],
    Programmes: [
      { id: 1, Programme: 'A' },
      { id: 2, Programme: 'B' },
    ],
    PermissionsPlus: [],
  };
  const reads = [];
  return {
    reads,
    async fetchRows(t) {
      if (!(t in meta)) throw new Error('inconnue');
      reads.push(t);
      await new Promise(r => setTimeout(r, 5));
      return meta[t];
    },
    async apply() {},
    async getOption() {
      return undefined;
    },
    async setOption() {},
  };
}

test("un widget exécuté lit toutes ses tables d'un coup : chacune arrive avec ses lignes, celles que les règles cachent retirées", async () => {
  // Le widget « Suivi Projet InnovationS » lit ses neuf tables en même temps dès son lancement : la première lue ne doit pas faire rendre les autres vides.
  const port = suiviPort();
  const store = createStore(port);
  await store.load();
  store.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
  store.addChoice({
    effect: 'hide',
    scope: 'rows',
    tableId: 'Projets',
    condition: '$Statut == "Secret"',
    audience: { kind: 'role', value: 'editors', role: 'editors' },
  });
  assert.deepEqual(store.state.rows.size, 0, "aucune ligne n'est lue avant que le widget les demande");
  const backend = createBackend({ store, key: '1:1', widget: { tableId: 'Preferences', customView: { access: 'full' } } });
  const [prefs, projets, programmes] = await Promise.all(['Preferences', 'Projets', 'Programmes'].map(t => backend.fetchTable(t)));
  assert.deepEqual(prefs, { id: [1], Email: ['a@example.com'] });
  assert.deepEqual(
    projets.id,
    [1, 3],
    "la ligne « Secret » est cachée à ce widget, même lue en même temps que les autres tables (les lignes cachées ne se connaissent qu'une fois lues)",
  );
  assert.deepEqual(projets.Nom, ['Alpha', 'Gamma']);
  assert.deepEqual(programmes, { id: [1, 2], Programme: ['A', 'B'] });
  assert.deepEqual(
    [...port.reads].filter(t => !t.startsWith('_grist')).sort(),
    ['Preferences', 'Programmes', 'Projets'],
    "chaque table n'est lue qu'une fois",
  );
  assert.equal(store.state.loading, false);
  // Le widget relit : rien n'est relu dans Grist.
  const again = await backend.fetchTable('Projets');
  assert.deepEqual(again.id, [1, 3]);
  assert.equal(port.reads.filter(t => t === 'Projets').length, 1);
});
