// Les liens du widget vers les tutoriels, dans un vrai Grist : le lien est là, il s'ouvre dans un autre onglet (la page personnalisée de Grist le permet) et mène au tutoriel
// du dépôt, servi à côté du widget. Les adresses relatives et leurs ancres sont gardées sans navigateur par test/tuto.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as lab from './lab.mjs';
import { serve } from './serveur.mjs';

const require = createRequire(import.meta.url);
let chromium = null;
try { ({ chromium } = require('playwright')); } catch (e) { /* pas de Playwright : essai sauté */ }
const skip = !lab.enabled() || !chromium;
const run = Date.now().toString(36);
const root = new URL('../..', import.meta.url).pathname;

test('aide : le lien « Tutoriels » du widget s\'ouvre dans un autre onglet sur le tutoriel', { skip, timeout: 120000 }, async () => {
  const owner = await lab.person(`o-aide-${run}@example.com`);
  const doc = await lab.newDoc(owner, `aide-${run}`);
  await lab.apply(owner, doc, [['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }]]]);
  const server = await serve(root);
  const browser = await chromium.launch();
  try {
    const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
    await ctx.addCookies((await lab.loginCookies(owner.email)).map(c => { const [name, ...v] = c.split('='); return { name, value: v.join('='), url: process.env.GRIST_URL }; }));
    await ctx.route('https://docs.getgrist.com/grist-plugin-api.js', async route => {
      const r = await fetch(`${process.env.GRIST_URL}/grist-plugin-api.js`);
      await route.fulfill({ status: 200, contentType: 'application/javascript', body: await r.text() });
    });
    const page = await ctx.newPage();
    await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
    const frame = page.frameLocator(`iframe[src^="${server.url}"]`).first();
    await frame.locator('section.wg').first().waitFor({ timeout: 30000 });
    for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }

    const help = frame.locator('#pp-help');
    assert.equal(await help.getAttribute('href'), 'tuto/index.html');
    assert.equal(await help.getAttribute('target'), '_blank');
    assert.equal(await help.getAttribute('rel'), 'noopener noreferrer');
    const [popup] = await Promise.all([ctx.waitForEvent('page', { timeout: 15000 }), help.click()]);
    await popup.waitForLoadState();
    assert.equal(popup.url(), `${server.url}/tuto/index.html`);
    assert.match(await popup.title(), /Tutoriels/);
    assert.equal(await popup.evaluate(() => window.opener), null, 'la page ouverte n\'a pas de lien vers Grist (opener)');
    await popup.close();

    // Les liens des panneaux : la structure, les types d'utilisateurs.
    await frame.locator('#pp-structure').click();
    assert.equal(await frame.locator('#pp-structure-panel a.help').getAttribute('href'), 'tuto/permissions.html#pieges');
    await frame.locator('#pp-users').click();
    assert.equal(await frame.locator('.up a.help').getAttribute('href'), 'tuto/widget.html#qui');
  } finally {
    await browser.close();
    server.close();
  }
});
