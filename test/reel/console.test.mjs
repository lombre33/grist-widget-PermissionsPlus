// La console du navigateur quand le widget est ouvert dans un vrai Grist : rien ne vient de notre code. Chaque cadre du widget (la page, la lecture du partage) dit ce qu'il voit
// (refus de la politique de sécurité, erreur, promesse rejetée, console.error / console.warn) et les réponses du réseau sont notées ; l'essai compare à la liste des messages
// connus. Un refus de la politique de la page, une erreur ou un fichier introuvable qui viendraient de notre code font échouer l'essai ; la politique, elle, n'est pas assouplie.
//
// Messages connus, qui ne viennent pas de notre code :
//  - deux refus de style (« style-src-elem », `grist-plugin-api.js`) : le script d'API de Grist pose sa feuille de thème en ligne, sans effet ici (le mode sombre passe par l'attribut
//    `data-grist-appearance`, que la politique ne bloque pas) ;
//  - un 403 sur `/api/docs/<document>` : la lecture du partage public (`partage/`) ; c'est la réponse d'un document privé, et le navigateur la note dans sa console.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, people, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();

// L'adresse du document dans l'API (le Grist de test la complète : l'identifiant court de la page est le début de l'identifiant long).
const isDocument = (url, doc) => new RegExp(`^/api/docs/${doc.slice(0, 8)}[^/]*$`).test(new URL(url).pathname);

// Ce que chaque cadre dit de lui-même : écrit dans la page de test par une fonction que l'essai expose (même un cadre retiré ensuite a le temps de parler).
function listen() {
  (() => {
    const say = (kind, text) => {
      try {
        window.__ppSaid(JSON.stringify({ frame: location.href.replace(/#.*/, ''), kind, text: String(text).slice(0, 300) }));
      } catch (e) {
        /* page sans la fonction */
      }
    };
    document.addEventListener('securitypolicyviolation', e => say('csp', `${e.violatedDirective} ${e.blockedURI} ${e.sourceFile || ''}`));
    addEventListener('error', e => say('error', e.message));
    addEventListener('unhandledrejection', e => say('rejection', (e.reason && e.reason.message) || e.reason));
    for (const level of ['error', 'warn']) {
      const original = console[level];
      console[level] = (...args) => {
        say(level, args.join(' '));
        return original.apply(console, args);
      };
    }
  })();
}

async function newWorld(tag) {
  const { owner } = await people(`cs-${tag}-${run}`, ['owner']);
  const doc = await lab.newDoc(owner, `console-${tag}-${run}`);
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
    ['AddRecord', 'Personnes', null, { Email: 'a@example.com', Groupes: ['RH'] }],
  ]);
  return { owner, doc };
}

// Ouvre le widget comme `owner`, attend qu'il soit dessiné et que la lecture du partage ait eu sa réponse ; rend ce que les cadres du widget ont dit et ce que le réseau leur a répondu.
async function openWidget({ browser, server, owner, doc }) {
  const { viewRef } = await lab.addWidgetPage(owner, doc, 'Projets', `${server.url}/index.html`);
  const ctx = await contextAs(browser, owner, { width: 1500, height: 1000 });
  const said = [];
  const bad = [];
  await ctx.exposeFunction('__ppSaid', text => {
    said.push(JSON.parse(text));
  });
  await ctx.addInitScript(listen);
  const ours = frame => {
    try {
      return frame.url().startsWith(server.url);
    } catch (e) {
      return false;
    }
  };
  ctx.on('response', response => {
    if (response.status() >= 400 && ours(response.frame())) bad.push({ status: response.status(), url: response.url() });
  });
  ctx.on('requestfailed', request => {
    if (ours(request.frame())) bad.push({ status: 0, url: request.url(), failure: request.failure()?.errorText });
  });
  const page = await ctx.newPage();
  const sharingRead = page.waitForResponse(response => isDocument(response.url(), doc), { timeout: 30000 });
  await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
  const frame = page.frameLocator(`iframe[src^="${server.url}"]`).first();
  await frame.locator('section.wg').first().waitFor({ timeout: 30000 });
  const probe = await sharingRead;
  await dismissPrompts(page);
  await page.waitForTimeout(1500);
  const shown = await frame.locator('section.wg').count();
  await ctx.close();
  return { said: said.filter(s => s.frame.startsWith(server.url)), bad, probeStatus: probe.status(), shown };
}

// Ce qui ne doit jamais arriver : tout ce que dit un cadre du widget, sauf les deux refus de style du script d'API de Grist.
const unknown = said =>
  said.filter(
    s =>
      !(
        s.kind === 'csp' &&
        /^style-src-elem inline https:\/\/docs\.getgrist\.com\/grist-plugin-api\.js$/.test(
          s.text.replace(/:\d+:\d+$/, '').replace(/:\d+$/, ''),
        )
      ),
  );

test(
  "console, document privé : rien ne vient de notre code, seuls le script d'API de Grist (2 styles) et la lecture du partage (403) parlent",
  { skip, timeout: 120000 },
  async () => {
    const world = await newWorld('prive');
    const server = await serve(root);
    const browser = await chromium.launch();
    try {
      const { said, bad, probeStatus, shown } = await openWidget({ browser, server, ...world });
      assert.ok(shown > 0, 'le widget est dessiné');
      assert.equal(probeStatus, 403, 'le document est privé : la lecture du partage reçoit 403');
      assert.deepEqual(
        unknown(said),
        [],
        `aucun refus de politique, erreur ni avertissement venant de notre code : ${JSON.stringify(unknown(said))}`,
      );
      assert.ok(said.filter(s => s.kind === 'csp').length <= 2, "au plus les deux refus de style du script d'API");
      assert.deepEqual(
        bad.map(b => `${b.status} ${isDocument(b.url, world.doc) ? 'document' : b.url}`),
        ['403 document'],
        `un seul 403 (la lecture du partage), aucun fichier du widget introuvable ni requête abandonnée : ${JSON.stringify(bad)}`,
      );
    } finally {
      await browser.close();
      server.close();
    }
  },
);

test('console, document public : la lecture du partage reçoit 200, plus aucune réponse en erreur', { skip, timeout: 120000 }, async () => {
  const world = await newWorld('public');
  await lab.share(world.owner, world.doc, { 'everyone@getgrist.com': 'viewers' });
  const server = await serve(root);
  const browser = await chromium.launch();
  try {
    const { said, bad, probeStatus, shown } = await openWidget({ browser, server, ...world });
    assert.ok(shown > 0, 'le widget est dessiné');
    assert.equal(probeStatus, 200, 'le document est public : la lecture du partage reçoit 200');
    assert.deepEqual(
      unknown(said),
      [],
      `aucun refus de politique, erreur ni avertissement venant de notre code : ${JSON.stringify(unknown(said))}`,
    );
    assert.deepEqual(bad, [], `aucune réponse en erreur, aucune requête abandonnée : ${JSON.stringify(bad)}`);
  } finally {
    await browser.close();
    server.close();
  }
});
