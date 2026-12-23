// L'impact avant validation dans le widget, ouvert par un propriétaire dans un vrai Grist (Playwright) : « Valider » ouvre le volet, l'accès élargi se relit (case « J'ai relu »)
// avant d'appliquer, la relecture ne vaut que pour ce qui s'ouvre à ce moment-là, l'export copie le rapport, « Revenir aux règles » et Échap ferment le volet, et tout se fait au clavier.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, newRun, openWidget, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';

const run = newRun();

test(
  "Valider ouvre l'impact : l'accès élargi se relit avant d'appliquer, au clavier, et se relit de nouveau s'il change",
  { skip, timeout: 180000 },
  async () => {
    const { owner, rh } = await people(`iu-${run}`, ['owner', 'rh']);
    const doc = await lab.newDoc(owner, `impact-ui-${run}`);
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'Personnes',
        [
          { id: 'Email', type: 'Text' },
          { id: 'Groupes', type: 'ChoiceList' },
        ],
      ],
      ['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }]],
      ['AddTable', 'Fournisseurs', [{ id: 'Nom', type: 'Text' }]],
      ['AddTable', 'Budgets', [{ id: 'Nom', type: 'Text' }]],
      ['AddRecord', 'Personnes', null, { Email: rh.email, Groupes: ['L', 'RH'] }],
    ]);
    await lab.share(owner, doc, { [rh.email]: 'editors' });
    // Deux tables fermées à tout le monde sauf aux propriétaires, par des règles du document : « Fournisseurs » et « Budgets ».
    await lab.setRules(owner, doc, [
      ['Fournisseurs', '*', 'user.Access == OWNER', '+R'],
      ['Fournisseurs', '*', '', '-R'],
      ['Budgets', '*', 'user.Access == OWNER', '+R'],
      ['Budgets', '*', '', '-R'],
    ]);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { ctx, page, $, shot, errors } = await openWidget(browser, { server, doc, who: owner });

      // Rien à valider : « Valider » est éteint, il n'y a pas de volet.
      assert.equal(await $('#pp-validate').isDisabled(), true);
      assert.equal(await $('#pp-impact').count(), 0);

      // Rétablir « Fournisseurs » pour les éditeurs : un accès s'élargit.
      await $('[data-restore="Fournisseurs"]').click();
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      await shot('impact-ui-ouvre');
      assert.equal(await $('#pp-validate').getAttribute('aria-expanded'), 'true');
      assert.match(await $('#pp-impact h3').innerText(), /Avant de valider/);
      assert.match(
        await $('.imp-group.opens h4').innerText(),
        /Accès élargis \(2\)/,
        'les éditeurs et les lecteurs : la règle fermait la table à tout le monde',
      );
      assert.equal(await $('.imp-group.closes').count(), 0);
      assert.match(await $('.imp-row.opens[data-who="Éditeurs"][data-target="table"]').innerText(), /Fournisseurs/);
      assert.match(await $('.imp-row.opens[data-who="Éditeurs"][data-target="table"]').innerText(), /voit la table/);
      assert.equal(
        await $('.imp-row.opens[data-who="Éditeurs"][data-target="table"] .tag').count(),
        0,
        'le titre du groupe dit déjà « élargis » : pas de pastille de plus',
      );
      assert.match(
        await $('.imp-group.opens .imp-hint').innerText(),
        /à relire avant d'appliquer/,
        'le titre dit ce que « élargis » veut dire',
      );
      assert.match(
        await $('.imp-row.opens[data-who="Éditeurs"][data-target="table"]').getAttribute('title'),
        /Éditeurs \(y compris Autres connectés\) · « Fournisseurs » : voit la table\. Règle retirée : Tout le monde ne voit pas la table « Fournisseurs »\./,
        "le détail est dans l'info-bulle",
      );
      assert.match(await $('.imp-tile.warn').innerText(), /2\s*accès élargis/);
      // Les chiffres disent leur unité et d'où vient le total : « types d'utilisateurs » d'un côté, « personnes de « Personnes » » (la table des personnes) de l'autre.
      const tiles = await $('.imp-tile').allInnerTexts();
      assert.ok(
        tiles.some(t => /\d+ sur \d+\s+types d'utilisateurs touchés/.test(t)),
        `les types touchés : ${tiles}`,
      );
      assert.ok(
        tiles.some(t => /\d+ sur 1\s+personnes de « Personnes » touchées/.test(t)),
        `les personnes de la table, nommée : ${tiles}`,
      );
      assert.match(
        await $('.imp-tile', { hasText: 'personnes de' }).getAttribute('title'),
        /Chaque personne est comparée avant et après, avec ses groupes, comme éditeur\. Touchées : /,
        'le détail dit comment et qui (la tuile dit déjà combien, et de quelle table)',
      );
      // La règle en cause est sous l'entrée : c'est elle qui dit pour qui la règle valait.
      assert.match(
        await $('.imp-row.opens[data-who="Éditeurs"][data-target="table"] .imp-why').innerText(),
        /Règle retirée : Tout le monde ne voit pas la table « Fournisseurs »/,
      );
      assert.equal(await $('#pp-impact-apply').isDisabled(), true, "on n'applique pas un accès élargi sans l'avoir relu");
      assert.equal(await $('#pp-impact-options').isDisabled(), true, 'ni sans sauvegarde');
      assert.match(await $('#pp-impact-apply').getAttribute('title'), /J'ai relu/);
      assert.equal(await $('#pp-impact-ack').isChecked(), false);

      // L'accessibilité du volet quand un accès s'ouvre (texte, contraste, cibles, noms) : mesurée comme les autres écrans.
      await page.mouse.move(5, 5);
      await page.waitForTimeout(500);
      const found = await page.frameLocator(`iframe[src^="${server.url}"]`).first().locator('body').evaluate(MEASURE);
      assert.deepEqual(
        found,
        { lowContrast: [], tiny: [], smallTargets: [], noName: [] },
        "le volet d'impact respecte les mesures d'accessibilité",
      );

      // L'export : le rapport se copie.
      await $('#pp-impact-export summary').click();
      await $('#pp-impact-copy-tsv').click();
      await page.waitForTimeout(800);
      assert.match(await $('.bot .status').innerText(), /Rapport copié/, 'Grist laisse un widget copier dans le presse-papiers (mesuré)');
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(process.env.GRIST_URL).origin });
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      const lines = copied.split('\n');
      assert.equal(lines[0], 'Qui\tOù\tAvant\tAprès\tEffet\tDétail\tRègle en cause', "l'en-tête, séparé par des tabulations");
      assert.ok(
        lines.some(l => l.startsWith('Éditeurs\t« Fournisseurs »\tRien\tModifie')),
        `une ligne par entrée : ${copied}`,
      );
      assert.ok(
        lines.every(l => l.split('\t').length === 7),
        'sept colonnes partout',
      );

      // Au clavier : la case se coche à Espace, le bouton « Appliquer » devient actif.
      await $('#pp-impact-ack').focus();
      await page.keyboard.press('Space');
      await $('#pp-impact-apply:not([disabled])').waitFor();
      assert.equal(await $('#pp-impact-ack').isChecked(), true);

      // Un autre accès s'ouvre pendant que le volet est ouvert : la relecture ne vaut plus, il faut relire.
      await $('#pp-nav-toggle').click(); // le volet de gauche est replié tant que le panneau est ouvert : on le ramène pour atteindre « Rétablir »
      await $('[data-restore="Budgets"]').click();
      await $('.imp-row.opens[data-who="Éditeurs"][data-target="table"]', { hasText: '« Fournisseurs » et « Budgets »' }).waitFor();
      assert.match(
        await $('.imp-group.opens h4').innerText(),
        /Accès élargis \(2\)/,
        "les deux tables s'ouvrent de la même façon : une entrée par type d'utilisateur",
      );
      assert.equal(await $('#pp-impact-ack').isChecked(), false, "ce qui s'ouvre a changé : la case se décoche");
      assert.equal(await $('#pp-impact-apply').isDisabled(), true);
      assert.match(await $('#pp-impact-ack + span').innerText(), /J'ai relu les 2 accès élargis/);

      // Tout annuler pendant que le volet est ouvert le referme (plus rien à valider) ; refaire rend le brouillon.
      await $('#pp-undo').click();
      await $('.imp-row.opens[data-who="Éditeurs"][data-target="table"]', { hasText: 'Budgets' }).waitFor({ state: 'detached' }); // la ligne « Fournisseurs et Budgets » est là avant l'annulation : on attend qu'elle change
      await $('.imp-row.opens[data-who="Éditeurs"][data-target="table"]', { hasText: 'Fournisseurs' }).waitFor();
      assert.equal(
        await $('.imp-row.opens[data-who="Éditeurs"][data-target="table"]', { hasText: 'Budgets' }).count(),
        0,
        'annuler le dernier retire « Budgets » du volet',
      );
      await $('#pp-undo').click();
      await $('#pp-impact').waitFor({ state: 'detached' });
      await $('#pp-redo').click();
      await $('#pp-redo').click();
      await $('#pp-validate:not([disabled]):not([aria-disabled="true"])').waitFor();
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();

      // Échap referme le volet ; le brouillon reste, « Valider » le rouvre.
      await $('#pp-impact-ack').focus();
      await page.keyboard.press('Escape');
      await $('#pp-impact').waitFor({ state: 'detached' });
      assert.match(await $('#pp-validate').innerText(), /Valider \(2\)/, 'le brouillon est intact');
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      // « Revenir aux règles » ferme le volet et ouvre les règles.
      await $('#pp-impact-back').click();
      await $('#pp-impact').waitFor({ state: 'detached' });
      await $('#pp-rules').waitFor();
      assert.equal(
        (await lab.records(rh, doc, 'Fournisseurs')).status,
        403,
        "rien n'a été appliqué : Grist ferme encore la table aux éditeurs",
      );

      // Sur un téléphone, le volet recouvre le faux Grist : rien ne déborde, « Appliquer » reste à portée.
      await $('#pp-validate').click();
      await $('#pp-impact').waitFor();
      await page.setViewportSize({ width: 420, height: 800 });
      await page.waitForTimeout(600);
      await shot('impact-telephone');
      const fits = await page
        .frameLocator(`iframe[src^="${server.url}"]`)
        .first()
        .locator('body')
        .evaluate(() => {
          const box = document.querySelector('#pp-impact').getBoundingClientRect();
          const button = document.querySelector('#pp-impact-apply');
          button.scrollIntoView({ block: 'center' });
          const apply = button.getBoundingClientRect();
          const hit = document.elementFromPoint(apply.left + apply.width / 2, apply.top + apply.height / 2);
          return {
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            panelRight: Math.round(box.right),
            width: window.innerWidth,
            applyReachable: Boolean(hit && (hit === button || button.contains(hit))),
            applyInside: apply.left >= 0 && apply.right <= window.innerWidth,
          };
        });
      assert.ok(fits.overflowX <= 0, `pas de défilement horizontal : ${JSON.stringify(fits)}`);
      assert.ok(fits.panelRight <= fits.width, `le volet tient dans la fenêtre : ${JSON.stringify(fits)}`);
      assert.ok(
        fits.applyReachable && fits.applyInside,
        `« Appliquer » se rejoint en défilant, sans rien par-dessus : ${JSON.stringify(fits)}`,
      );
      await page.setViewportSize({ width: 1500, height: 1000 });
      await page.waitForTimeout(400);
      await $('#pp-impact-back').click();

      // Appliquer, une fois relu : Grist ouvre vraiment les deux tables aux éditeurs.
      await $('#pp-validate').click();
      await $('#pp-impact-ack').check();
      await $('#pp-impact-apply:not([disabled])').click();
      await $('.status.good', { hasText: 'Appliqué' }).waitFor({ timeout: 60000 });
      assert.equal((await lab.records(rh, doc, 'Fournisseurs')).status, 200);
      assert.equal((await lab.records(rh, doc, 'Budgets')).status, 200);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
