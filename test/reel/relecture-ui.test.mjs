// La relecture de sécurité dans le widget, ouvert par un propriétaire dans un vrai Grist (Playwright) : la pastille « Points à vérifier », le volet, le correctif qui va au brouillon.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();

test(
  'la pastille compte les points, le volet les liste, « Réserver aux propriétaires » les règle au brouillon',
  { skip, timeout: 120000 },
  async () => {
    const { owner, rh } = await people(`ru-${run}`, ['owner', 'rh']);
    const doc = await lab.newDoc(owner, `relecture-ui-${run}`);
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'Personnes',
        [
          { id: 'Email', type: 'Text' },
          { id: 'Groupes', type: 'ChoiceList' },
        ],
      ],
      ['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }]],
      ['AddRecord', 'Personnes', null, { Email: rh.email, Groupes: ['L', 'RH'] }],
    ]);
    await lab.share(owner, doc, { [rh.email]: 'editors' });
    const link = JSON.stringify({ name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' });
    const ruled = await lab.apply(owner, doc, [
      ['AddRecord', '_grist_ACLResources', -1, { tableId: '*', colIds: '*' }],
      ['AddRecord', '_grist_ACLResources', -2, { tableId: 'Projets', colIds: '*' }],
      ['AddRecord', '_grist_ACLRules', null, { resource: -1, rulePos: 1, userAttributes: link }],
      ['AddRecord', '_grist_ACLRules', null, { resource: -2, rulePos: 2, aclFormula: 'user.Access == OWNER', permissionsText: '+R' }],
      [
        'AddRecord',
        '_grist_ACLRules',
        null,
        { resource: -2, rulePos: 3, aclFormula: '"RH" in user.Personne.Groupes', permissionsText: '+R' },
      ],
      ['AddRecord', '_grist_ACLRules', null, { resource: -2, rulePos: 4, aclFormula: '', permissionsText: '-R' }],
    ]);
    assert.equal(ruled.status, 200, ruled.text);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
      const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
      const page = await ctx.newPage();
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
        'un point : la table des personnes est ouverte aux éditeurs',
      );
      assert.equal(await $('#pp-open-lint').getAttribute('aria-expanded'), 'false');
      await $('#pp-open-lint').click();
      await $('#pp-lint').waitFor();
      await shot('relecture');
      assert.equal(await $('#pp-lint li.lintpt').count(), 1);
      assert.match(await $('#pp-lint li.lintpt .ttl').innerText(), /Les éditeurs peuvent s'ajouter à un groupe/);
      assert.match(await $('#pp-lint li.lintpt .lvl').innerText(), /Danger/);
      assert.match(await $('#pp-lint li.lintpt').getAttribute('title'), /choisit ses propres droits/, "le détail est dans l'info-bulle");
      assert.match(await $('#pp-lint li.lintpt .sr').innerText(), /choisit ses propres droits/, "et lu par les lecteurs d'écran");

      await $('#pp-lint li.lintpt button.fix').click();
      await $('#pp-lint li.lintpt').waitFor({ state: 'detached' });
      assert.match(await $('#pp-open-lint').innerText(), /rien à signaler/, 'le correctif est au brouillon : plus de point');
      assert.match(await $('#pp-lint').innerText(), /Rien à signaler/);
      assert.match(await $('.bot .status').innerText(), /en attente/, "rien n'est appliqué : un changement en attente");
      assert.equal((await lab.records(rh, doc, 'Personnes')).status, 200, "et Grist n'a pas changé : l'éditeur lit encore la table");
      await $('#pp-undo').click();
      await $('#pp-lint li.lintpt').waitFor();
      assert.match(await $('#pp-open-lint').innerText(), /Points à vérifier \(1\)/, '« Annuler » rend le point');
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
