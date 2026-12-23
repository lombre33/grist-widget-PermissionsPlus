// Les zones du bas du volet de gauche se replient, et « Rétablir » rend une page cachée, dans un vrai Grist (Playwright) sur un document chargé (sept pages dont des sous-pages, des tables de 60 lignes,
// des règles déjà posées) : un clic sur le titre de « Tables sans page », « Pages cachées » ou « Tables cachées » replie la zone (le compte reste, le pli survit au rechargement, la recherche rouvre tout) ;
// « Rétablir » sur une page dit d'abord les tables qui seront rouvertes et les pages qui reparaissent, ne change rien si on annule, se défait d'un seul « Annuler le dernier », et une fois appliqué
// Grist ouvre vraiment la table et les pages à l'éditeur. Quand une règle de toutes les tables ferme tout, « Rétablir » pose une exception pour la table : la règle reste pour les autres.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, openWidget, people, root, skip } from './aides.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';
import { serve } from './serveur.mjs';

const run = newRun();
// [nom, retrait, table] : « Direction » et « Archives » montrent « Fermee », que les règles ferment aux non-propriétaires ; « Budget » et « Annexes » sont sous « Direction » (toute la branche disparaît) ;
// « Coffre » montre « Secret », fermée aussi ; « Orpheline » n'a aucune page.
const PAGES = [
  ['Accueil', 0, 'Ouverte'],
  ['Direction', 0, 'Fermee'],
  ['Budget', 1, 'Ouverte'],
  ['Annexes', 1, 'Ouverte'],
  ['Archives', 0, 'Fermee'],
  ['Coffre', 0, 'Secret'],
  ['Suivi', 0, 'Ouverte'],
];
const TABLES = ['Ouverte', 'Fermee', 'Secret', 'Orpheline'];

async function seed(owner, editor, name) {
  const doc = await lab.newDoc(owner, name);
  await lab.apply(
    owner,
    doc,
    TABLES.map(id => [
      'AddTable',
      id,
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Montant', type: 'Numeric' },
      ],
    ]),
  );
  const lines = Array.from({ length: 60 }, (_, i) => i);
  await lab.apply(
    owner,
    doc,
    TABLES.map(id => ['BulkAddRecord', id, lines.map(() => null), { Nom: lines.map(i => `ligne ${i}`), Montant: lines.map(i => i * 10) }]),
  );
  // Grist crée une page par table : on les retire toutes (les données restent), puis on pose les pages voulues.
  const views = (await lab.metaTable(owner, doc, '_grist_Views')).filter(v => TABLES.includes(v.name));
  await lab.apply(owner, doc, [['BulkRemoveRecord', '_grist_Views', views.map(v => v.id)]]);
  const made = [];
  for (const [pageName, indentation, table] of PAGES) {
    const { viewRef } = await lab.addPage(owner, doc, table, 'record');
    await lab.apply(owner, doc, [['UpdateRecord', '_grist_Views', viewRef, { name: pageName }]]);
    made.push({ viewRef, indentation });
  }
  const rows = await lab.metaTable(owner, doc, '_grist_Pages');
  await lab.apply(
    owner,
    doc,
    made.map(({ viewRef, indentation }, i) => {
      const row = rows.find(p => p.viewRef === viewRef);
      const fields = { indentation, pagePos: 100 + i };
      return row ? ['UpdateRecord', '_grist_Pages', row.id, fields] : ['AddRecord', '_grist_Pages', null, { viewRef, ...fields }];
    }),
  );
  await lab.share(owner, doc, { [editor.email]: 'editors' });
  await lab.setRules(
    owner,
    doc,
    [
      ['Fermee', '*', 'user.Access != OWNER', '-R'],
      ['Secret', '*', 'user.Access != OWNER', '-R'],
    ],
    null,
  );
  return doc;
}

