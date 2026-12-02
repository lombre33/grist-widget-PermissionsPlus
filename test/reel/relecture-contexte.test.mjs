// Le contexte d'un point de la relecture, dans le widget ouvert par un propriétaire dans un vrai Grist (Playwright) : « Les propriétaires ne voient pas toutes les lignes de « Projets » » dit
// quelle règle en est la cause (une phrase, la formule en info-bulle), quelles lignes sont cachées (la condition, le nombre et des exemples quand le widget peut les lire) et un clic
// mène à la règle dans le panneau des règles.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';

const run = newRun();
const ROWS = {
  Nom: ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'],
  Statut: ['Secret', 'Ouvert', 'Secret', 'Ouvert', 'Secret'],
  Budget: [1, 2, 3, 4, 5],
};

// Un document de cinq projets, trois « Secret », avec une règle sur « Projets » : `rec.Statut == "Secret"` et les droits donnés.
async function seed(owner, tag, permissions) {
  const doc = await lab.newDoc(owner, `contexte-${tag}`);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Statut', type: 'Text' },
        { id: 'Budget', type: 'Numeric' },
      ],
    ],
    ['BulkAddRecord', 'Projets', [null, null, null, null, null], ROWS],
  ]);
  const ruled = await lab.apply(owner, doc, [
    ['AddRecord', '_grist_ACLResources', -1, { tableId: 'Projets', colIds: '*' }],
    [
      'AddRecord',
      '_grist_ACLRules',
      null,
      { resource: -1, rulePos: 1, aclFormula: 'rec.Statut == "Secret"', permissionsText: permissions },
    ],
  ]);
  assert.equal(ruled.status, 200, ruled.text);
  return doc;
}

