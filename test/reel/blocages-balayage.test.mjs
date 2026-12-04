// Le balayage des boutons éteints, dans un vrai Grist, sur un document déjà chargé (des règles appliquées, des personnes, des lignes), comme le voit une vraie personne : pour chaque rôle
// (propriétaire, éditeur, lecteur), chaque panneau ouvert, tout contrôle éteint (`disabled` ou `aria-disabled`) porte une raison lisible dans son info-bulle, et la page ne lève aucune
// erreur. Un bouton éteint sans raison est un blocage silencieux : cet essai le trouve, il n'attend pas qu'une personne le rencontre.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { validate } from '../../js/app/actions/apply.js';
import {
  chromium,
  contextAs,
  newRun,
  openNavPage,
  openWidgetPage,
  people,
  root,
  seedPeopleAndProjects,
  skip,
  storeSimulating,
  wait,
} from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();
const MIN_REASON = 12; // une raison tient en plus de quelques lettres

// Les contrôles éteints de la page du widget, avec ce qui les nomme et leur raison.
const disabledControls = $ =>
  $('button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled="true"]').evaluateAll(list =>
    list.map(el => ({
      tag: el.tagName.toLowerCase(),
      id: el.id || el.dataset.mx || el.dataset.act || '',
      text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 50),
      reason: (el.getAttribute('title') || '').trim(),
    })),
  );

test(
  'document chargé, trois rôles, tous les panneaux : aucun bouton éteint sans raison, aucune erreur de page',
  { skip, timeout: 540000 },
  async () => {
    const { owner, stag, rh, viewer } = await people(`bal-${run}`, ['owner', 'stag', 'rh', 'viewer']);
    const doc = await lab.newDoc(owner, `blocages-balayage-${run}`);
    await seedPeopleAndProjects(owner, doc, stag, rh);
    await lab.share(owner, doc, { [viewer.email]: 'viewers' });
    // Des règles déjà appliquées (la table des sauvegardes existe) : ce que voit une personne qui ouvre un document vécu, pas un document neuf.
    const { port, store } = await storeSimulating(owner, doc);
    store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' });
    const applied = await validate(store, port, { backup: true, label: 'essai' });
    assert.equal(applied.ok, true, applied.error);
    await wait(2500);
    const server = await serve(root);
    const browser = await chromium.launch();
    const unexplained = [];
    const seen = new Map();
    try {
      const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
      for (const [role, who] of [
        ['propriétaire', owner],
        ['éditeur', stag],
        ['lecteur', viewer],
      ]) {
        const ctx = await contextAs(browser, who, { width: 1500, height: 1000 });
        const { $, errors } = await openWidgetPage(ctx, { server, doc, viewRef });
        const scan = async where => {
          for (const c of await disabledControls($)) {
            seen.set(`${role}|${c.tag}|${c.id}|${c.text}`, where);
            if (c.reason.length < MIN_REASON)
              unexplained.push(
                `${role} · ${where} : <${c.tag}> « ${c.text} » (${c.id || 'sans id'}) éteint sans raison (info-bulle : « ${c.reason} »)`,
              );
          }
        };
        await openNavPage($, 'Projets');
        await scan('page de départ');
        // Un premier changement au brouillon, comme le fait une personne, puis chaque panneau.
        await $('section[data-table="Projets"] th[data-col="Nom"]').first().hover();
        const hide = $('#pp-float .fb[data-effect="hide"]');
        if ((await hide.count()) && !(await hide.isDisabled())) await hide.click();
        await scan('après un changement au brouillon');
        for (const [button, where] of [
          ['#pp-open-rules', 'règles d’accès'],
          ['#pp-open-matrix', 'qui voit quoi'],
          ['#pp-users', 'types d’utilisateurs'],
          ['#pp-structure', 'structure'],
          ['#pp-validate', 'impact avant validation'],
        ]) {
          const opener = $(button);
          if (!(await opener.count()) || (await opener.isDisabled())) continue;
          await opener.click();
          await wait(500);
          await scan(where);
          if (button === '#pp-open-rules')
            for (const tab of ['saves', 'rules']) {
              await $(`[data-tab="${tab}"]`).click();
              await wait(300);
              await scan(`règles d’accès, onglet ${tab}`);
            }
          if (button === '#pp-open-matrix') {
            await $('#pp-matrix-cols summary').click();
            await wait(300);
            await scan('qui voit quoi, menu des colonnes');
          }
        }
        const lint = $('#pp-open-lint');
        if ((await lint.count()) && !(await lint.isDisabled())) {
          await lint.click();
          await wait(500);
          await scan('relecture de sécurité');
        }
        assert.deepEqual(errors, [], `${role} : aucune erreur de page`);
        await ctx.close();
      }
    } finally {
      await browser.close();
      server.close();
    }
    assert.ok(seen.size > 0, 'le balayage a bien rencontré des contrôles éteints (sinon il ne vérifie rien)');
    assert.deepEqual(unexplained, [], `des contrôles éteints sans raison :\n${unexplained.join('\n')}`);
  },
);
