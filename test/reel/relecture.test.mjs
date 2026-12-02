// La relecture de sécurité dans un vrai Grist : pour chaque piège, le point s'allume quand le danger est réel (une vraie personne lit ou écrit ce qu'elle ne devrait pas),
// et le correctif du widget ferme vraiment l'accès. Les faits ont été mesurés dans Grist 1.7.22 avant d'écrire les contrôles.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/store.js';
import { validate } from '../../js/app/apply.js';
import { newRun, people, wait } from './aides.mjs';

const skip = !lab.enabled();
const run = newRun();
// Les propriétaires ne sont pas exemptés des règles de Grist : une règle qui ferme une table doit les nommer, sinon le widget (ouvert par un propriétaire) ne lit même plus son nom.
const OWNER = ['Projets', '*', 'user.Access == OWNER', '+R'];
const ATTR = { name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };

// Pose les règles données (dans l'ordre de Grist) à la main, comme le ferait une personne dans la page « Règles d'accès » de Grist.
async function setRules(owner, doc, rules) {
  await lab.clearRules(owner, doc);
  const keys = [...new Set(['*|*', ...rules.map(r => `${r[0]}|${r[1]}`)])];
  const actions = keys.map((k, i) => ['AddRecord', '_grist_ACLResources', -(i + 1), { tableId: k.split('|')[0], colIds: k.split('|')[1] }]);
  const idx = (t, c) => -(keys.indexOf(`${t}|${c}`) + 1);
  let pos = 1;
  actions.push(['AddRecord', '_grist_ACLRules', null, { resource: idx('*', '*'), rulePos: pos++, userAttributes: JSON.stringify(ATTR) }]);
  for (const [t, c, f, perm] of rules)
    actions.push(['AddRecord', '_grist_ACLRules', null, { resource: idx(t, c), rulePos: pos++, aclFormula: f, permissionsText: perm }]);
  const r = await lab.apply(owner, doc, actions);
  assert.equal(r.status, 200, r.text);
}

const lintOf = async (owner, doc, publicAccess = 'none') => {
  const store = createStore(await restPort(owner, doc));
  await store.load();
  store.set({ publicAccess });
  return { store, points: store.lint() };
};
const has = (points, code, tableId) => points.some(p => p.code === code && (!tableId || p.tableId === tableId));
const names = async (who, doc, table = 'Projets') => {
  const r = await lab.records(who, doc, table);
  return r.json.records ? r.json.records.map(x => x.fields.Nom) : r.status;
};

async function seed(tag) {
  const { owner, rh, vide, editor } = await people(tag, ['owner', 'rh', 'vide', 'editor']);
  const doc = await lab.newDoc(owner, `relecture-${tag}`);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Personnes',
      [
        { id: 'Email', type: 'Text' },
        { id: 'Service', type: 'Text' },
        { id: 'Groupes', type: 'ChoiceList' },
      ],
    ],
    ['BulkAddRecord', 'Personnes', [null, null], { Email: [rh.email, vide.email], Service: ['RH', ''], Groupes: [['L', 'RH'], null] }],
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Service', type: 'Text' },
        { id: 'Emails', type: 'Text' },
      ],
    ],
    [
      'BulkAddRecord',
      'Projets',
      [null, null, null],
      { Nom: ['rh', 'it', 'sans-service'], Service: ['RH', 'IT', ''], Emails: ['', '', `x${editor.email}`] },
    ],
  ]);
  await lab.share(owner, doc, { [rh.email]: 'editors', [vide.email]: 'editors', [editor.email]: 'editors' });
  return { owner, rh, vide, editor, doc };
}

