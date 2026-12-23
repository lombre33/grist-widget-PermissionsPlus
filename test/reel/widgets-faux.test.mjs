// Les widgets personnalisés EXÉCUTÉS dans le faux Grist, comparés à un vrai Grist, pour chaque type d'utilisateur : propriétaire, éditeur d'un groupe, lecteur, personne
// connectée mais absente de la table des personnes, et visiteur sans compte. La sonde (test/reel/sonde/) est ouverte deux fois : par la vraie personne dans le vrai Grist
// (un navigateur connecté comme elle, ou sans compte), et par le propriétaire dans Permissions+, qui regarde le document comme ce type d'utilisateur et lui prête le widget.
// Ce que la sonde reçoit (lignes, colonnes, lecture d'une autre table, réponse à une écriture) doit être pareil. Les adresses sont en https grâce à un faux hôte (sonde.test)
// servi par Playwright : le widget n'exécute que du https. Ces essais n'exécutent que la sonde du dépôt, dans le Grist de test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as lab from './lab.mjs';
import { chromium, root, shareWithEveryone, skip, world } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { serve } from './serveur.mjs';
import { createStore } from '../../js/app/state/store.js';
import { validate } from '../../js/app/actions/apply.js';
import { createPeopleActions, groupCell, linkFor } from '../../js/app/actions/people-setup.js';

const run = Date.now().toString(36);
const SONDE = 'https://sonde.test/index.html';
const MANY = ['Projets', 'Autre', 'Personnes']; // les tables que la sonde « parallèle » lit toutes en même temps
const PP = 'https://pp.test/index.html'; // Permissions+ lui-même, lancé comme widget dans l'aperçu
let ppBase = null; // l'adresse du serveur local qui sert le widget, posée quand il tourne
const FILES = {
  '/index.html': ['text/html; charset=utf-8', 'sonde/index.html'],
  '/sonde.js': ['text/javascript; charset=utf-8', 'sonde/sonde.js'],
};
const clean = r => ({ ids: [...r.ids].sort((a, b) => a - b), fields: r.fields.filter(f => !/^gristHelper_|^manualSort$/.test(f)).sort() });

// Le faux hôte https et le script d'API de Grist, pour tout contexte du navigateur de test.
async function route(ctx) {
  await ctx.route('https://docs.getgrist.com/grist-plugin-api.js', async r => {
    const res = await fetch(`${process.env.GRIST_URL}/grist-plugin-api.js`);
    await r.fulfill({ status: 200, contentType: 'application/javascript', body: await res.text() });
  });
  await ctx.route('https://pp.test/**', async r => {
    const res = await fetch(`${ppBase}${new URL(r.request().url()).pathname}`);
    await r.fulfill({
      status: res.status,
      contentType: res.headers.get('content-type') || 'text/plain',
      headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(await res.arrayBuffer()),
    });
  });
  await ctx.route('https://sonde.test/**', async r => {
    const hit = FILES[new URL(r.request().url()).pathname];
    if (!hit) return r.fulfill({ status: 404, body: 'introuvable' });
    await r.fulfill({ status: 200, contentType: hit[0], body: await readFile(new URL(hit[1], import.meta.url)) });
  });
}
// Réessaie une mesure jusqu'à ce que l'interface (qui se redessine à la prochaine image) soit à jour.
async function eventually(measure, expected, label) {
  let last;
  for (let i = 0; i < 40; i++) {
    last = await measure();
    if (last === expected) return;
    await new Promise(r => setTimeout(r, 150));
  }
  assert.equal(last, expected, label);
}
const login = async (ctx, email) => ctx.addCookies(await lab.browserCookies(email));

