// Choisir et ranger les colonnes de « Qui voit quoi », dans un vrai Grist (Playwright) : le menu « Colonnes » (cases, flèches), le glisser-déposer des en-têtes, ce que la grille et l'export
// gardent, la dernière colonne qui ne se décoche pas, et le choix qui survit au rechargement du widget (Grist le recharge à chaque règle appliquée).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, newRun, openWidget, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';

const run = newRun();

test(
  'les colonnes de « Qui voit quoi » : cocher, ranger au clavier et à la souris, exporter, retrouver au rechargement',
  { skip, timeout: 180000 },
  async () => {
    const { owner, stag, rh } = await people(`mxc-${run}`, ['owner', 'stag', 'rh']);
    const doc = await lab.newDoc(owner, `matrice-colonnes-${run}`);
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
      ['BulkAddRecord', 'Projets', [null, null], { Nom: ['a', 'b'], Salaire: [1, 2] }],
    ]);
    await lab.share(owner, doc, { [stag.email]: 'editors', [rh.email]: 'editors' });
    await lab.setRules(owner, doc, [['Projets', 'Salaire', 'user.Access != OWNER and "Stagiaires" in user.Personne.Groupes', '-RU']]);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { page, $, shot, errors } = await openWidget(browser, {
        server,
        doc,
        who: owner,
        clipboard: true,
        viewport: { width: 2200, height: 1000 }, // assez large pour voir toutes les colonnes : un en-tête qu'il faudrait faire défiler n'est pas un essai de glisser-déposer
      });
      const read = async () => (await $('#pp-matrix thead th').allInnerTexts()).map(t => t.split('\n')[0]).slice(1);
      // Les colonnes montrées, une fois le redessin fait : le widget redessine au prochain tour, après le geste.
      const heads = async (expected = null) => {
        let found = await read();
        for (let i = 0; expected && i < 40 && JSON.stringify(found) !== JSON.stringify(expected); i++) {
          await page.waitForTimeout(100);
          found = await read();
        }
        return found;
      };
      const openMenu = async () => {
        if (!(await $('#pp-matrix-cols[open]').count())) await $('#pp-matrix-cols summary').click();
      };
      const headsAre = async (expected, message) => assert.deepEqual(await heads(expected), expected, message);
      const label = async who => await $(`#pp-matrix tr[data-table="Projets"] button[data-subject="${who}"]`).getAttribute('aria-label');
      const DEFAULT = ['Propriétaires', 'Éditeurs', 'Lecteurs', 'Autres connectés', 'Groupe « RH »', 'Groupe « Stagiaires »'];

      await $('#pp-open-matrix').click();
      await $('#pp-matrix').waitFor();
      await headsAre(DEFAULT, 'au départ : tous les types, dans l’ordre habituel');
      assert.equal((await $('#pp-matrix-cols summary').innerText()).trim(), 'Colonnes', 'rien de choisi : le menu ne compte rien');
      assert.equal(await $('#pp-matrix-cols-reset').count(), 0, 'rien à remettre');
      assert.equal(await $('#pp-matrix-cols[open]').count(), 0, 'le menu est fermé au départ');

      // Le menu : une ligne par colonne possible, toutes cochées.
      await $('#pp-matrix-cols summary').click();
      assert.equal(await $('#pp-matrix-cols .mx-pick-row').count(), 6);
      assert.equal(await $('#pp-matrix-cols input:checked').count(), 6);
      await shot('matrice-colonnes-menu');

      // Décocher « Lecteurs » : la colonne disparaît de la grille, le menu reste ouvert, et dit combien sont montrées.
      await $('#pp-matrix-cols .mx-pick-row[data-col="viewers"] input').uncheck();
      await headsAre(['Propriétaires', 'Éditeurs', 'Autres connectés', 'Groupe « RH »', 'Groupe « Stagiaires »']);
      assert.equal(await $('#pp-matrix-cols[open]').count(), 1, 'le menu reste ouvert après un geste');
      assert.match(await $('#pp-matrix-cols summary').innerText(), /Colonnes\s*5 sur 6/);
      assert.equal(
        await $('#pp-matrix-cols .mx-pick-row[data-col="viewers"] input').isChecked(),
        false,
        'la case décochée reste dans le menu',
      );
      assert.match(await $('.imp-sub').innerText(), /^5 types d'utilisateurs · /, 'le décompte suit les colonnes montrées');
      assert.equal(await $('#pp-matrix button[data-subject="viewers"]').count(), 0, 'plus aucune case pour les lecteurs');

      // Les flèches rangent au clavier : « Groupe RH » passe avant « Éditeurs » en trois pas (la colonne décochée « Lecteurs » compte, elle reste dans le menu), le focus reste sur la flèche.
      const up = $('#pp-matrix-cols button[data-mx="up:group:RH"]');
      await up.focus();
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Enter');
        await page.waitForTimeout(300);
      }
      await headsAre(['Propriétaires', 'Groupe « RH »', 'Éditeurs', 'Autres connectés', 'Groupe « Stagiaires »']);
      assert.equal(
        await $('#pp-matrix-cols button[data-mx="up:group:RH"]').evaluate(el => el === document.activeElement),
        true,
        'le focus suit la flèche après le redessin',
      );
      assert.equal(
        await $('#pp-matrix-cols button[data-mx="up:owner"]').getAttribute('aria-disabled'),
        'true',
        'la première ne monte pas plus haut',
      );
      assert.match(
        (await $('#pp-matrix-cols button[data-mx="up:owner"]').getAttribute('title')) || '',
        /déjà la première colonne/,
        'et elle dit pourquoi elle ne fait rien',
      );
      // Le menu dit l'ordre complet, décochées comprises.
      assert.deepEqual(await $('#pp-matrix-cols .mx-pick-row').evaluateAll(rows => rows.map(r => r.dataset.col)), [
        'owner',
        'group:RH',
        'editors',
        'viewers',
        'outsider',
        'group:Stagiaires',
      ]);

      // Un clic ailleurs referme le menu (il couvrirait les en-têtes) ; Échap aussi, sans fermer la grille.
      await $('#pp-matrix thead th.mx-what').click();
      await $('#pp-matrix-cols[open]').waitFor({ state: 'detached' });
      await openMenu();
      await page.keyboard.press('Escape');
      await $('#pp-matrix-cols[open]').waitFor({ state: 'detached' });
      assert.equal(await $('#pp-matrix').count(), 1, 'Échap referme d’abord le menu, pas la grille');

      // Chaque case garde son sens après le rangement (la grille est recalculée pour les seules colonnes cochées).
      assert.equal(await label('group:Stagiaires'), 'Groupe « Stagiaires », table « Projets » : Modifie en partie (1 colonne masquée)');
      assert.equal(await label('group:RH'), 'Groupe « RH », table « Projets » : Modifie');

      // Le glisser-déposer : « Groupe Stagiaires » est lâché sur la moitié gauche de « Propriétaires » et passe en tête.
      const stagiaires = $('#pp-matrix thead th[data-subject="group:Stagiaires"]');
      assert.equal(await stagiaires.getAttribute('draggable'), 'true');
      assert.match(await stagiaires.getAttribute('title'), /Glisser pour déplacer/);
      await stagiaires.dragTo($('#pp-matrix thead th[data-subject="owner"]'), { targetPosition: { x: 5, y: 10 } });
      await headsAre(['Groupe « Stagiaires »', 'Propriétaires', 'Groupe « RH »', 'Éditeurs', 'Autres connectés']);
      // …puis « Propriétaires » sur la moitié droite d'« Autres connectés » : il passe après.
      const owners = $('#pp-matrix thead th[data-subject="owner"]');
      const box = await $('#pp-matrix thead th[data-subject="outsider"]').boundingBox();
      await owners.dragTo($('#pp-matrix thead th[data-subject="outsider"]'), { targetPosition: { x: Math.max(box.width - 5, 6), y: 10 } });
      await headsAre(['Groupe « Stagiaires »', 'Groupe « RH »', 'Éditeurs', 'Autres connectés', 'Propriétaires']);
      await shot('matrice-colonnes-rangees');

      // Lâché sur lui-même ou hors des en-têtes : rien ne change.
      await stagiaires.dragTo(stagiaires);
      await headsAre(['Groupe « Stagiaires »', 'Groupe « RH »', 'Éditeurs', 'Autres connectés', 'Propriétaires']);

      // Une case touchée dans une colonne qu'on décoche est lâchée (le détail ne parle plus d'une colonne absente).
      await $('#pp-matrix tr[data-table="Projets"] button[data-subject="group:RH"]').click();
      await $('#pp-matrix-detail').waitFor();
      await openMenu();
      await $('#pp-matrix-cols .mx-pick-row[data-col="group:RH"] input').uncheck();
      await $('#pp-matrix-hint').waitFor();
      await $('#pp-matrix-cols .mx-pick-row[data-col="group:RH"] input').check();
      await headsAre(
        ['Groupe « Stagiaires »', 'Groupe « RH »', 'Éditeurs', 'Autres connectés', 'Propriétaires'],
        'recochée : « RH » retrouve sa place',
      );

      // L'export suit : mêmes colonnes, même ordre, sans « Lecteurs ».
      await $('#pp-matrix-export summary').click();
      await $('#pp-matrix-copy-tsv').click();
      await page.waitForTimeout(600);
      const copied = (await page.evaluate(() => navigator.clipboard.readText())).split('\n');
      assert.equal(copied[0], 'Quoi\tGroupe « Stagiaires »\tGroupe « RH »\tÉditeurs\tAutres connectés\tPropriétaires');
      assert.ok(
        copied.every(l => l.split('\t').length === 6),
        'six colonnes partout : « Quoi » et cinq types',
      );
      await $('#pp-matrix-export summary').click();

      // Le choix survit au rechargement du widget (Grist recharge le document à chaque règle appliquée).
      await page.reload();
      await $('section.wg').first().waitFor({ timeout: 30000 });
      await $('#pp-open-matrix').click();
      await $('#pp-matrix').waitFor();
      await headsAre(
        ['Groupe « Stagiaires »', 'Groupe « RH »', 'Éditeurs', 'Autres connectés', 'Propriétaires'],
        'ordre et cases retrouvés',
      );

      // « Tout remettre » : l'ordre et les cases d'origine.
      await $('#pp-matrix-cols summary').click();
      await $('#pp-matrix-cols-reset').click();
      await headsAre(DEFAULT);
      assert.equal(await $('#pp-matrix-cols-reset').count(), 0, 'plus rien à remettre');

      // La dernière colonne cochée ne se décoche pas : la grille garde toujours de quoi comparer.
      for (const who of ['owner', 'editors', 'viewers', 'outsider', 'group:RH'])
        await $(`#pp-matrix-cols .mx-pick-row[data-col="${who}"] input`).uncheck();
      await headsAre(['Groupe « Stagiaires »']);
      const last = $('#pp-matrix-cols .mx-pick-row[data-col="group:Stagiaires"] input');
      assert.equal(await last.getAttribute('aria-disabled'), 'true');
      await last.uncheck({ force: true }).catch(() => {});
      await headsAre(['Groupe « Stagiaires »'], 'la dernière reste');
      await $('.status.warn', { hasText: 'Au moins une colonne reste affichée : cochez-en une autre' }).waitFor({ timeout: 5000 }); // le refus est dit, pas seulement empêché
      await page.waitForTimeout(400); // le redessin rend la case cochée
      assert.equal(await last.isChecked(), true);

      // Les personnes se rangent et se cochent comme les types.
      await $('#pp-matrix-cols-reset').click();
      await $('#pp-matrix-people').check();
      await openMenu();
      await $('#pp-matrix-cols .mx-pick-row[data-col="person:1"]').waitFor();
      assert.equal(await $('#pp-matrix-cols .mx-pick-row').count(), 8, 'six types et deux personnes');
      await $('#pp-matrix-cols .mx-pick-row[data-col="person:1"] input').uncheck();
      await headsAre([...DEFAULT, rh.email], 'une personne décochée disparaît de la grille');
      assert.match(await $('.imp-sub').innerText(), /^6 types d'utilisateurs · 1 personne · /);

      // Mesures d'accessibilité de l'écran (menu ouvert).
      await page.mouse.move(5, 5);
      await page.waitForTimeout(500);
      assert.deepEqual(
        await $('body').evaluate(MEASURE),
        { lowContrast: [], tiny: [], smallTargets: [], noName: [] },
        'le menu respecte les mesures d’accessibilité',
      );

      // Échap referme d'abord le menu, puis la grille.
      await $('#pp-matrix-people').focus();
      await page.keyboard.press('Escape');
      await $('#pp-matrix-cols[open]').waitFor({ state: 'detached' });
      await page.keyboard.press('Escape');
      await $('#pp-matrix').waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
