// L'impact avant validation dans un vrai Grist : ce que le widget annonce (« ne voit plus la colonne… », « voit la table », « 1 ligne de moins ») est ce que de vraies personnes
// obtiennent de Grist une fois les règles appliquées, et ce qui est annoncé comme ouvert s'ouvre vraiment.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/state/store.js';
import { validate } from '../../js/app/actions/apply.js';
import { newRun, people, wait } from './aides.mjs';

const skip = !lab.enabled();
const run = newRun();

async function seed(tag) {
  const { owner, rh, it } = await people(tag, ['owner', 'rh', 'it']);
  const doc = await lab.newDoc(owner, `impact-${tag}`);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Personnes',
      [
        { id: 'Email', type: 'Text' },
        { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: ['RH', 'IT'] }) },
      ],
    ],
    [
      'BulkAddRecord',
      'Personnes',
      [null, null],
      {
        Email: [rh.email, it.email],
        Groupes: [
          ['L', 'RH'],
          ['L', 'IT'],
        ],
      },
    ],
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Service', type: 'Text' },
        { id: 'Budget', type: 'Numeric' },
      ],
    ],
    ['BulkAddRecord', 'Projets', [null, null, null], { Nom: ['a', 'b', 'c'], Service: ['RH', 'IT', 'RH'], Budget: [10, 20, 30] }],
  ]);
  await lab.share(owner, doc, { [rh.email]: 'editors', [it.email]: 'editors' });
  return { owner, rh, it, doc };
}

const open = async (owner, doc, { rows = false } = {}) => {
  const store = createStore(await restPort(owner, doc));
  await store.load();
  if (rows) await store.loadAllRows();
  return store;
};
const apply = async (store, owner, doc) => {
  const result = await validate(store, await restPort(owner, doc), { backup: false });
  assert.equal(result.ok, true, result.error);
  await wait(2500);
};
const OWNER = ['Projets', '*', 'user.Access == OWNER', '+R'];
const texts = (impact, who) =>
  impact.entries.filter(e => e.who.label === who && e.target.kind === 'table').flatMap(e => e.lines.map(l => l.text));

