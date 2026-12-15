// Ce que les essais d'un vrai Grist ont en commun : Playwright (s'il est installé), le dossier du dépôt, un identifiant de passe, ouvrir Grist « en tant que » quelqu'un,
// et le document de départ de presque tous les essais (une table de personnes avec leurs groupes, une table de projets).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { createStore } from '../../js/app/state/store.js';
import { validate } from '../../js/app/actions/apply.js';
import { restPort } from './rest-port.mjs';
import { serve } from './serveur.mjs';
import { linkFor } from '../../js/app/actions/people-setup.js';
import { readModel } from '../../js/acl/rules/model.js';
import { Ruler, viewOfTable } from '../../js/acl/simulate/ruler.js';
import { buildSchema } from '../../js/grist/schema.js';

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
// Les guillemets français des titres de la relecture tiennent à leur mot (espace insécable) : un texte lu à l'écran se compare avec des espaces ordinaires.
export const plain = text => text.replace(/\u00a0/g, ' ');

// Le texte d'un élément une fois la page redessinée : elle se redessine à l'image suivante, et un texte lu juste après un clic est parfois celui de l'ancien dessin. On relit jusqu'à ce qu'il
// dise ce qu'on attend (4 s au plus) et on le rend, pour que l'essai le compare ensuite avec un message clair s'il ne vient pas.
export async function textWhen(locator, pattern, tries = 40) {
  let text = '';
  for (let i = 0; i < tries; i++) {
    text = plain(await locator.first().innerText());
    if (pattern.test(text)) break;
    await wait(100);
  }
  return text;
}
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

