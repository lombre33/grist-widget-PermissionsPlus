// Une condition de lignes sur une colonne référence, dans un vrai Grist : seul le numéro de la fiche désignée s'évalue (`rec.Col == 1`, `1 in rec.Liste`) ;
// `rec.Col.Nom == "RH"` n'est pas lu comme on l'attendrait. C'est pourquoi le widget garde le numéro dans la formule et dit la vraie valeur dans la phrase.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';

const skip = !lab.enabled();
const run = Date.now().toString(36);

test('références : la formule s\'évalue sur le numéro, pas sur la valeur affichée', { skip, timeout: 120000 }, async () => {
  const owner = await lab.person(`o-ref-${run}@example.com`);
  const ed = await lab.person(`ed-ref-${run}@example.com`);
  const doc = await lab.newDoc(owner, `ref-${run}`);
  await lab.apply(owner, doc, [
    ['AddTable', 'Structures', [{ id: 'Nom', type: 'Text' }]],
    ['BulkAddRecord', 'Structures', [null, null], { Nom: ['RH', 'IT'] }],
    ['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }, { id: 'structure', type: 'Ref:Structures' }, { id: 'tags', type: 'RefList:Structures' }]],
    ['BulkAddRecord', 'Projets', [null, null, null], { Nom: ['a', 'b', 'c'], structure: [1, 2, 0], tags: [['L', 1], ['L', 1, 2], null] }],
  ]);
  await lab.share(owner, doc, { [ed.email]: 'editors' });
  const visible = async formula => {
    const rules = (await lab.metaTable(owner, doc, '_grist_ACLRules')).map(r => r.id);
    const resources = (await lab.metaTable(owner, doc, '_grist_ACLResources')).map(r => r.id);
    if (rules.length) await lab.apply(owner, doc, [['BulkRemoveRecord', '_grist_ACLRules', rules], ['BulkRemoveRecord', '_grist_ACLResources', resources]]);
    const done = await lab.apply(owner, doc, [['AddRecord', '_grist_ACLResources', -1, { tableId: 'Projets', colIds: '*' }], ['AddRecord', '_grist_ACLRules', null, { resource: -1, aclFormula: formula, permissionsText: '-R', rulePos: 1 }]]);
    assert.equal(done.status, 200, formula);
    return (await lab.records(ed, doc, 'Projets')).json.records.map(r => r.fields.Nom);
  };
  assert.deepEqual(await visible('rec.structure == 1'), ['b', 'c'], 'le numéro de la fiche désignée s\'évalue');
  assert.deepEqual(await visible('1 in rec.tags'), ['c'], 'un numéro dans une liste de références s\'évalue');
  assert.deepEqual(await visible('rec.structure.Nom == "RH"'), ['a', 'b', 'c'], 'la valeur affichée d\'une référence ne s\'évalue pas : aucune ligne n\'est cachée');
});
