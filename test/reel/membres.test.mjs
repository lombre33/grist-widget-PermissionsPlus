// Rattacher des personnes à un groupe depuis le panneau « Types d'utilisateurs », dans un vrai Grist, sur un document déjà chargé (deux projets, deux personnes avec leurs groupes, une
// adresse en double) : on crée un groupe, on lui ajoute des personnes d'un clic (depuis son rang dans la liste, ou depuis le message qui suit sa création), puis on les change. Ce que Grist
// garde dans la colonne des groupes est relu par l'API. Les quatre façons de ranger les groupes : liste de choix (multiple ou simple), références (multiples ou simples).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import {
  chromium,
  contextAs,
  newRun,
  openNavPage,
  openWidget,
  openWidgetPage,
  people,
  plain,
  root,
  seedPeopleAndProjects,
  skip,
  startLab,
} from './aides.mjs';
import { MEASURE } from './mesure-accessibilite.mjs';
import { serve } from './serveur.mjs';

const run = newRun();
const GROUPS = ['RH', 'Stagiaires'];
const COLUMN_TYPE = { ChoiceList: 'ChoiceList', Choice: 'Choice', RefList: 'RefList:Groupes', Ref: 'Ref:Groupes' };

// La cellule de groupes d'une personne dans la colonne de type `kind` : `names` ses groupes, `ids` le numéro de ligne de chaque groupe (références).
function cellFor(kind, names, ids = {}) {
  if (kind === 'ChoiceList') return ['L', ...names];
  if (kind === 'Choice') return names[0] ?? '';
  if (kind === 'RefList') return ['L', ...names.map(n => ids[n])];
  return names.length ? ids[names[0]] : 0;
}

