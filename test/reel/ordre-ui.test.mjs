// L'ordre des règles à l'écran, dans le widget ouvert par un propriétaire dans un vrai Grist (Playwright) : « Règle masquée pour les éditeurs du groupe « RH » » apparaît dans la relecture
// avec les deux règles en cause (celle qui est masquée, celle du dessus qui décide à sa place), chacune avec son lien vers le panneau des règles. Le même cas, côté Grist : ordre.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';

const run = newRun();
const EDITORS = 'user.Access == EDITOR';
const RH = '"RH" in user.Personne.Groupes';

test(
  'une règle du groupe sous « éditeurs : pas de lecture » : le point de la relecture nomme les deux règles, chacune se retrouve dans le panneau',
  { skip, timeout: 180000 },
  async () => {
    const { owner, rh } = await people(`ou-${run}`, ['owner', 'rh']);
    const doc = await lab.newDoc(owner, `ordre-ui-${run}`);
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'Personnes',
        [
          { id: 'Email', type: 'Text' },
          { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: ['RH'] }) },
        ],
      ],
      ['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }]],
      ['AddRecord', 'Personnes', null, { Email: rh.email, Groupes: ['L', 'RH'] }],
      ['AddRecord', '_grist_ACLResources', -1, { tableId: '*', colIds: '*' }],
      ['AddRecord', '_grist_ACLResources', -2, { tableId: 'Projets', colIds: '*' }],
      ['AddRecord', '_grist_ACLResources', -3, { tableId: 'Personnes', colIds: '*' }],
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
      [
        'AddRecord',
        '_grist_ACLRules',
        null,
        { resource: -2, rulePos: 2, aclFormula: EDITORS, permissionsText: '-R', memo: 'les éditeurs ne lisent pas' },
      ],
      ['AddRecord', '_grist_ACLRules', null, { resource: -2, rulePos: 3, aclFormula: RH, permissionsText: '+R', memo: 'le groupe RH lit' }],
      [
        'AddRecord',
        '_grist_ACLRules',
        null,
        {
          resource: -3,
          rulePos: 4,
          aclFormula: 'user.Access != OWNER',
          permissionsText: '-CRUD',
          memo: 'les personnes : propriétaires seulement',
        },
      ],
    ]);
    await lab.share(owner, doc, { [rh.email]: 'editors' });
    assert.equal(
      (await lab.records(rh, doc, 'Projets')).status,
      403,
      "Grist : l'éditeur du groupe RH est refusé, malgré la règle du groupe",
    );
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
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

      assert.match(
        await $('#pp-open-lint').innerText(),
        /Points à vérifier \(1\)/,
        'un seul point : la règle masquée (la table des personnes est réservée aux propriétaires)',
      );
      await $('#pp-open-lint').click();
      await $('#pp-lint').waitFor();
      await shot('relecture-regle-masquee');
      const point = $('#pp-lint li.lintpt[data-code="shadowed-rule"]');
      assert.equal(await point.count(), 1);
      assert.match(await point.locator('.ttl').innerText(), /Règle masquée pour les éditeurs du groupe « RH » \(« Projets »\)/);
      assert.match(await point.locator('.lvl').innerText(), /À vérifier/);
      assert.match(await point.getAttribute('title'), /placée au-dessus, décide avant/, "le détail est dans l'info-bulle");
      const causes = point.locator('.cx[data-cause]');
      assert.equal(await causes.count(), 2, 'deux règles : la masquée, puis celle du dessus');
      assert.match(await causes.nth(0).innerText(), /^Règle masquée\s+Les personnes du groupe « RH » peuvent voir la table « Projets »\./);
      assert.match(await causes.nth(1).innerText(), /^Règle au-dessus\s+Les éditeurs ne voient pas la table « Projets »\./);
      assert.equal(await causes.nth(0).locator('.cx-v').getAttribute('title'), `Formule : ${RH}`, "la formule est dans l'info-bulle");
      assert.equal(await point.locator('button.fix').count(), 0, 'pas de correctif : le widget ne réordonne pas les règles');

      await $('body').evaluate(() => document.activeElement && document.activeElement.blur());
      assert.deepEqual(
        await $('body').evaluate(MEASURE),
        { lowContrast: [], tiny: [], smallTargets: [], noName: [] },
        "le point et ses deux règles respectent les mesures d'accessibilité de l'écran",
      );

      // Chaque règle se retrouve dans le panneau des règles : la masquée d'abord, puis celle du dessus.
      await causes.nth(0).locator('[data-act="show-rule"]').click();
      const shown = $('#pp-rules .rr.is-shown');
      await shown.waitFor();
      assert.equal(await shown.count(), 1);
      assert.match(await shown.innerText(), /Les personnes du groupe « RH » peuvent voir la table « Projets »/);
      const order = await $('#pp-rules .rr[data-rule]').evaluateAll(rows => rows.map(r => r.innerText.replace(/\s+/g, ' ')));
      const at = text => order.findIndex(t => t.includes(text));
      assert.ok(
        at('Les éditeurs ne voient pas la table « Projets »') >= 0 &&
          at('Les éditeurs ne voient pas la table « Projets »') < at('peuvent voir la table « Projets »'),
        "le panneau montre la règle du dessus avant celle du groupe, dans l'ordre de Grist",
      );
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