// Le widget, déjà posé sur la page `viewRef` du document, ouvert dans le contexte de navigateur `ctx` : ses invites de Grist refermées. `server` : le serveur d'essai qui le sert.
// Rend la page Playwright, `$` (un sélecteur dans le cadre du widget), `shot(nom)` (une capture quand PP_SHOTS_DIR est posé) et `errors` (les erreurs JavaScript de la page).
export async function openWidgetPage(ctx, { server, doc, viewRef, listen = null }) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  if (listen) listen(page, errors);
  await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
  const $ = (sel, opts) => page.frameLocator(`iframe[src^="${server.url}"]`).first().locator(sel, opts);
  const shot = async name => {
    if (process.env.PP_SHOTS_DIR) {
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${process.env.PP_SHOTS_DIR}/${name}.png` });
    }
  };
  await $('section.wg').first().waitFor({ timeout: 30000 });
  await dismissPrompts(page);
  return { page, $, shot, errors };
}

// Le widget ouvert par `who` dans un vrai Grist, comme le fait une personne : une page du widget est ajoutée au document (sur `table`), ouverte en 1500×1000 (ou `viewport`) ; `ctx` est le
// contexte du navigateur, à fermer. `clipboard` : autorise la lecture et l'écriture du presse-papiers. Pour le reste, voir `openWidgetPage`.
// Le faux Grist s'ouvre sur la première page que la personne voit (comme Grist) : dans les documents d'essai, c'est celle de « Table1 », pas celle de `table`. `land` (la table par défaut) : la page
// du volet que l'essai ouvre d'abord ; `land: null` laisse le faux Grist sur sa page d'arrivée.
export async function openWidget(
  browser,
  { server, doc, who, table = 'Projets', land = table, viewport = { width: 1500, height: 1000 }, clipboard = false, listen = null },
) {
  const { viewRef } = await lab.addWidgetPage(who, doc, table, `${server.url}/index.html`);
  const ctx = await contextAs(browser, who, viewport);
  if (clipboard) await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(process.env.GRIST_URL).origin });
  const opened = await openWidgetPage(ctx, { server, doc, viewRef, listen });
  if (land) await openNavPage(opened.$, land);
  return { ctx, viewRef, ...opened };
}

// Ouvre dans le volet de gauche la page qui porte ce nom, puis attend que le centre ait dessiné sa table.
export async function openNavPage($, name) {
  // Un panneau ouvert à droite replie le volet : le bouton le ramène d'abord.
  // Le panneau a pu se refermer entre le comptage et le clic (le bouton disparaît alors avec lui) : ce clic-là n'attend pas.
  const folded = $('#pp-nav-toggle[aria-expanded="false"]');
  if (await folded.count()) await folded.click({ timeout: 3000 }).catch(() => {});
  await $('.gnav li.pg .gp[data-page]', { hasText: name }).first().click();
  await $('section[data-table]').first().waitFor();
}

// Un document de deux tables d'une ligne, « Ouverte » et « Fermee » (les essais de pages en ferment une), partagé en édition avec `editor`.
export async function seedOpenAndClosed(owner, editor, name) {
  const doc = await lab.newDoc(owner, name);
  await lab.apply(owner, doc, [
    ['AddTable', 'Ouverte', [{ id: 'Nom', type: 'Text' }]],
    ['AddTable', 'Fermee', [{ id: 'Nom', type: 'Text' }]],
    ['BulkAddRecord', 'Ouverte', [null], { Nom: ['a'] }],
    ['BulkAddRecord', 'Fermee', [null], { Nom: ['x'] }],
  ]);
  await lab.share(owner, doc, { [editor.email]: 'editors' });
  return doc;
}

const META_TABLES = {
  tables: '_grist_Tables',
  columns: '_grist_Tables_column',
  views: '_grist_Views',
  sections: '_grist_Views_section',
  fields: '_grist_Views_section_field',
  pages: '_grist_Pages',
};

// Ce que le widget simule des pages du document pour `editor` (ou pour un autre accès : `access` vaut 'owners', 'editors' ou 'viewers') : le schéma lu dans le document, et, par table, si les règles la lui cachent.
export async function simulatePages(owner, doc, editor, access = 'editors') {
  const meta = {};
  for (const [key, table] of Object.entries(META_TABLES)) meta[key] = await lab.metaTable(owner, doc, table);
  const schema = buildSchema(meta);
  const model = readModel(await lab.metaTable(owner, doc, '_grist_ACLResources'), await lab.metaTable(owner, doc, '_grist_ACLRules'));
  const ruler = new Ruler(model);
  const user = { Access: access, Email: editor.email, IsLoggedIn: true };
  const sim = { tables: new Map([...schema.tables.keys()].map(t => [t, { hidden: viewOfTable(ruler, t, [], [], user).hidden }])) };
  return { schema, sim };
}

// Le départ de presque tous les essais du navigateur : trois personnes (le propriétaire, un stagiaire, quelqu'un des RH), le document de départ (voir `seedPeopleAndProjects`),
// le serveur qui sert le widget et le navigateur (à fermer).
export async function startLab(tag, docName) {
  const { owner, stag, rh } = await people(tag, ['owner', 'stag', 'rh']);
  const doc = await lab.newDoc(owner, docName);
  await seedPeopleAndProjects(owner, doc, stag, rh);
  const server = await serve(root);
  const browser = await chromium.launch();
  return { owner, stag, rh, doc, server, browser };
}

// Déplie, sous une table, le détail de ce qui est limité (la barre « Limité » le garde fermé derrière son résumé d'une ligne) ; il reste ouvert tant que la page ne se recharge pas.
// `table` : la table dont on ouvre la barre (la première de la page sinon).
export async function openLimits($, table = null) {
  const button = $(`${table ? `section[data-table="${table}"] ` : ''}.hsumbtn`).first();
  await button.waitFor();
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  await $(`${table ? `section[data-table="${table}"] ` : ''}.hlist`)
    .first()
    .waitFor();
}

// Relie la table « Personnes » depuis le widget ouvert, puis regarde le groupe « Stagiaires » avec « Données » cochée : le point de départ des essais de la barre d'icônes.
export async function lookAsStagiaires($) {
  await $('#pp-users').click();
  await $('#pp-existing-table').selectOption('Personnes');
  await $('#pp-existing-col').selectOption('Email');
  await $('button', { hasText: 'Relier cette table' }).click();
  await $('button.pc[data-persona="group:Stagiaires"]').waitFor();
  await $('#pp-users').click();
  await $('button.pc[data-persona="group:Stagiaires"]').click();
  await $('#pp-data').check();
  await $('section[data-table="Projets"] tbody tr.row').first().waitFor();
}

// Un document d'une table « T » (un nom et un salaire, une seule ligne) : le point de départ des essais des rôles et de la structure.
export async function seedSalaryTable(owner, name, salary) {
  const doc = await lab.newDoc(owner, name);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'T',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Salaire', type: 'Numeric' },
      ],
    ],
    ['AddRecord', 'T', null, { Nom: 'a', Salaire: salary }],
  ]);
  return doc;
}

// Le store du widget sur ce document, lu comme le fait le widget : la table des personnes reliée par l'e-mail (`linkFor`), et les lignes de toutes les tables chargées.
export async function loadedStore(owner, doc) {
  const port = await restPort(owner, doc);
  const store = createStore(port);
  await store.load();
  await store.setLink(linkFor());
  await store.loadAllRows();
  return { port, store };
}

// Un document d'une seule table `table` (une colonne `column`, de texte), avec le serveur du widget et le navigateur (à fermer) : le départ des essais qui n'ont besoin de rien d'autre.
export async function startOneTableLab(docName, ownerEmail, { table, column }) {
  const owner = await lab.person(ownerEmail);
  const doc = await lab.newDoc(owner, docName);
  await lab.apply(owner, doc, [['AddTable', table, [{ id: column, type: 'Text' }]]]);
  const server = await serve(root);
  const browser = await chromium.launch();
  return { owner, doc, server, browser };
}

// Partage le document avec le stagiaire, la personne des RH, le lecteur et la personne extérieure de `who` (voir `people`), et avec tout le monde en lecture : le départ des essais de comparaison avec les visiteurs.
export const shareWithEveryone = (owner, doc, who) =>
  lab.share(owner, doc, {
    [who.stag.email]: 'editors',
    [who.rh.email]: 'editors',
    [who.viewer.email]: 'viewers',
    [who.dehors.email]: 'editors',
    'everyone@getgrist.com': 'viewers',
  });

// Le store du widget sur ce document, lu comme `persona` (par défaut un éditeur) : le même que `loadedStore` sans la table des personnes, avec ce que `persona` regarde déjà posé.
export async function storeSimulating(owner, doc, persona = EDITORS) {
  const port = await restPort(owner, doc);
  const store = createStore(port);
  await store.load();
  store.set({ persona: { ...persona } });
  return { port, store };
}

// Ce que Grist rend vraiment (`res`, la réponse de la lecture des lignes) et ce que la simulation annonce (`view`) d'une table : les lignes vues et les colonnes lues.
export function readings(res, view, cols) {
  const ok = res.status === 200;
  return {
    realIds: ok ? res.json.records.map(r => r.id) : [],
    simIds: view.hidden ? [] : view.visibleRows,
    realCols: new Set(ok ? res.json.records.flatMap(r => Object.keys(r.fields)) : []),
    simCols: cols.filter(c => !view.hiddenColumns.includes(c)),
  };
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