async function open(browser, server, owner, doc) {
  const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
  const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
  const $ = (sel, opts) => page.frameLocator(`iframe[src^="${server.url}"]`).first().locator(sel, opts);
  const shot = async name => {
    if (process.env.PP_SHOTS_DIR) {
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${process.env.PP_SHOTS_DIR}/${name}.png` });
    }
  };
  await $('section.wg').first().waitFor({ timeout: 30000 });
  await dismissPrompts(page);
  return { page, $, shot, errors };
}

test(
  'une règle du document qui cache des lignes aux propriétaires : la règle, le type de lignes, pourquoi on ne les compte pas, un clic vers la règle',
  { skip, timeout: 180000 },
  async () => {
    const { owner } = await people(`cx-${run}`, ['owner']);
    const doc = await seed(owner, `doc-${run}`, '-R');
    assert.deepEqual(
      (await lab.records(owner, doc, 'Projets')).json.records.map(r => r.fields.Nom),
      ['Beta', 'Delta'],
      'Grist cache les lignes « Secret » au propriétaire aussi : le widget, qui lit comme lui, ne les voit pas',
    );
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { $, shot, errors } = await open(browser, server, owner, doc);
      assert.match(await $('#pp-open-lint').innerText(), /Points à vérifier \(1\)/);
      await $('#pp-open-lint').click();
      await $('#pp-lint').waitFor();
      await shot('relecture-contexte');
      assert.match(await $('#pp-lint li.lintpt .ttl').innerText(), /Les propriétaires ne voient pas toutes les lignes de « Projets »/);
      const cause = $('#pp-lint .cx[data-cause]');
      assert.match(
        await cause.innerText(),
        /Règle en cause\s+Tout le monde ne voit pas les lignes de « Projets » où Statut est égal à « Secret »\./,
        'la règle en cause, en une phrase',
      );
      assert.equal(
        await cause.locator('.cx-v').getAttribute('title'),
        'Formule : rec.Statut == "Secret"',
        "la formule est dans l'info-bulle",
      );
      const rows = $('#pp-lint .cx[data-hides="rows"]');
      assert.match(await rows.innerText(), /Lignes cachées\s+celles où Statut est égal à « Secret »/, 'le type de lignes cachées');
      assert.match(
        await rows.innerText(),
        /Grist ne les montre pas non plus à ce widget/,
        'pas de nombre : le widget ne peut pas lire ces lignes',
      );
      assert.equal(await $('#pp-lint [data-act="count-rows"]').count(), 0, "charger les lignes n'apprendrait rien");

      // Les mesures d'accessibilité de l'écran.
      await $('body').evaluate(() => document.activeElement && document.activeElement.blur());
      const found = await $('body').evaluate(MEASURE);
      assert.deepEqual(
        found,
        { lowContrast: [], tiny: [], smallTargets: [], noName: [] },
        "le volet de la relecture avec son contexte respecte les mesures d'accessibilité",
      );

      // Un clic mène à la règle dans le panneau des règles.
      await cause.locator('[data-act="show-rule"]').click();
      await $('#pp-rules').waitFor();
      assert.equal(await $('#pp-lint').count(), 0, 'un seul panneau à la fois : les règles remplacent la relecture');
      const shown = $('#pp-rules .rr.is-shown');
      await shown.waitFor();
      assert.equal(await shown.count(), 1, 'une seule règle est mise en évidence');
      assert.match(
        await shown.innerText(),
        /Tout le monde ne voit pas les lignes de « Projets » où Statut est égal à « Secret »/,
        "c'est la règle en cause",
      );
      assert.equal(await shown.evaluate(el => document.activeElement === el), true, 'le focus y entre');
      await shot('relecture-vers-la-regle');
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);

test(
  'une règle que le brouillon fait cacher aux propriétaires : « Compter les lignes » dit combien et lesquelles',
  { skip, timeout: 180000 },
  async () => {
    const { owner } = await people(`cy-${run}`, ['owner']);
    const doc = await seed(owner, `brouillon-${run}`, '+U'); // la règle ne dit rien de la lecture : rien n'est caché pour l'instant
    assert.equal((await lab.records(owner, doc, 'Projets')).json.records.length, 5, 'les cinq lignes sont lisibles');
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { page, $, errors } = await open(browser, server, owner, doc);
      assert.match(await $('#pp-open-lint').innerText(), /rien à signaler/);
      // Un clic sur l'œil de la règle (non défini → refusé) : le brouillon la fait cacher ces lignes à tout le monde, propriétaires compris.
      await $('#pp-open-rules').click();
      await $('#pp-rules .rr[data-status="keep"] button[data-right="read"]').click();
      await $('#pp-rules .rr[data-status="mod"]').waitFor();
      await $('#pp-open-lint').click();
      await $('#pp-lint').waitFor();
      assert.match(await $('#pp-lint li.lintpt .ttl').innerText(), /Les propriétaires ne voient pas toutes les lignes de « Projets »/);
      const rows = $('#pp-lint .cx[data-hides="rows"]');
      assert.match(await rows.innerText(), /celles où Statut est égal à « Secret »/);
      assert.equal(await $('#pp-lint .cx[data-cause]').locator('.cx-v').getAttribute('title'), 'Formule : rec.Statut == "Secret"');
      assert.doesNotMatch(await rows.innerText(), /non plus à ce widget/, 'les lignes sont toutes lues : on peut les compter');
      await $('#pp-lint [data-act="count-rows"]').click();
      await $('#pp-lint .cx[data-hides="rows"] .cx-n').waitFor();
      assert.match(
        await $('#pp-lint .cx[data-hides="rows"] .cx-n').innerText(),
        /3 sur 5 \(#1 Alpha, #3 Gamma, #5 Epsilon\)/,
        'trois lignes sur cinq, les « Secret »',
      );
      assert.equal(await $('#pp-lint [data-act="count-rows"]').count(), 0, 'une fois comptées, le bouton disparaît');
      assert.equal(
        (await lab.records(owner, doc, 'Projets')).json.records.length,
        5,
        "rien n'est appliqué : Grist montre encore les cinq lignes",
      );
      await page.keyboard.press('Escape');
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