test(
  "widgets exécutés : la sonde reçoit, dans le faux Grist, ce qu'elle reçoit dans le vrai, pour chaque type d'utilisateur",
  { skip, timeout: 600000 },
  async t => {
    const { owner, who } = await world(`wf-${run}`);
    const doc = await lab.newDoc(owner, `wfaux-${run}`);
    const port = await restPort(owner, doc);
    await port.apply(createPeopleActions({ mode: 'choice', names: ['RH', 'Stagiaires'] }));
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
      ['AddTable', 'Autre', [{ id: 'Note', type: 'Text' }]],
      ['BulkAddRecord', 'Projets', [null, null, null], { Nom: ['A', 'B', 'C'], Salaire: [1, 2, 3], Statut: ['Ok', 'Secret', 'Ok'] }],
      ['AddRecord', 'Autre', null, { Note: 'n' }],
    ]);
    const store = createStore(port);
    await store.load();
    await store.setLink(linkFor());
    const g = label => store.people().groups.find(x => x.label === label).value;
    const column = store.people().column;
    await port.apply([
      [
        'BulkAddRecord',
        'Personnes',
        [null, null],
        { Email: [who.stag.email, who.rh.email], Groupes: [groupCell(column, [g('Stagiaires')]), groupCell(column, [g('RH')])] },
      ],
    ]);
    await shareWithEveryone(owner, doc, who);
    await store.load();
    await store.setLink(linkFor());
    // Les règles : Salaire caché aux Stagiaires, Statut caché à qui n'est pas RH, la table Autre cachée aux connectés inconnus, les lignes « Secret » cachées aux visiteurs,
    // Nom caché aux lecteurs, et aucun ajout dans Projets pour les Stagiaires.
    for (const c of [
      { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire', audience: { kind: 'group', value: g('Stagiaires') } },
      { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Statut', audience: { kind: 'notgroup', value: g('RH') } },
      { effect: 'hide', scope: 'table', tableId: 'Autre', audience: { kind: 'outsider' } },
      { effect: 'hide', scope: 'rows', tableId: 'Projets', condition: '$Statut == "Secret"', audience: { kind: 'anon' } },
      { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom', audience: { kind: 'role', value: 'viewers' } },
      { effect: 'nocreate', scope: 'table', tableId: 'Projets', audience: { kind: 'group', value: g('Stagiaires') } },
    ])
      store.addChoice(c);
    await store.loadAllRows();
    const applied = await validate(store, port, { backup: false });
    assert.equal(applied.ok, true, applied.error);
    await new Promise(r => setTimeout(r, 2500));

    const pages = {};
    // `SondeParallele` : la sonde lit trois tables d'un coup, comme un widget qui charge ses tables au démarrage.
    for (const [name, query, access] of [
      ['SondeLecture', '', 'read table'],
      ['SondeComplet', '', 'full'],
      ['SondeEcriture', '?write=1', 'full'],
      ['SondeAucun', '', 'none'],
      ['SondeParallele', `?many=${MANY.join(',')}`, 'full'],
    ]) {
      pages[name] = await lab.addWidgetPage(owner, doc, 'Projets', `${SONDE}${query}`, access);
      await lab.apply(owner, doc, [['UpdateRecord', '_grist_Views', pages[name].viewRef, { name }]]);
    }
    const lui = await lab.addWidgetPage(owner, doc, 'Projets', PP, 'full');
    await lab.apply(owner, doc, [['UpdateRecord', '_grist_Views', lui.viewRef, { name: 'PermissionsDansApercu' }]]);

    const server = await serve(root);
    ppBase = server.url;
    const browser = await chromium.launch();
    const open = async email => {
      const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
      if (email) await login(ctx, email);
      await route(ctx);
      return ctx;
    };
    const dismissTour = async page => {
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
      }
    };
    try {
      // ---- Le faux Grist : le propriétaire ouvre Permissions+ et regarde comme chaque type d'utilisateur.
      const { viewRef: ppView } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
      await lab.apply(owner, doc, [['UpdateRecord', '_grist_Views', ppView, { name: 'PermissionsPlus' }]]);
      const ctx = await open(owner.email);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${ppView}`);
      const frame = () => page.frameLocator(`iframe[src^="${server.url}"]`).first();
      const $ = (sel, opts) => frame().locator(sel, opts);
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissTour(page);
      // Le partage public est lu tout seul dans Grist (comme le verrait un visiteur sans compte) : le document est partagé en lecture à tous, la pastille « Visiteurs » apparaît.
      await $('#pp-public[data-source="lu"]', { hasText: 'public · lecture' }).waitFor({ state: 'attached', timeout: 30000 }); // rangée dans « Plus » quand la place manque
      await $('button.pc[data-persona="anon"]').waitFor();
      assert.match(await $('button.pc[data-persona="anon"]').innerText(), /public · lecteurs/);
      assert.match(await $('#pp-public').getAttribute('title'), /lu dans Grist/);
      const widgetFrame = () => frame().frameLocator('iframe.wframe').first();
      const fauxProbe = async (persona, name, { wait = 40000 } = {}) => {
        await $(`button.pc[data-persona="${persona}"]`).click();
        await $('.gnav .gp', { hasText: name }).click();
        await $('.wfr').waitFor();
        if (await $('#pp-widget-stop').count()) await $('#pp-widget-stop').click();
        await $('#pp-widget-run').click();
        const out = widgetFrame().locator('#out[data-done="1"]');
        await out.waitFor({ timeout: wait });
        const seen = JSON.parse(await out.innerText());
        // PP_SHOTS_DIR : une capture de ce que le faux Grist montre (le widget qui tourne, ce qu'il reçoit), pour la relecture.
        if (process.env.PP_SHOTS_DIR) {
          await page.waitForTimeout(400);
          await page.screenshot({ path: `${process.env.PP_SHOTS_DIR}/${name}-${persona.replace(/[^a-z]/gi, '-')}.png` });
        }
        return seen;
      };
      const stop = async () => {
        if (await $('#pp-widget-stop').count()) await $('#pp-widget-stop').click();
      };
      const FAUX = { owner: 'owner', stag: 'group:Stagiaires', rh: 'group:RH', viewer: 'role:viewers', dehors: 'outsider', anon: 'anon' };
      const faux = { complet: {}, ecriture: {}, lecture: {}, parallele: {} };
      // Les trois tables lues d'un coup, tout de suite : aucune ligne n'est encore lue dans le faux Grist (c'est là que la première table lue faisait rendre les autres vides), et
      // les visiteurs sans compte passent en premier, eux à qui une règle cache des lignes (elles ne se connaissent qu'une fois les lignes lues).
      for (const k of ['anon', ...Object.keys(FAUX).filter(x => x !== 'anon')]) {
        faux.parallele[k] = (await fauxProbe(FAUX[k], 'SondeParallele')).many;
        await stop();
      }
      for (const k of Object.keys(FAUX)) {
        faux.complet[k] = await fauxProbe(FAUX[k], 'SondeComplet');
        await stop();
      }
      for (const k of ['owner', 'stag', 'dehors', 'anon']) {
        faux.lecture[k] = await fauxProbe(FAUX[k], 'SondeLecture');
        await stop();
      }
      for (const k of Object.keys(FAUX)) {
        faux.ecriture[k] = await fauxProbe(FAUX[k], 'SondeEcriture');
        await stop();
      }
      t.diagnostic(`faux Grist : ${JSON.stringify(faux)}`);
      assert.deepEqual(errors, [], 'aucune erreur de page');

      // La carte du widget dit en une ligne ce qu'il reçoit, et la ligne se déplie en tableau : une colonne par table, une ligne par colonne reçue, celles que la personne ne lit
      // pas en premier (barrées). « Lit cette table » : une seule table ; accès complet : les autres tables que la personne lit (« Autre » est fermée aux gens de l'extérieur).
      const cardOf = async (persona, name) => {
        await $(`button.pc[data-persona="${persona}"]`).click();
        await $('.gnav .gp', { hasText: name }).click();
        await $('.gnav .gp.is-current', { hasText: name }).waitFor();
        await $('.wfr').waitFor();
        const sum = $('button.wfcols');
        const summary = (await sum.innerText()).replace(/\s+/g, ' ').trim();
        if ((await sum.getAttribute('aria-expanded')) !== 'true') await sum.click();
        await $('.wft').waitFor();
        return {
          summary,
          tables: await $('.wft th .wftn').allInnerTexts(),
          first: await $('.wft tbody tr').first().locator('td').first().getAttribute('class'),
          closed: await $('.wft td.gone').count(),
        };
      };
      const lecture = await cardOf(FAUX.stag, 'SondeLecture');
      assert.match(lecture.summary, /^Reçoit \d+ colonnes? · 2 fermées$/, 'la ligne dit ce que le widget reçoit et ce qui est fermé');
      assert.deepEqual(lecture.tables, ['Projets'], '« lit cette table » : une seule table');
      assert.equal(lecture.first, 'gone', 'les colonnes fermées viennent en premier');
      assert.equal(lecture.closed, 2, 'Salaire et Statut sont fermés aux stagiaires');
      assert.equal(await $('button.wfcols .chev').count(), 1, 'un signe dit que la ligne se déplie et se replie');
      await $('button.wfcols').click();
      assert.equal(await $('button.wfcols').getAttribute('aria-expanded'), 'false');
      assert.equal(await $('.wft').isVisible(), false, 'un clic sur la ligne replie le tableau');
      const complet = await cardOf(FAUX.owner, 'SondeComplet');
      assert.ok(
        complet.tables.length >= 2 && complet.tables[0] === 'Projets' && complet.tables.includes('Autre'),
        `accès complet : ${complet.tables}`,
      );
      assert.match(complet.summary, /^Reçoit \d+ colonnes? de \d+ tables$/);
      const dehors = await cardOf(FAUX.dehors, 'SondeComplet');
      assert.ok(!dehors.tables.includes('Autre'), `« Autre » est fermée à l'extérieur : ${dehors.tables}`);
      assert.deepEqual(errors, [], 'aucune erreur de page');

      // Rien n'a été écrit dans le document par les écritures du widget exécuté.
      const after = await lab.records(owner, doc, 'Projets');
      assert.equal(after.json.records.length, 3, "le widget exécuté dans le faux Grist n'écrit rien dans le document");

      // ---- Le vrai Grist : chaque vraie personne ouvre la même sonde.
      const realProbe = async (email, name, wait = 40000) => {
        const c = await open(email);
        try {
          const p = await c.newPage();
          await p.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${pages[name].viewRef}`);
          const out = p.frameLocator(`iframe[src^="${SONDE}"]`).first().locator('#out[data-done="1"]');
          await dismissTour(p);
          try {
            await out.waitFor({ timeout: wait });
          } catch (e) {
            // Pour comprendre un échec : l'écran et les cadres de la page au moment du délai dépassé (dossier donné par PP_DEBUG_DIR).
            if (process.env.PP_DEBUG_DIR) {
              await p.screenshot({ path: `${process.env.PP_DEBUG_DIR}/${name}-${email || 'anon'}.png` });
              t.diagnostic(
                `cadres : ${p
                  .frames()
                  .map(f => f.url())
                  .join(' | ')}`,
              );
            }
            throw e;
          }
          return JSON.parse(await out.innerText());
        } finally {
          await c.close();
        }
      };
      const EMAIL = {
        owner: owner.email,
        stag: who.stag.email,
        rh: who.rh.email,
        viewer: who.viewer.email,
        dehors: who.dehors.email,
        anon: null,
      };
      // Un visiteur sans compte n'ouvre le document dans un navigateur que si l'instance le permet : le Grist de test par défaut force la connexion (GRIST_FORCE_LOGIN), il
      // renvoie alors vers la page de connexion. Dans ce cas on compare le visiteur à ce que Grist lui rend par l'API, sans navigateur (lignes, colonnes, autre table).
      const anonBrowser = (await fetch(`${process.env.GRIST_URL}/o/docs/`, { redirect: 'manual' })).status === 200;
      t.diagnostic(
        anonBrowser
          ? 'visiteur sans compte : ouvert dans un navigateur, sans compte'
          : "visiteur sans compte : l'instance force la connexion, comparé par l'API (voir GRIST_FORCE_LOGIN)",
      );
      const anonByApi = async name => {
        const rows = await lab.anonymous.get(`/api/docs/${doc}/tables/Projets/records`);
        const other = await lab.anonymous.get(`/api/docs/${doc}/tables/Autre/records`);
        return {
          records: { ids: rows.json.records.map(r => r.id), fields: [...new Set(rows.json.records.flatMap(r => Object.keys(r.fields)))] },
          other: other.status === 200 && name === 'SondeComplet' ? { ok: true, rows: other.json.records.length } : { ok: false },
        }; // « lit la table » : la limite du widget, que l'API ne connaît pas
      };
      const realRead = (k, name) => (k === 'anon' && !anonBrowser ? anonByApi(name) : realProbe(EMAIL[k], name));
      const real = { complet: {}, lecture: {}, ecriture: {}, parallele: {} };
      // Ce que chaque personne reçoit des trois tables lues d'un coup : { table: { ok, ids } }. Sans navigateur (visiteur sans compte) : l'API, qui rend les mêmes lignes.
      const parallelByApi = async () =>
        Object.fromEntries(
          await Promise.all(
            MANY.map(async name => {
              const r = await lab.anonymous.get(`/api/docs/${doc}/tables/${name}/records`);
              return [name, r.status === 200 ? { ok: true, ids: r.json.records.map(x => x.id) } : { ok: false }];
            }),
          ),
        );
      for (const k of Object.keys(EMAIL)) real.complet[k] = await realRead(k, 'SondeComplet');
      for (const k of Object.keys(faux.lecture)) real.lecture[k] = await realRead(k, 'SondeLecture');
      t.diagnostic(`vrai Grist : ${JSON.stringify({ complet: real.complet, lecture: real.lecture })}`);
      for (const k of Object.keys(EMAIL))
        real.parallele[k] = k === 'anon' && !anonBrowser ? await parallelByApi() : (await realProbe(EMAIL[k], 'SondeParallele')).many;
      t.diagnostic(
        `lecture de trois tables d'un coup, faux Grist : ${JSON.stringify(faux.parallele)} ; vrai Grist : ${JSON.stringify(real.parallele)}`,
      );
      // Un widget qui lit toutes ses tables en même temps reçoit, pour chacune, ses lignes (sans les lignes cachées) : jamais une table vide parce qu'une autre se lisait.
      const cleanMany = read =>
        Object.fromEntries(
          Object.entries(read).map(([name, one]) => [name, one.ok ? { ok: true, ids: [...one.ids].sort((a, b) => a - b) } : { ok: false }]),
        );
      for (const k of Object.keys(EMAIL))
        assert.deepEqual(
          cleanMany(faux.parallele[k]),
          cleanMany(real.parallele[k]),
          `${k} : trois tables lues d'un coup, mêmes lignes que dans Grist`,
        );
      assert.ok(
        real.parallele.owner.Projets.ids.length >= 3 && faux.parallele.owner.Projets.ids.length >= 3,
        'le propriétaire reçoit les lignes de chaque table, quelle que soit celle que le faux Grist lisait déjà',
      );

      for (const k of Object.keys(EMAIL)) {
        assert.deepEqual(
          clean(faux.complet[k].records),
          clean(real.complet[k].records),
          `${k} : lignes et colonnes reçues (accès complet)`,
        );
        assert.equal(faux.complet[k].other.ok, real.complet[k].other.ok, `${k} : lecture de l'autre table (accès complet)`);
        if (real.complet[k].other.ok)
          assert.equal(faux.complet[k].other.rows, real.complet[k].other.rows, `${k} : lignes de l'autre table`);
      }
      for (const k of Object.keys(faux.lecture)) {
        assert.deepEqual(
          clean(faux.lecture[k].records),
          clean(real.lecture[k].records),
          `${k} : lignes et colonnes reçues (lecture de la table)`,
        );
        assert.equal(faux.lecture[k].other.ok, false, `${k} : « lit cette table » ne lit pas une autre table (faux Grist)`);
        assert.equal(real.lecture[k].other.ok, false, `${k} : idem (vrai Grist)`);
      }
      // Un widget qui demande plus d'accès que la page n'en donne (« lit la table » demandé, « aucun » accordé) ne reçoit rien, ni dans Grist ni ici ; le faux Grist le dit.
      await assert.rejects(
        () => fauxProbe(FAUX.dehors, 'SondeAucun', { wait: 6000 }),
        /Timeout/,
        "faux Grist : rien reçu quand la page ne donne pas l'accès demandé",
      );
      assert.match(
        await $('.wfr > .fnote.warn').first().innerText(),
        /demande l'accès « .*» mais la page ne lui donne que « .*» : il ne reçoit rien/s,
      );
      await stop();
      await assert.rejects(() => realProbe(who.dehors.email, 'SondeAucun', 6000), /Timeout/, 'vrai Grist : rien reçu non plus');

      // Les écritures (vrai Grist, après toutes les lectures puisqu'elles changent le document).
      const writers = Object.keys(EMAIL).filter(k => k !== 'anon' || anonBrowser);
      for (const k of writers) real.ecriture[k] = await realProbe(EMAIL[k], 'SondeEcriture');
      t.diagnostic(
        `vrai Grist, écritures : ${JSON.stringify(Object.fromEntries(Object.entries(real.ecriture).map(([k, v]) => [k, v.write])))}`,
      );
      t.diagnostic(
        `faux Grist, écritures : ${JSON.stringify(Object.fromEntries(Object.entries(faux.ecriture).map(([k, v]) => [k, v.write])))}`,
      );
      for (const k of writers) {
        assert.equal(
          faux.ecriture[k].write.ok,
          real.ecriture[k].write.ok,
          `${k} : l'écriture du widget est acceptée ou refusée comme dans Grist`,
        );
        if (!real.ecriture[k].write.ok)
          assert.equal(faux.ecriture[k].write.error, real.ecriture[k].write.error, `${k} : même message de refus`);
      }

      // ---- Le cadre vit sa vie : il ne se recharge pas quand la page se redessine, relit quand on change de type d'utilisateur, et disparaît quand on quitte la page.
      await $(`button.pc[data-persona="role:editors"]`).click();
      await $('.gnav .gp', { hasText: 'SondeComplet' }).click();
      await $('#pp-widget-run').click();
      const out = widgetFrame().locator('#out[data-done="1"]');
      await out.waitFor({ timeout: 40000 });
      await $('iframe.wframe').evaluate(el => {
        el.dataset.mark = 'meme-cadre';
      });
      await out.evaluate(el => {
        el.dataset.mark = 'meme-document';
      });
      for (const box of ['#pp-data', '#pp-data']) {
        await $(box).click();
        await page.waitForTimeout(500);
      }
      await page.waitForTimeout(600);
      assert.equal(await $('iframe.wframe[data-mark="meme-cadre"]').count(), 1, 'le cadre est le même après plusieurs dessins de la page');
      assert.equal(
        await widgetFrame().locator('#out[data-mark="meme-document"]').count(),
        1,
        "le widget n'a pas été rechargé (même document dans le cadre)",
      );
      assert.equal(await $('iframe.wframe').count(), 1, 'un seul cadre');
      // Décocher « Colonnes » ne montre plus que les tables : le widget n'a plus d'emplacement, son cadre est détruit ; recocher le relance (nouveau cadre).
      await $('#pp-cols').click();
      await eventually(() => $('iframe.wframe').count(), 0, 'sans emplacement, plus de cadre');
      await $('#pp-cols').click();
      await eventually(() => $('iframe.wframe').count(), 1, 'recoché : le widget repart');
      await widgetFrame().locator('#out[data-done="1"]').waitFor({ timeout: 40000 });
      await widgetFrame()
        .locator('#out')
        .evaluate(el => {
          el.dataset.mark = 'meme-document';
        });
      // Le type d'utilisateur change pendant que le widget tourne : le widget est rechargé (comme une autre personne qui ouvre la page) et reçoit ce que lit ce nouveau type.
      // On attend d'abord que l'ancien document ait disparu (sinon on lirait le résultat du précédent), puis que le nouveau ait fini.
      const reloaded = async () => {
        await eventually(
          () => widgetFrame().locator('#out[data-mark="meme-document"]').count(),
          0,
          "le widget est rechargé : l'ancien document a disparu",
        );
        await widgetFrame().locator('#out[data-done="1"]').waitFor({ timeout: 40000 });
        return JSON.parse(await widgetFrame().locator('#out').innerText());
      };
      await $('button.pc[data-persona="role:viewers"]').click();
      const switched = await reloaded();
      assert.deepEqual(
        clean(switched.records),
        clean(real.complet.viewer.records),
        'le widget a relu : il reçoit maintenant ce que lit un lecteur',
      );
      assert.equal(await $('iframe.wframe').count(), 1, 'un seul cadre');
      // Un widget qui ne lit qu'une fois, au démarrage (la plupart, comme « Suivi Projet InnovationS »), reçoit lui aussi ce que lit le nouveau type : sans rechargement il garderait ce que lisait le précédent.
      await $('.gnav .gp', { hasText: 'SondeParallele' }).click();
      await $('.wfr').waitFor();
      await $('button.pc[data-persona="anon"]').click();
      await $('#pp-widget-run').click();
      await widgetFrame().locator('#out[data-done="1"]').waitFor({ timeout: 40000 });
      assert.deepEqual(
        cleanMany(JSON.parse(await widgetFrame().locator('#out').innerText()).many),
        cleanMany(real.parallele.anon),
        "visiteurs : ce qu'ils lisent dans Grist",
      );
      await widgetFrame()
        .locator('#out')
        .evaluate(el => {
          el.dataset.mark = 'meme-document';
        });
      await $('button.pc[data-persona="owner"]').click();
      assert.deepEqual(
        cleanMany((await reloaded()).many),
        cleanMany(real.parallele.owner),
        "puis le propriétaire, sans arrêter le widget : ce qu'il lit dans Grist (la ligne « Secret » revient)",
      );
      // On quitte la page : le cadre disparaît.
      await $('.gnav .gp', { hasText: 'SondeLecture' }).click();
      await eventually(() => $('.pagetitle', { hasText: 'SondeLecture' }).count(), 1, "on est sur l'autre page");
      await eventually(() => $('iframe.wframe').count(), 0, "le cadre de l'autre page n'existe plus");
      assert.match(
        await $('#pp-widget-run').innerText(),
        /Exécuter ce widget/,
        "le widget de cette page n'a pas été lancé : il attend le geste",
      );
      // ---- Permissions+ lancé dans l'aperçu : il lit les tables système (tables, colonnes, pages, règles) comme dans Grist, sans l'erreur « Table not found "_grist_Tables" ».
      await $('button.pc[data-persona="owner"]').click();
      await $('.gnav .gp', { hasText: 'PermissionsDansApercu' }).click();
      await $('.wfr').waitFor();
      await $('#pp-widget-run').click();
      await widgetFrame().locator('section.wg').first().waitFor({ timeout: 60000 });
      assert.equal(
        await widgetFrame().locator('.banner.warn', { hasText: 'Impossible de lire' }).count(),
        0,
        "Permissions+ lit le document depuis l'aperçu",
      );
      assert.ok((await widgetFrame().locator('section.wg').count()) >= 1, 'il montre les tables du document');
      if (process.env.PP_SHOTS_DIR) await page.screenshot({ path: `${process.env.PP_SHOTS_DIR}/permissions-dans-apercu.png` });
      assert.deepEqual(errors, [], "aucune erreur de page jusqu'au bout");
    } finally {
      await browser.close();
      server.close();
    }
  },
);
