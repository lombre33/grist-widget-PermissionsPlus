// Le panneau « Types d'utilisateurs », étapes 3 et 4, dans un vrai Grist : le rôle des groupes et des personnes (deux pastilles), puis « Voir comme une personne » (un seul champ :
// une adresse de la table des personnes, proposée par la liste, ou n'importe quelle adresse e-mail), avec ce que Grist répond vraiment à cette personne.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRun, openWidget, skip, startLab, wait } from './aides.mjs';

const run = newRun();

test(
  "types d'utilisateurs : rôle des groupes et des personnes, voir comme une personne ou une adresse",
  { skip, timeout: 180000 },
  async () => {
    const { owner, stag, rh, doc, server, browser } = await startLab(run, `types-${run}`);
    try {
      const { ctx, $, shot, errors } = await openWidget(browser, { server, doc, who: owner });
      await $('#pp-users').click();

      // Sans table de personnes reliée : le champ attend une adresse e-mail, il n'y a pas de liste à proposer.
      assert.equal(await $('#pp-person').getAttribute('placeholder'), 'prenom.nom@exemple.fr');
      assert.equal(await $('#pp-person').getAttribute('list'), null, 'pas de liste sans table des personnes');
      assert.equal(await $('.up select#pp-person, .up select#pp-role').count(), 0, "plus aucune des listes d'avant");

      await $('#pp-existing-table').selectOption('Personnes');
      await $('#pp-existing-col').selectOption('Email');
      await $('button', { hasText: 'Relier cette table' }).click();
      await $('button.pc[data-persona="group:Stagiaires"]').waitFor();
      // Le panneau se redessine à l'affichage suivant (une lecture du document qui finit, le partage public) : `scrollIntoViewIfNeeded` ne se rejoue pas quand le champ vient d'être remplacé
      // (« Element is not attached to the DOM »), alors que le survol attend le nouveau champ et l'amène à l'écran lui aussi.
      await $('#pp-person').hover();

      // Avec la table reliée : le champ propose les adresses de la table (une option par personne), et le rôle est « Éditeur » au départ.
      assert.equal(await $('#pp-person').getAttribute('placeholder'), 'Personne ou adresse e-mail');
      assert.equal(await $('#pp-person').getAttribute('list'), 'pp-people');
      assert.deepEqual(
        (await $('#pp-people option').evaluateAll(nodes => nodes.map(n => n.value))).sort(),
        [rh.email, stag.email].sort(),
        'une proposition par adresse de la table',
      );
      assert.equal(await $('#pp-role input[data-role="editors"]').isChecked(), true);
      assert.equal(await $('#pp-role input[data-role="viewers"]').isChecked(), false);
      assert.equal(await $('#pp-role').getAttribute('role'), 'radiogroup');
      assert.match(await $('#pp-role-label').innerText(), /Rôle des groupes et des personnes/);
      assert.match(await $('.rolerow .qm').getAttribute('title'), /Permissions\+ ne peut pas le lire/);
      await shot('types-utilisateurs-etapes-3-4');

      // Le détail est derrière le « ? » : en info-bulle à la souris, et au clic, au toucher ou au clavier une bulle qui se referme avec Échap.
      await $('.rolerow .qm').click();
      assert.match(await $('.tipbubble').innerText(), /Permissions\+ ne peut pas le lire/);
      await $('.rolerow .qm').press('Escape');
      await $('.tipbubble').waitFor({ state: 'detached' });
      await $('.up h4 .qm').click();
      assert.match(await $('.tipbubble').innerText(), /Rien n'est écrit dans le document/);
      await $('.up h4 .qm').press('Escape');
      await $('.tipbubble').waitFor({ state: 'detached' });
      assert.equal(await $('.up').isVisible(), true, 'Échap referme la bulle, pas le panneau');

      // Une adresse de la table : la personne est retrouvée (même en capitales), le faux Grist la regarde comme éditeur, la barre lui donne sa pastille.
      await $('#pp-person').fill(stag.email.toUpperCase());
      await $('#pp-person-view').click();
      await $('.gtag', { hasText: `Vue de ${stag.email} (éditeur)` }).waitFor();
      assert.equal(await $('#pp-person').inputValue(), stag.email, "le champ garde l'adresse de la personne regardée");
      assert.match(await $('button.pc[aria-checked="true"]').getAttribute('data-persona'), /^person:/);
      assert.equal(await $('#pp-person-note').isHidden(), true);

      // Le rôle change aussi celui de la personne regardée.
      await $('#pp-role input[data-role="viewers"]').check({ force: true });
      await $('.gtag', { hasText: `Vue de ${stag.email} (lecteur)` }).waitFor();
      assert.equal(await $('#pp-role input[data-role="viewers"]').isChecked(), true);
      await $('#pp-role input[data-role="editors"]').check({ force: true });
      await $('.gtag', { hasText: `Vue de ${stag.email} (éditeur)` }).waitFor();

      // Entrée valide le champ, comme « Voir ».
      await $('#pp-person').fill(rh.email);
      await $('#pp-person').press('Enter');
      await $('.gtag', { hasText: `Vue de ${rh.email} (éditeur)` }).waitFor();

      // Choisir une proposition de la liste du navigateur voit tout de suite la personne (sans « Voir ») ; une frappe, non.
      await $('#pp-person').evaluate((input, address) => {
        input.value = address;
        input.dispatchEvent(new window.InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
      }, stag.email);
      await $('.gtag', { hasText: `Vue de ${stag.email} (éditeur)` }).waitFor();
      await $('#pp-person').fill(rh.email);
      await wait(500);
      assert.equal(await $('.gtag', { hasText: `Vue de ${stag.email}` }).count(), 1, 'taper une adresse ne la regarde pas avant « Voir »');

      // Une adresse inconnue du document : une adresse de plus, regardée comme une personne connectée qui n'est pas dans la table.
      await $('#pp-person').fill('inconnu@exemple.fr');
      await $('#pp-person-view').click();
      await $('.gtag', { hasText: 'Vue de inconnu@exemple.fr (éditeur)' }).waitFor();
      assert.equal(await $('button.pc[aria-checked="true"]').getAttribute('data-persona'), 'email');

      // Ce qui n'est pas une adresse : une phrase dit quoi faire, rien ne change, et elle s'efface dès qu'on retape.
      await $('#pp-person').fill('pas une adresse');
      await $('#pp-person-view').click();
      assert.equal(await $('#pp-person-note').innerText(), 'Saisissez une adresse e-mail valide.');
      await $('.gtag', { hasText: 'Vue de inconnu@exemple.fr' }).waitFor();
      await $('#pp-person').fill('');
      await $('#pp-person-view').click();
      assert.match(await $('#pp-person-note').innerText(), /Choisissez une personne ou saisissez une adresse e-mail/);
      await $('#pp-person').fill('a');
      assert.equal(await $('#pp-person-note').isHidden(), true, "la phrase s'efface quand on retape");

      // Regarder un autre type vide le champ : on ne regarde plus une personne.
      await $('button.pc[data-persona="group:Stagiaires"]').click();
      await $('.gtag', { hasText: 'Vue du groupe Stagiaires' }).waitFor();
      assert.equal(await $('#pp-person').inputValue(), '');

      // Au clavier : les flèches passent d'une pastille de rôle à l'autre (deux boutons radio du même groupe).
      await $('#pp-role input[data-role="editors"]').focus();
      await $('#pp-role input[data-role="editors"]').press('ArrowRight');
      await $('#pp-role input[data-role="viewers"]:checked').waitFor();

      assert.deepEqual(errors, [], 'aucune erreur de la page');
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