test(
  "valeurs vides égales : le point s'allume quand une personne sans service lit les lignes sans service",
  { skip, timeout: 120000 },
  async () => {
    const { owner, rh, vide, doc } = await seed(`rv-${run}`);
    const protectPeople = ['Personnes', '*', 'user.Access != OWNER', '-CRUD'];
    await setRules(owner, doc, [
      protectPeople,
      OWNER,
      ['Projets', '*', 'rec.Service == user.Personne.Service', '+R'],
      ['Projets', '*', '', '-R'],
    ]);
    assert.deepEqual(await names(rh, doc), ['rh'], 'une personne du service RH lit les lignes RH');
    assert.deepEqual(
      await names(vide, doc),
      ['sans-service'],
      'la personne sans service lit les lignes sans service : la fuite est réelle',
    );
    assert.ok(has((await lintOf(owner, doc)).points, 'empty-equal', 'Projets'), 'la relecture le dit');
    await setRules(owner, doc, [
      protectPeople,
      OWNER,
      ['Projets', '*', 'rec.Service and user.Personne.Service and rec.Service == user.Personne.Service', '+R'],
      ['Projets', '*', '', '-R'],
    ]);
    assert.deepEqual(await names(vide, doc), [], "la forme gardée ferme l'accès");
    assert.deepEqual(await names(rh, doc), ['rh'], 'et laisse lire le service RH');
    assert.ok(!has((await lintOf(owner, doc)).points, 'empty-equal'), 'la relecture se tait sur la forme gardée');
  },
);

test("table des personnes : un éditeur s'ajoute à un groupe, le correctif du widget l'en empêche", { skip, timeout: 180000 }, async () => {
  const { owner, rh, vide, doc } = await seed(`rp-${run}`);
  await setRules(owner, doc, [OWNER, ['Projets', '*', '"RH" in user.Personne.Groupes', '+R'], ['Projets', '*', '', '-R']]);
  assert.deepEqual(await names(vide, doc), 403, 'sans groupe : rien');
  const { store, points } = await lintOf(owner, doc);
  const point = points.find(p => p.code === 'people-open');
  assert.ok(point && point.level === 'danger', 'la relecture le dit, en danger');
  assert.equal(
    (await lab.patchRecords(vide, doc, 'Personnes', [{ id: 2, fields: { Groupes: ['L', 'RH'] } }])).status,
    200,
    "l'éditeur sans groupe s'ajoute à « RH »",
  );
  assert.deepEqual(await names(vide, doc), ['rh', 'it', 'sans-service'], 'et lit ce qui lui était fermé : le danger est réel');
  await lab.patchRecords(owner, doc, 'Personnes', [{ id: 2, fields: { Groupes: null } }]);

  store.fixPoint(point);
  assert.ok(!store.lint().some(p => p.code === 'people-open'), 'le brouillon règle le point');
  const port = await restPort(owner, doc);
  const done = await validate(store, port, { backup: false });
  assert.equal(done.ok, true, done.error);
  await wait(2500);
  assert.equal(
    (await lab.patchRecords(vide, doc, 'Personnes', [{ id: 2, fields: { Groupes: ['L', 'RH'] } }])).status,
    403,
    "une fois appliqué, l'éditeur ne peut plus s'ajouter",
  );
  assert.equal((await lab.addRecords(vide, doc, 'Personnes', [{ fields: { Email: 'x@y.fr' } }])).status, 403);
  assert.equal((await lab.records(vide, doc, 'Personnes')).status, 403, 'ni lire qui est dans quel groupe');
  assert.deepEqual(
    await names(rh, doc),
    ['rh', 'it', 'sans-service'],
    "les règles par groupe marchent toujours (la fiche d'une personne se lit sans droit de lecture)",
  );
  assert.deepEqual(await names(vide, doc), 403);
  assert.ok(!(await lintOf(owner, doc)).points.some(p => p.code === 'people-open'), 'le document relu : plus de point');
});