// La table des personnes (colonne des groupes rangée de la façon `kind`) et celle des projets ; `stag` est dans « Stagiaires », `rh` dans « RH ».
async function seedKind(owner, doc, kind, stag, rh) {
  const refs = kind.endsWith('Ref') || kind === 'RefList';
  const ids = { RH: 1, Stagiaires: 2 };
  const choices = JSON.stringify({ choices: GROUPS, choiceOptions: {} });
  await lab.apply(owner, doc, [
    ...(refs
      ? [
          ['AddTable', 'Groupes', [{ id: 'Nom', type: 'Text' }]],
          ['BulkAddRecord', 'Groupes', [null, null], { Nom: GROUPS }],
        ]
      : []),
    [
      'AddTable',
      'Personnes',
      [
        { id: 'Email', type: 'Text' },
        { id: 'Groupes', type: COLUMN_TYPE[kind], ...(refs ? {} : { widgetOptions: choices }) },
      ],
    ],
    ['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }]],
    [
      'BulkAddRecord',
      'Personnes',
      [null, null],
      { Email: [stag.email, rh.email], Groupes: [cellFor(kind, ['Stagiaires'], ids), cellFor(kind, ['RH'], ids)] },
    ],
    ['BulkAddRecord', 'Projets', [null], { Nom: ['a'] }],
  ]);
}

// Ce que Grist garde dans la colonne des groupes, par adresse (la première ligne d'une adresse seule compte, comme pour les règles).
async function cellsOf(who, doc) {
  const { json } = await lab.records(who, doc, 'Personnes');
  const cells = {};
  for (const r of json.records) cells[r.fields.Email.toLowerCase()] ??= r.fields.Groupes;
  return cells;
}

async function linkPeople($) {
  await $('#pp-users').click();
  await $('#pp-existing-table').selectOption('Personnes');
  await $('#pp-existing-col').selectOption('Email');
  await $('button', { hasText: 'Relier cette table' }).click();
  await $('.gl li[data-group="RH"]').waitFor();
}

const save = $ => $('#pp-form-modal button.pp-modal-primary').click();
const personBox = ($, address) => $(`#pp-members label:has(b:text-is("${address}")) input`);

test(
  'ajouter des personnes à un groupe neuf (liste de choix multiple) : depuis le message de création, puis depuis la liste ; recherche, doublon, rien à enregistrer',
  { skip, timeout: 300000 },
  async () => {
    const { owner, stag, rh, doc, server, browser } = await startLab(`mb-${run}`, `membres-${run}`);
    try {
      // Un document déjà chargé : huit personnes de plus (la recherche apparaît) et une deuxième ligne pour l'adresse de « rh » (Grist ne lirait que la première).
      const extra = Array.from({ length: 8 }, (_, i) => `autre${i + 1}-${run}@exemple.fr`);
      const emails = [...extra, rh.email.toUpperCase()];
      await lab.apply(owner, doc, [
        ['BulkAddRecord', 'Personnes', emails.map(() => null), { Email: emails, Groupes: emails.map(() => null) }],
      ]);
      const { ctx, page, $, shot, errors } = await openWidget(browser, { server, doc, who: owner });
      await linkPeople($);

      // Un groupe neuf : sa ligne dit « 0 personne » et propose d'en ajouter ; le message de création propose la même chose.
      await $('#pp-group-name').fill('Compta');
      await $('#pp-group-name').press('Enter');
      const line = $('.gl li[data-group="Compta"]');
      await line.waitFor();
      assert.equal(plain(await line.locator('small').innerText()), '0 personne');
      assert.equal(plain(await line.locator('button').innerText()), 'Ajouter des personnes');
      const notice = $('.status.good', { hasText: 'Groupe « Compta » ajouté' });
      await notice.waitFor();
      await shot('membres-1-groupe-cree');

      // Depuis le message : la fenêtre liste toutes les personnes, aucune n'est cochée, la recherche est là (huit personnes ou plus).
      await notice.locator('button', { hasText: 'Ajouter des personnes' }).click();
      assert.equal(await $('#pp-form-title').innerText(), 'Personnes du groupe « Compta »');
      assert.equal(await $('#pp-members input[type="checkbox"]').count(), 11);
      assert.equal(await $('#pp-members input:checked').count(), 0);
      assert.equal(plain(await $('#pp-form-modal button.pp-modal-primary').innerText()), 'Enregistrer');

      // Rien de coché : « Enregistrer » le dit au lieu de se taire, et la fenêtre reste ouverte.
      await save($);
      assert.match(await $('#pp-form-modal .err').innerText(), /Rien à enregistrer : cochez les personnes à ajouter à « Compta »/);
      assert.equal(await $('#pp-members').isVisible(), true);

      // La recherche ne garde que les lignes qui contiennent le mot ; une ligne cachée garde son état.
      await $('#pp-members-filter').fill(stag.email.split('@')[0]);
      assert.equal(await $('#pp-members label:visible').count(), 1);
      await $('#pp-members label:visible input').check();
      await $('#pp-members-filter').fill('');
      assert.equal(await $('#pp-members label:visible').count(), 11);
      assert.equal(await $('#pp-members input:checked').count(), 1);
      // « stag » a déjà « Stagiaires » : la phrase le dit, sans rien retirer.
      assert.equal(plain(await $('#pp-members label:has(input:checked) small').innerText()), 'Aussi : Stagiaires');
      // Le doublon de « rh » ne peut pas recevoir le groupe, et dit pourquoi (la première ligne seule compte).
      const twin = $('#pp-members label:has(input[data-person-id="11"])');
      assert.equal(await twin.locator('input').isDisabled(), true);
      assert.equal(
        plain(await twin.locator('small').innerText()),
        "Même adresse que la ligne n° 2 : Grist ne lit que la première ligne d'une adresse. Ajoutez le groupe à celle-là.",
      );
      await shot('membres-2-fenetre');

      // Mesures d'accessibilité de la fenêtre ouverte (contrastes, tailles, noms), en clair puis en mode sombre.
      const clean = { lowContrast: [], tiny: [], smallTargets: [], noName: [] };
      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.mouse.move(5, 5);
        await page.waitForTimeout(800);
        assert.deepEqual(await $('body').evaluate(MEASURE), clean, `la fenêtre respecte les mesures d'accessibilité (${scheme})`);
      }
      await page.emulateMedia({ colorScheme: 'light' });

      await save($);
      await $('#pp-form-modal').waitFor({ state: 'hidden' });
      await $('.status.good', { hasText: 'Groupe « Compta » : 1 personne ajoutée (écrit dans « Personnes »).' }).waitFor();
      let cells = await cellsOf(owner, doc);
      assert.deepEqual(cells[stag.email], ['L', 'Stagiaires', 'Compta'], 'le groupe de la personne est gardé, « Compta » vient en plus');
      assert.deepEqual(cells[rh.email], ['L', 'RH'], 'une personne non cochée ne bouge pas');
      await line.locator('small', { hasText: '1 personne' }).waitFor();
      assert.equal(plain(await line.locator('button').innerText()), 'Personnes…');
      await shot('membres-3-apres');
      await page.mouse.move(5, 5);
      assert.deepEqual(
        await $('body').evaluate(MEASURE),
        clean,
        "la liste des groupes et son message respectent les mesures d'accessibilité",
      );

      // Depuis la liste : une personne sort, une autre entre, le décompte le dit.
      await line.locator('button').click();
      assert.equal(await $('#pp-members input:checked').count(), 1);
      await personBox($, stag.email).uncheck();
      await personBox($, rh.email).check();
      await save($);
      await $('.status.good', {
        hasText: 'Groupe « Compta » : 1 personne ajoutée, 1 personne retirée (écrit dans « Personnes »).',
      }).waitFor();
      cells = await cellsOf(owner, doc);
      assert.deepEqual(cells[stag.email], ['L', 'Stagiaires'], 'sortie de « Compta », « Stagiaires » reste');
      assert.deepEqual(cells[rh.email], ['L', 'RH', 'Compta']);

      // Le nouveau groupe se regarde dans la barre du haut.
      await $('button.pc[data-persona="group:Compta"]').click();
      await $('.gtag', { hasText: 'Vue du groupe Compta' }).waitFor();

      assert.deepEqual(errors, [], 'aucune erreur de la page');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);

for (const kind of Object.keys(COLUMN_TYPE)) {
  const single = kind === 'Choice' || kind === 'Ref';
  test(
    `ajouter des personnes à un groupe : colonne « ${kind} » (${single ? 'un seul groupe par personne : la personne change de groupe' : 'les autres groupes sont gardés'})`,
    { skip, timeout: 240000 },
    async () => {
      const { owner, stag, rh } = await people(`mk-${kind.toLowerCase()}-${run}`, ['owner', 'stag', 'rh']);
      const doc = await lab.newDoc(owner, `membres-${kind}-${run}`);
      await seedKind(owner, doc, kind, stag, rh);
      const server = await serve(root);
      const browser = await chromium.launch();
      try {
        const { ctx, $, errors } = await openWidget(browser, { server, doc, who: owner });
        await linkPeople($);
        await $('#pp-group-name').fill('Compta');
        await $('#pp-group-name').press('Enter');
        const line = $('.gl li[data-group="Compta"]');
        await line.waitFor();
        // Le numéro de ligne de chaque groupe (références) : « Compta » vient d'être ajouté à la table des groupes.
        const ids = { RH: 1, Stagiaires: 2, Compta: 3 };
        if (kind.endsWith('Ref') || kind === 'RefList') {
          const groups = (await lab.records(owner, doc, 'Groupes')).json.records;
          assert.equal(groups.find(g => g.fields.Nom === 'Compta').id, ids.Compta, 'le groupe neuf est une ligne de la table des groupes');
        }

        // « stag » entre dans « Compta » : en choix multiple il garde « Stagiaires », en choix simple il le quitte, et la fenêtre le dit avant d'enregistrer.
        await line.locator('button').click();
        const hint = plain(await $('#pp-members > p.hint').innerText());
        assert.equal(single, /un groupe/.test(hint), "la phrase du haut dit quand une personne ne peut avoir qu'un groupe");
        await personBox($, stag.email).check();
        const said = plain(await $(`#pp-members label:has(b:text-is("${stag.email}")) small`).innerText());
        assert.equal(said, single ? 'Quitte « Stagiaires » (un seul groupe par personne).' : 'Aussi : Stagiaires');
        await save($);
        await $('.status.good', { hasText: 'Groupe « Compta » : 1 personne ajoutée (écrit dans « Personnes »).' }).waitFor();
        let cells = await cellsOf(owner, doc);
        assert.deepEqual(cells[stag.email], cellFor(kind, single ? ['Compta'] : ['Stagiaires', 'Compta'], ids));
        assert.deepEqual(cells[rh.email], cellFor(kind, ['RH'], ids), 'les autres personnes ne bougent pas');
        await line.locator('small', { hasText: '1 personne' }).waitFor();

        // « stag » sort, « rh » entre : en choix simple, « stag » n'a plus de groupe (et la fenêtre l'a dit), « rh » change de groupe.
        await line.locator('button').click();
        await personBox($, stag.email).uncheck();
        if (single)
          assert.equal(
            plain(await $(`#pp-members label:has(b:text-is("${stag.email}")) small`).innerText()),
            "N'aura plus de groupe (un seul groupe par personne).",
          );
        await personBox($, rh.email).check();
        await save($);
        await $('.status.good', {
          hasText: 'Groupe « Compta » : 1 personne ajoutée, 1 personne retirée (écrit dans « Personnes »).',
        }).waitFor();
        cells = await cellsOf(owner, doc);
        assert.deepEqual(cells[stag.email], cellFor(kind, single ? [] : ['Stagiaires'], ids));
        assert.deepEqual(cells[rh.email], cellFor(kind, single ? ['Compta'] : ['RH', 'Compta'], ids));

        assert.deepEqual(errors, [], 'aucune erreur de la page');
        await ctx.close();
      } finally {
        await browser.close();
        server.close();
      }
    },
  );
}

test(
  "ajouter des personnes à un groupe quand la table des personnes est vide : la fenêtre le dit et propose d'ajouter la première personne dans ce groupe",
  { skip, timeout: 240000 },
  async () => {
    const { owner } = await people(`mv-${run}`, ['owner']);
    const doc = await lab.newDoc(owner, `membres-vide-${run}`);
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'Personnes',
        [
          { id: 'Email', type: 'Text' },
          { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: ['RH'], choiceOptions: {} }) },
        ],
      ],
      ['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }]],
      ['BulkAddRecord', 'Projets', [null], { Nom: ['a'] }],
    ]);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { ctx, $, errors } = await openWidget(browser, { server, doc, who: owner });
      await linkPeople($);
      await $('.gl li[data-group="RH"] button').click();
      assert.equal(
        plain(await $('#pp-members > p.hint').innerText()),
        'Aucune personne dans la table « Personnes » : ajoutez-en une, elle entrera dans « RH ».',
      );
      assert.equal(await $('#pp-form-modal button.pp-modal-primary').isHidden(), true, 'rien à enregistrer : le bouton ne traîne pas');
      await $('#pp-members-new').click();
      assert.equal(await $('#pp-form-title').innerText(), 'Ajouter une personne');
      assert.equal(await $('#pp-form-modal input[type="checkbox"]:checked').count(), 1, 'le groupe est déjà coché');
      await $('#pp-person-email').fill('premiere@exemple.fr');
      await save($);
      await $('.gl li[data-group="RH"] small', { hasText: '1 personne' }).waitFor();
      assert.deepEqual((await cellsOf(owner, doc))['premiere@exemple.fr'], ['L', 'RH']);
      assert.deepEqual(errors, [], 'aucune erreur de la page');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);