test(
  'ce qui est annoncé se ferme vraiment : une colonne masquée à un groupe, des lignes retirées aux éditeurs',
  { skip, timeout: 240000 },
  async () => {
    const { owner, rh, it, doc } = await seed(`ferme-${run}`);
    await lab.setRules(owner, doc, []); // aucune règle, mais le lien aux personnes (« user.Personne ») : les groupes se lisent
    assert.ok('Budget' in (await lab.records(rh, doc, 'Projets')).json.records[0].fields, 'au départ, le groupe RH lit la colonne Budget');
    const store = await open(owner, doc);
    store.addChoice({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Budget', audience: { kind: 'group', value: 'RH' } });
    store.addChoice({
      effect: 'hide',
      scope: 'rows',
      tableId: 'Projets',
      condition: 'rec.Service == "IT"',
      audience: { kind: 'role', value: 'editors' },
    });
    const unknown = store.impact();
    assert.equal(unknown.rowsUnknown, true, 'sans les lignes, on ne sait que « selon les lignes »');
    assert.deepEqual(texts(unknown, 'Éditeurs'), ['ne voit plus que certaines lignes (selon une condition)']);
    assert.equal(store.rowsCounted(), false);
    await store.countRows();
    assert.equal(store.rowsCounted(), true, '« Compter les lignes » charge celles de toutes les tables');
    const impact = store.impact();
    assert.equal(impact.rowsUnknown, false);
    assert.equal(impact.opens, 0, "rien ne s'ouvre : pas de relecture à exiger");
    assert.deepEqual(texts(impact, 'Éditeurs'), ['voit 1 ligne de moins'], 'une ligne sur trois est retirée aux éditeurs');
    assert.ok(texts(impact, 'Groupe « RH »').includes('ne voit plus la colonne « Budget »'), 'la colonne est cachée au groupe RH');
    assert.deepEqual(
      impact.people.touched.sort(),
      [rh.email, it.email].sort(),
      'les deux personnes sont touchées (le groupe RH par la colonne, tous les éditeurs par les lignes)',
    );
    await apply(store, owner, doc);
    const afterRh = (await lab.records(rh, doc, 'Projets')).json.records;
    assert.ok(!('Budget' in afterRh[0].fields), 'Grist cache vraiment la colonne au groupe RH');
    assert.deepEqual(
      afterRh.map(r => r.fields.Nom),
      ['a', 'c'],
      'et la ligne « IT » aux éditeurs',
    );
    assert.deepEqual(
      (await lab.records(it, doc, 'Projets')).json.records.map(r => r.fields.Nom),
      ['a', 'c'],
    );
    assert.ok('Budget' in (await lab.records(it, doc, 'Projets')).json.records[0].fields, "la colonne reste lisible par l'autre groupe");
    const again = await open(owner, doc, { rows: true });
    assert.deepEqual(again.impact().entries, [], "une fois appliqué, plus rien à changer : l'impact est vide");
  },
);

test("ce qui est annoncé s'ouvre vraiment : retirer une règle qui fermait une table", { skip, timeout: 240000 }, async () => {
  const { owner, rh, doc } = await seed(`ouvre-${run}`);
  await lab.setRules(owner, doc, [OWNER, ['Projets', '*', '', '-R']]);
  assert.equal((await lab.records(rh, doc, 'Projets')).status, 403, 'au départ, la table est fermée aux éditeurs');
  const store = await open(owner, doc);
  const closing = store.state.model.resources.flatMap(r => r.rules).find(r => r.permissionsText === '-R');
  assert.ok(closing, 'la règle qui ferme la table est lue');
  store.removeExisting(closing.id);
  const impact = store.impact();
  assert.equal(
    impact.opens,
    2,
    "deux accès s'élargissent (la règle fermait la table à tout le monde : éditeurs et lecteurs) : le panneau demandera de les relire",
  );
  assert.deepEqual(
    impact.entries.filter(e => e.target.kind === 'table').map(e => e.who.label),
    ['Éditeurs', 'Lecteurs'],
  );
  assert.equal(
    impact.entries.find(e => e.who.label === 'Lecteurs' && e.target.kind === 'table').after.label,
    'Lit',
    'un lecteur ne gagne que la lecture',
  );
  const entry = impact.entries.find(e => e.who.label === 'Éditeurs' && e.target.kind === 'table');
  assert.equal(entry.kind, 'opens');
  assert.deepEqual(
    entry.lines.map(l => l.text),
    ['voit la table'],
  );
  assert.equal(entry.before.label, 'Rien');
  assert.equal(entry.after.label, 'Modifie');
  assert.equal(store.impactAcknowledged(impact), false, "pas appliquable tant que ce n'est pas relu");
  store.acknowledgeImpact(impact, true);
  assert.equal(store.impactAcknowledged(store.impact()), true, "relu : la même ouverture n'est plus à relire");
  await apply(store, owner, doc);
  assert.equal((await lab.records(rh, doc, 'Projets')).status, 200, 'Grist ouvre vraiment la table aux éditeurs');
});

test(
  "la relecture ne vaut que pour ce qui s'ouvre à ce moment-là : un accès de plus la fait redemander",
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc } = await seed(`relu-${run}`);
    await lab.setRules(owner, doc, [
      OWNER,
      ['Projets', '*', '', '-R'],
      ['Personnes', '*', 'user.Access == OWNER', '+R'],
      ['Personnes', '*', '', '-R'],
    ]);
    const store = await open(owner, doc);
    const closing = table => store.state.model.resources.find(r => r.tableId === table).rules.find(r => r.permissionsText === '-R');
    store.removeExisting(closing('Projets').id);
    const first = store.impact();
    store.acknowledgeImpact(first, true);
    assert.equal(store.impactAcknowledged(store.impact()), true);
    store.removeExisting(closing('Personnes').id);
    const second = store.impact();
    assert.equal(second.opens, 2, "éditeurs et lecteurs : les deux tables qui s'ouvrent de la même façon ne font qu'une entrée");
    assert.deepEqual(
      second.entries.filter(e => e.target.kind === 'table').map(e => e.target.tableIds),
      [
        ['Personnes', 'Projets'],
        ['Personnes', 'Projets'],
      ],
    );
    assert.equal(store.impactAcknowledged(second), false, 'une seconde ouverture : à relire de nouveau');
    store.acknowledgeImpact(second, true);
    store.keepExisting(closing('Personnes').id);
    assert.equal(
      store.impactAcknowledged(store.impact()),
      false,
      "si la seconde est annulée, ce qui s'ouvre n'est plus la même chose : l'empreinte a changé, il faut relire",
    );
  },
);

