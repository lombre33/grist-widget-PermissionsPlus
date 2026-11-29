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

    await $('.gsec').first().waitFor({ timeout: 30000 });
    // La visite guidée d'accueil de Grist (nouvel utilisateur) couvre la page : on la ferme.
    for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
    assert.equal(await $('section.gsec').count(), 3, 'Table1, Personnes et Projets sont montrées (données brutes, par défaut)');
    assert.equal(await $('tbody tr').count(), 0, 'par défaut : les tables seulement, ni colonnes ni données');

    // 1. Relier la table des personnes (étape de l'assistant).
    await $('.tabs button').filter({ hasText: 'Personnes' }).click();
    await $('#pp-existing-table').selectOption('Personnes');
    await $('#pp-existing-col').selectOption('Email');
    await $('button', { hasText: 'Relier cette table' }).click();
    await $('#pp-persona').waitFor();
    await $('.tabs button', { hasText: 'Brouillon' }).click();

    // 2. Choisir le type d'utilisateur (le groupe Stagiaires), avec les colonnes puis les données.
    await $('#pp-persona').selectOption('group:Stagiaires');
    await $('#pp-data').check();
    await eventually(() => $('#pp-cols').isChecked(), true, 'les données montrent aussi les colonnes');
    await $('section[data-table="Projets"] tbody tr.row').first().waitFor();
    assert.match(await $('.who').innerText(), /groupe « Stagiaires »/);

    // 3. Un clic sur l'icône « masquer » de la colonne Salaire : la vue change aussitôt, le choix est au brouillon.
    await $('section[data-table="Projets"] th[data-col="Salaire"] .tool[data-effect="hide"]').click();
    await eventually(() => $('section[data-table="Projets"] th.is-hidden[data-col="Salaire"]').count(), 1, 'Salaire barré en fantôme');
    await $('.tabs button', { hasText: 'Brouillon' }).click();
    await eventually(() => $('.item.draft', { hasText: 'Masquer la colonne « Salaire »' }).count(), 1, 'le choix est au brouillon');
    await $('#pp-ghost').uncheck();
    await eventually(() => $('section[data-table="Projets"] th', { hasText: 'Salaire' }).count(), 0, 'Salaire absent sans fantômes');
    await $('#pp-ghost').check();
    // Un deuxième clic annule.
    await $('section[data-table="Projets"] th[data-col="Salaire"] .tool[data-effect="hide"]').click();
    await eventually(() => $('section[data-table="Projets"] th.is-hidden[data-col="Salaire"]').count(), 0, 'le deuxième clic rétablit Salaire');
    await $('section[data-table="Projets"] th[data-col="Salaire"] .tool[data-effect="hide"]').click();
    await eventually(() => $('section[data-table="Projets"] th.is-hidden[data-col="Salaire"]').count(), 1);

    // 4. Les pages : le volet de gauche, comme dans Grist.
    await $('.navitem', { hasText: 'Projets' }).first().click();
    await $('.pagetitle', { hasText: 'Projets' }).waitFor();
    await eventually(() => $('section[data-table="Projets"] th.is-hidden[data-col="Salaire"]').count(), 1, 'la page montre aussi Salaire barré');
    await $('.navitem', { hasText: 'Données brutes' }).click();
    await $('section[data-table="Projets"]').waitFor();

    // 5. Un clic sur une cellule, puis l'icône « masquer » : toutes les lignes dont le statut est « Secret ».
    await $('section[data-table="Projets"] td.cell', { hasText: 'Secret' }).click();
    await $('section[data-table="Projets"] .cellbar .tool[data-effect="hide"]').click();
    await eventually(() => $('section[data-table="Projets"] tr.is-removed').count(), 1, 'la ligne Secret est barrée pour le stagiaire');
    await eventually(() => $('section[data-table="Projets"] .rulechip', { hasText: 'Secret' }).count(), 1, 'la règle de lignes est dite en pastille');
    // Une icône de ligne : empêcher de modifier la ligne 1.
    await $('section[data-table="Projets"] tr[data-row="1"] td.rn').hover();
    await $('section[data-table="Projets"] tr[data-row="1"] .tool[data-effect="noupdate"]').click();
    await eventually(() => $('section[data-table="Projets"] tr[data-row="1"] .tool.is-draft[data-effect="noupdate"]').count(), 1, 'l\'icône de la ligne est allumée');
    await $('section[data-table="Projets"] tr[data-row="1"] td.rn').hover();
    await $('section[data-table="Projets"] tr[data-row="1"] .tool[data-effect="noupdate"]').click();
    await eventually(() => $('section[data-table="Projets"] tr[data-row="1"] .tool.is-draft').count(), 0, 'le deuxième clic annule');

    // 6. Le brouillon s'enregistre tout seul : on recharge la page, il revient.
    const stored = await frame().locator('body').evaluate(() => Object.keys(window.localStorage).filter(k => k.startsWith('pp.') && k.endsWith('.draft')).length);
    assert.equal(stored, 1, 'le brouillon est enregistré dans le navigateur');
    await page.reload();
    await $('.gsec').first().waitFor({ timeout: 30000 });
    await $('.banner', { hasText: 'Brouillon retrouvé' }).waitFor();
    await eventually(() => $('#pp-persona').evaluate(s => s.value), 'group:Stagiaires', 'on retrouve le type d\'utilisateur regardé');
    await $('.tabs button', { hasText: 'Brouillon' }).click();
    await eventually(() => $('.item.draft', { hasText: 'Masquer la colonne « Salaire »' }).count(), 1, 'le brouillon est revenu après rechargement');

    // 7. Valider : avec sauvegarde.
    await $('button', { hasText: 'Valider et appliquer' }).click();
    await frame().locator('#pp-dialog-modal button', { hasText: 'Appliquer avec sauvegarde' }).click();
    await page.waitForTimeout(4000);
    await $('.banner.good').waitFor({ timeout: 30000 });

    // Ce que Grist rend vraiment.
    const asStag = await lab.records(stag, doc, 'Projets');
    assert.deepEqual(asStag.json.records.map(r => r.id), [1]);
    assert.ok(!('Salaire' in asStag.json.records[0].fields));
    assert.deepEqual((await lab.records(rh, doc, 'Projets')).json.records.map(r => r.id), [1, 2]);

    // 8. Revenir à la sauvegarde.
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