test(
  "un lecteur qui enregistre les personnes d'un groupe : le refus de Grist reste à l'écran, aucun message de réussite ne le recouvre, rien n'est écrit",
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, rh, viewer } = await people(`mr-${run}`, ['owner', 'stag', 'rh', 'viewer']);
    const doc = await lab.newDoc(owner, `membres-lecteur-${run}`);
    await seedPeopleAndProjects(owner, doc, stag, rh);
    await lab.setRules(owner, doc, []);
    await lab.share(owner, doc, { [viewer.email]: 'viewers' });
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
      const ctx = await contextAs(browser, viewer);
      const { page, $, errors } = await openWidgetPage(ctx, { server, doc, viewRef });
      await openNavPage($, 'Projets');
      await $('#pp-users').click();
      await $('.gl li[data-group="RH"] button').click();
      await personBox($, stag.email).check();
      await save($);
      const refusal = $('.status', { hasText: 'Grist a refusé' });
      await refusal.waitFor({ timeout: 15000 });
      assert.match(
        await refusal.innerText(),
        /Les personnes de « RH » n'ont pas été changées\. Grist a refusé : Vous n'avez qu'un accès en lecture seule/,
      );
      await page.waitForTimeout(1500); // un message de réussite arriverait après le rechargement des tables
      assert.equal(await $('.status.good', { hasText: 'Groupe « RH »' }).count(), 0, 'aucun message de réussite par-dessus le refus');
      assert.match(await $('.status').first().innerText(), /Grist a refusé/, 'le refus est toujours là');
      assert.deepEqual((await cellsOf(owner, doc))[stag.email], ['L', 'Stagiaires'], "rien n'est écrit");
      assert.deepEqual(errors, [], 'aucune erreur de la page');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
