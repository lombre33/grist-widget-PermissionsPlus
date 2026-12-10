// Le champ de recherche du volet de gauche, dans un vrai Grist (Playwright) : un seul champ filtre à chaque lettre les pages (par leur nom ou leurs tables), les tables sans page,
// les pages cachées et les tables cachées ; il garde le focus pendant la frappe, ne laisse que ce qui correspond, et « Échap » le vide.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, newRun, openWidgetPage, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();

// « Ouverte » a sa page ; « Fermee » aussi, mais les règles la ferment aux éditeurs (page et table cachées pour eux) ; « Orpheline » n'a plus de page.
async function seed(owner, editor) {
  const doc = await lab.newDoc(owner, `volet-recherche-${run}`);
  const tables = ['Ouverte', 'Fermee', 'Orpheline'];
  await lab.apply(
    owner,
    doc,
    tables.map(id => ['AddTable', id, [{ id: 'Nom', type: 'Text' }]]),
  );
  const orphan = (await lab.metaTable(owner, doc, '_grist_Views')).filter(v => v.name === 'Orpheline');
  await lab.apply(owner, doc, [['BulkRemoveRecord', '_grist_Views', orphan.map(v => v.id)]]);
  await lab.share(owner, doc, { [editor.email]: 'editors' });
  await lab.setRules(owner, doc, [['Fermee', '*', 'user.Access != OWNER', '-R']], null);
  return doc;
}

test(
  'la recherche du volet : un champ, à chaque lettre, sur les quatre endroits ; « Échap » rend tout',
  { skip, timeout: 180000 },
  async () => {
    const { owner, editor } = await people(`vr-${run}`, ['owner', 'editor']);
    const doc = await seed(owner, editor);
    const server = await serve(root);
    const { viewRef } = await lab.addWidgetPage(owner, doc, 'Ouverte', `${server.url}/index.html`);
    const browser = await chromium.launch();
    try {
      const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
      const { $, shot, errors } = await openWidgetPage(ctx, { server, doc, viewRef });
      const search = $('#pp-nav-search');
      const zones = () => $('.gnav h2.gh').evaluateAll(els => els.map(e => e.querySelector('.ghname').textContent));
      const pageNames = () => $('.gnav ul.tree button.gp .nm').allTextContents();
      const orphans = () => $('.gnav li[data-raw-only]').evaluateAll(els => els.map(e => e.dataset.rawOnly));
      await $('.gnav li[data-raw-only]').first().waitFor();

      // Au départ, tout est là : les pages du rôle Éditeur, la table sans page, les pages et les tables cachées.
      assert.deepEqual(await orphans(), ['Orpheline']);
      assert.deepEqual(await zones(), ['Tables sans page', 'Pages cachées', 'Tables cachées']);
      assert.ok((await pageNames()).includes('Ouverte'));

      // On tape lettre par lettre : le champ garde le focus et le volet se réduit à ce qui correspond.
      await search.click();
      await search.pressSequentially('orph', { delay: 60 });
      await $('.gnav h2.gh', { hasText: 'Pages cachées' }).waitFor({ state: 'detached' });
      assert.equal(await search.evaluate(e => e === document.activeElement), true, 'le champ garde le focus pendant la frappe');
      assert.equal(await search.inputValue(), 'orph');
      assert.deepEqual(await zones(), ['Tables sans page'], 'seule la zone qui correspond reste');
      assert.deepEqual(await orphans(), ['Orpheline']);
      assert.equal(await $('.gnav ul.tree').count(), 0, "plus aucune page de l'arbre");
      await shot('recherche-table-sans-page');

      // Sans casse ni accents ; les pages cachées et les tables cachées se trouvent de la même façon.
      await search.fill('FERMÉE');
      await $('.gnav h2.gh', { hasText: 'Tables cachées' }).waitFor();
      assert.deepEqual(await zones(), ['Pages cachées', 'Tables cachées']);
      assert.equal(await $('.gnav li[data-raw-only]').count(), 0);

      // Une page se trouve par son nom, ou par la table qu'elle montre (ici, la page du widget montre « Ouverte ») ; les autres zones disparaissent.
      await search.fill('ouv');
      await $('.gnav ul.tree button.gp .nm', { hasText: 'Ouverte' }).waitFor();
      assert.deepEqual((await pageNames()).sort(), ['New page', 'Ouverte']);
      assert.deepEqual(await zones(), []);

      // Rien ne correspond : on le dit.
      await search.fill('zzz');
      await $('.gnav p.none[role="status"]').waitFor();
      assert.match(await $('.gnav p.none[role="status"]').innerText(), /Aucun résultat pour « zzz »/);
      assert.equal(await $('.gnav ul.tree').count(), 0);

      // « Échap » vide le champ : tout revient, et le champ garde le focus.
      await search.press('Escape');
      await $('.gnav li[data-raw-only]').first().waitFor();
      assert.equal(await search.inputValue(), '');
      assert.deepEqual(await zones(), ['Tables sans page', 'Pages cachées', 'Tables cachées']);
      assert.ok((await pageNames()).includes('Ouverte'));
      assert.equal(await search.evaluate(e => e === document.activeElement), true);
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