test('sauvegardes de règles : une table lisible par les éditeurs, le correctif la ferme', { skip, timeout: 180000 }, async () => {
  const { owner, editor, doc } = await seed(`rs-${run}`);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'PermissionsPlus',
      [
        { id: 'Type', type: 'Text' },
        { id: 'Nom', type: 'Text' },
        { id: 'Contenu', type: 'Text' },
      ],
    ],
    ['AddRecord', 'PermissionsPlus', null, { Type: 'sauvegarde', Nom: 'secret', Contenu: '{}' }],
  ]);
  assert.equal((await lab.records(editor, doc, 'PermissionsPlus')).status, 200, 'un éditeur lit les sauvegardes');
  const { store, points } = await lintOf(owner, doc);
  const point = points.find(p => p.code === 'backup-open');
  assert.ok(point && point.level === 'danger');
  store.fixPoint(point);
  assert.equal((await validate(store, await restPort(owner, doc), { backup: false })).ok, true);
  await wait(2500);
  assert.equal((await lab.records(editor, doc, 'PermissionsPlus')).status, 403, 'plus lisible par les éditeurs');
  assert.equal((await lab.records(owner, doc, 'PermissionsPlus')).status, 200, 'les propriétaires y accèdent encore');
  assert.ok(!(await lintOf(owner, doc)).points.some(p => p.code === 'backup-open'));
});

test("propriétaires : une règle sans « user.Access != OWNER » cache aussi à l'ouvreur du document", { skip, timeout: 120000 }, async () => {
  const { owner, doc } = await seed(`ro-${run}`);
  await setRules(owner, doc, [['Projets', 'Nom', 'user.Access == EDITOR or user.Access == OWNER', '-R']]);
  const row = async () => Object.keys((await lab.records(owner, doc, 'Projets')).json.records[0].fields);
  assert.ok(!(await row()).includes('Nom'), 'le propriétaire ne voit plus la colonne : propriétaires non exemptés');
  assert.ok(has((await lintOf(owner, doc)).points, 'owners-limited', 'Projets'));
  await setRules(owner, doc, [['Projets', 'Nom', 'user.Access == EDITOR', '-R']]);
  assert.ok((await row()).includes('Nom'));
  assert.ok(!has((await lintOf(owner, doc)).points, 'owners-limited', 'Projets'));
});

test(
  'une table fermée à tout le monde, propriétaires compris : le nom disparaît des tables de Grist, la relecture le dit',
  { skip, timeout: 120000 },
  async () => {
    const { owner, doc } = await seed(`rc-${run}`);
    await setRules(owner, doc, [['Projets', '*', '', '-R']]);
    const meta = (await owner.get(`/api/docs/${doc}/tables/_grist_Tables/data`)).json.tableId;
    assert.ok(meta.includes(''), 'Grist rend un nom vide pour la table que le propriétaire ne lit plus');
    const { store, points } = await lintOf(owner, doc);
    assert.ok(points.some(p => p.code === 'owners-censored' && p.level === 'danger'));
    store.toggle({ effect: 'hide', scope: 'column', tableId: 'Personnes', colId: 'Service' });
    assert.match(
      (await validate(store, await restPort(owner, doc), { backup: false })).error,
      /propriétaires ne peuvent plus lire/,
      'et le refus de valider dit la vraie cause',
    );
  },
);

test('« in » sur du texte et faute de frappe : ce que Grist fait vraiment', { skip, timeout: 120000 }, async () => {
  const { owner, editor, doc } = await seed(`rt-${run}`);
  const protectPeople = ['Personnes', '*', 'user.Access != OWNER', '-CRUD'];
  await setRules(owner, doc, [protectPeople, OWNER, ['Projets', '*', 'user.Email in rec.Emails', '+R'], ['Projets', '*', '', '-R']]);
  assert.deepEqual(
    await names(editor, doc),
    ['sans-service'],
    "l'adresse n'est qu'une partie du texte de la ligne : Grist l'ouvre quand même",
  );
  assert.ok(has((await lintOf(owner, doc)).points, 'substring', 'Projets'));
  await setRules(owner, doc, [protectPeople, OWNER, ['Projets', '*', 'user.Acces == EDITOR', '+R'], ['Projets', '*', '', '-R']]);
  assert.deepEqual(await names(editor, doc), 403, "user.Acces n'existe pas : la règle ne s'applique jamais, l'éditeur ne lit rien");
  const typo = (await lintOf(owner, doc)).points.find(p => p.code === 'unknown-names');
  assert.ok(typo && /user\.Acces/.test(typo.title));
  await setRules(owner, doc, [protectPeople, OWNER, ['Projets', '*', 'user.Access == EDITOR', '+R'], ['Projets', '*', '', '-R']]);
  assert.deepEqual(await names(editor, doc), ['rh', 'it', 'sans-service']);
  assert.ok(!(await lintOf(owner, doc)).points.some(p => p.code === 'unknown-names'));
});

