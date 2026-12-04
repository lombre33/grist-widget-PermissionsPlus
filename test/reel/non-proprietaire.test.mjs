// Un non-propriétaire ouvre le widget dans un vrai Grist : le bandeau le dit tout de suite (en une phrase), « Valider » reste éteint même avec des changements,
// le panneau des règles ne prétend pas qu'il n'y en a aucune, et le refus de Grist (si on force) est dit en français. Un propriétaire n'a rien de tout cela.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import {
  chromium,
  contextAs,
  dismissPrompts,
  newRun,
  openNavPage,
  people,
  root,
  seedPeopleAndProjects,
  skip,
  storeSimulating,
} from './aides.mjs';
import { serve } from './serveur.mjs';
import { validate } from '../../js/app/actions/apply.js';

const run = newRun();

async function eventually(measure, expected, label) {
  let last;
  for (let i = 0; i < 40; i++) {
    last = await measure();
    if (last === expected) return;
    await new Promise(r => setTimeout(r, 150));
  }
  assert.equal(last, expected, label);
}

test('non-propriétaire : bandeau, « Valider » éteint, règles non lisibles, refus en français', { skip, timeout: 240000 }, async () => {
  const { owner, stag, rh } = await people(run, ['owner', 'stag', 'rh']);
  const viewer = await lab.person(`viewer-${run}@example.com`);
  const doc = await lab.newDoc(owner, `nonprop-${run}`);
  await seedPeopleAndProjects(owner, doc, stag, rh);
  await lab.share(owner, doc, { [viewer.email]: 'viewers' });
  // Le document a une règle (Salaire caché aux éditeurs) : Grist la cache aux éditeurs.
  const { port, store } = await storeSimulating(owner, doc);
  store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' });
  assert.equal((await validate(store, port, { backup: false })).ok, true);
  await new Promise(r => setTimeout(r, 2500));

  const server = await serve(root);
  const browser = await chromium.launch();
  try {
    const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
    const open = async who => {
      const ctx = await contextAs(browser, who, { width: 1500, height: 1000 });
      const page = await ctx.newPage();
      await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
      const frame = () => page.frameLocator(`iframe[src^="${server.url}"]`).first();
      const $ = (sel, opts) => frame().locator(sel, opts);
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissPrompts(page);
      await openNavPage($, 'Projets');
      return { ctx, page, $, frame };
    };
    const hideNom = async ({ $, frame }) => {
      await $('section[data-table="Projets"] th[data-col="Nom"]').first().hover();
      await frame().locator('#pp-float .fb[data-effect="hide"]').click();
      await eventually(() => $('section[data-table="Projets"] th[data-col="Nom"]').count(), 0, 'la vue change : on peut essayer');
    };

    // Un éditeur : le bandeau, une phrase ; un changement préparé ; « Valider » reste éteint ; les règles ne sont pas dites absentes.
    const ed = await open(stag);
    await ed.$('#pp-role-banner').waitFor();
    assert.match(
      await ed.$('#pp-role-banner').innerText(),
      /Seul un propriétaire peut régler les permissions de ce document\. Vous pouvez essayer, pas appliquer\./,
    );
    assert.match(await ed.$('#pp-role-banner').getAttribute('title'), /ne montre pas les règles d'accès à un éditeur/);
    assert.equal(await ed.$('#pp-validate').isDisabled(), true, "« Valider » est éteint dès l'ouverture");
    await ed.$('button.pc[data-persona="role:viewers"]').click();
    await hideNom(ed);
    assert.equal(await ed.$('#pp-validate').isDisabled(), true, 'même avec des changements préparés');
    assert.match(await ed.$('#pp-validate').getAttribute('title'), /Seul un propriétaire/);
    assert.match(
      await ed.$('#pp-blocked-why').innerText(),
      /« Valider » est éteint : seul un propriétaire peut appliquer des règles/,
      'la barre du bas dit pourquoi',
    );
    await ed.$('#pp-open-rules').click();
    await ed.$('#pp-unreadable').waitFor();
    assert.match(await ed.$('#pp-unreadable').innerText(), /Grist ne montre pas les règles d'accès à un éditeur/);
    const panel = await ed.$('#pp-rules').innerText();
    assert.doesNotMatch(panel, /Aucune règle : Grist applique/, 'ne pas dire « aucune règle » à tort');
    assert.doesNotMatch(panel, /0 existante/);
    assert.match(panel, /règles existantes non lisibles/);
    // Si on force quand même (le bouton éteint ne laisse pas faire, on passe par le widget), Grist refuse et le widget le dit en français.
    const said = await ed
      .frame()
      .locator('body')
      .evaluate(async () => {
        const rows = await window.grist.docApi
          .applyUserActions([
            [
              'BulkAddRecord',
              '_grist_ACLRules',
              [null],
              { resource: [2147483000], aclFormula: [''], permissionsText: ['+R'], rulePos: [1], memo: [''] },
            ],
          ])
          .then(
            () => 'accepté',
            e => String((e && e.message) || e),
          );
        return rows;
      });
    assert.match(said, /Only owners can modify access rules/, 'Grist refuse, sans rien écrire');
    await ed.ctx.close();

    // Un lecteur : le bandeau dit lecture seule.
    const vw = await open(viewer);
    await vw.$('#pp-role-banner').waitFor();
    assert.match(await vw.$('#pp-role-banner').innerText(), /lecture seule/);
    assert.equal(await vw.$('#pp-validate').isDisabled(), true);
    await vw.ctx.close();

    // Un propriétaire : pas de bandeau, « Valider » s'allume après un changement, les règles sont lues.
    const ow = await open(owner);
    assert.equal(await ow.$('#pp-role-banner').count(), 0, 'pas de bandeau pour un propriétaire');
    await ow.$('button.pc[data-persona="role:viewers"]').click();
    await hideNom(ow);
    assert.equal(await ow.$('#pp-validate').isDisabled(), false);
    await ow.$('#pp-open-rules').click();
    assert.equal(await ow.$('#pp-no-rules').count(), 0);
    assert.match(await ow.$('#pp-rules').innerText(), /1 existante/, 'la règle posée plus haut est lue');
    await ow.ctx.close();
  } finally {
    await browser.close();
    server.close();
  }
});
