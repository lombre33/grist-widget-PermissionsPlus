// Le panneau « Règles d'accès » dans un vrai Grist (1.7.22) : le tableau de Grist (colonnes, condition en code, droits R U C D, état), une phrase sous la condition (même pour
// « groupe A ou groupe B »), et le décompte de l'en-tête (« 1 nouvelle ») qui ne garde que les règles de cet état.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();
const OR_RULE = 'user.acl.Groupe=="programmes innovationS" or user.acl.Groupe=="carnot"';

async function seed(owner, stag) {
  const doc = await lab.newDoc(owner, `regles-panneau-${run}`);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'ACL',
      [
        { id: 'email', type: 'Text' },
        { id: 'Groupe', type: 'Text' },
      ],
    ],
    [
      'AddTable',
      'Data_Support',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Budget', type: 'Numeric' },
      ],
    ],
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Service', type: 'Text' },
      ],
    ],
    ['BulkAddRecord', 'ACL', [null, null], { email: [stag.email, owner.email], Groupe: ['carnot', 'programmes innovationS'] }],
    ['BulkAddRecord', 'Projets', [null, null], { Nom: ['A', 'B'], Service: ['RH', 'IT'] }],
    ['AddRecord', '_grist_ACLResources', -1, { tableId: '*', colIds: '*' }],
    ['AddRecord', '_grist_ACLResources', -2, { tableId: 'Data_Support', colIds: '*' }],
    ['AddRecord', '_grist_ACLResources', -3, { tableId: 'Data_Support', colIds: 'Budget' }],
    [
      'AddRecord',
      '_grist_ACLRules',
      null,
      { resource: -1, rulePos: 1, userAttributes: JSON.stringify({ name: 'acl', tableId: 'ACL', lookupColId: 'email', charId: 'Email' }) },
    ],
    [
      'AddRecord',
      '_grist_ACLRules',
      null,
      { resource: -2, rulePos: 2, aclFormula: OR_RULE, permissionsText: '+RUC-D', memo: 'pas de suppression' },
    ],
    ['AddRecord', '_grist_ACLRules', null, { resource: -2, rulePos: 3, aclFormula: 'user.Access == OWNER', permissionsText: '+CRUD' }],
    ['AddRecord', '_grist_ACLRules', null, { resource: -3, rulePos: 4, aclFormula: 'user.Access != OWNER', permissionsText: '-R' }],
  ]);
  await lab.share(owner, doc, { [stag.email]: 'editors' });
  return doc;
}

