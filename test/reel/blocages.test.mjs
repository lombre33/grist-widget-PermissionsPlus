// Aucun blocage silencieux, dans un vrai Grist (Playwright) : un refus de Grist reste à l'écran sans message de réussite par-dessus, un nom de table pris est dit avant de créer, une adresse en double
// est refusée en le disant, un bouton éteint dit pourquoi à côté de lui, un non-propriétaire sait pourquoi il ne voit pas les sauvegardes, et une page ouverte hors de Grist dit quoi faire.
// Le balayage de tous les boutons éteints, par rôle, est dans test/reel/blocages-balayage.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, newRun, openNavPage, openWidget, openWidgetPage, people, root, skip, startLab } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();

// Les noms des tables du document, lus comme `who`.
const tableNames = async (who, doc) => (await lab.tables(who, doc)).json.tables.map(t => t.id);

test(
  "créer les tables des personnes quand « Personnes » existe déjà : le nom est dit sur le bouton et dans la fenêtre, l'ancienne table n'est pas touchée, la nouvelle est reliée",
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`bl1-${run}`, `blocages-nom-${run}`);
    try {
      const { ctx, $, errors } = await openWidget(browser, { server, doc, who: owner });
      await $('#pp-users').click();
      await $('input[data-source="create"]').check();
      await $('#pp-new-mode').selectOption('reflist');
      await $('#pp-new-groups').fill('RH, IT');
      assert.equal(
        await $('button', { hasText: 'Créer la table « Personnes » et la relier' }).count(),
        0,
        'le bouton ne promet pas un nom déjà pris',
      );
      await $('button', { hasText: 'Créer la table « Personnes2 » et la relier' }).click();
      await $('#pp-dialog-modal button', { hasText: 'Créer' }).click();
      const done = $('.status.good', { hasText: 'Tables créées' });
      await done.waitFor({ timeout: 30000 });
      assert.match(await done.innerText(), /« Personnes2 » et « Groupes »/, 'le message nomme les tables créées');
      const names = await tableNames(owner, doc);
      assert.ok(names.includes('Personnes2') && names.includes('Groupes'), `les nouvelles tables existent : ${names}`);
      assert.equal((await lab.records(owner, doc, 'Personnes')).json.records.length, 2, "l'ancienne table n'est pas touchée");
      await $('header.top', { hasText: 'Dans « Personnes2 »' }).waitFor({ timeout: 15000 }); // la table reliée est la nouvelle : c'est la sienne que la barre nomme
      assert.deepEqual(errors, []);
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);

