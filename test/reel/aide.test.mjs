// Les liens du widget vers les tutoriels, dans un vrai Grist : le lien est là, il s'ouvre dans un autre onglet (la page personnalisée de Grist le permet) et mène au tutoriel
// du dépôt, servi à côté du widget. Les adresses relatives et leurs ancres sont gardées sans navigateur par test/tuto.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRun, openWidget, skip, startOneTableLab } from './aides.mjs';

const run = newRun();

test("aide : le lien « Tutoriels » du widget s'ouvre dans un autre onglet sur le tutoriel", { skip, timeout: 120000 }, async () => {
  const { owner, doc, server, browser } = await startOneTableLab(`aide-${run}`, `o-aide-${run}@example.com`, {
    table: 'Projets',
    column: 'Nom',
  });
  try {
    const { ctx, $ } = await openWidget(browser, { server, doc, who: owner });

    const help = $('#pp-help');
    assert.equal(await help.getAttribute('href'), 'tuto/index.html');
    assert.equal(await help.getAttribute('target'), '_blank');
    assert.equal(await help.getAttribute('rel'), 'noopener noreferrer');
    // Le volet de réglage de Grist est ouvert à droite du widget : la rangée du haut n'a plus la place du lien, il est dans « Plus ».
    await $('#pp-more').click();
    const [popup] = await Promise.all([ctx.waitForEvent('page', { timeout: 15000 }), help.click()]);
    await popup.waitForLoadState();
    assert.equal(popup.url(), `${server.url}/tuto/index.html`);
    assert.match(await popup.title(), /Tutoriels/);
    assert.equal(await popup.evaluate(() => window.opener), null, "la page ouverte n'a pas de lien vers Grist (opener)");
    await popup.close();

    // Les liens des panneaux : la structure, les types d'utilisateurs.
    await $('#pp-structure').click();
    assert.equal(await $('#pp-structure-panel a.help').getAttribute('href'), 'tuto/permissions.html#pieges');
    await $('#pp-users').click();
    assert.equal(await $('.up a.help').getAttribute('href'), 'tuto/widget.html#qui');
  } finally {
    await browser.close();
    server.close();
  }
});
