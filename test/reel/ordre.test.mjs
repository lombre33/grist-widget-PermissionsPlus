// L'ordre des règles, dans un vrai Grist : un éditeur qui est aussi dans un groupe, une règle qui cache la table aux éditeurs et une qui la montre au groupe, dans les deux ordres.
// Grist lit de haut en bas, la première règle qui vise la personne décide, droit par droit : la simulation du widget doit dire la même chose que Grist, la relecture doit signaler
// la règle masquée (et seulement elle : l'exception placée au-dessus d'un refus est voulue), et les pastilles ne doivent pas annoncer un refus que Grist n'applique pas.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, world } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/store.js';
import { validate } from '../../js/app/apply.js';

const skip = !lab.enabled();
const run = newRun();
const EDITORS = 'user.Access == EDITOR';
const RH = '"RH" in user.Personne.Groupes';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Le document : les personnes `stag` (éditeur, groupe Stagiaires), `rh` (éditeur, groupe RH), `viewer` (lecteur, groupe RH), `dehors` (éditeur absent de la table) et le propriétaire.
// `rules` : [aclFormula, permissionsText, memo] dans l'ordre, sur la table Projets.
async function build(tag, rules) {
  const { owner, who } = await world(`${tag}-${run}`);
  const doc = await lab.newDoc(owner, `ordre-${tag}-${run}`);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Personnes',
      [
        { id: 'Email', type: 'Text' },
        { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: ['RH', 'Stagiaires'] }) },
      ],
    ],
    ['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }]],
    [
      'BulkAddRecord',
      'Personnes',
      [null, null, null],
      {
        Email: [who.stag.email, who.rh.email, who.viewer.email],
        Groupes: [
          ['L', 'Stagiaires'],
          ['L', 'RH'],
          ['L', 'RH'],
        ],
      },
    ],
    ['BulkAddRecord', 'Projets', [null, null], { Nom: ['a', 'b'] }],
    ['AddRecord', '_grist_ACLResources', -1, { tableId: '*', colIds: '*' }],
    ['AddRecord', '_grist_ACLResources', -2, { tableId: 'Projets', colIds: '*' }],
    [
      'AddRecord',
      '_grist_ACLRules',
      null,
      {
        resource: -1,
        rulePos: 1,
        userAttributes: JSON.stringify({ name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' }),
      },
    ],
    ...rules.map(([aclFormula, permissionsText, memo], i) => [
      'AddRecord',
      '_grist_ACLRules',
      null,
      { resource: -2, rulePos: 2 + i, aclFormula, permissionsText, memo },
    ]),
  ]);
  await lab.share(owner, doc, {
    [who.stag.email]: 'editors',
    [who.rh.email]: 'editors',
    [who.viewer.email]: 'viewers',
    [who.dehors.email]: 'editors',
  });
  const port = await restPort(owner, doc);
  const store = createStore(port);
  await store.load();
  await store.loadAllRows();
  return { owner, who, doc, port, store, real: { owner, ...who } };
}

const personas = (store, who) => {
  const idOf = email => store.people().rows.find(r => r.values.Email === email).id;
  return {
    owner: { kind: 'owner' },
    stag: { kind: 'person', personId: idOf(who.stag.email), role: 'editors' },
    rh: { kind: 'person', personId: idOf(who.rh.email), role: 'editors' },
    viewer: { kind: 'person', personId: idOf(who.viewer.email), role: 'viewers' },
    dehors: { kind: 'email', email: who.dehors.email, role: 'editors' },
  };
};
const realRead = async (real, doc) =>
  Object.fromEntries(
    await Promise.all(Object.entries(real).map(async ([name, p]) => [name, (await lab.records(p, doc, 'Projets')).status])),
  );
const simRead = (store, who) =>
  Object.fromEntries(
    Object.entries(personas(store, who)).map(([name, persona]) => {
      store.set({ persona });
      return [name, store.simulate().tables.get('Projets').hidden ? 403 : 200];
    }),
  );
const shadowed = store => store.lint().filter(p => p.code === 'shadowed-rule');

test(
  'éditeur et groupe : « éditeurs : pas de lecture » au-dessus de « groupe RH : lecture » refuse le groupe, et la relecture le dit',
  { skip, timeout: 180000 },
  async () => {
    const { who, doc, store, real } = await build('ab', [
      [EDITORS, '-R', 'les éditeurs ne lisent pas'],
      [RH, '+R', 'le groupe RH lit'],
    ]);
    const expected = { owner: 200, stag: 403, rh: 403, viewer: 200, dehors: 403 };
    assert.deepEqual(
      await realRead(real, doc),
      expected,
      "Grist : l'éditeur du groupe RH est refusé comme les autres éditeurs, le lecteur du groupe lit",
    );
    assert.deepEqual(simRead(store, who), expected, 'la simulation dit la même chose');
    const points = shadowed(store);
    assert.equal(points.length, 1, 'la règle du groupe est masquée');
    assert.equal(points[0].level, 'warn');
    assert.equal(
      points[0].title,
      'Règle masquée pour les éditeurs du groupe « RH » (« Projets »)',
      'pour les éditeurs du groupe seulement : le lecteur du groupe lit bien',
    );
    assert.deepEqual(
      points[0].context.causes.map(c => c.label),
      ['Règle masquée', 'Règle au-dessus'],
    );
    assert.ok(
      points[0].context.causes.every(c => c.ref.rule),
      'chaque règle a son repère pour « Voir la règle »',
    );
  },
);

