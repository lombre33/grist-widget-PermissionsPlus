// Le widget dans un vrai Grist, à la vraie souris (Playwright) : relier la table des personnes, simuler une personne,
// cliquer pour masquer une colonne, valider, puis vérifier ce que Grist rend vraiment à cette personne, et revenir en arrière.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './reel/lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, seedPeopleAndProjects, skip } from './reel/aides.mjs';
import { serve } from './reel/serveur.mjs';

const run = newRun();
const mail = n => `${n}-${run}@example.com`;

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
  const { owner, stag, rh } = await people(run, ['owner', 'stag', 'rh']);
  const doc = await lab.newDoc(owner, `nav-${run}`);
  await seedPeopleAndProjects(owner, doc, stag, rh);
  const server = await serve(root);
  const browser = await chromium.launch();
  try {
    await lab.addPage(owner, doc, 'Projets', 'form'); // un formulaire (« Projets (form) »), pour le voir dans le faux Grist
    const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
    const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    // La console du widget (pas celle de Grist) : une erreur ou une violation de la politique de sécurité fait échouer l'essai.
    // Seuls les deux refus de style du script d'API de Grist lui-même (sa feuille de thème, posée en ligne) sont connus et sans effet (consignes 3.4).
    const ownMessage = m => !(m.location().url.endsWith('/grist-plugin-api.js') && /Applying inline style violates/.test(m.text()));
    page.on('console', m => {
      if (m.type() === 'error' && ownMessage(m) && (m.location().url.startsWith(server.url) || /Content Security Policy/i.test(m.text())))
        errors.push(`console : ${m.text().slice(0, 200)} @ ${m.location().url}:${m.location().lineNumber}`);
    });
    await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
    const frame = () => page.frameLocator(`iframe[src^="${server.url}"]`).first();
    const $ = (sel, opts) => frame().locator(sel, opts);
    // PP_SHOTS_DIR : captures de la relecture (jamais en temps normal).
    const shot = async name => {
      if (process.env.PP_SHOTS_DIR) {
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${process.env.PP_SHOTS_DIR}/${name}.png` });
      }
    };

    await $('section.wg').first().waitFor({ timeout: 30000 });
    // La visite guidée d'accueil de Grist (nouvel utilisateur) couvre la page : on la ferme.
    await dismissPrompts(page);
    assert.equal(await $('section.wg').count(), 3, 'Table1, Personnes et Projets sont montrées (toutes les tables, par défaut)');
    assert.equal(await $('tbody tr.row:not(.newrow)').count(), 0, 'par défaut : les tables et leurs colonnes, sans les lignes');
    assert.equal(await $('#pp-cols').isChecked(), true, '« Colonnes » est cochée au départ');
    assert.ok(
      (await $('section[data-table="Projets"] th[data-col="Nom"]').count()) > 0,
      'les en-têtes de colonnes sont dessinés au départ',
    );
    assert.equal(await $('#pp-data').isChecked(), false, '« Données » est décochée au départ (charger les lignes peut ralentir)');
    // La structure : l'état est lu dans le document (aucune règle : ouverte aux éditeurs), le volet dit les conséquences, le choix est un brouillon qu'on annule.
    assert.match(await $('#pp-structure').innerText(), /ouverte aux éditeurs/);
    await $('#pp-structure').click();
    await $('#pp-structure-panel').waitFor();
    await shot('structure');
    assert.match(
      await $('#pp-structure-panel').innerText(),
      /Les éditeurs peuvent changer les tables, les colonnes, les formules et les pages/,
    );
    assert.equal(await $('#pp-structure-panel details.swhy').getAttribute('open'), null, 'le détail est derrière « Pourquoi ? »');
    await $('#pp-structure-toggle').click();
    await $('#pp-structure', { hasText: 'réservée aux propriétaires' }).waitFor();
    assert.match(await $('#pp-structure').innerText(), /au brouillon/);
    await $('#pp-structure-toggle').click();
    await eventually(
      async () => ((await $('#pp-structure').innerText()).includes('au brouillon') ? 1 : 0),
      0,
      'le deuxième clic annule le choix',
    );
    await $('#pp-structure').click();
    await $('#pp-structure-panel').waitFor({ state: 'detached' });
    assert.equal(
      await $('button.pc[aria-checked="true"]').getAttribute('data-persona'),
      'role:editors',
      "on regarde d'abord comme un Editor",
    );

    // La barre : document privé au départ (pas de visiteurs sans compte), et sans table de personnes reliée ni « absents de la table » ni groupes.
    // Le partage public est lu dans Grist, comme le verrait un visiteur sans compte (page `partage/` en cadre isolé) : ce document n'est pas public.
    await eventually(() => $('#pp-public[data-source="lu"]').count(), 1, 'le partage public est lu dans Grist');
    assert.match(await $('#pp-public').innerText(), /Document privé/);
    assert.match(await $('#pp-public').getAttribute('title'), /lu dans Grist/);
    assert.equal(await $('button.pc[data-persona="anon"]').count(), 0, 'privé : pas de visiteurs');
    assert.equal(await $('button.pc[data-persona="outsider"]').count(), 0, 'sans table de personnes : pas de « absents de la table »');
    // 1. Relier la table des personnes (panneau « Types d'utilisateurs »).
    await $('#pp-users').click();
    // Le partage public est une simple indication : le panneau le dit en toutes lettres (il ne règle rien dans Grist).
    assert.match(await $('#pp-public-warn').innerText(), /Ne règle rien dans Grist et ne change pas votre document/);
    assert.match(await $('#pp-public').getAttribute('title'), /ne règle rien dans Grist/);
    // La table qui a une colonne d'adresses e-mail est proposée d'abord, avec sa colonne : il n'y a rien à choisir.
    assert.equal(await $('#pp-existing-table').inputValue(), 'Personnes', 'la table qui a une colonne e-mail est présélectionnée');
    assert.equal(await $('#pp-existing-col').inputValue(), 'Email', "et sa colonne d'adresses");
    await $('#pp-existing-table').selectOption('Personnes');
    await $('#pp-existing-col').selectOption('Email');
    await $('button', { hasText: 'Relier cette table' }).click();
    await $('button.pc[data-persona="group:Stagiaires"]').waitFor();
    await $('button.pc[data-persona="outsider"]').waitFor();
    assert.match(
      await $('button.pc[data-persona="outsider"]').innerText(),
      /Autres connectés\s*pas dans « Personnes »/,
      'avec la table reliée : « Autres connectés », ceux qui ne sont pas dans la table',
    );
    assert.match(await $('.who .cap').first().innerText(), /Dans « Personnes »/, 'puis les groupes de la table reliée');
    // Se tromper de table : on la change (c'est au brouillon, rien n'est écrit avant la validation), on annule, ou on ne relie pas.
    assert.match(await $('#pp-link-note').innerText(), /posé à « Valider »/);
    await $('#pp-change-table').click();
    assert.equal(await $('#pp-existing-table').inputValue(), 'Personnes', 'la table reliée est présélectionnée');
    await $('#pp-change-cancel').click();
    await $('#pp-change-table').click();
    await $('#pp-existing-table').selectOption('Table1');
    await $('#pp-change-apply').click();
    await $('.ucols p b', { hasText: 'Table1' }).first().waitFor();
    assert.equal(
      await $('button.pc[data-persona="group:Stagiaires"]').count(),
      0,
      "Table1 n'a pas ces groupes : la barre suit la nouvelle table",
    );
    await $('#pp-unlink').click();
    await $('#pp-existing-table').selectOption('Personnes');
    await $('#pp-existing-col').selectOption('Email');
    await $('button', { hasText: 'Relier cette table' }).click();
    await $('button.pc[data-persona="group:Stagiaires"]').waitFor();
    await shot('types-utilisateurs');
    await $('#pp-users').click();

    // 2. Choisir le type d'utilisateur (le groupe Stagiaires), avec les colonnes puis les données.
    await $('button.pc[data-persona="group:Stagiaires"]').click();
    await $('#pp-data').check();
    await eventually(() => $('#pp-cols').isChecked(), true, 'les données montrent aussi les colonnes');
    await $('section[data-table="Projets"] tbody tr.row').first().waitFor();
    assert.match(await $('.gtag').innerText(), /Vue du groupe Stagiaires/);
    const hover = async (selector, effect) => {
      await $(selector).first().hover();
      const button = frame().locator(`#pp-float .fb[data-effect="${effect}"]`);
      await button.waitFor();
      return button;
    };

    // 3. Au survol de l'en-tête de la colonne Salaire, la barre d'icônes s'ouvre : un clic sur « Cacher » pose la règle, la vue change aussitôt.
    await (await hover('section[data-table="Projets"] th[data-col="Salaire"]', 'hide')).click();
    await eventually(() => $('section[data-table="Projets"] th[data-col="Salaire"]').count(), 0, "Salaire n'est plus dessinée");
    await eventually(
      () => $('section[data-table="Projets"] .hc', { hasText: 'Colonne Salaire cachée' }).count(),
      1,
      'une pastille sous la table le dit',
    );
    // Un seul avertissement de structure : près du bouton d'état, avec le geste (pas de bandeau qui pousse le tableau).
    assert.equal(await $('#pp-structure-banner').count(), 0, 'plus de bandeau de structure au-dessus du tableau');
    await $('#pp-structure-lock').waitFor();
    assert.match(await $('#pp-structure').innerText(), /ouverte aux éditeurs/);
    await $('#pp-structure-lock').click();
    await $('#pp-structure', { hasText: 'réservée aux propriétaires' }).waitFor();
    assert.equal(await $('#pp-structure-lock').count(), 0, 'le geste disparaît une fois la structure réservée (au brouillon)');
    await $('#pp-undo').click();
    await $('#pp-structure', { hasText: 'ouverte aux éditeurs' }).waitFor();
    await $('#pp-open-rules').click();
    await eventually(
      () => $('.rr.st-new', { hasText: 'ne voient pas la colonne « Salaire »' }).count(),
      1,
      'la règle est dans le panneau, « Nouveau »',
    );
    await shot('regles');
    assert.match(
      await $('.bot .status').innerText(),
      /2 changements en attente/,
      'un seul compteur : la barre du bas dit le nombre de changements',
    );
    assert.match(await $('#pp-validate').innerText(), /Valider \(2\)/, '… le même que « Valider »');
    assert.match(await $('#pp-undo').innerText(), /Annuler le dernier/);
    assert.match(await $('#pp-redo').innerText(), /Refaire/);
    await $('#pp-open-rules').click();
    // Un clic sur la pastille rétablit la colonne.
    await $('section[data-table="Projets"] .hc', { hasText: 'Colonne Salaire cachée' }).click();
    await eventually(() => $('section[data-table="Projets"] th[data-col="Salaire"]').count(), 1, 'la pastille rétablit Salaire');
    await (await hover('section[data-table="Projets"] th[data-col="Salaire"]', 'hide')).click();
    await eventually(() => $('section[data-table="Projets"] th[data-col="Salaire"]').count(), 0);
    // Annuler le dernier (la barre du bas) puis Refaire.
    await $('#pp-undo').click();
    await eventually(() => $('section[data-table="Projets"] th[data-col="Salaire"]').count(), 1, 'Annuler le dernier remet Salaire');
    await $('#pp-redo').click();
    await eventually(() => $('section[data-table="Projets"] th[data-col="Salaire"]').count(), 0, 'Refaire la recache');

    // 4. Le volet de gauche : les pages, les tables (la même barre d'icônes s'y ouvre).
    await $('.gnav .gp', { hasText: 'Projets' }).first().click();
    await $('.pagetitle', { hasText: 'Projets' }).waitFor();
    await eventually(() => $('section[data-table="Projets"] th[data-col="Salaire"]').count(), 0, 'la page ne montre pas Salaire non plus');
    // Le volet se lit comme celui de Grist : une ligne de 30 px par page, le nom lisible en entier ; les infos de table sont à droite de la même ligne, petites et sans cadre.
    assert.deepEqual(
      await $('.gnav .gp[data-page] .nm').evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent)),
      [],
      "aucun nom de page n'est tronqué par les mentions de table",
    );
    const heights = await $('.gnav .prow').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().height)));
    assert.ok(
      heights.length > 2 && heights.every(x => x === 30),
      `chaque page tient sur une ligne de 30 px, comme dans Grist : ${heights}`,
    );
    assert.ok((await $('.gnav .gp[data-page] .ptile').count()) > 2, 'chaque page a sa tuile (initiale ou emoji), comme dans Grist');
    const sizes = await $('.gnav .gp[data-page] .nm')
      .first()
      .evaluate(e => parseFloat(getComputedStyle(e).fontSize));
    assert.equal(sizes, 13, "le nom d'une page est en 13 px, comme dans Grist");
    const chip = await $('.gnav .tchip')
      .first()
      .evaluate(e => ({
        size: parseFloat(getComputedStyle(e).fontSize),
        border: getComputedStyle(e).borderTopWidth,
        shadow: getComputedStyle(e).boxShadow,
      }));
    assert.ok(chip.size < sizes, 'la mention de table est plus petite que le nom de la page');
    assert.equal(chip.border, '0px', 'sans cadre');
    await $('.gnav .gp', { hasText: 'Données source' }).click();
    await $('section[data-table="Projets"]').waitFor();
    await $('.gnav .tchip[data-table="Projets"]').first().hover();
    await frame().locator('#pp-float .fb[data-effect="nocreate"]').waitFor();
    // Un formulaire s'affiche comme dans Grist, sans la colonne que ce groupe ne voit pas, avec ce que ses droits changent à l'envoi.
    await $('.gnav .gp', { hasText: 'Projets (form)' }).click();
    await $('.fcard').waitFor();
    await shot('formulaire');
    assert.equal(await $('.fcard .ffield[data-col="Nom"]').count(), 1, 'le champ Nom est dans le formulaire');
    assert.equal(
      await $('.fcard .ffield[data-col="Salaire"]').count(),
      0,
      "la colonne cachée à ce groupe n'est plus un champ du formulaire",
    );
    assert.match(await $('.fwrap .fnote.good').innerText(), /peut ajouter des lignes/);
    assert.match(await $('.fwrap .fnote.warn').innerText(), /Champs retirés.*Salaire/);
    await $('.gnav .gp', { hasText: 'Données source' }).click();
    await $('section[data-table="Projets"]').waitFor();

    // Le clic droit sur un objet ouvre la même barre d'icônes, à la souris ; Échap la referme.
    // Le tableau se redessine quand les lignes arrivent : un clic droit donné à cet instant tombe sur la table et non sur l'en-tête (la barre vise alors la table). On le refait jusqu'à ce que l'en-tête soit posé ;
    // si la barre ne vise jamais la colonne, l'essai échoue bien.
    const cleColonne = 'fb|column|Projets|Nom|noupdate';
    let cle = null;
    for (let essai = 0; essai < 6 && cle !== cleColonne; essai++) {
      if (essai) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      }
      await $('section[data-table="Projets"] th[data-col="Nom"]').click({ button: 'right' });
      await frame().locator('#pp-float .fb[data-effect="noupdate"]').waitFor();
      cle = await frame().locator('#pp-float .fb[data-effect="noupdate"]').getAttribute('data-key');
    }
    assert.equal(cle, cleColonne, 'le clic droit vise la colonne cliquée');
    await page.keyboard.press('Escape');
    await frame().locator('#pp-float').waitFor({ state: 'hidden' });
    // Le clic droit sur le nom d'une page du volet de gauche ouvre la barre des droits de sa table (et non le menu du navigateur).
    await $('.gnav .gp[data-page]', { hasText: 'Projets' }).first().click({ button: 'right' });
    await frame().locator('#pp-float .fb[data-effect="nodelete"]').waitFor();
    assert.match(
      await frame().locator('#pp-float .fb[data-effect="nodelete"]').getAttribute('data-key'),
      /^fb\|table\|Projets\|/,
      'le clic droit sur une page vise la table de la page',
    );
    await page.keyboard.press('Escape');
    await frame().locator('#pp-float').waitFor({ state: 'hidden' });

    // 5. Un clic sur une cellule : toutes les lignes dont le statut est « Secret » (la barre dit combien), puis « Cacher ».
    await $('section[data-table="Projets"] td.cell', { hasText: 'Secret' }).click();
    await frame().locator('#pp-float .fcap', { hasText: 'Statut' }).waitFor();
    await frame().locator('#pp-float .fb[data-effect="hide"]').click();
    await eventually(
      () => $('section[data-table="Projets"] tr.row:not(.newrow)').count(),
      1,
      "la ligne Secret n'est plus dessinée pour le stagiaire",
    );
    await eventually(
      () => $('section[data-table="Projets"] .hc', { hasText: 'Secret' }).count(),
      1,
      'la règle de lignes est dite en pastille',
    );
    // Une icône de ligne : empêcher de modifier la ligne 1 (au survol de son numéro).
    await (await hover('section[data-table="Projets"] tr[data-row="1"] td.rn', 'noupdate')).click();
    await eventually(
      () => $('section[data-table="Projets"] .hc', { hasText: 'Ligne n° 1 non modifiable' }).count(),
      1,
      'la ligne 1 est dite non modifiable',
    );
    await (await hover('section[data-table="Projets"] tr[data-row="1"] td.rn', 'noupdate')).click();
    await eventually(() => $('section[data-table="Projets"] .hc', { hasText: 'Ligne n° 1' }).count(), 0, 'le deuxième clic annule');

    // 6. Le brouillon est gardé tout seul dans l'onglet : on recharge la page, il revient (et « Données » repart décochée).
    const stored = await frame()
      .locator('body')
      .evaluate(() => Object.keys(window.sessionStorage).filter(k => k.startsWith('pp.') && k.endsWith('.draft')).length);
    const durable = await frame()
      .locator('body')
      .evaluate(() => Object.keys(window.localStorage).filter(k => k.startsWith('pp.')).length);
    assert.equal(durable, 0, 'le brouillon (e-mails, valeurs de cellules) ne reste pas dans localStorage');
    assert.equal(stored, 1, "le brouillon est gardé dans l'onglet (sessionStorage)");
    // Un ancien réglage « tables seules » gardé dans l'onglet (versions précédentes, ou « Colonnes » décochée) ne doit pas décocher « Colonnes » à l'ouverture.
    await frame()
      .locator('body')
      .evaluate(() => {
        for (const k of Object.keys(window.sessionStorage).filter(key => key.startsWith('pp.') && key.endsWith('.view')))
          window.sessionStorage.setItem(k, JSON.stringify({ ...JSON.parse(window.sessionStorage.getItem(k)), detail: 'tables' }));
      });
    await page.reload();
    await $('section.wg').first().waitFor({ timeout: 30000 });
    await $('.status', { hasText: 'Brouillon retrouvé' }).waitFor();
    await eventually(
      () => $('button.pc[aria-checked="true"]').getAttribute('data-persona'),
      'group:Stagiaires',
      "on retrouve le type d'utilisateur regardé",
    );
    assert.equal(await $('#pp-data').isChecked(), false, "« Données » n'est jamais retenue");
    assert.equal(
      await $('#pp-cols').isChecked(),
      true,
      "« Colonnes » est cochée à chaque ouverture, même avec un ancien réglage « tables seules » dans l'onglet",
    );
    await $('#pp-open-rules').click();
    await eventually(
      () => $('.rr.st-new', { hasText: 'ne voient pas la colonne « Salaire »' }).count(),
      1,
      'le brouillon est revenu après rechargement',
    );
    await $('#pp-open-rules').click();

    // 7. Valider : l'impact avant validation dit ce qui change pour qui ; « Appliquer » applique, avec sauvegarde.
    await $('#pp-validate').click();
    const impact = $('#pp-impact');
    await impact.waitFor();
    const panel = await impact.innerText();
    await shot('impact-ferme');
    assert.match(panel, /Avant de valider : ce qui change pour qui/);
    assert.match(panel, /3\s*changements/, 'le même compteur que « Valider (3) »');
    assert.match(panel, /Groupe « Stagiaires »/, 'le groupe touché est nommé');
    assert.match(panel, /ne voit plus la colonne « Salaire »/);
    assert.equal(await $('.imp-group.opens').count(), 0, "rien ne s'ouvre : pas de case « J'ai relu »");
    assert.equal(await $('#pp-impact-ack').count(), 0);
    await $('#pp-impact-changes summary').click();
    const changes = await $('#pp-impact-changes').innerText();
    assert.match(changes, /Relier la table « Personnes » \(colonne Email\)/, 'le lien aux personnes est dit lui aussi');
    assert.match(changes, /Masquer la colonne « Salaire » de « Projets » pour le groupe « Stagiaires »/);
    // « Sans sauvegarde » est derrière « Autres options… » et demande confirmation.
    const dialog = frame().locator('#pp-dialog-modal');
    assert.equal(await dialog.count(), 0);
    await $('#pp-impact-options').click();
    await dialog.getByRole('button', { name: 'Appliquer sans sauvegarde' }).waitFor();
    await dialog.getByRole('button', { name: 'Retour' }).click();
    await $('#pp-impact-apply').click();
    await page.waitForTimeout(4000);
    await $('.status.good').waitFor({ timeout: 30000 });
    assert.match(await $('.status.good').innerText(), /Appliqué \(3 changements\)\./, "un message court après l'application");
    assert.equal(
      await $('.status.good button', { hasText: 'Revenir en arrière' }).count(),
      1,
      'le geste pour revenir en arrière est dans le message',
    );
    // La table technique de Permissions+ n'est ni listée parmi les tables cachées, ni rétablissable, ni comptée.
    await $('button.pc[data-persona="role:editors"]').click();
    assert.equal(await $('[data-restore="PermissionsPlus"]').count(), 0, 'aucun « Rétablir » sur la table technique');
    assert.equal(await $('.gnav .hid', { hasText: 'PermissionsPlus' }).count(), 0, "la table technique n'est pas une table cachée");
    await $('button.pc[data-persona="group:Stagiaires"]').click();

    // Ce que Grist rend vraiment.
    const asStag = await lab.records(stag, doc, 'Projets');
    assert.deepEqual(
      asStag.json.records.map(r => r.id),
      [1],
    );
    assert.ok(!('Salaire' in asStag.json.records[0].fields));
    assert.deepEqual(
      (await lab.records(rh, doc, 'Projets')).json.records.map(r => r.id),
      [1, 2],
    );

    // 8. Les règles posées sont maintenant « Existant » ; revenir à la sauvegarde les montre « Supprimé ».
    await $('#pp-open-rules').click();
    await eventually(
      () => $('.rr.st-keep', { hasText: 'ne voient pas la colonne « Salaire »' }).count(),
      1,
      'la règle posée est devenue « Existant »',
    );
    await $('[data-tab="saves"]').click();
    await $('button', { hasText: 'Revenir à celle-ci' }).first().click();
    await eventually(
      async () => ((await $('.rr.st-del').count()) > 0 ? 1 : 0),
      1,
      'le retour à la sauvegarde montre les règles « Supprimé »',
    );
    await $('#pp-validate').click();
    await shot('impact-ouvre');
    await $('#pp-impact-ack').check();
    assert.match(
      await $('#pp-impact .imp-group.opens').innerText(),
      /voit la colonne « Salaire »/,
      "revenir à la sauvegarde rouvre la colonne : à relire avant d'appliquer",
    );
    await $('#pp-impact-apply').click();
    await page.waitForTimeout(4000);
    await $('.status.good').waitFor({ timeout: 30000 });
    const back = await lab.records(stag, doc, 'Projets');
    assert.deepEqual(
      back.json.records.map(r => r.id),
      [1, 2],
    );
    assert.ok('Salaire' in back.json.records[0].fields);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});
