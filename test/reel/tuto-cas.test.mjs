// Les trois recettes du tutoriel « permissions avancées » (tuto/permissions.html), posées à la main comme le tutoriel les écrit, puis lues par chaque personne dans un vrai Grist :
// cacher une colonne à un groupe, cacher des lignes, ne montrer à chacun que ses lignes. Plus une mesure que le tutoriel dit : un propriétaire est soumis à une règle de refus
// de lecture qui ne l'exclut pas (d'où le `user.Access != OWNER` partout). Si Grist change, ce test échoue et la page du tutoriel est à corriger.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';

const skip = !lab.enabled();
const run = Date.now().toString(36);
const mail = nom => `${nom}-${run}@example.com`;

test('tutoriel : les trois recettes de règles écrites à la main font ce que la page promet', { skip, timeout: 240000 }, async () => {
  const claire = await lab.person(mail('claire'));
  const marc = await lab.person(mail('marc'));
  const sophie = await lab.person(mail('sophie'));
  const karim = await lab.person(mail('karim'));
  const doc = await lab.newDoc(claire, `tuto-cas-${run}`);
  await lab.apply(claire, doc, [
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Budget', type: 'Numeric' },
        { id: 'Statut', type: 'Text' },
        { id: 'Responsable', type: 'Text' },
      ],
    ],
    [
      'BulkAddRecord',
      'Projets',
      [null, null, null, null, null, null],
      {
        Nom: [
          'Refonte du site',
          'Marchés publics 2027',
          'Plan de formation',
          'Réorganisation des services',
          'Audit de sécurité',
          'Nouvelle application métier',
        ],
        Budget: [42000, 18500, 9000, 65000, 27000, 88000],
        Statut: ['Ouvert', 'Ouvert', 'Ouvert', 'Confidentiel', 'Confidentiel', 'Ouvert'],
        Responsable: [karim.email, claire.email, sophie.email, claire.email, karim.email, karim.email],
      },
    ],
    [
      'AddTable',
      'Personnes',
      [
        { id: 'Email', type: 'Text' },
        { id: 'Nom', type: 'Text' },
        { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: ['RH', 'Chefs de projet', 'Stagiaires'] }) },
      ],
    ],
    [
      'BulkAddRecord',
      'Personnes',
      [null, null, null, null],
      {
        Email: [claire.email, marc.email, sophie.email, karim.email],
        Nom: ['Claire', 'Marc', 'Sophie', 'Karim'],
        Groupes: [null, ['L', 'Stagiaires'], ['L', 'RH'], ['L', 'Chefs de projet']],
      },
    ],
  ]);
  await lab.share(claire, doc, { [marc.email]: 'editors', [sophie.email]: 'editors', [karim.email]: 'editors' });

  const poser = async regles => {
    await lab.clearRules(claire, doc);
    const actions = [];
    regles.forEach((r, i) => {
      actions.push(['AddRecord', '_grist_ACLResources', -(i + 1), { tableId: r.tableId || 'Projets', colIds: r.colIds || '*' }]);
      actions.push([
        'AddRecord',
        '_grist_ACLRules',
        null,
        {
          resource: -(i + 1),
          aclFormula: r.formule || '',
          permissionsText: r.droits || '',
          rulePos: i + 1,
          userAttributes: r.attribut ? JSON.stringify(r.attribut) : '',
        },
      ]);
    });
    const res = await lab.apply(claire, doc, actions);
    assert.equal(res.status, 200, JSON.stringify(res.json));
  };
  const lire = async who => (await lab.records(who, doc, 'Projets')).json.records.map(r => r.fields);
  const noms = async who => (await lire(who)).map(f => f.Nom);

  // Recette 1 : cacher la colonne Budget au groupe Stagiaires (propriété d'utilisateur « Personne » : l'adresse de la personne cherchée dans Personnes.Email).
  await poser([
    { tableId: '*', colIds: '*', attribut: { name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' } },
    { colIds: 'Budget', formule: 'user.Access != OWNER and "Stagiaires" in user.Personne.Groupes', droits: '-R' },
  ]);
  assert.equal('Budget' in (await lire(marc))[0], false, 'recette 1 : le stagiaire ne reçoit pas la colonne Budget');
  assert.equal('Budget' in (await lire(sophie))[0], true, "recette 1 : une personne d'un autre groupe la reçoit");
  assert.equal('Budget' in (await lire(claire))[0], true, 'recette 1 : la propriétaire aussi');
  assert.equal((await lire(marc)).length, 6, 'recette 1 : les six lignes restent lues');

  // Recette 2 : cacher les lignes confidentielles à tout le monde sauf aux propriétaires.
  await poser([{ formule: '$Statut == "Confidentiel" and user.Access != OWNER', droits: '-R' }]);
  assert.equal((await noms(marc)).length, 4, "recette 2 : l'éditeur ne lit que les quatre lignes ouvertes");
  assert.equal((await noms(claire)).length, 6, 'recette 2 : la propriétaire lit les six');

  // Recette 3 : chacun ne voit que les projets dont il est responsable (colonne Responsable = son adresse).
  await poser([{ formule: '$Responsable != user.Email and user.Access != OWNER', droits: '-R' }]);
  assert.deepEqual(
    (await noms(karim)).sort(),
    ['Audit de sécurité', 'Nouvelle application métier', 'Refonte du site'],
    'recette 3 : Karim lit ses trois projets',
  );
  assert.deepEqual(await noms(marc), [], "recette 3 : Marc n'est responsable de rien, il ne lit rien");
  assert.equal((await noms(claire)).length, 6, 'recette 3 : la propriétaire lit les six');
  await lab.addRecords(claire, doc, 'Projets', [{ fields: { Nom: 'Sans responsable', Statut: 'Ouvert' } }]);
  assert.equal(
    (await noms(karim)).includes('Sans responsable'),
    false,
    "recette 3 : une ligne sans responsable n'est lue que des propriétaires",
  );

  // Mesure : sans l'exception des propriétaires, la règle de refus de lecture vaut aussi pour eux.
  await poser([{ formule: '$Statut == "Confidentiel"', droits: '-R' }]);
  assert.equal(
    (await noms(claire)).length,
    5,
    'sans « user.Access != OWNER », la propriétaire ne lit pas non plus les lignes confidentielles (6 lignes - 2 + la ligne ajoutée)',
  );
});
