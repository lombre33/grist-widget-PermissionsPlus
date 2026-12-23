// L'onboarding du premier lancement, dans un vrai Grist (Playwright) : la bande « Premiers pas » (trois gestes, « Tutoriel », « Compris ») s'affiche la première fois seulement, jusqu'à « Compris »
// ou au premier changement, et le souvenir reste d'un chargement à l'autre. C'est la seule bande à l'arrivée : l'absence de table de personnes se lit sur « Types d'utilisateurs » (un point) et au
// bout de « Voir en tant que », et la barre du bas ne garde pas de consigne permanente.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dismissPrompts, lookAsStagiaires, newRun, openWidget, skip, startLab } from './aides.mjs';

const run = newRun();

async function reload(page, $) {
  await page.reload();
  await $('section.wg').first().waitFor({ timeout: 30000 });
  await dismissPrompts(page);
}

test(
  'Premiers pas : montrée la première fois, fermée par « Compris » ou par un premier changement, jamais redonnée ; aucune autre bande',
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`pp-${run}`, `premiers-pas-${run}`);
    try {
      // Un navigateur neuf : la bande dit les trois gestes, avec le tutoriel et « Compris ».
      const first = await openWidget(browser, { server, doc, who: owner, land: null });
      const band = first.$('#pp-first-steps');
      await band.waitFor();
      const said = await band.innerText();
      assert.match(said, /Premiers pas/);
      assert.match(said, /1\. Choisissez qui regarder\./);
      assert.match(said, /2\. Survolez, cliquez une icône\./);
      assert.match(said, /3\. Relisez, puis « Valider »\./);
      assert.match(await band.locator('a.help').getAttribute('href'), /^tuto\/widget\.html#tour$/);
      // La mise en page tient à 1500 px : le titre, « Tutoriel » et « Compris » sur la première rangée, les trois gestes ensemble sur la seconde (jamais « Compris » seul sur une rangée à part).
      const tops = await band.evaluate(el => {
        const top = sel => Math.round(el.querySelector(sel).getBoundingClientRect().top);
        return {
          title: top('b'),
          ok: top('#pp-steps-ok'),
          steps: [...el.querySelectorAll('.stepslist span')].map(s => Math.round(s.getBoundingClientRect().top)),
          height: el.getBoundingClientRect().height,
        };
      });
      assert.ok(Math.abs(tops.ok - tops.title) < 8, `« Compris » est sur la rangée du titre (${JSON.stringify(tops)})`);
      assert.equal(new Set(tops.steps).size, 1, `les trois gestes tiennent sur une rangée (${JSON.stringify(tops)})`);
      assert.ok(tops.height < 80, `la bande ne dépasse pas deux rangées (${tops.height} px)`);
      assert.ok(
        Number.parseFloat(await band.evaluate(el => getComputedStyle(el).paddingLeft)) >= 8,
        'la bande a sa marge intérieure (la classe « steps » du panneau des types ne la lui retire pas)',
      );
      assert.equal(await first.$('.stage > .banner').count(), 1, 'une seule bande à la première ouverture');
      assert.equal(await first.$('footer.bot').locator('.pending').innerText(), '', 'la barre du bas ne garde pas de phrase permanente');
      // Pas de table de personnes reliée : un point et son info-bulle sur le bouton, et le lien au bout des pastilles, qui ouvre le panneau à l'étape 1.
      await first.$('#pp-users .dot').waitFor();
      assert.match(await first.$('#pp-users').getAttribute('title'), /Pas de table de personnes reliée/);
      await first.$('#pp-link-people').click();
      await first.$('.drawer .up').waitFor();
      await first.$('#pp-users').click();
      await first.$('.drawer').waitFor({ state: 'detached' });
      assert.equal(await first.$('#pp-validate').isDisabled(), true);

      // « Compris » la ferme, et elle ne revient pas au chargement suivant.
      await first.$('#pp-steps-ok').click();
      await band.waitFor({ state: 'detached' });
      await reload(first.page, first.$);
      assert.equal(await first.$('#pp-first-steps').count(), 0, 'après « Compris », la bande ne revient pas');
      assert.deepEqual(first.errors, [], 'aucune erreur dans la page');
      await first.ctx.close();

      // Un autre navigateur neuf : la bande revient ; le premier changement posé la ferme pour de bon.
      const second = await openWidget(browser, { server, doc, who: owner });
      await second.$('#pp-first-steps').waitFor();
      await lookAsStagiaires(second.$);
      await second.$('#pp-first-steps').waitFor({ state: 'detached' });
      await reload(second.page, second.$);
      assert.equal(await second.$('#pp-first-steps').count(), 0, 'après un premier changement, la bande ne revient pas');
      assert.deepEqual(second.errors, [], 'aucune erreur dans la page');
      await second.ctx.close();
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);

// Trois endroits disent qu'il manque la table des personnes : la même phrase, le même bouton, et chaque bouton montre l'étape 1 du panneau « Types d'utilisateurs ».
test(
  'sans table des personnes reliée : « Relier les personnes » partout, et le bouton mène à l’étape 1 ; une fois reliée, il disparaît',
  { skip, timeout: 240000 },
  async () => {
    const { owner, doc, server, browser } = await startLab(`rp-${run}`, `relier-${run}`);
    try {
      const { $, page, errors, ctx } = await openWidget(browser, { server, doc, who: owner });
      const step = $('#pp-link-step');
      const shown = async from => {
        await $('#pp-link-step.is-shown').waitFor();
        assert.equal(await step.evaluate(el => el === document.activeElement), true, `${from} : le focus est à l'étape 1`);
        assert.equal(await $('#pp-existing-table').isVisible(), true, `${from} : la table à relier se choisit là`);
      };
      const FIRST = /^Il faut d'abord relier les personnes\.\s*Relier les personnes$/;

      // Le bas du panneau « Droits » : le bouton ouvre l'autre panneau à la place.
      if (!(await $('#pp-rights').isVisible())) await $('#pp-more').click();
      await $('#pp-rights').click();
      assert.match(await $('#pp-copy-none').innerText(), FIRST);
      await $('#pp-copy-none button').click();
      await shown('« Droits »');

      // L'étape 2 du même panneau ; « Pas de groupes », choisi avant, ne laisse pas l'étape 1 vide.
      await $('input[data-source="none"]').click();
      await $('#pp-existing-table').waitFor({ state: 'detached' });
      assert.match(await $('#pp-groups-none').innerText(), FIRST);
      await $('#pp-groups-none button').click();
      await shown('étape 2');

      // Le bout de « Voir en tant que ».
      await $('#pp-users').click();
      await $('.drawer').waitFor({ state: 'detached' });
      const link = $('#pp-link-people');
      if (await link.isVisible()) {
        assert.equal((await link.innerText()).trim(), 'Relier les personnes');
        await link.click();
      } else await $('#pp-who-select').selectOption({ label: 'Relier les personnes' });
      await shown('« Voir en tant que »');

      // Reliée : plus rien à relier nulle part.
      await $('#pp-link-step button.primary').click();
      await $('#pp-groups-none').waitFor({ state: 'detached' });
      assert.equal(await page.getByRole('button', { name: 'Relier les personnes' }).count(), 0);
      assert.deepEqual(errors, []);
      await ctx.close();
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
