// Le partage public du document, dans un vrai Grist : un visiteur sans compte n'existe que si le document est public, en lecture ou en modification. Un widget ne peut pas
// lire ce réglage (il est dans les réglages du serveur) : la personne le dit, et la simulation s'y plie. On compare à ce que Grist rend vraiment à un visiteur sans compte.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/store.js';
import { validate } from '../../js/app/apply.js';
import { personaChips } from '../../js/app/persona.js';
import { publicFromAnonymous } from '../../js/app/public-probe.js';
import { chromium, newRun, root, wait } from './aides.mjs';
import { serve } from './serveur.mjs';

// Sans Playwright, la lecture dans le navigateur est sautée (la suite de l'essai tourne sans).
const skip = !lab.enabled();
const run = newRun();

test(
  'partage public : privé, public en lecture, public en modification — ce que Grist rend à un visiteur sans compte',
  { skip, timeout: 180000 },
  async () => {
    const owner = await lab.person(`o-pp-${run}@example.com`);
    const doc = await lab.newDoc(owner, `partage-${run}`);
    const port = await restPort(owner, doc);
    await port.apply([
      [
        'AddTable',
        'Projets',
        [
          { id: 'Nom', type: 'Text' },
          { id: 'Salaire', type: 'Numeric' },
          { id: 'Statut', type: 'Text' },
        ],
      ],
      ['BulkAddRecord', 'Projets', [null, null, null], { Nom: ['A', 'B', 'C'], Salaire: [1, 2, 3], Statut: ['Ok', 'Secret', 'Ok'] }],
    ]);
    const store = createStore(port);
    await store.load();
    for (const c of [
      { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire', audience: { kind: 'anon' } },
      { effect: 'hide', scope: 'rows', tableId: 'Projets', condition: '$Statut == "Secret"', audience: { kind: 'anon' } },
    ])
      store.addChoice(c);
    await store.loadAllRows();
    const applied = await validate(store, port, { backup: false });
    assert.equal(applied.ok, true, applied.error);
    await wait(2500);
    const read = () => lab.anonymous.get(`/api/docs/${doc}/tables/Projets/records`);
    // Le partage met un instant à jouer pour les visiteurs : on relit jusqu'à ce que Grist réponde comme attendu.
    const until = async (call, ok) => {
      let last;
      for (let i = 0; i < 40; i++) {
        last = await call();
        if (ok(last)) return last;
        await wait(250);
      }
      return last;
    };
    const write = () => lab.anonymous.post(`/api/docs/${doc}/tables/Projets/records`, { records: [{ fields: { Nom: 'visiteur' } }] });

    // 1. Document privé : un visiteur sans compte n'ouvre rien (ni lecture, ni écriture) ; le widget n'offre pas la pastille « Visiteurs ».
    const fresh = createStore(port);
    await fresh.load();
    assert.equal(fresh.state.publicAccess, 'none');
    assert.equal(
      personaChips(null, undefined, null, 'editors', fresh.state.publicAccess).some(c => c.id === 'anon'),
      false,
      'document privé : pas de visiteurs sans compte dans la barre',
    );
    const privateRead = await read();
    assert.notEqual(privateRead.status, 200, `document privé : la lecture sans compte est refusée (${privateRead.status})`);
    assert.notEqual((await write()).status, 200, "document privé : l'écriture sans compte est refusée");

    // 2. Public en lecture : le visiteur lit selon les règles, n'écrit pas.
    await lab.share(owner, doc, { 'everyone@getgrist.com': 'viewers' });
    const viewed = await until(read, r => r.status === 200);
    assert.equal(viewed.status, 200);
    assert.deepEqual(
      viewed.json.records.map(r => r.id),
      [1, 3],
      'la ligne Secret est cachée au visiteur',
    );
    assert.equal('Salaire' in viewed.json.records[0].fields, false, 'la colonne Salaire est cachée au visiteur');
    assert.notEqual((await write()).status, 200, "public en lecture : le visiteur n'écrit pas");
    await fresh.loadAllRows();
    fresh.setPublicAccess('viewers');
    fresh.set({ persona: { kind: 'anon', role: 'viewers' } });
    const simViewer = fresh.simulate();
    assert.deepEqual(simViewer.tables.get('Projets').removedRows, [2]);
    assert.deepEqual(simViewer.tables.get('Projets').hiddenColumns, ['Salaire']);
    assert.equal(simViewer.tables.get('Projets').table.create, 'deny', "public en lecture : la simulation refuse l'ajout, comme Grist");

    // 3. Public en modification : le visiteur est un éditeur sans compte ; les règles posées pour lui s'appliquent encore.
    await lab.share(owner, doc, { 'everyone@getgrist.com': 'editors' });
    await until(read, r => r.status === 200);
    const edited = await read();
    assert.deepEqual(
      edited.json.records.map(r => r.id),
      [1, 3],
      'public en modification : mêmes règles de lecture',
    );
    const created = await until(write, r => r.status === 200);
    assert.equal(created.status, 200, `public en modification : le visiteur ajoute une ligne (${created.status})`);
    fresh.setPublicAccess('editors');
    assert.deepEqual(fresh.state.persona, { kind: 'anon', role: 'editors' });
    assert.notEqual(
      fresh.simulate().tables.get('Projets').table.create,
      'deny',
      "public en modification : la simulation autorise l'ajout, comme Grist",
    );
    // Une règle « pas d'ajout » pour les visiteurs est tenue par Grist, et par la simulation.
    fresh.addChoice({ effect: 'nocreate', scope: 'table', tableId: 'Projets', audience: { kind: 'anon' } });
    await fresh.loadAllRows();
    const second = await validate(fresh, port, { backup: false });
    assert.equal(second.ok, true, second.error);
    await wait(2500);
    assert.notEqual((await write()).status, 200, "règle « pas d'ajout » pour les visiteurs : refusée par Grist");
    assert.equal(fresh.simulate().tables.get('Projets').table.create, 'deny', 'et par la simulation');
  },
);

// La page `partage/` lit le partage comme un visiteur sans compte, dans un cadre en bac à sable, dans un vrai navigateur, contre un vrai Grist : privé, public en lecture, public en
// modification. Le Grist d'essai est en http : le serveur d'essai ajoute son origine à la politique de la page de lecture (test/reel/serveur.mjs).
test(
  'la page de lecture du partage rend privé, public en lecture, public en modification, comme Grist',
  { skip: skip || !chromium, timeout: 180000 },
  async () => {
    const owner = await lab.person(`o-lp-${run}@example.com`);
    const doc = await lab.newDoc(owner, `lecture-partage-${run}`);
    await lab.apply(owner, doc, [['AddTable', 'T', [{ id: 'A', type: 'Text' }]]]);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      // Une page du même serveur (pas about:blank, que Chromium empêche d'ouvrir une adresse locale) joue le rôle de la page du widget : elle crée le cadre en bac à sable et met dans l'ancre de son adresse
      // celle de l'API du document, un identifiant et son origine (c'est ce que fait js/app/public-probe.js). `from` : l'origine à qui le cadre répond.
      await page.goto(`${server.url}/css/app.css`);
      const read = (base, from) =>
        page.evaluate(
          ({ base, src, from }) =>
            new Promise(resolve => {
              const frame = document.createElement('iframe');
              frame.setAttribute('sandbox', 'allow-scripts');
              frame.src = `${src}#${new URLSearchParams({ id: 'x', base, from: from || location.origin })}`;
              const listen = event => {
                if (event.source !== frame.contentWindow || event.data.id !== 'x') return;
                removeEventListener('message', listen);
                frame.remove();
                resolve({ status: event.data.status, access: event.data.access, origin: event.origin });
              };
              addEventListener('message', listen);
              document.body.append(frame);
              setTimeout(() => resolve({ status: -1 }), from ? 3000 : 6000);
            }),
          { base, src: `${server.url}/partage/index.html`, from },
        );
      const base = `${process.env.GRIST_URL}/api/docs/${doc}`;
      const until = async expected => {
        let last;
        for (let i = 0; i < 12; i++) {
          last = await read(base);
          if (last.status === expected) return last;
          await wait(300);
        }
        return last;
      };
      const privateDoc = await until(403);
      assert.equal(privateDoc.status, 403, `document privé : 403 sans compte (${JSON.stringify(privateDoc)})`);
      assert.equal(publicFromAnonymous(privateDoc.status, privateDoc.access).state, 'private');
      await lab.share(owner, doc, { 'everyone@getgrist.com': 'viewers' });
      const viewers = await until(200);
      assert.equal(viewers.access, 'viewers', `public en lecture : 200 avec « viewers » (${JSON.stringify(viewers)})`);
      assert.deepEqual(publicFromAnonymous(viewers.status, viewers.access), { state: 'public', role: 'viewers' });
      await lab.share(owner, doc, { 'everyone@getgrist.com': 'editors' });
      let editors = await read(base);
      for (let i = 0; i < 12 && editors.access !== 'editors'; i++) {
        await wait(300);
        editors = await read(base);
      }
      assert.equal(editors.access, 'editors', `public en modification : 200 avec « editors » (${JSON.stringify(editors)})`);
      assert.deepEqual(publicFromAnonymous(editors.status, editors.access), { state: 'public', role: 'editors' });
      // Une adresse qui n'est pas celle d'un document n'est pas interrogée.
      assert.equal(
        (await read(`${process.env.GRIST_URL}/api/docs/${doc}/tables`)).status,
        0,
        "seule l'adresse d'un document est interrogée",
      );
      // Le cadre répond à l'origine dite par sa page, jamais à '*' : sa réponse arrive de l'origine « null » (bac à sable), et si la page dit une autre origine que la sienne, rien n'arrive.
      assert.equal(editors.origin, 'null', "la réponse vient d'un cadre en bac à sable (origine « null »)");
      assert.equal(
        (await read(base, 'https://autre-origine.example')).status,
        -1,
        "adressée à une autre origine, la réponse n'arrive pas à la page",
      );
      assert.equal((await read(base, 'https://u:p@exemple.fr')).status, -1, "une origine qui n'en est pas une : aucune réponse");
      // Le vrai code de la page du widget (js/app/public-probe.js), de bout en bout : privé, puis public.
      const real = () => page.evaluate(async ({ base }) => (await import('/js/app/public-probe.js')).readPublicAccess(base), { base });
      assert.deepEqual(await real(), { state: 'public', role: 'editors' }, 'readPublicAccess lit « public, éditeurs »');
      await lab.share(owner, doc, { 'everyone@getgrist.com': null });
      let again = await real();
      for (let i = 0; i < 12 && again.state !== 'private'; i++) {
        await wait(300);
        again = await real();
      }
      assert.deepEqual(again, { state: 'private', role: null }, 'readPublicAccess lit « privé » une fois le partage retiré');
    } finally {
      await browser.close();
      server.close();
    }
  },
);
