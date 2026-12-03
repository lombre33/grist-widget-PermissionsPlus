// La relecture de sécurité dans le widget, ouvert par un propriétaire dans un vrai Grist (Playwright) : la pastille « Points à vérifier », le volet, le correctif qui va au brouillon.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, newRun, openWidget, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();

test(
  'la pastille compte les points, le volet les liste, « Réserver aux propriétaires » les règle au brouillon',
  { skip, timeout: 120000 },
  async () => {
    const { owner, rh } = await people(`ru-${run}`, ['owner', 'rh']);
    const doc = await lab.newDoc(owner, `relecture-ui-${run}`);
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
      ['AddRecord', 'Personnes', null, { Email: rh.email, Groupes: ['L', 'RH'] }],
    ]);
    await lab.share(owner, doc, { [rh.email]: 'editors' });
    await lab.setRules(owner, doc, [
      ['Projets', '*', 'user.Access == OWNER', '+R'],
      ['Projets', '*', '"RH" in user.Personne.Groupes', '+R'],
      ['Projets', '*', '', '-R'],
    ]);
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { $, shot } = await openWidget(browser, { server, doc, who: owner });

      assert.match(
        await $('#pp-open-lint').innerText(),
        /Points à vérifier \(1\)/,
        'un point : la table des personnes est ouverte aux éditeurs',
      );
      assert.equal(await $('#pp-open-lint').getAttribute('aria-expanded'), 'false');
      await $('#pp-open-lint').click();
      await $('#pp-lint').waitFor();
      await shot('relecture');
      assert.equal(await $('#pp-lint li.lintpt').count(), 1);
      assert.match(await $('#pp-lint li.lintpt .ttl').innerText(), /Les éditeurs peuvent s'ajouter à un groupe/);
      assert.match(await $('#pp-lint .ls-detail .lvl').innerText(), /Danger/);
      assert.match(
        await $('#pp-lint .ls-item').getAttribute('title'),
        /Les éditeurs peuvent s'ajouter à un groupe/,
        "le titre entier est dans l'info-bulle",
      );
      assert.match(
        await $('#pp-lint .ls-why').innerText(),
        /choisit ses propres droits/,
        "l'explication est écrite en toutes lettres, à droite",
      );
      assert.equal(await $('#pp-lint .ls-act button.fix').count(), 1, "le correctif est dans la barre d'action");
      assert.equal(
        await $('#pp-lint').getAttribute('data-show'),
        'detail',
        'un seul point : on arrive directement sur son détail, même sur un cadre étroit',
      );
      assert.equal(await $('#pp-lint .ls-back').count(), 0, "et il n'y a pas de liste où revenir");

      await $('#pp-lint button.fix').click();
      await $('#pp-lint li.lintpt').waitFor({ state: 'detached' });
      assert.match(await $('#pp-lint').innerText(), /Rien à signaler/, 'le correctif est au brouillon : plus de point');
      await $('#pp-lint-close').click();
      await $('#pp-lint').waitFor({ state: 'detached' });
      assert.match(await $('#pp-open-lint').innerText(), /rien à signaler/);
      assert.match(await $('.bot .status').innerText(), /en attente/, "rien n'est appliqué : un changement en attente");
      assert.equal((await lab.records(rh, doc, 'Personnes')).status, 200, "et Grist n'a pas changé : l'éditeur lit encore la table");
      await $('#pp-undo').click();
      await $('#pp-open-lint').click();
      await $('#pp-lint li.lintpt').waitFor();
      assert.match(await $('#pp-open-lint').innerText(), /Points à vérifier \(1\)/, '« Annuler » rend le point');
    } finally {
      await browser.close();
      await server.close?.();
    }
  },
);
