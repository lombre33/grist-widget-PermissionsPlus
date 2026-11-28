// Le widget dans un vrai Grist, à la vraie souris (Playwright) : relier la table des personnes, simuler une personne,
// cliquer pour masquer une colonne, valider, puis vérifier ce que Grist rend vraiment à cette personne, et revenir en arrière.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as lab from './reel/lab.mjs';
import { serve } from './reel/serveur.mjs';

const require = createRequire(import.meta.url);
let chromium = null;
try { ({ chromium } = require('playwright')); } catch (e) { /* pas de Playwright : essai sauté */ }
const skip = !lab.enabled() || !chromium;
const run = Date.now().toString(36);
const mail = n => `${n}-${run}@example.com`;
const root = new URL('..', import.meta.url).pathname;

// Réessaie une mesure jusqu'à ce que l'interface (qui se redessine à la prochaine image) soit à jour.
async function eventually(measure, expected, label) {
  let last;
  for (let i = 0; i < 40; i++) {
    last = await measure();
    if (last === expected) return;
    await new Promise(r => setTimeout(r, 150));
  }
  assert.equal(last, expected, label);
}

test('dans Grist : relier, simuler, cliquer, valider, vérifier, revenir', { skip, timeout: 120000 }, async () => {
  const owner = await lab.person(mail('owner'));
  const stag = await lab.person(mail('stag'));
  const rh = await lab.person(mail('rh'));
  const doc = await lab.newDoc(owner, `nav-${run}`);
  await lab.apply(owner, doc, [
    ['AddTable', 'Personnes', [{ id: 'Email', type: 'Text' }, { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: ['RH', 'Stagiaires'] }) }]],
    ['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }, { id: 'Salaire', type: 'Numeric' }, { id: 'Statut', type: 'Text' }]],
    ['BulkAddRecord', 'Personnes', [null, null], { Email: [stag.email, rh.email], Groupes: [['L', 'Stagiaires'], ['L', 'RH']] }],
    ['BulkAddRecord', 'Projets', [null, null], { Nom: ['a', 'b'], Salaire: [10, 20], Statut: ['Ok', 'Secret'] }],
  ]);
  await lab.share(owner, doc, { [stag.email]: 'editors', [rh.email]: 'editors' });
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
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
    const frame = () => page.frameLocator(`iframe[src^="${server.url}"]`).first();
    const $ = (sel, opts) => frame().locator(sel, opts);

    await $('#pp-cards').waitFor({ timeout: 30000 });
    // La visite guidée d'accueil de Grist (nouvel utilisateur) couvre la page : on la ferme.
    for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
    assert.equal(await $('section.card').count(), 3, 'Table1, Personnes et Projets sont montrées');

    // 1. Relier la table des personnes (étape de l'assistant).
    await $('.tabs button').filter({ hasText: 'Personnes' }).click();
    await $('#pp-existing-table').selectOption('Personnes');
    await $('#pp-existing-col').selectOption('Email');
    await $('button', { hasText: 'Relier cette table' }).click();
    await $('#pp-persona').waitFor();

    // 2. Voir en tant que le stagiaire, avec les données.
    await $('.seg button', { hasText: 'Données' }).click();
    const stagId = await $('#pp-persona option').evaluateAll((opts, email) => opts.find(o => o.textContent === email).value, stag.email);
    await $('#pp-persona').selectOption(stagId);

    // 3. Un clic sur la colonne Salaire : le formulaire propose déjà le groupe du stagiaire.
    await $('section[data-table="Projets"] th button', { hasText: 'Salaire' }).click();
    await $('#pp-audience').waitFor();
    assert.match(await $('#pp-audience').evaluate(s => s.options[s.selectedIndex].textContent), /Stagiaires/);
    await frame().locator('.pp-modal-primary').filter({ hasText: 'Ajouter au brouillon' }).click();
    await $('.tabs button', { hasText: 'Brouillon' }).click();
    await eventually(() => $('.item.draft', { hasText: 'Masquer la colonne « Salaire »' }).count(), 1, 'le choix est au brouillon');

    // L'aperçu : Salaire barré en fantôme, puis absent quand on retire les fantômes.
    await eventually(() => $('section[data-table="Projets"] th.is-hidden').count(), 1, 'Salaire barré en fantôme');
    await $('#pp-ghost').uncheck();
    await eventually(() => $('section[data-table="Projets"] th', { hasText: 'Salaire' }).count(), 0, 'Salaire absent sans fantômes');
    await $('#pp-ghost').check();

    // Le niveau « Pages » : les vues du document et ce que la personne en voit (la colonne Salaire est masquée au brouillon).
    await $('.seg button', { hasText: 'Pages' }).click();
    await eventually(() => $('.pagelist .item', { hasText: 'Widget personnalisé' }).count(), 1, 'le widget personnalisé de la page est listé');
    await $('.seg button', { hasText: 'Données' }).click();
    await $('section[data-table="Projets"]').waitFor();

    // 4. Un clic sur une cellule : masquer les lignes dont le statut est « Secret » pour le groupe.
    await $('section[data-table="Projets"] td.cell', { hasText: 'Secret' }).click();
    await $('#pp-audience').waitFor();
    await frame().locator('.pp-modal-primary').filter({ hasText: 'Ajouter au brouillon' }).click();
    await eventually(() => $('section[data-table="Projets"] tr.is-removed').count(), 1, 'la ligne Secret est barrée pour le stagiaire');

    // 5. Valider : avec sauvegarde.
    await $('button', { hasText: 'Valider et appliquer' }).click();
    await frame().locator('#pp-dialog-modal button', { hasText: 'Appliquer avec sauvegarde' }).click();
    await page.waitForTimeout(4000);
    await $('.banner.good').waitFor({ timeout: 30000 });

    // Ce que Grist rend vraiment.
    const asStag = await lab.records(stag, doc, 'Projets');
    assert.deepEqual(asStag.json.records.map(r => r.id), [1]);
    assert.ok(!('Salaire' in asStag.json.records[0].fields));
    assert.deepEqual((await lab.records(rh, doc, 'Projets')).json.records.map(r => r.id), [1, 2]);

    // 6. Revenir à la sauvegarde.
    await $('.tabs button', { hasText: 'Sauvegardes' }).click();
    await $('button', { hasText: 'Revenir à celle-ci' }).first().click();
    await $('button', { hasText: 'Valider et appliquer' }).click();
    await frame().locator('#pp-dialog-modal button', { hasText: 'Appliquer avec sauvegarde' }).click();
    await page.waitForTimeout(4000);
    await $('.banner.good').waitFor({ timeout: 30000 });
    const back = await lab.records(stag, doc, 'Projets');
    assert.deepEqual(back.json.records.map(r => r.id), [1, 2]);
    assert.ok('Salaire' in back.json.records[0].fields);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});
