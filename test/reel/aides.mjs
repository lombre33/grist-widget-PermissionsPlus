// Ce que les essais d'un vrai Grist ont en commun : Playwright (s'il est installé), le dossier du dépôt, un identifiant de passe, ouvrir Grist « en tant que » quelqu'un,
// et le document de départ de presque tous les essais (une table de personnes avec leurs groupes, une table de projets).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { createStore } from '../../js/app/store.js';
import { validate } from '../../js/app/apply.js';

const require = createRequire(import.meta.url);
export let chromium = null;
try {
  ({ chromium } = require('playwright'));
} catch (e) {
  /* pas de Playwright : essai sauté */
}

// Sauter les essais « navigateur » sans Grist de test ou sans Playwright ; ceux qui n'ont besoin que de Grist utilisent `lab.enabled()`.
export const skip = !lab.enabled() || !chromium;
export const root = new URL('../..', import.meta.url).pathname;
export const newRun = () => Date.now().toString(36);
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export const EDITORS = { kind: 'role', value: 'editors', role: 'editors' };

// Un contexte de navigateur connecté comme `who` (connexion de test de Grist), qui sert le script d'API des widgets depuis le Grist de test (l'adresse officielle n'est pas jointe).
export async function contextAs(browser, who, viewport = { width: 1200, height: 800 }) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addCookies(await lab.browserCookies(who.email));
  await lab.serveWidgetApi(ctx);
  return ctx;
}

// Grist ouvre parfois une invite (choix d'accès du widget, aide) : Échap la referme, trois fois pour celles qui s'enchaînent.
export async function dismissPrompts(page) {
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
}

// La sonde (test/reel/sonde/) ouverte par `who` dans la page `viewRef` du document : ce que Grist lui a remis (`#out`, lu en JSON). `serverUrl` : le serveur d'essai qui sert la sonde.
export async function readProbe(browser, serverUrl, doc, who, viewRef) {
  const ctx = await contextAs(browser, who);
  try {
    const page = await ctx.newPage();
    await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
    const out = page.frameLocator(`iframe[src^="${serverUrl}"]`).first().locator('#out[data-done="1"]');
    await dismissPrompts(page);
    await out.waitFor({ timeout: 40000 });
    return JSON.parse(await out.innerText());
  } finally {
    await ctx.close();
  }
}

// Valide le brouillon comme le fait le widget (sans sauvegarde), vérifie que Grist l'a pris, et laisse le temps au document de se recharger.
export async function validateAndSettle(store, port) {
  const result = await validate(store, port, { backup: false });
  assert.equal(result.ok, true, result.error);
  await wait(2500);
  return result;
}

// Des personnes du laboratoire, une par nom : `{ owner, stag }` pour `people('x', ['owner', 'stag'])` (adresses `owner-x@example.com`…).
export async function people(tag, names) {
  return Object.fromEntries(await Promise.all(names.map(async name => [name, await lab.person(`${name}-${tag}@example.com`)])));
}

// Le monde des essais de comparaison : un propriétaire et quatre personnes (stagiaire, RH, lecteur, éditeur connecté absent de la table des personnes).
export async function world(tag) {
  const { owner, stag, rh, viewer, dehors } = await people(tag, ['owner', 'stag', 'rh', 'viewer', 'dehors']);
  return { owner, who: { stag, rh, viewer, dehors } };
}

// Le document de départ : les personnes `stag` (Stagiaires) et `rh` (RH) avec leurs groupes, deux projets (le second est « Secret »), et le rôle d'éditeur pour les deux.
export async function seedPeopleAndProjects(owner, doc, stag, rh) {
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
        { id: 'Statut', type: 'Text' },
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
    ['BulkAddRecord', 'Projets', [null, null], { Nom: ['a', 'b'], Salaire: [10, 20], Statut: ['Ok', 'Secret'] }],
  ]);
  await lab.share(owner, doc, { [stag.email]: 'editors', [rh.email]: 'editors' });
}

// Un magasin tout neuf, lu dans Grist avec toutes ses lignes, qui regarde le document comme `persona` (les éditeurs par défaut) : ce que la simulation dit après un changement de règles.
export async function freshStore(port, persona = EDITORS) {
  const store = createStore(port);
  await store.load();
  await store.loadAllRows();
  store.set({ persona: { ...persona } });
  return store;
}