test('document public : un visiteur lit une table que les règles limitent aux autres', { skip, timeout: 120000 }, async () => {
  const { owner, doc } = await seed(`rpub-${run}`);
  await lab.share(owner, doc, { 'everyone@getgrist.com': 'viewers' });
  const protectPeople = ['Personnes', '*', 'user.Access != OWNER', '-CRUD'];
  await setRules(owner, doc, [protectPeople, ['Projets', 'Nom', 'user.Access == EDITOR', '-R']]);
  assert.ok(
    (await lab.records(lab.anonymous, doc, 'Projets')).json.records.every(r => 'Nom' in r.fields),
    'le visiteur lit la colonne que les éditeurs ne lisent pas',
  );
  assert.ok(
    has((await lintOf(owner, doc, 'viewers')).points, 'open-public', 'Projets'),
    'la relecture le dit quand le document est public',
  );
  assert.ok(!has((await lintOf(owner, doc, 'none')).points, 'open-public'), "et se tait quand il ne l'est pas");
  await setRules(owner, doc, [protectPeople, ['Projets', 'Nom', 'user.Access == EDITOR or not user.IsLoggedIn', '-R']]);
  assert.ok(
    (await lab.records(lab.anonymous, doc, 'Projets')).json.records.every(r => !('Nom' in r.fields)),
    'une règle pour les visiteurs ferme la colonne',
  );
  assert.ok(!has((await lintOf(owner, doc, 'viewers')).points, 'open-public'));
});

test(
  'table des personnes : une adresse en double ne compte que pour la première ligne, une espace rend la personne inconnue',
  { skip, timeout: 120000 },
  async () => {
    const { owner, doc } = await seed(`rd-${run}`);
    const dup = await lab.person(`dup-rd-${run}@example.com`);
    const spaced = await lab.person(`sp-rd-${run}@example.com`);
    await lab.share(owner, doc, { [dup.email]: 'editors', [spaced.email]: 'editors' });
    await lab.addRecords(owner, doc, 'Personnes', [
      { fields: { Email: dup.email.toUpperCase(), Groupes: ['L', 'PREMIER'] } },
      { fields: { Email: dup.email, Groupes: ['L', 'SECOND'] } },
      { fields: { Email: `${spaced.email} `, Groupes: ['L', 'RH'] } },
    ]);
    const protectPeople = ['Personnes', '*', 'user.Access != OWNER', '-CRUD'];
    await setRules(owner, doc, [
      protectPeople,
      OWNER,
      ['Projets', '*', '"PREMIER" in user.Personne.Groupes', '+R'],
      ['Projets', '*', '"SECOND" in user.Personne.Groupes', '+R'],
      ['Projets', '*', '"RH" in user.Personne.Groupes', '+R'],
      ['Projets', '*', '', '-R'],
    ]);
    assert.equal(typeof (await names(dup, doc)), 'object', 'la première ligne compte (sans tenir compte de la casse)');
    await setRules(owner, doc, [
      protectPeople,
      OWNER,
      ['Projets', '*', '"SECOND" in user.Personne.Groupes', '+R'],
      ['Projets', '*', '', '-R'],
    ]);
    assert.deepEqual(await names(dup, doc), 403, 'la seconde ligne est ignorée');
    await setRules(owner, doc, [protectPeople, OWNER, ['Projets', '*', '"RH" in user.Personne.Groupes', '+R'], ['Projets', '*', '', '-R']]);
    assert.deepEqual(await names(spaced, doc), 403, "une adresse avec une espace n'est jamais reconnue");
    const found = (await lintOf(owner, doc)).points.map(p => p.code);
    assert.ok(found.includes('people-duplicates') && found.includes('people-spaces'));
  },
);