// Les pages que le vrai Grist montre à `who` dans son volet de gauche.
async function gristSidebar(browser, who, doc) {
  const ctx = await contextAs(browser, who, { width: 1280, height: 900 });
  try {
    const page = await ctx.newPage();
    await page.goto(`${process.env.GRIST_URL}/o/docs/doc/${doc}`);
    await page.locator('.test-tools-raw').waitFor({ timeout: 40000 });
    await dismissPrompts(page);
    await page.waitForTimeout(800);
    return await page.evaluate(() =>
      [...document.querySelectorAll('.test-treeview-itemHeaderWrapper')]
        .filter(w => w.getBoundingClientRect().height > 0)
        .map(w => w.querySelector('.test-docpage-label').textContent),
    );
  } finally {
    await ctx.close();
  }
}

test(
  'zones repliables et « Rétablir » une page cachée : la fenêtre dit les tables rouvertes, annuler ne change rien, appliquer ouvre vraiment la table dans Grist',
  { skip, timeout: 420000 },
  async () => {
    const { owner, editor } = await people(`vz-${run}`, ['owner', 'editor']);
    const doc = await seed(owner, editor, `volet-zones-${run}`);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { ctx, page, $, shot, errors } = await openWidget(browser, { server, doc, who: owner, table: 'Ouverte', land: null });
      const zone = id => $(`.gnav h2.gh[data-zone="${id}"]`);
      const toggle = id => $(`.gnav h2.gh[data-zone="${id}"] button`);
      const count = async id => Number(await $(`.gnav h2.gh[data-zone="${id}"] .cnt`).innerText());
      const hiddenPages = () => $('.gnav li.hid[data-hidden-page] s').allTextContents();
      const treePages = () => $('.gnav ul.tree button.gp .nm').allTextContents();
      const reopen = name => $(`.gnav li.hid[data-hidden-page] button.back[aria-label^="Rétablir la page « ${name} »"]`);
      await $('.gnav li.hid[data-hidden-page]').first().waitFor();

      // Au départ (le rôle Éditeur), les trois zones sont là et ouvertes : cinq pages cachées (la branche de « Direction », « Archives », « Coffre »), deux tables cachées, une table sans page.
      assert.deepEqual(await $('.gnav h2.gh .ghname').allTextContents(), ['Tables sans page', 'Pages cachées', 'Tables cachées']);
      assert.deepEqual((await hiddenPages()).sort(), ['Annexes', 'Archives', 'Budget', 'Coffre', 'Direction']);
      assert.deepEqual([await count('orphans'), await count('pages'), await count('tables')], [1, 5, 2]);
      for (const id of ['orphans', 'pages', 'tables'])
        assert.equal(await toggle(id).getAttribute('aria-expanded'), 'true', `${id} : ouverte`);
      await shot('zones-ouvertes');

      // Replier « Pages cachées » : la liste part, le compte reste, les autres zones ne bougent pas ; la flèche tourne comme celle des pages (mesurée par la classe d'état).
      await toggle('pages').click();
      await $('#pp-zone-pages').waitFor({ state: 'detached' });
      assert.equal(await toggle('pages').getAttribute('aria-expanded'), 'false');
      assert.equal(await count('pages'), 5, 'le compte se lit zone repliée');
      assert.equal(await $('.gnav li.hid[data-hidden-page]').count(), 0);
      assert.equal(await $('#pp-zone-tables').count(), 1, 'les autres zones restent ouvertes');
      assert.equal(await $('#pp-zone-orphans').count(), 1);
      await shot('zone-pages-repliee');

      // Le pli survit au rechargement du widget (Grist le recharge après « Valider ») : le volet se rouvre comme on l'a laissé.
      await page.reload();
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissPrompts(page);
      await zone('pages').waitFor();
      assert.equal(await toggle('pages').getAttribute('aria-expanded'), 'false', 'toujours repliée après le rechargement');
      assert.equal(await toggle('tables').getAttribute('aria-expanded'), 'true');

      // Au clavier : Entrée déplie, Espace replie.
      await toggle('pages').focus();
      await page.keyboard.press('Enter');
      await $('#pp-zone-pages').waitFor();
      await page.keyboard.press('Space');
      await $('#pp-zone-pages').waitFor({ state: 'detached' });
      await page.keyboard.press('Enter');
      await $('#pp-zone-pages').waitFor();

      // Pendant une recherche, une zone repliée reste ouverte (replier cacherait ce qu'on cherche), sa flèche est éteinte et dit pourquoi ; vider le champ rend le pli.
      await toggle('tables').click();
      await $('#pp-zone-tables').waitFor({ state: 'detached' });
      await $('#pp-nav-search').fill('fermee');
      await $('#pp-zone-tables').waitFor();
      assert.equal(await toggle('tables').isDisabled(), true, 'la flèche est éteinte pendant la recherche');
      assert.match(
        await toggle('tables').getAttribute('title'),
        /La recherche montre toutes les zones : videz le champ de recherche pour en replier une/,
      );
      assert.deepEqual(await $('#pp-zone-tables li.hid s').allTextContents(), ['Fermee']);
      await $('#pp-nav-search').fill('');
      await $('#pp-zone-tables').waitFor({ state: 'detached' });
      assert.equal(await toggle('tables').isDisabled(), false);
      await toggle('tables').click();
      await $('#pp-zone-tables').waitFor();

      // « Rétablir » une page cachée : la fenêtre dit les tables rouvertes et les pages qui reparaissent ; annuler ne change rien.
      assert.equal(await $('#pp-validate').isDisabled(), true, 'rien à valider au départ');
      await reopen('Direction').click();
      const dialog = $('#pp-form-modal');
      await dialog.locator('.reopen').waitFor();
      assert.equal(await dialog.locator('h3').innerText(), 'Rétablir la page « Direction »');
      const short = (await dialog.locator('.reopen').innerText()).replace(/ /g, ' ');
      assert.match(
        short,
        /^La rétablir rouvre la table « Fermee » pour les éditeurs\. 3 autres pages reparaissent aussi\. Rien n'est appliqué avant « Valider »\.\s+Détails$/,
        "l'essentiel, puis « Détails » replié",
      );
      await dialog.locator('.reopen summary').click();
      const said = (await dialog.locator('.reopen').innerText()).replace(/ /g, ' ');
      assert.match(said, /La page « Direction » est cachée pour les éditeurs parce que sa table « Fermee » est fermée\./);
      assert.match(said, /La rétablir rouvre cette table pour les éditeurs/);
      assert.deepEqual(await dialog.locator('.reopen-tables li b').allTextContents(), ['Fermee']);
      assert.match(await dialog.locator('.reopen-tables li').innerText(), /règle du document retirée à « Valider »/);
      assert.match(
        said,
        /Reparaîtront aussi : « Budget », « Annexes », « Archives »\./,
        'la branche et la page qui montre la même table, pas « Coffre »',
      );
      assert.doesNotMatch(said, /Coffre/);
      assert.match(said, /Rien n'est appliqué avant « Valider »/);
      assert.equal(await dialog.locator('button.pp-modal-primary').innerText(), 'Rétablir la page');
      await shot('retablir-fenetre');
      await dialog.locator('button.pp-modal-primary').focus();
      await page.waitForTimeout(100);
      const modalFound = await $('#pp-form-modal').evaluate(MEASURE);
      assert.deepEqual(
        Object.entries(modalFound).flatMap(([kind, list]) => list.map(item => `${kind} : ${item}`)),
        [],
        'la fenêtre passe la mesure d’accessibilité',
      );
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.deepEqual((await hiddenPages()).sort(), ['Annexes', 'Archives', 'Budget', 'Coffre', 'Direction'], 'annuler ne change rien');
      assert.equal(await $('#pp-validate').isDisabled(), true, 'rien à valider : aucun brouillon posé');
      assert.equal(await $('#pp-undo').isDisabled(), true, 'rien à annuler');

      // Confirmer : les pages reparaissent dans l'arbre, la page rétablie s'ouvre au centre, la barre du bas dit ce qui a été rouvert, « Valider » compte un changement.
      await reopen('Direction').click();
      await dialog.locator('.reopen').waitFor();
      await dialog.locator('button.pp-modal-primary').click();
      await dialog.waitFor({ state: 'hidden' });
      await $('.gnav ul.tree button.gp .nm', { hasText: 'Direction' }).waitFor();
      const shown = await treePages();
      for (const name of ['Direction', 'Budget', 'Annexes', 'Archives'])
        assert.ok(shown.includes(name), `« ${name} » est de retour dans l'arbre : ${shown}`);
      assert.deepEqual(await hiddenPages(), ['Coffre'], 'seule « Coffre » reste cachée');
      assert.deepEqual(
        [await count('pages'), await count('tables')],
        [1, 1],
        'les comptes suivent : une table rouverte, « Secret » reste fermée',
      );
      assert.equal(await $('.gnav .gp[aria-current="page"] .nm').innerText(), 'Direction', 'la page rétablie est ouverte au centre');
      assert.match(await $('.bot .status').innerText(), /Page « Direction » rétablie : table « Fermee » rouverte\./);
      assert.match(await $('#pp-validate').innerText(), /Valider \(1\)/);
      await shot('retablir-fait');

      // Un seul pas à annuler : tout redevient comme avant, puis « Refaire » rend la page.
      await $('#pp-undo').click();
      await $('.gnav li.hid[data-hidden-page] s', { hasText: 'Direction' }).waitFor();
      assert.deepEqual((await hiddenPages()).sort(), ['Annexes', 'Archives', 'Budget', 'Coffre', 'Direction']);
      assert.equal(await $('#pp-undo').isDisabled(), true, 'un seul geste : plus rien à annuler');
      await $('#pp-redo').click();
      await $('.gnav ul.tree button.gp .nm', { hasText: 'Direction' }).waitFor();
      assert.deepEqual(await hiddenPages(), ['Coffre']);

      // Au clavier, la flèche d'une page garde le focus après le redessin : Entrée replie « Direction », Entrée la déplie (les sous-pages partent, puis reviennent).
      const chevron = $('.gnav li.pg:has(button.gp[title="Direction"]) button.pchev');
      await chevron.focus();
      await page.keyboard.press('Enter');
      await $('.gnav ul.tree button.gp .nm', { hasText: 'Budget' }).waitFor({ state: 'detached' });
      assert.equal(await chevron.evaluate(e => e === document.activeElement), true, 'le focus reste sur la flèche repliée');
      await page.keyboard.press('Enter');
      await $('.gnav ul.tree button.gp .nm', { hasText: 'Budget' }).waitFor();
      assert.equal(await chevron.evaluate(e => e === document.activeElement), true, 'et sur la flèche dépliée');

      // Lisible : texte, contraste et cibles de l'écran avec les zones et les nouveaux boutons.
      await page.mouse.move(5, 5);
      await page.waitForTimeout(500);
      const found = await $('body').evaluate(MEASURE);
      assert.deepEqual(
        Object.entries(found).flatMap(([kind, list]) => list.map(item => `${kind} : ${item}`)),
        [],
        "l'écran passe la mesure d'accessibilité",
      );

      // Valider et appliquer : la règle du document qui fermait « Fermee » est retirée ; Grist ouvre vraiment la table et les pages à l'éditeur.
      assert.equal((await lab.records(editor, doc, 'Fermee')).status, 403, 'avant : Grist ferme la table à l’éditeur');
      assert.deepEqual(
        (await gristSidebar(browser, editor, doc)).filter(n => PAGES.some(p => p[0] === n)),
        ['Accueil', 'Suivi'],
        "avant : l'éditeur ne voit que deux des pages du jeu d'essai",
      );
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      await $('#pp-impact-ack').check();
      await $('#pp-impact-apply:not([disabled])').click();
      await $('.status.good', { hasText: /Appliqué/ }).waitFor({ timeout: 60000 }); // sensible à la casse : « n'est appliqué avant « Valider » » est dans la phrase de la page rétablie
      assert.equal((await lab.records(editor, doc, 'Fermee')).status, 200, 'après : la table est ouverte à l’éditeur');
      assert.equal((await lab.records(editor, doc, 'Secret')).status, 403, 'une autre table fermée reste fermée');
      const real = (await gristSidebar(browser, editor, doc)).filter(n => PAGES.some(p => p[0] === n));
      assert.deepEqual(
        real,
        ['Accueil', 'Direction', 'Budget', 'Annexes', 'Archives', 'Suivi'],
        'après : les pages reparaissent dans le volet de Grist, branche comprise',
      );

      // Le volet du widget montre les mêmes pages, dans le même ordre, que le vrai Grist à l'éditeur.
      await page.reload();
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissPrompts(page);
      await $('.gnav ul.tree button.gp .nm', { hasText: 'Direction' }).waitFor();
      assert.deepEqual(
        (await treePages()).filter(n => PAGES.some(p => p[0] === n)),
        real,
        'le volet du widget et celui de Grist disent la même chose',
      );
      assert.deepEqual(await hiddenPages(), ['Coffre']);
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
      await ctx.close();
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);

test(
  'une règle de toutes les tables ferme tout aux éditeurs : « Rétablir » rouvre la table par une exception, la règle du document reste, Grist suit',
  { skip, timeout: 240000 },
  async () => {
    const { owner, editor } = await people(`vzr-${run}`, ['owner', 'editor']);
    const doc = await seed(owner, editor, `volet-zones-regle-${run}`);
    // Une règle sur toutes les tables, au-dessus des autres : les éditeurs ne lisent plus rien, et aucune règle propre à une table n'est à retirer.
    await lab.setRules(owner, doc, [['*', '*', 'user.Access == EDITOR', '-R']], null);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      // Tout est fermé aux éditeurs : le faux Grist s'ouvre sur « Plus rien n'est visible », sans table (openWidget attendrait une table).
      const { viewRef } = await lab.addWidgetPage(owner, doc, 'Ouverte', `${server.url}/index.html`);
      const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
      const $ = sel => page.frameLocator(`iframe[src^="${server.url}"]`).first().locator(sel);
      await $('.gnav').waitFor({ timeout: 30000 });
      await dismissPrompts(page);
      await $('.gnav li.hid[data-hidden-page]').first().waitFor();
      const hiddenPages = () => $('.gnav li.hid[data-hidden-page] s').allTextContents();
      const before = (await hiddenPages()).sort();
      assert.ok(before.includes('Accueil') && before.includes('Direction'), `toutes les pages sont cachées aux éditeurs : ${before}`);

      // « Rétablir » la page : la fenêtre dit qu'une exception est posée pour la table et que la règle sur tout le document reste.
      await $('.gnav li.hid[data-hidden-page] button.back[aria-label^="Rétablir la page « Direction »"]').click();
      const dialog = $('#pp-form-modal');
      await dialog.locator('.reopen').waitFor();
      assert.equal(await dialog.locator('h3').innerText(), 'Rétablir la page « Direction »');
      await dialog.locator('.reopen summary').click();
      assert.match(
        await dialog.locator('.reopen-tables li').innerText(),
        /exception posée pour cette table : la règle sur tout le document reste/,
      );
      await dialog.locator('button.pp-modal-primary').click();
      await dialog.waitFor({ state: 'hidden' });
      await $('.gnav ul.tree button.gp .nm').filter({ hasText: 'Direction' }).waitFor();
      assert.equal(await $('#pp-validate').isEnabled(), true, 'un brouillon est posé');

      // Valider : Grist accepte la règle de queue ; l'éditeur lit « Fermee » et rien d'autre.
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      assert.equal((await lab.records(editor, doc, 'Fermee')).status, 403, "rien n'est écrit avant « Appliquer »");
      await $('#pp-impact-ack').check(); // rouvrir une table élargit l'accès des éditeurs : « J'ai relu l'accès élargi »
      await $('#pp-impact-apply:not([disabled])').click();
      await $('.status.good', { hasText: 'Appliqué' }).waitFor({ timeout: 60000 });
      await page.waitForTimeout(2500);
      assert.equal((await lab.records(editor, doc, 'Fermee')).status, 200, 'Grist : la table rouverte se lit');
      assert.equal(
        (await lab.records(editor, doc, 'Ouverte')).status,
        403,
        'les autres tables restent fermées par la règle sur tout le document',
      );
      assert.deepEqual(errors, [], 'aucune erreur dans la page');
      await ctx.close();
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
