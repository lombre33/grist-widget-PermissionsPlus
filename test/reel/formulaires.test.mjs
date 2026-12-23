// Les formulaires, de bout en bout dans un vrai Grist : ce que le faux Grist dit d'un formulaire (publié ou non, ajout permis ou refusé, champ retiré)
// est comparé à ce que Grist fait vraiment quand on envoie une ligne, depuis le document ou par le lien public.
// Le lien public se lit dans la base du serveur de test (`docker exec grist …`) : sans Docker, ces vérifications sont sautées et le disent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as lab from './lab.mjs';
import { EDITORS, freshStore, newRun, wait } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/state/store.js';
import { validate } from '../../js/app/actions/apply.js';
import { formNotes } from '../../js/ui/views/form-view.js';

const skip = !lab.enabled();
const run = newRun();

// La clé du lien public d'un formulaire : tirée au hasard par Grist, lue dans la base du serveur de test.
function shareKey(linkId) {
  try {
    return execFileSync(
      'docker',
      [
        'exec',
        'grist',
        'python3',
        '-c',
        `import sqlite3;print(sqlite3.connect('/persist/home.sqlite3').execute("select key from shares where link_id='${linkId}'").fetchone()[0])`,
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    )
      .toString()
      .trim();
  } catch (e) {
    return null;
  }
}
const viaLink = async (key, path, method = 'GET', body) => {
  const res = await fetch(`${process.env.GRIST_URL}/api/s/${key}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
};
const widgetOf = store => store.state.schema.widgets.find(w => w.kind === 'form');

test(
  'formulaires : publié, le lien public passe outre les règles du document ; non publié, un éditeur est soumis aux règles',
  { skip, timeout: 240000 },
  async t => {
    const owner = await lab.person(`o-fo-${run}@example.com`);
    const ed = await lab.person(`e-fo-${run}@example.com`);
    const doc = await lab.newDoc(owner, `formulaires-${run}`);
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'Demandes',
        [
          { id: 'Nom', type: 'Text' },
          { id: 'Secret', type: 'Text' },
        ],
      ],
      ['AddTable', 'Autre', [{ id: 'Note', type: 'Text' }]],
      ['AddRecord', 'Autre', null, { Note: 'à ne pas lire' }],
    ]);
    await lab.share(owner, doc, { [ed.email]: 'editors' });
    const form = await lab.addPage(owner, doc, 'Demandes', 'form');

    // Publier le formulaire : un lien public (une « share ») posé sur sa page, et la section marquée publiée.
    const linkId = `lnk-${run}`;
    const added = await lab.apply(owner, doc, [
      ['AddRecord', '_grist_Shares', null, { linkId, options: JSON.stringify({ publish: true }) }],
    ]);
    const shareRef = added.json.retValues[0];
    const pages = (await owner.get(`/api/docs/${doc}/tables/_grist_Pages/data`)).json;
    const pageId = pages.id[pages.viewRef.indexOf(form.viewRef)];
    await lab.apply(owner, doc, [
      ['UpdateRecord', '_grist_Pages', pageId, { shareRef }],
      ['UpdateRecord', '_grist_Views_section', form.sectionRef, { shareOptions: JSON.stringify({ form: true, publish: true }) }],
    ]);

    // Le widget lit le document : le formulaire y est publié ; on pose « pas d'ajout » aux éditeurs par les icônes, puis on valide.
    const port = await restPort(owner, doc);
    const store = createStore(port);
    await store.load();
    assert.equal(widgetOf(store).published, true, 'lu dans le document : le formulaire est publié');
    store.set({ persona: { ...EDITORS } });
    assert.equal(store.toggle({ effect: 'nocreate', scope: 'table', tableId: 'Demandes' }), 'added');
    const result = await validate(store, port, { backup: false });
    assert.equal(result.ok, true, result.error);
    await wait(2500);

    // Ce que dit le faux Grist pour les éditeurs : publié → avertissement, et les règles refuseraient l'ajout.
    const fresh = await freshStore(port);
    const sim = fresh.simulate();
    const view = sim.tables.get('Demandes');
    assert.equal(view.table.create, 'deny', "la simulation refuse l'ajout aux éditeurs");
    const published = formNotes({ widget: widgetOf(fresh), view, tableId: 'Demandes', removed: [] });
    assert.equal(published[0].kind, 'warn');
    assert.match(published[0].tip, /ne s'y appliquent pas, même celle qui refuse l'ajout ici/);

    // Ce que fait Grist : depuis le document, l'éditeur est refusé ; par le lien public, la ligne passe malgré la règle.
    assert.equal(
      (await lab.addRecords(ed, doc, 'Demandes', [{ fields: { Nom: 'depuis le document' } }])).status,
      403,
      'éditeur, depuis le document : refusé par la règle',
    );
    const key = shareKey(linkId);
    if (!key) {
      t.diagnostic("Docker ou le conteneur « grist » est introuvable : le lien public n'est pas vérifié.");
      return;
    }
    const anon = await viaLink(key, '/tables/Demandes/records', 'POST', { records: [{ fields: { Nom: 'par le lien', Secret: 'x' } }] });
    assert.equal(anon.status, 200, 'lien public : la ligne est ajoutée malgré la règle du document');
    assert.deepEqual(
      (await lab.records(owner, doc, 'Demandes')).json.records.map(r => r.fields.Nom),
      ['par le lien'],
    );
    assert.equal(
      (await viaLink(key, '/tables/Autre/records')).status,
      403,
      "le lien ne donne accès qu'au formulaire : pas aux autres tables",
    );
    const seen = await viaLink(key, '/tables/Demandes/records');
    assert.deepEqual(seen.json && seen.json.records, [], "ni aux lignes de la table du formulaire, pas même celle qu'il vient d'envoyer");

    // Dépublier : le widget ne le dit plus publié, et le lien ne reçoit plus de ligne.
    await lab.apply(owner, doc, [
      ['UpdateRecord', '_grist_Shares', shareRef, { options: JSON.stringify({ publish: false }) }],
      ['UpdateRecord', '_grist_Views_section', form.sectionRef, { shareOptions: JSON.stringify({ form: true, publish: false }) }],
    ]);
    await wait(2500);
    const after = createStore(port);
    await after.load();
    assert.equal(widgetOf(after).published, false, 'dépublié : le document ne le dit plus publié');
    const closed = await viaLink(key, '/tables/Demandes/records', 'POST', { records: [{ fields: { Nom: 'après dépublication' } }] });
    assert.notEqual(closed.status, 200, 'dépublié : le lien ne reçoit plus de ligne');
    assert.equal((await lab.records(owner, doc, 'Demandes')).json.records.length, 1, 'aucune ligne de plus');
    after.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
    const unpublished = formNotes({
      widget: widgetOf(after),
      view: after.simulate().tables.get('Demandes'),
      tableId: 'Demandes',
      removed: [],
    });
    assert.equal(unpublished[0].kind, 'bad', 'non publié, ajout refusé : le formulaire est dit inutilisable');
  },
);

test(
  "formulaires : ajouter se joue sur la table ; une colonne cachée ou en lecture seule ne bloque pas l'envoi",
  { skip, timeout: 120000 },
  async () => {
    const owner = await lab.person(`o-fc-${run}@example.com`);
    const ed = await lab.person(`e-fc-${run}@example.com`);
    const doc = await lab.newDoc(owner, `formulaires-colonnes-${run}`);
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'D',
        [
          { id: 'Nom', type: 'Text' },
          { id: 'Secret', type: 'Text' },
        ],
      ],
    ]);
    await lab.share(owner, doc, { [ed.email]: 'editors' });
    await lab.apply(owner, doc, [
      ['AddRecord', '_grist_ACLResources', -1, { tableId: 'D', colIds: 'Secret' }],
      ['AddRecord', '_grist_ACLRules', null, { resource: -1, aclFormula: 'user.Access == EDITOR', permissionsText: '-U', rulePos: 1 }],
    ]);
    await wait(1500);
    assert.equal(
      (await lab.addRecords(ed, doc, 'D', [{ fields: { Nom: 'a', Secret: 'x' } }])).status,
      200,
      'colonne en lecture seule : un ajout qui la remplit passe',
    );
    await lab.apply(owner, doc, [
      ['AddRecord', '_grist_ACLResources', -1, { tableId: 'D', colIds: 'Nom' }],
      ['AddRecord', '_grist_ACLRules', null, { resource: -1, aclFormula: 'user.Access == EDITOR', permissionsText: '-R', rulePos: 1 }],
    ]);
    await wait(1500);
    assert.equal(
      (await lab.addRecords(ed, doc, 'D', [{ fields: { Nom: 'b' } }])).status,
      200,
      "colonne cachée : l'ajout passe aussi (seule la lecture est retirée)",
    );
    // Le faux Grist dit la même chose : l'ajout reste permis, seul le champ disparaît du formulaire.
    const store = createStore(await restPort(owner, doc));
    await store.load();
    store.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
    const view = store.simulate().tables.get('D');
    assert.equal(view.table.create, 'allow');
    assert.deepEqual(view.hiddenColumns, ['Nom']);
  },
);
