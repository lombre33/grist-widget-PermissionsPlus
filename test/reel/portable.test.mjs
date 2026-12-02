// Le widget sur un portable (fenêtre basse, 640 px : la zone du widget n'a que 500 px de haut) dans un vrai Grist : une seule rangée en haut (« Voir en tant que » en liste
// déroulante, « Afficher » en menu), le faux Grist garde sa hauteur quand un panneau s'ouvre (il se glisse à sa droite, un seul à la fois), « Valider » reste à l'écran, Échap ferme.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, seedPeopleAndProjects, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();

test(
  'portable : une rangée en haut, panneau à droite sans écraser le faux Grist, « Valider » visible',
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, rh } = await people(run, ['owner', 'stag', 'rh']);
    const doc = await lab.newDoc(owner, `portable-${run}`);
    await seedPeopleAndProjects(owner, doc, stag, rh);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
      const ctx = await contextAs(browser, owner, { width: 1500, height: 640 });
      const page = await ctx.newPage();
      await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
      const frame = page.frameLocator(`iframe[src^="${server.url}"]`).first();
      const $ = (sel, opts) => frame.locator(sel, opts);
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissPrompts(page);
      const box = async sel => $(sel).first().boundingBox();
      const innerHeight = await frame.locator('body').evaluate(() => window.innerHeight);
      assert.ok(innerHeight < 700, `la zone du widget est basse (${innerHeight} px)`);

      // La barre : une rangée, la liste déroulante à la place des pastilles, « Afficher » en menu.
      await $('#pp-who-select').waitFor();
      assert.equal(await $('.who').isVisible(), false, 'les pastilles cèdent la place à la liste déroulante');
      assert.ok((await box('header.top')).height < 80, 'la barre du haut tient sur une rangée');
      assert.equal(await $('#pp-cols').isVisible(), false, '« Colonnes » et « Données » sont dans le menu « Afficher »');
      await $('#pp-show').click();
      await $('#pp-cols').waitFor();
      assert.equal(await $('#pp-show').getAttribute('aria-expanded'), 'true');
      await page.keyboard.press('Escape');
      await $('#pp-cols').waitFor({ state: 'hidden' });

      // « Voir en tant que » par la liste : les groupes arrivent avec la table des personnes.
      await $('#pp-users').click();
      await $('#pp-existing-table').selectOption('Personnes');
      await $('#pp-existing-col').selectOption('Email');
      await $('button', { hasText: 'Relier cette table' }).click();
      await $('#pp-who-select optgroup[label="Groupes"] option[value="group:Stagiaires"]').waitFor({ state: 'attached' });
      const labels = await $('#pp-who-select optgroup').evaluateAll(list => list.map(g => g.label));
      assert.deepEqual(labels, ['Rôles', 'Connectés', 'Groupes']);
      await $('#pp-who-select').selectOption('group:Stagiaires');
      await $('.gtag', { hasText: 'Vue du groupe Stagiaires' }).waitFor();

      // Le panneau « Types d'utilisateurs » est à droite ; « Règles d'accès » le remplace (un seul à la fois).
      const bare = await box('.gwin');
      assert.ok(await $('.drawer .up').isVisible(), "les types d'utilisateurs s'ouvrent à droite du faux Grist");
      await $('#pp-open-rules').click();
      await $('.drawer .rp').waitFor();
      assert.equal(await $('.up').count(), 0, 'un seul panneau à la fois');
      const withDrawer = await box('.gwin');
      assert.equal(withDrawer.height, bare.height, "le faux Grist garde sa hauteur quand le panneau s'ouvre");
      assert.ok(withDrawer.height >= 300, `le faux Grist a de la place (${Math.round(withDrawer.height)} px)`);
      const drawerBox = await box('.drawer');
      assert.ok(
        drawerBox.x >= withDrawer.x + withDrawer.width - 1,
        `le panneau est à droite, il ne recouvre pas le faux Grist (${JSON.stringify({ drawerBox, withDrawer })})`,
      );

      // « Valider » reste dans la fenêtre, panneau ouvert ; la barre du bas colle au bas de la zone.
      const validate = await box('#pp-validate');
      const zone = await page.locator(`iframe[src^="${server.url}"]`).first().boundingBox();
      assert.ok(
        validate.y >= zone.y && validate.y + validate.height <= zone.y + zone.height + 1,
        `« Valider » est dans la zone du widget (${JSON.stringify({ validate, zone })})`,
      );
      // Échap referme le panneau.
      await $('#pp-open-rules').focus();
      await page.keyboard.press('Escape');
      await $('.drawer').waitFor({ state: 'detached' });
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
