// Le bouton « Droits de la table » de la barre d'un widget, dans un vrai Grist (Playwright) : un clic garde la barre d'icônes ouverte sans rester sur le titre, et le bouton le dit (enfoncé,
// surligné, infobulle) ; un second clic, ou Échap, la referme, même si la souris reste sur le bouton (le survol du bouton n'ouvre pas la barre : c'est lui qui la commande).
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookAsStagiaires, openWidget, startLab, skip } from './aides.mjs';

test('le bouton « Droits de la table » garde la barre ouverte et dit son état', { skip, timeout: 180000 }, async () => {
  const run = Date.now().toString(36);
  const { owner, doc, server, browser } = await startLab(`dt-${run}`, `droits-table-${run}`);
  try {
    const { page, $, errors } = await openWidget(browser, { server, doc, who: owner });
    await lookAsStagiaires($);
    const button = $('section[data-table="Projets"] .rightsbtn');
    await button.waitFor();
    assert.match(await button.getAttribute('title'), /garde la barre d'icônes ouverte/, "l'infobulle dit ce que fait le bouton");
    assert.equal(await button.getAttribute('aria-pressed'), 'false');

    // Le survol du bouton n'ouvre rien : la barre s'ouvre par le bouton ou par le titre.
    await button.hover();
    await page.waitForTimeout(500);
    assert.equal(await $('#pp-float .fb').count(), 0, 'le survol du bouton n’ouvre pas la barre');

    await button.click();
    await button.and($('.rightsbtn.is-on')).waitFor();
    assert.equal(await button.getAttribute('aria-pressed'), 'true', 'le bouton est enfoncé');
    assert.match(await button.getAttribute('title'), /Refermer la barre/);
    await $('#pp-float .fb[data-effect="hide"]').waitFor();

    // La souris part : la barre reste, c'est ce que le clic a changé.
    await page.mouse.move(5, 5);
    await page.waitForTimeout(700);
    assert.equal(await $('#pp-float .fb[data-effect="hide"]').count(), 1, 'la barre reste ouverte hors du survol');

    // Un second clic referme la barre tout de suite, sans bouger la souris : elle est encore sur le bouton, il ne doit pas sembler inutile.
    await button.hover();
    await button.click();
    await $('#pp-float .fb').first().waitFor({ state: 'detached', timeout: 3000 });
    assert.equal(await button.getAttribute('aria-pressed'), 'false', 'un second clic referme la barre');
    await page.waitForTimeout(500);
    assert.equal(await $('#pp-float .fb').count(), 0, 'elle ne revient pas tant que la souris reste sur le bouton');

    // Le bouton la rouvre, puis Échap la referme.
    await button.click();
    await $('#pp-float .fb[data-effect="hide"]').waitFor();
    await page.keyboard.press('Escape');
    await $('#pp-float .fb').first().waitFor({ state: 'detached', timeout: 3000 });
    assert.equal(await button.getAttribute('aria-pressed'), 'false', 'Échap referme aussi la barre');
    assert.deepEqual(errors, [], 'aucune erreur dans la page');
  } finally {
    await browser.close();
    await server.close?.();
  }
});