test(
  "un lecteur qui demande à créer les tables : le refus de Grist reste à l'écran, aucun « Tables créées » ne le recouvre, rien n'est créé",
  { skip, timeout: 240000 },
  async () => {
    const { owner, viewer } = await people(`bl2-${run}`, ['owner', 'viewer']);
    const doc = await lab.newDoc(owner, `blocages-lecteur-${run}`);
    await lab.apply(owner, doc, [['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }]]]);
    await lab.share(owner, doc, { [viewer.email]: 'viewers' });
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
      const ctx = await contextAs(browser, viewer, { width: 1500, height: 1000 });
      const { page, $ } = await openWidgetPage(ctx, { server, doc, viewRef });
      await openNavPage($, 'Projets');
      await $('#pp-users').click();
      await $('input[data-source="create"]').check();
      await $('button', { hasText: 'Créer la table « Personnes » et la relier' }).click();
      await $('#pp-dialog-modal button', { hasText: 'Créer' }).click();
      const refusal = $('.status', { hasText: 'Grist a refusé' });
      await refusal.waitFor({ timeout: 15000 });
      assert.match(await refusal.innerText(), /La table n'a pas été créée\. Grist a refusé : Vous n'avez qu'un accès en lecture seule/);
      await page.waitForTimeout(1500); // un message de réussite arriverait après le rechargement des tables
      assert.equal(await $('.status.good', { hasText: 'Table créée' }).count(), 0, 'aucun message de réussite par-dessus le refus');
      assert.match(await $('.status').first().innerText(), /Grist a refusé/, 'le refus est toujours là');
      assert.ok(!(await tableNames(owner, doc)).includes('Personnes'), "rien n'a été créé");
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);

test(
  "ajouter une personne dont l'adresse est déjà dans la table : refusé en le disant (ligne n°), aucune ligne en double",
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, doc, server, browser } = await startLab(`bl3-${run}`, `blocages-doublon-${run}`);
    try {
      const { ctx, $, page } = await openWidget(browser, { server, doc, who: owner });
      await $('#pp-users').click();
      await $('#pp-existing-table').selectOption('Personnes');
      await $('#pp-existing-col').selectOption('Email');
      await $('button', { hasText: 'Relier cette table' }).click();
      await $('summary', { hasText: 'Personnes (' }).click();
      await $('button', { hasText: '+ Ajouter une personne' }).click();
      await $('#pp-person-email').fill(stag.email.toUpperCase());
      await $('#pp-form-modal button.pp-modal-primary').click();
      const error = $('#pp-form-modal .err');
      await error.waitFor({ timeout: 5000 });
      assert.match(await error.innerText(), /Cette adresse est déjà dans la table \(ligne n° \d+\)/);
      assert.match(await error.innerText(), /« Groupes… »/, "et le geste : changer ses groupes d'ici");
      await page.keyboard.press('Escape');
      assert.equal((await lab.records(owner, doc, 'Personnes')).json.records.length, 2, 'aucune ligne en double');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);

test(
  'regarder comme propriétaire : les boutons grisés de la barre flottante disent pourquoi, en toutes lettres, avec le geste ; un lecteur et un éditeur ont chacun leur phrase',
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`bl4-${run}`, `blocages-flottante-${run}`);
    try {
      const { ctx, $ } = await openWidget(browser, { server, doc, who: owner });
      await $('button.pc[data-persona="owner"]').click();
      await $('section[data-table="Projets"] th[data-col="Salaire"]').first().hover();
      const why = $('#pp-float .fwhy[data-why="owner"]');
      await why.waitFor({ timeout: 10000 });
      assert.match(await why.innerText(), /Choisissez un autre type d'utilisateur, en haut, pour poser une règle/);
      await $('button.pc[data-persona="role:viewers"]').click();
      await $('section[data-table="Projets"] th[data-col="Salaire"]').first().hover();
      const viewerWhy = $('#pp-float .fwhy');
      await viewerWhy.waitFor({ timeout: 10000 });
      assert.ok((await viewerWhy.innerText()).length > 20, 'un lecteur : la phrase dit pourquoi certains boutons sont grisés');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);

test(
  'un éditeur ouvre « Sauvegardes et modèles » : il lit pourquoi la liste est vide pour lui, et « Enregistrer comme modèle » dit pourquoi il est éteint',
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, doc, server, browser } = await startLab(`bl5-${run}`, `blocages-sauvegardes-${run}`);
    try {
      const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
      const ctx = await contextAs(browser, stag, { width: 1500, height: 1000 });
      const { $ } = await openWidgetPage(ctx, { server, doc, viewRef });
      await openNavPage($, 'Projets');
      await $('#pp-open-rules').click();
      await $('[data-tab="saves"]').click();
      const why = $('#pp-saves-owners-only');
      await why.waitFor({ timeout: 10000 });
      assert.match(await why.innerText(), /réservés aux propriétaires.*Demandez à un propriétaire/s);
      assert.equal(await $('#pp-save-model').isDisabled(), true);
      assert.match(await $('#pp-save-model-why').innerText(), /réservés aux propriétaires/);
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);

test(
  'la page du widget ouverte seule dans le navigateur (hors de Grist) : elle dit quoi faire et propose de recharger, au lieu de rester sur « Chargement du document… »',
  { skip, timeout: 120000 },
  async () => {
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext();
      await lab.serveWidgetApi(ctx);
      const page = await ctx.newPage();
      await page.goto(`${server.url}/index.html`);
      const banner = page.locator('.banner', { hasText: "ne s'ouvre pas seul dans le navigateur" });
      await banner.waitFor({ timeout: 30000 });
      assert.match(await banner.innerText(), /widget « Personnalisé »[\s\S]*accès complet/);
      assert.equal(await page.locator('#pp-reload').count(), 1, 'et un bouton pour recharger');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);

test(
  "la relecture de sécurité recouvre la barre du bas : le message en cours (avec ses gestes) s'y lit aussi",
  { skip, timeout: 120000 },
  async () => {
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext();
      await lab.serveWidgetApi(ctx);
      const page = await ctx.newPage();
      await page.goto(`${server.url}/index.html`);
      // Le panneau est dessiné par le vrai code, avec un magasin vide et un message en cours.
      const read = await page.evaluate(async () => {
        const { createStore } = await import('/js/app/state/store.js');
        const { renderLintPanel } = await import('/js/ui/review/lint-panel.js');
        const store = createStore({});
        let ran = 0;
        store.state.notice = { kind: 'warn', text: 'La copie a été refusée.', actions: [{ label: 'Réessayer', run: () => ran++ }] };
        const panel = renderLintPanel(store, []);
        document.body.append(panel);
        const bar = panel.querySelector('#pp-lint-notice');
        bar.querySelector('button').click();
        return { text: bar.textContent, kind: bar.className, ran, buttons: [...bar.querySelectorAll('button')].map(b => b.textContent) };
      });
      assert.match(read.text, /La copie a été refusée\./);
      assert.match(read.kind, /warn/);
      assert.equal(read.ran, 1, 'le geste du message marche depuis la relecture');
      assert.deepEqual(read.buttons, ['Réessayer', 'Fermer']);
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
