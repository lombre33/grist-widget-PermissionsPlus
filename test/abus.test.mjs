// Les pannes et les fausses manœuvres, sans vrai Grist : un faux Grist (test/faux-grist.mjs) dont on fait échouer les lectures et les écritures, le widget ouvert dans un vrai navigateur.
// Ce que ces essais gardent : une erreur n'est jamais silencieuse (la personne lit une phrase, pas une console), rien n'est redemandé en boucle, rien ne reste figé, et un double clic
// n'envoie pas deux fois les mêmes règles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { serve } from './reel/serveur.mjs';
import { fauxGrist } from './faux-grist.mjs';

const root = new URL('..', import.meta.url).pathname;
let chromium = null;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch (e) {
  /* sans Playwright, ces essais sont sautés */
}

// Un widget ouvert sur le faux Grist ; `errors` garde les erreurs de page (promesse perdue, exception) pour que chaque essai dise lesquelles il attend.
async function withWidget(run) {
  const server = await serve(root);
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
    await ctx.route('https://docs.getgrist.com/grist-plugin-api.js', route =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: `(${fauxGrist.toString()})();` }),
    );
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${server.url}/index.html`);
    await page.locator('.gwin').first().waitFor({ timeout: 15000 });
    await run({ page, errors, faux: fn => page.evaluate(fn) });
  } finally {
    await browser.close();
    server.close();
  }
}

const hideSalary = async page => {
  await page.locator('section[data-table="Projets"] th[data-col="Salaire"]').first().hover();
  await page.locator('#pp-float .fb[data-effect="hide"]').click();
  await page.locator('#pp-validate', { hasText: 'Valider (1)' }).waitFor();
};
const notice = page => page.locator('.bot .status').innerText();
const applied = page => page.evaluate(() => window.__faux.applied.length);

test(
  'une table qui ne se lit pas est dite une fois : le widget ne la redemande pas à chaque dessin',
  { skip: !chromium, timeout: 60000 },
  async () => {
    await withWidget(async ({ page, errors, faux }) => {
      await faux(() => {
        window.__faux.failFetch.Projets = 'Access denied for table Projets';
      });
      await page.locator('#pp-data').check();
      await page.locator('.bot .status', { hasText: 'Access denied for table Projets' }).waitFor();
      await page.waitForTimeout(1500);
      const reads = await page.evaluate(() => window.__faux.fetchCount.Projets);
      assert.ok(reads <= 3, `la lecture a été redemandée ${reads} fois en 1,5 s (une boucle de dessin)`);
      assert.deepEqual(errors, []);
    });
  },
);

test(
  "Grist refuse l'application : la phrase le dit, rien n'est coincé, « Valider » reste utilisable",
  { skip: !chromium, timeout: 60000 },
  async () => {
    await withWidget(async ({ page, errors, faux }) => {
      await hideSalary(page);
      await faux(() => {
        window.__faux.failApply = 'Blocked by structure access rules';
      });
      await page.locator('#pp-validate').click();
      await page.locator('#pp-impact-apply').click();
      await page.locator('.bot .status', { hasText: "Rien n'a été appliqué" }).waitFor();
      assert.match(
        await notice(page),
        /Rien n'a été modifié\. Appliquez sans sauvegarde \(« Autres options… »\)/,
        "l'essentiel : le fait et le geste",
      );
      await page.locator('.bot .status summary', { hasText: 'Détails' }).click();
      assert.match(await notice(page), /structure \(tables, colonnes, pages\) à certaines personnes/, 'le pourquoi se déplie');
      assert.equal(await page.locator('#pp-validate').isDisabled(), false, '« Valider » est de nouveau utilisable');
      assert.deepEqual(errors, []);
    });
  },
);

test(
  "les règles sont parties mais le document ne se relit pas : la phrase le dit, « Valider » s'éteint, aucune erreur muette",
  { skip: !chromium, timeout: 60000 },
  async () => {
    await withWidget(async ({ page, errors, faux }) => {
      await hideSalary(page);
      await page.locator('#pp-validate').click();
      await faux(() => {
        window.__faux.failFetch._grist_ACLRules = 'Network down';
      });
      await page.locator('#pp-impact-apply').click();
      await page.locator('.bot .status', { hasText: 'envoyées à Grist' }).waitFor();
      assert.match(await notice(page), /n'a pas pu relire le document \(Network down\)\. Rechargez la page/);
      assert.equal(
        await page.locator('#pp-validate').isDisabled(),
        true,
        'un deuxième envoi doublerait les règles : « Valider » reste éteint',
      );
      assert.equal(await page.locator('.bot .status button', { hasText: 'Recharger' }).count(), 1, 'le geste à faire est un bouton');
      assert.equal(await applied(page), 1, 'un seul lot est parti');
      assert.deepEqual(errors, []);
    });
  },
);

test("un double clic sur « Appliquer » n'envoie qu'un seul lot", { skip: !chromium, timeout: 60000 }, async () => {
  await withWidget(async ({ page, faux }) => {
    await hideSalary(page);
    await faux(() => {
      window.__faux.delay = 500;
    });
    await page.locator('#pp-validate').click();
    await page.locator('#pp-impact-apply').dblclick();
    await page.waitForTimeout(1200);
    assert.equal(await applied(page), 1, 'le deuxième clic ne renvoie rien');
  });
});

test("une promesse que personne n'attendait est dite à la personne, une seule fois", { skip: !chromium, timeout: 60000 }, async () => {
  await withWidget(async ({ page, errors }) => {
    await page.evaluate(() => {
      Promise.reject(new Error('boum'));
    });
    await page.locator('.bot .status', { hasText: "Quelque chose n'a pas fonctionné : boum" }).waitFor();
    await page.evaluate(() => {
      Promise.reject(new Error('boum'));
    });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.bot .status', { hasText: 'boum' }).count(), 1);
    assert.deepEqual(errors, ['boum', 'boum'], "la console garde l'erreur d'origine");
  });
});

test(
  'un dessin qui échoue laisse un message et un bouton « Recharger », pas un écran figé',
  { skip: !chromium, timeout: 60000 },
  async () => {
    await withWidget(async ({ page }) => {
      // Le prochain élément que le widget crée échoue une seule fois, puis tout redevient normal.
      await page.evaluate(() => {
        const create = document.createElement;
        document.createElement = function (...args) {
          document.createElement = create;
          throw new Error('dessin impossible');
        };
      });
      // Un clic, pas `check()` : `check()` attend ensuite que la case soit cochée, ce que le dessin qui échoue peut empêcher (il expirait alors, sans dire pourquoi).
      await page.locator('#pp-data').click();
      await page
        .locator('#app p.banner.bad[role="alert"]', { hasText: "L'affichage a rencontré une erreur (dessin impossible)" })
        .waitFor();
      assert.equal(await page.locator('#pp-reload').count(), 1);
    });
  },
);

test(
  "le volet de gauche ne montre pas « Données source » ; le faux Grist s'ouvre sur la première page, que le volet marque, comme Grist",
  { skip: !chromium, timeout: 60000 },
  async () => {
    await withWidget(async ({ page }) => {
      assert.equal(await page.locator('.gnav .gp[data-page="raw"]').count(), 0, 'plus de ligne « Données source »');
      const text = await page.locator('.gnav').innerText();
      assert.doesNotMatch(text, /Données source|Outils/);
      assert.match(text, /Projets/);
      assert.equal(await page.locator('section.wg').count(), 1, 'à l’ouverture : la table de la première page, pas toutes les tables');
      assert.equal(await page.locator('section.wg').first().getAttribute('data-table'), 'Projets');
      assert.equal(await page.locator('.gnav .gp.is-current').getAttribute('title'), 'Projets', 'le volet marque la page ouverte');
      assert.equal(await page.locator('.stage .pagetitle:not(.sr)').count(), 0, 'plus de titre « Données source » au centre');
    });
  },
);