test(
  "éditeur et groupe : l'exception « groupe RH : lecture » au-dessus de « éditeurs : pas de lecture » laisse lire le groupe, sans rien signaler",
  { skip, timeout: 180000 },
  async () => {
    const { who, doc, store, real } = await build('ba', [
      [RH, '+R', 'le groupe RH lit'],
      [EDITORS, '-R', 'les éditeurs ne lisent pas'],
    ]);
    const expected = { owner: 200, stag: 403, rh: 200, viewer: 200, dehors: 403 };
    assert.deepEqual(await realRead(real, doc), expected, "Grist : l'éditeur du groupe RH lit, les autres éditeurs non");
    assert.deepEqual(simRead(store, who), expected);
    assert.deepEqual(shadowed(store), [], 'une exception voulue : rien à dire');
    store.set({ persona: personas(store, who).rh });
    assert.deepEqual(
      (store.simulate().applied.get('Projets') || { flags: [] }).flags.map(f => f.effect),
      [],
      "et la pastille « table cachée » ne s'affiche pas pour la personne qui la lit",
    );
    store.set({ persona: personas(store, who).stag });
    assert.deepEqual(
      store
        .simulate()
        .applied.get('Projets')
        .flags.map(f => f.effect),
      ['hide'],
      "mais s'affiche pour l'éditeur hors du groupe",
    );
  },
);

test(
  'un refus sous une règle qui accorde déjà : il ne retire rien dans Grist, la relecture le dit',
  { skip, timeout: 180000 },
  async () => {
    const { who, doc, store, real } = await build('open', [
      ['user.IsLoggedIn', '+R', 'tout le monde lit'],
      [RH, '-R', 'le groupe RH ne lit pas'],
    ]);
    assert.deepEqual(
      await realRead(real, doc),
      { owner: 200, stag: 200, rh: 200, viewer: 200, dehors: 200 },
      "Grist : personne n'est refusé, la règle du groupe ne retire rien",
    );
    assert.deepEqual(simRead(store, who), { owner: 200, stag: 200, rh: 200, viewer: 200, dehors: 200 });
    const points = shadowed(store);
    assert.equal(points.length, 1);
    assert.match(points[0].title, /^Un refus ne s'applique pas à /);
    assert.match(points[0].title, /groupe « RH »/);
  },
);

test(
  "le widget pose « cacher aux éditeurs » au-dessus d'une règle du groupe déjà là : le groupe perd l'accès, la relecture le dit avant « Valider »",
  { skip, timeout: 180000 },
  async () => {
    const { who, doc, store, port, real } = await build('draft', [[RH, '+RU', 'le groupe RH lit et modifie']]);
    assert.deepEqual(shadowed(store), [], 'avant : rien');
    assert.equal((await lab.records(real.rh, doc, 'Projets')).status, 200);
    store.addChoice({ effect: 'hide', scope: 'table', tableId: 'Projets', audience: { kind: 'role', value: 'editors' } });
    const points = shadowed(store);
    assert.equal(points.length, 1, 'la règle du document est masquée par le choix du brouillon');
    assert.deepEqual(
      points[0].context.causes.map(c => [c.label, c.status]),
      [
        ['Règle masquée', 'existing'],
        ['Règle au-dessus', 'new'],
      ],
    );
    assert.equal((await lab.records(real.rh, doc, 'Projets')).status, 200, "rien n'est appliqué avant « Valider »");
    const result = await validate(store, port, { backup: false });
    assert.equal(result.ok, true, result.error);
    await wait(2500);
    assert.equal(
      (await lab.records(real.rh, doc, 'Projets')).status,
      403,
      "Grist : après « Valider », l'éditeur du groupe RH est refusé, comme la relecture l'annonçait",
    );
    assert.equal((await lab.records(real.viewer, doc, 'Projets')).status, 200, 'et le lecteur du groupe lit toujours');
    const fresh = createStore(port);
    await fresh.load();
    await fresh.loadAllRows();
    assert.equal(shadowed(fresh).length, 1, 'la règle masquée est maintenant dans le document : le point reste');
    assert.deepEqual(simRead(fresh, who).rh, 403);
  },
);

test(
  "les pastilles suivent l'ordre : « RH modifie » au-dessus de « éditeurs : pas de modification » laisse modifier, dans Grist comme dans le widget",
  { skip, timeout: 180000 },
  async () => {
    for (const [tag, rules, rhStatus] of [
      [
        'ub',
        [
          [RH, '+U', 'RH modifie'],
          [EDITORS, '-U', 'éditeurs : pas de modification'],
        ],
        200,
      ],
      [
        'bu',
        [
          [EDITORS, '-U', 'éditeurs : pas de modification'],
          [RH, '+U', 'RH modifie'],
        ],
        403,
      ],
    ]) {
      const { who, doc, store, real } = await build(tag, rules);
      const write = who => lab.patchRecords(real[who], doc, 'Projets', [{ id: 1, fields: { Nom: `par-${who}` } }]);
      assert.equal((await write('rh')).status, rhStatus, `Grist : l'éditeur du groupe RH ${rhStatus === 200 ? 'modifie' : 'est refusé'}`);
      assert.equal((await write('stag')).status, 403, "l'éditeur hors du groupe est refusé dans les deux ordres");
      const flags = name => {
        store.set({ persona: personas(store, who)[name] });
        return (store.simulate().applied.get('Projets') || { flags: [] }).flags.map(f => f.effect);
      };
      assert.deepEqual(flags('rh'), rhStatus === 200 ? [] : ['noupdate'], 'la pastille « Pas de modification » dit ce que Grist fait');
      assert.deepEqual(flags('stag'), ['noupdate']);
      store.set({ persona: personas(store, who).rh });
      assert.equal(store.simulate().tables.get('Projets').table.update, rhStatus === 200 ? 'allow' : 'deny', 'et la simulation aussi');
    }
  },
);