// Le cas d'Antoine (04/12) : une règle cache des lignes à tout le monde, une autre seulement aux éditeurs. Retirer la première ouvre les propriétaires (la table passe de « en partie »
// à « tout ») ; les éditeurs restent « en partie » avant comme après, mais leurs lignes changent. Le widget disait « 0 sur 9 personnes touchées » : il doit dire les éditeurs aussi.
test(
  'une condition sur les lignes qui change alors que la table reste « en partie » : le widget le dit, et Grist rend vraiment d’autres lignes',
  { skip, timeout: 240000 },
  async () => {
    const { owner, rh, it, doc } = await seed(`condition-${run}`);
    await lab.setRules(owner, doc, [
      ['Projets', '*', 'user.Access == EDITOR and rec.Service == "IT"', '-R'],
      ['Projets', '*', 'rec.Nom == "c"', '-R'],
    ]);
    const names = async who => (await lab.records(who, doc, 'Projets')).json.records.map(r => r.fields.Nom);
    assert.deepEqual(await names(rh), ['a'], 'au départ, un éditeur ne voit ni la ligne « IT » ni la ligne « c »');
    assert.deepEqual(await names(owner), ['a', 'b'], 'et le propriétaire, non exempté, ne voit pas la ligne « c »');
    const store = await open(owner, doc);
    const everyone = store.state.model.resources.flatMap(r => r.rules).find(r => r.aclFormula === 'rec.Nom == "c"');
    store.removeExisting(everyone.id);
    const unknown = store.impact();
    assert.deepEqual(texts(unknown, 'Propriétaires'), ['voit toutes les lignes']);
    assert.deepEqual(
      texts(unknown, 'Éditeurs'),
      ['peut voir plus de lignes (la condition change)'],
      'les éditeurs restent « en partie » : leurs lignes changent quand même',
    );
    assert.deepEqual(unknown.people.touched.sort(), [rh.email, it.email].sort(), 'les deux personnes de la table sont touchées');
    assert.equal(unknown.types.touched.includes('Éditeurs'), true);
    const editors = unknown.entries.find(e => e.who.label === 'Éditeurs' && e.target.kind === 'table');
    assert.match(
      editors.causes[0].text,
      /^Tout le monde ne voit pas les lignes de « Projets » où Nom est égal à « c »/,
      'la règle en cause dit pour qui elle valait : tout le monde',
    );
    assert.equal(editors.causes[0].kind, 'removed');
    assert.ok(
      editors.who.includes.some(label => label.startsWith('Groupe')),
      'les groupes subissent la même chose que les éditeurs',
    );
    assert.equal(unknown.opens, 3, 'propriétaires, éditeurs, lecteurs');
    // Le widget lit les lignes comme un propriétaire : la règle retirée lui cache la ligne « c » (Grist ne la lui envoie pas). Compter les lignes dirait « rien ne change » :
    // le widget s'en tient donc aux règles, et dit pourquoi il ne compte pas.
    await store.countRows();
    const counted = store.impact();
    assert.deepEqual(
      texts(counted, 'Éditeurs'),
      ['peut voir plus de lignes (la condition change)'],
      'toujours dit, malgré les lignes chargées',
    );
    assert.deepEqual(counted.uncounted, ['Projets'], 'les lignes de « Projets » ne sont pas toutes lues par le widget');
    assert.equal(counted.rowsUnknown, false);
    await apply(store, owner, doc);
    assert.deepEqual(await names(rh), ['a', 'c'], 'Grist rend vraiment la ligne « c » aux éditeurs');
    assert.deepEqual(await names(it), ['a', 'c']);
    assert.deepEqual(await names(owner), ['a', 'b', 'c'], 'et toutes les lignes au propriétaire');
  },
);