test(
  'panneau des règles : tableau de Grist, phrase sous la condition, clic sur « 1 nouvelle » pour ne relire que les nouvelles',
  { skip: skip || !chromium, timeout: 240000 },
  async () => {
    const { owner, stag } = await people(`rp-${run}`, ['owner', 'stag']);
    const doc = await seed(owner, stag);
    const server = await serve(root);
    try {
      const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
      const browser = await chromium.launch();
      try {
        const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
        const page = await ctx.newPage();
        await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
        const frame = page.frameLocator(`iframe[src^="${server.url}"]`).first();
        const $ = (selector, options) => frame.locator(selector, options);
        await $('section.wg').first().waitFor({ timeout: 40000 });
        await dismissPrompts(page);

        // Une règle nouvelle : cacher la colonne Service à l'éditeur regardé.
        const header = $('section[data-table="Projets"] th[data-col="Service"]');
        await header.hover();
        await $('#pp-float .fb[data-effect="hide"]').click();
        await $('#pp-open-rules').click();
        await $('#pp-rules').waitFor();

        // 1. Le tableau de Grist : colonnes, condition en code, droits en lettres, côte à côte (rien ne s'empile).
        const heads = await $('#pp-rules .rh:not(.attrs-h)').first().innerText();
        assert.match(heads, /Colonnes/i);
        assert.match(heads, /Condition/i);
        assert.match(heads, /Droits/i);
        const row = $('#pp-rules .rr[data-status="keep"]', { has: $('code.fx', { hasText: 'carnot' }) }).first();
        await row.waitFor();
        assert.equal(
          (await row.locator('code.fx').innerText()).replace(/\s+/g, ' '),
          OR_RULE,
          'la condition est écrite telle que Grist la lit, sans la déplier',
        );
        assert.deepEqual(await row.locator('.rt-chip').allInnerTexts(), ['R', 'U', 'C', 'D'], 'les lettres de Grist');
        assert.deepEqual(
          await row
            .locator('.rt-chip')
            .evaluateAll(chips => chips.map(c => (c.classList.contains('yes') ? 'oui' : c.classList.contains('no') ? 'non' : 'rien'))),
          ['oui', 'oui', 'oui', 'non'],
        );
        const cond = await row.locator('.cond').boundingBox();
        const rights = await row.locator('.rights').boundingBox();
        assert.ok(rights.x > cond.x + 120 && rights.y < cond.y + cond.height, 'les droits sont à droite de la condition, pas dessous');
        const panel = await $('#pp-rules').boundingBox();
        assert.ok(panel.width >= 520, `le volet est assez large pour le tableau : ${panel.width}px`);

        // 2. Une phrase dit la condition « A ou B » : plus de « règle que je ne sais pas expliquer ».
        const said = (await row.locator('.sent').innerText()).replace(/\s+/g, ' ');
        assert.match(said, /^Les personnes du groupe « programmes innovationS » ou du groupe « carnot » ne peuvent pas supprimer/);
        assert.equal(await $('#pp-rules .sent.unk').count(), 0);
        assert.doesNotMatch(await $('#pp-rules').innerText(), /ne sais pas expliquer/);

        // 3. Le décompte est un filtre : « 1 nouvelle » ne garde que la règle posée, un second clic les montre toutes.
        assert.equal((await $('.sum button[data-status="new"]').innerText()).trim(), '1 nouvelle');
        const total = await $('#pp-rules .rr:not(.attr)').count();
        await $('.sum button[data-status="new"]').click();
        await $('#pp-only-status').waitFor();
        assert.equal(await $('.sum button[data-status="new"]').getAttribute('aria-pressed'), 'true');
        assert.equal(await $('#pp-rules .rr:not(.attr)').count(), 1, 'une seule ligne : la nouvelle');
        assert.equal(await $('#pp-rules .rr:not(.attr).st-new').count(), 1);
        assert.equal(await $('#pp-rules .rr.attr').count(), 0, 'les propriétés existantes ne sont pas dites');
        assert.equal(await $('#pp-rules [data-defaults="true"]').count(), 0, 'ni les règles par défaut de Grist');
        assert.match(await $('#pp-only-status').innerText(), /Seulement : 1 nouvelle/);
        await $('#pp-only-status button').click();
        await $('#pp-only-status').waitFor({ state: 'detached' });
        assert.equal(await $('#pp-rules .rr:not(.attr)').count(), total, 'tout est de nouveau affiché');
        await $('.sum button[data-status="keep"]').click();
        await $('.sum button[data-status="keep"][aria-pressed="true"]').waitFor(); // le filtre est posé avant de compter (sans attente, le décompte lit encore l'ancien affichage)
        assert.equal(await $('#pp-rules .rr.st-new').count(), 0, 'les existantes seulement');
        assert.ok((await $('#pp-rules .rr.st-keep').count()) >= 3);

        // 4. Retirer la dernière règle nouvelle pendant le filtre : le filtre se défait, le panneau n'est pas vide.
        await $('.sum button[data-status="keep"]').click();
        await $('.sum button[data-status="new"]').click();
        await $('#pp-rules .rr.st-new button[data-act="Retirer"]').click();
        await $('#pp-only-status').waitFor({ state: 'detached' });
        assert.ok((await $('#pp-rules .rr.st-keep').count()) >= 3, 'les règles du document sont de nouveau là');
        await ctx.close();
      } finally {
        await browser.close();
      }
    } finally {
      server.close();
    }
  },
);
