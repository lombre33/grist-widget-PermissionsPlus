// La barre « Limité » sous une table, dans un vrai Grist (Playwright) : une seule ligne qui résume ce qui est caché (« 1 ligne cachée par 1 règle · 1 colonne cachée »), « Tout rétablir » sur la même ligne,
// le détail en phrases au dépliage (une ligne par règle, qu'un clic rétablit) ; le dépliage se garde d'un dessin à l'autre.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookAsStagiaires, newRun, openWidget, skip, startLab } from './aides.mjs';

const run = newRun();

test(
  'la barre « Limité » : un résumé d’une ligne, « Tout rétablir », le détail en phrases au dépliage',
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`bl-${run}`, `barre-limite-${run}`);
    try {
      const { $, errors, shot } = await openWidget(browser, { server, doc, who: owner });
      await lookAsStagiaires($);
      const section = 'section[data-table="Projets"]';
      assert.equal(await $(`${section} .hbar`).count(), 0, 'rien de limité : pas de barre');

      // Une colonne cachée, puis les lignes « Secret » cachées.
      await $(`${section} th[data-col="Salaire"]`).first().hover();
      await $('#pp-float .fb[data-effect="hide"]').click();
      await $(`${section} td.cell`, { hasText: 'Secret' }).click();
      await $('#pp-float .fcap', { hasText: 'Statut' }).waitFor();
      await $('#pp-float .fb[data-effect="hide"]').click();
      const toggle = $(`${section} .hsumbtn`);
      await $(`${section} .hsumbtn .hsum`, { hasText: '1 ligne cachée par 1 règle · 1 colonne cachée' }).waitFor();

      // Une seule ligne, détail fermé : pas de pastille, « Tout rétablir » à côté du résumé.
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(await $(`${section} .hbar .hrow`).count(), 0, 'le détail est fermé');
      const heights = await $(`${section} .hbar`).evaluate(bar => bar.getBoundingClientRect().height);
      assert.ok(heights < 40, `la barre tient sur une ligne (${heights} px)`);
      await $(`${section} .hbar .hall`, { hasText: 'Tout rétablir' }).waitFor();
      assert.match(await toggle.getAttribute('title'), /Cachées quand Statut est égal à « Secret »/, 'le survol dit le détail en phrases');
      await shot('barre-limite-fermee');

      // Le détail : une phrase par règle, une ligne chacune.
      await toggle.click();
      await $(`${section} .hlist .hrow`).first().waitFor();
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      assert.deepEqual(await $(`${section} .hlist .hct`).allInnerTexts(), [
        'Colonne Salaire cachée',
        'Cachées quand Statut est égal à « Secret »',
      ]);
      assert.deepEqual(await $(`${section} .hlist .hn`).allInnerTexts(), ['', '1 ligne'], 'le nombre de lignes est à droite de sa règle');
      await $(`${section} .hlist .hrow`, { hasText: 'Cachées quand' }).hover();
      await $(`${section} .hlist .hrow`, { hasText: 'Cachées quand' }).locator('.hrest .rt').waitFor();
      assert.ok(
        (await $(`${section} .hlist .hrow`, { hasText: 'Cachées quand' })
          .locator('.hrest .rt')
          .evaluate(e => e.getBoundingClientRect().width)) > 20,
        '« Rétablir » se lit au survol de la ligne',
      );
      await shot('barre-limite-ouverte');

      // Un clic sur une phrase rétablit cette règle seulement ; le dépliage reste.
      await $(`${section} .hlist .hrow`, { hasText: 'Colonne Salaire cachée' }).locator('.hrest').click();
      await $(`${section} .hsumbtn .hsum`, { hasText: /^1 ligne cachée par 1 règle$/ }).waitFor();
      assert.equal(await $(`${section} .hsumbtn`).getAttribute('aria-expanded'), 'true', 'le dépliage se garde');
      assert.equal(await $(`${section} .hlist .hrow`).count(), 1);
      assert.equal((await $(`${section} .hbar .hall`).innerText()).trim(), 'Rétablir', 'une seule règle : « Rétablir »');

      // « Tout rétablir » vide la barre.
      await $(`${section} .hbar .hall`).click();
      await $(`${section} .hbar`).waitFor({ state: 'detached' });
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
