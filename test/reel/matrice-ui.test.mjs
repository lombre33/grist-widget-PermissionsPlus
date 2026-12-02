// « Qui voit quoi » dans le widget, ouvert par un propriétaire dans un vrai Grist (Playwright) : la grille dit ce que chaque type d'utilisateur obtient de chaque table, des pages et de la
// structure, ce que de vraies personnes obtiennent de Grist le confirme, une case se touche (détail, « Voir comme ce type »), les personnes s'ajoutent en colonnes, l'export copie la grille.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';

const run = newRun();

test(
  "la grille « Qui voit quoi » : tables, pages, structure, détail d'une case, personnes, export, clavier",
  { skip, timeout: 180000 },
  async () => {
    const { owner, stag, rh } = await people(`mx-${run}`, ['owner', 'stag', 'rh']);
    const doc = await lab.newDoc(owner, `matrice-${run}`);
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'Personnes',
        [
          { id: 'Email', type: 'Text' },
          { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: ['RH', 'Stagiaires'] }) },
        ],
      ],
      [
        'AddTable',
        'Projets',
        [
          { id: 'Nom', type: 'Text' },
          { id: 'Salaire', type: 'Numeric' },
        ],
      ],
      ['AddTable', 'Budgets', [{ id: 'Nom', type: 'Text' }]],
      [
        'BulkAddRecord',
        'Personnes',
        [null, null],
        {
          Email: [stag.email, rh.email],
          Groupes: [
            ['L', 'Stagiaires'],
            ['L', 'RH'],
          ],
        },
      ],
      ['BulkAddRecord', 'Projets', [null, null, null], { Nom: ['a', 'b', 'c'], Salaire: [1, 2, 3] }],
    ]);
    await lab.share(owner, doc, { [stag.email]: 'editors', [rh.email]: 'editors' });
    await lab.addPage(owner, doc, 'Budgets', 'record');
    // « Budgets » est fermée à tout le monde sauf aux propriétaires ; la colonne « Salaire » est cachée aux stagiaires.
    const ruled = await lab.apply(owner, doc, [
      ['AddRecord', '_grist_ACLResources', -1, { tableId: '*', colIds: '*' }],
      ['AddRecord', '_grist_ACLResources', -2, { tableId: 'Budgets', colIds: '*' }],
      ['AddRecord', '_grist_ACLResources', -3, { tableId: 'Projets', colIds: 'Salaire' }],
      [
        'AddRecord',
        '_grist_ACLRules',
        null,
        {
          resource: -1,
          rulePos: 1,
          userAttributes: JSON.stringify({ name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' }),
        },
      ],
      ['AddRecord', '_grist_ACLRules', null, { resource: -2, rulePos: 2, aclFormula: 'user.Access == OWNER', permissionsText: '+R' }],
      ['AddRecord', '_grist_ACLRules', null, { resource: -2, rulePos: 3, aclFormula: '', permissionsText: '-R' }],
      [
        'AddRecord',
        '_grist_ACLRules',
        null,
        { resource: -3, rulePos: 4, aclFormula: 'user.Access != OWNER and "Stagiaires" in user.Personne.Groupes', permissionsText: '-RU' },
      ],
    ]);
    assert.equal(ruled.status, 200, ruled.text);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
      const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(process.env.GRIST_URL).origin });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
      const $ = (sel, opts) => page.frameLocator(`iframe[src^="${server.url}"]`).first().locator(sel, opts);
      const shot = async name => {
        if (process.env.PP_SHOTS_DIR) {
          await page.waitForTimeout(400);
          await page.screenshot({ path: `${process.env.PP_SHOTS_DIR}/${name}.png` });
        }
      };
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await dismissPrompts(page);

      assert.equal(await $('#pp-matrix').count(), 0, 'la grille est fermée au départ');
      assert.equal(await $('#pp-open-matrix').getAttribute('aria-expanded'), 'false');
      await $('#pp-open-matrix').click();
      await $('#pp-matrix').waitFor();
      await shot('matrice');
      assert.equal(await $('#pp-open-matrix').getAttribute('aria-expanded'), 'true');
      const head = (await $('#pp-matrix thead th').allInnerTexts()).map(t => t.split('\n')[0]);
      assert.deepEqual(
        head,
        ['Quoi', 'Propriétaires', 'Éditeurs', 'Lecteurs', 'Autres connectés', 'Groupe « RH »', 'Groupe « Stagiaires »'],
        "les types d'utilisateurs en colonnes",
      );
      const cell = async (table, who) =>
        await $(`#pp-matrix tr[data-table="${table}"] button[data-subject="${who}"]`).getAttribute('aria-label');
      assert.equal(await cell('Budgets', 'owner'), 'Propriétaires, table « Budgets » : Modifie');
      assert.equal(await cell('Budgets', 'editors'), 'Éditeurs, table « Budgets » : Rien', 'la règle ferme « Budgets » aux éditeurs');
      assert.equal(await cell('Budgets', 'viewers'), 'Lecteurs, table « Budgets » : Rien');
      assert.equal(await cell('Projets', 'editors'), 'Éditeurs, table « Projets » : Modifie');
      assert.equal(await cell('Projets', 'viewers'), 'Lecteurs, table « Projets » : Lit');
      assert.equal(
        await cell('Projets', 'group:Stagiaires'),
        'Groupe « Stagiaires », table « Projets » : Modifie en partie (1 colonne masquée)',
      );
      assert.equal(await cell('Projets', 'group:RH'), 'Groupe « RH », table « Projets » : Modifie');
      assert.equal(
        await $('#pp-matrix tr[data-table="PermissionsPlus"]').count(),
        0,
        "la table technique n'existe pas encore : pas de ligne",
      );
      // Les pages disparaissent avec leur table.
      const budgetPage = $('#pp-matrix tr[data-page]', { hasText: 'Budgets (record)' });
      assert.match(
        await budgetPage.locator('button[data-subject="editors"]').getAttribute('aria-label'),
        /Éditeurs, page « Budgets \(record\) » : Cachée \(car « Budgets » est fermée\)/,
      );
      assert.match(await budgetPage.locator('button[data-subject="owner"]').getAttribute('aria-label'), /Propriétaires, page .* : Visible/);
      // La structure : ouverte aux éditeurs, jamais aux lecteurs.
      assert.match(
        await $('#pp-matrix tr[data-structure] button[data-subject="editors"]').getAttribute('aria-label'),
        /Éditeurs, structure du document : Ouverte/,
      );
      assert.match(
        await $('#pp-matrix tr[data-structure] button[data-subject="viewers"]').getAttribute('aria-label'),
        /Lecteurs, structure du document : Réservée/,
      );
      assert.match(await $('#pp-matrix-hint').innerText(), /Touchez une case/);

      // Ce que de vraies personnes obtiennent de Grist confirme la grille.
      assert.equal((await lab.records(rh, doc, 'Budgets')).status, 403, 'Grist ferme vraiment « Budgets » aux éditeurs');
      assert.ok('Salaire' in (await lab.records(rh, doc, 'Projets')).json.records[0].fields, 'le groupe RH lit « Salaire »');
      assert.ok(
        !('Salaire' in (await lab.records(stag, doc, 'Projets')).json.records[0].fields),
        'Grist cache vraiment « Salaire » aux stagiaires',
      );

      // Une case se touche : le détail s'écrit dessous, au clavier aussi.
      await $('#pp-matrix tr[data-table="Projets"] button[data-subject="group:Stagiaires"]').focus();
      await page.keyboard.press('Enter');
      await $('#pp-matrix-detail').waitFor();
      assert.match(await $('#pp-matrix-detail h4').innerText(), /Groupe « Stagiaires » · table « Projets »/);
      const lines = await $('#pp-matrix-detail li').allInnerTexts();
      assert.deepEqual(lines, ['Toutes les lignes.', 'Colonne masquée : Salaire.', 'Peut ajouter, modifier et supprimer.']);
      assert.equal(await $('#pp-matrix button[aria-pressed="true"]').count(), 1);
      await page.keyboard.press('Enter');
      await $('#pp-matrix-detail').waitFor({ state: 'detached' });
      await $('#pp-matrix tr[data-table="Projets"] button[data-subject="group:Stagiaires"]').click();

      // Les personnes s'ajoutent en colonnes.
      await $('#pp-matrix-people').check();
      await $(`#pp-matrix thead th[data-subject="person:1"]`).waitFor();
      assert.deepEqual(
        (await $('#pp-matrix thead th').allInnerTexts()).map(t => t.split('\n')[0]).slice(-2),
        [stag.email, rh.email],
        'une colonne par personne de la table des personnes',
      );
      assert.equal(
        await cell('Projets', 'person:1'),
        `${stag.email}, table « Projets » : Modifie en partie (1 colonne masquée)`,
        'la personne du groupe « Stagiaires » subit la règle du groupe',
      );
      assert.equal(await cell('Projets', 'person:2'), `${rh.email}, table « Projets » : Modifie`);
      await $('#pp-matrix-people').uncheck();

      // Mesures d'accessibilité de l'écran.
      await page.mouse.move(5, 5);
      await page.waitForTimeout(500);
      const found = await $('body').evaluate(MEASURE);
      assert.deepEqual(
        found,
        { lowContrast: [], tiny: [], smallTargets: [], noName: [] },
        "la grille respecte les mesures d'accessibilité",
      );

      // L'export copie la grille.
      await $('#pp-matrix-export summary').click();
      await $('#pp-matrix-copy-tsv').click();
      await page.waitForTimeout(600);
      const copied = (await page.evaluate(() => navigator.clipboard.readText())).split('\n');
      assert.equal(copied[0], 'Quoi\tPropriétaires\tÉditeurs\tLecteurs\tAutres connectés\tGroupe « RH »\tGroupe « Stagiaires »');
      assert.ok(copied.includes('Table « Budgets »\tModifie\tRien\tRien\tRien\tRien\tRien'), `une ligne par table : ${copied.join(' / ')}`);
      assert.ok(
        copied.some(l => l.startsWith('Page « Budgets (record) »\tVisible\tCachée (car « Budgets » est fermée)')),
        'une ligne par page',
      );
      assert.ok(copied.at(-1).startsWith('Structure du document\tOuverte\tOuverte\tRéservée'), 'puis la structure');
      assert.ok(
        copied.every(l => l.split('\t').length === 7),
        'sept colonnes partout',
      );
      await $('#pp-matrix-export summary').click();
      await $('#pp-matrix-copy-md').click();
      await page.waitForTimeout(600);
      const md = await page.evaluate(() => navigator.clipboard.readText());
      assert.match(md, /^# Qui voit quoi au \d{4}-\d{2}-\d{2}\n\n\| Quoi \| Propriétaires/);
      assert.match(md, /\| --- \| --- \|/);

      // « Voir comme ce type » : la grille se ferme, le faux Grist montre cette table comme ce groupe la voit.
      await $('#pp-matrix tr[data-table="Projets"] button[data-subject="group:Stagiaires"]').click();
      await $('#pp-matrix-see').click();
      await $('#pp-matrix').waitFor({ state: 'detached' });
      assert.equal(
        await $('button.pc[data-persona="group:Stagiaires"]').getAttribute('aria-checked'),
        'true',
        'on regarde comme le groupe « Stagiaires »',
      );
      await $('section[data-table="Projets"]').waitFor();
      assert.equal(
        await $('section[data-table="Projets"] th[data-col="Salaire"]').count(),
        0,
        'la colonne « Salaire » est cachée dans le faux Grist',
      );

      // Échap ferme la grille.
      await $('#pp-open-matrix').click();
      await $('#pp-matrix').waitFor();
      await $('#pp-matrix-people').focus();
      await page.keyboard.press('Escape');
      await $('#pp-matrix').waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
