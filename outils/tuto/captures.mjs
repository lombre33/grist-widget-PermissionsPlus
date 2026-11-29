// Refait les captures et les GIF des tutoriels (dossier tuto/img/) dans un vrai Grist de test, avec le widget tel qu'il est dans ce dépôt.
//
//   GRIST_URL=http://localhost:8484 node outils/tuto/captures.mjs            toutes les prises
//   GRIST_URL=… node outils/tuto/captures.mjs --only w-cacher-colonne,p-page  certaines seulement
//   GRIST_URL=… node outils/tuto/captures.mjs --liste                         les noms des prises
//
// Il faut : un Grist de test (voir test/reel/LISEZ-MOI.md), Playwright (navigateur de test), ffmpeg. Le widget est servi depuis ce dépôt à son adresse publique
// (GitHub Pages) : le document porte la vraie adresse. Chaque prise part d'un document neuf (outils/tuto/monde.mjs) : rien ne traîne d'une prise à l'autre.
// Les personnes sont fictives (adresses en example.com). Une prise échoue si la console du widget montre une erreur ou une violation de sa politique de sécurité.
import { mkdirSync, copyFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as monde from './monde.mjs';
import * as C from './cadre.mjs';

const racine = new URL('../../', import.meta.url).pathname.replace(/\/$/, '');
const OUT = join(racine, 'tuto/img');
const TMP = join(tmpdir(), 'pp-tuto-prises');
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
if (!process.env.GRIST_URL && !args.includes('--liste')) { console.error('GRIST_URL absent : lancez un Grist de test (test/reel/LISEZ-MOI.md).'); process.exit(1); }

const sleep = ms => new Promise(r => setTimeout(r, ms));
const claire = monde.PEOPLE.claire.email;

// ---- gestes communs du widget -------------------------------------------------------------------------------------------------------------------------
async function lier(s) {
  await s.$('#pp-users').click();
  await s.$('#pp-existing-table').selectOption('Personnes');
  await s.$('#pp-existing-col').selectOption('Email');
  await s.$('button', { hasText: 'Relier cette table' }).click();
  await s.$('button.pc[data-persona="group:Stagiaires"]').waitFor();
  await s.$('#pp-users').click();
}
const groupe = (s, nom) => s.$(`button.pc[data-persona="group:${nom}"]`);
async function hoverBar(s, selector, effect) {
  await s.$(selector).first().hover();
  const b = s.frame.locator(`#pp-float .fb[data-effect="${effect}"]`);
  await b.waitFor();
  return b;
}
const colonne = (s, nom) => s.$(`section[data-table="Projets"] th[data-col="${nom}"]`).first();

// Prépare un brouillon : le groupe Stagiaires regardé avec ses lignes, puis (au choix) la colonne Budget cachée, les lignes confidentielles cachées, la structure réservée.
async function preparer(s, { colonneBudget = false, lignes = false, structure = false, lire = true } = {}) {
  await lier(s);
  await groupe(s, 'Stagiaires').click();
  if (lire) { await s.$('#pp-data').check(); await s.$('section[data-table="Projets"] tbody tr.row').first().waitFor(); }
  if (colonneBudget) {
    await (await hoverBar(s, 'section[data-table="Projets"] th[data-col="Budget"]', 'hide')).click();
    await C.enfin(() => s.$('section[data-table="Projets"] th[data-col="Budget"]').count(), 0, 'Budget cachée');
  }
  if (lignes) {
    await s.$('section[data-table="Projets"] td.cell', { hasText: 'Confidentiel' }).first().click();
    await s.frame.locator('#pp-float .fb[data-effect="hide"]').click();
    await C.enfin(() => s.$('section[data-table="Projets"] tr.row:not(.newrow)').count(), 4, 'lignes confidentielles cachées');
  }
  if (structure) {
    await s.$('#pp-structure').click();
    await s.$('#pp-structure-toggle').click();
    await s.$('#pp-structure').click().catch(() => {});
  }
  await s.page.mouse.move(5, 5);
  await sleep(400);
}

async function valider(s) {
  await s.$('#pp-validate').click();
  await s.frame.locator('#pp-dialog-modal button', { hasText: 'Appliquer avec sauvegarde' }).click();
  await s.$('.status.good').waitFor({ timeout: 40000 });
}

// ---- les prises ---------------------------------------------------------------------------------------------------------------------------------------
// Une prise : { nom, titre, run(ctx) } ; `run` rend la liste des fichiers produits (dans TMP) à ranger dans tuto/img/.
const PRISES = [];
const prise = (nom, titre, run) => PRISES.push({ nom, titre, run });

// Un GIF : ouvre une page filmée, laisse `preparer` (non filmée) puis `film` (filmée), garde une image fixe prise à l'instant donné par `film`.
async function gif(browser, nom, { preparer: prep, film, fps = 8, largeur = 1000 }) {
  const w = await monde.creer({ widgetUrl: `${C.PAGES}/` });
  const dossier = join(TMP, `${nom}-video`);
  rmSync(dossier, { recursive: true, force: true });
  const s = await C.ouvrir(browser, { doc: w.doc, viewRef: w.pages.widget.viewRef, email: claire, racine, film: dossier });
  s.w = w; s.nom = nom;
  if (prep) await prep(s);
  const zone = await C.zoneWidget(s.page);
  const debut = Date.now() - s.pageCreatedAt;
  await film(s, zone);
  const fin = Date.now() - s.pageCreatedAt + 600;
  const problems = s.problems.slice();
  const r = await C.fermerEtFilmer(s.ctx, s.page, { debut, fin, sortie: nom, boite: zone, largeur, fps, outDir: TMP });
  if (problems.length) throw new Error(`${nom} : ${problems.join(' ; ')}`);
  console.log(`  ${nom}.gif : ${(r.taille / 1024).toFixed(0)} Ko, ${r.duree.toFixed(1)} s`);
  return [`${nom}.gif`, `${nom}-fixe.png`];
}
async function fixe(s, nom, zone) { await C.image(s.page, join(TMP, `${nom}-fixe.png`), zone); }

prise('w-ajouter', 'Les réglages du widget personnalisé dans Grist', async ({ browser }) => {
  const w = await monde.creer({ widgetUrl: `${C.PAGES}/` });
  const s = await C.ouvrir(browser, { doc: w.doc, viewRef: w.pages.widget.viewRef, email: claire, racine, scale: 2 });
  await s.page.locator('.test-right-opener').click();
  await s.page.waitForTimeout(1500);
  const rz = await s.page.locator('.test-right-resizer').boundingBox();
  await s.page.mouse.move(rz.x + 3, 400); await s.page.mouse.down(); await s.page.mouse.move(rz.x - 200, 400, { steps: 8 }); await s.page.mouse.up();
  await s.page.waitForTimeout(600);
  await s.page.evaluate(() => document.querySelectorAll('[class*="test-notifier-toast"]').forEach(e => e.remove()));
  const panel = await s.page.locator('.test-right-panel').boundingBox();
  await C.image(s.page, join(TMP, 'w-ajouter.png'), { x: panel.x, y: 0, width: panel.width, height: 640 });
  if (s.problems.length) throw new Error(s.problems.join(' ; '));
  await s.ctx.close();
  return ['w-ajouter.png'];
});

prise('w-ajouter-page', 'Ajouter une page avec un widget personnalisé', async ({ browser }) => {
  const w = await monde.creer({ widgetUrl: `${C.PAGES}/`, avecWidget: false });
  const s = await C.ouvrir(browser, { doc: w.doc, viewRef: w.pages.projets.viewRef, email: claire, racine, scale: 2, attendreWidget: false });
  const { page } = s;
  await page.locator('.test-dp-add-new').click();
  await C.attendre(page, 500);
  await page.getByText('Ajouter une page').click();
  await page.getByText('Choisir la vue').waitFor();
  await C.attendre(page, 700);
  await page.getByRole('button', { name: "J'ai compris" }).click().catch(() => {});
  await C.attendre(page, 400);
  await page.getByText('Personnalisée', { exact: true }).first().click();
  await C.attendre(page, 400);
  await page.getByText('Projets', { exact: true }).last().click();
  await C.attendre(page, 600);
  await page.mouse.move(900, 600);
  await C.image(page, join(TMP, 'w-ajouter-page.png'), { x: 330, y: 0, width: 470, height: 445 });
  await s.ctx.close();
  return ['w-ajouter-page.png'];
});

prise('w-condition', 'Le formulaire « Condition… » pour des lignes', async ({ browser }) => {
  const w = await monde.creer({ widgetUrl: `${C.PAGES}/` });
  const s = await C.ouvrir(browser, { doc: w.doc, viewRef: w.pages.widget.viewRef, email: claire, racine, scale: 2 });
  await preparer(s);
  await s.$('section[data-table="Projets"] a, section[data-table="Projets"] button', { hasText: 'Condition' }).first().click();
  await s.frame.locator('.pp-form').first().waitFor();
  await C.attendre(s.page, 700);
  const z = await C.zoneWidget(s.page);
  await C.image(s.page, join(TMP, 'w-condition.png'), { x: z.x, y: z.y + 46, width: z.width, height: z.height - 46 });
  if (s.problems.length) throw new Error(s.problems.join(' ; '));
  await s.ctx.close();
  return ['w-condition.png'];
});

prise('w-tour', 'Le widget en un coup d\'œil (numéroté)', async ({ browser }) => {
  const w = await monde.creer({ widgetUrl: `${C.PAGES}/` });
  const s = await C.ouvrir(browser, { doc: w.doc, viewRef: w.pages.widget.viewRef, email: claire, racine, scale: 2 });
  await preparer(s);
  await hoverBar(s, 'section[data-table="Projets"] th[data-col="Budget"]', 'hide');
  const { page } = s;
  await C.pastille(page, 1, s.$('header, .top').first().getByText('Voir en tant que').or(s.$('text=Voir en tant que').first()).first(), { dx: 22, dy: 8, droite: true });
  await C.pastille(page, 2, s.$('#pp-users'), { dx: 4, dy: -2 });
  await C.pastille(page, 3, s.$('#pp-cols'), { dx: -108, dy: 9 });
  await C.pastille(page, 4, s.$('.gnav').first(), { dx: 20, dy: 14 });
  await C.pastille(page, 5, s.$('section[data-table="Projets"]').first(), { dx: 0, dy: 0 });
  await C.pastille(page, 6, s.frame.locator('#pp-float'), { dx: 6, dy: -2, droite: true });
  await C.pastille(page, 7, s.$('#pp-open-rules'), { dx: 6, dy: -2 });
  await C.pastille(page, 8, s.$('#pp-validate'), { dx: 6, dy: -2 });
  const z = await C.zoneWidget(page);
  await C.image(page, join(TMP, 'w-tour.png'), { x: z.x, y: z.y + 46, width: z.width, height: z.height - 46 });
  if (s.problems.length) throw new Error(s.problems.join(' ; '));
  await s.ctx.close();
  return ['w-tour.png'];
});

prise('w-choisir-qui', 'Choisir qui regarder, relier la table des personnes', ({ browser }) => gif(browser, 'w-choisir-qui', {
  async film(s, zone) {
    const { page } = s;
    await C.legende(page, '1. Choisissez qui vous voulez regarder');
    await C.attendre(page, 900);
    await C.cliquer(page, s.$('button.pc', { hasText: 'Viewer' }), { pause: 1300 });
    await C.cliquer(page, s.$('button.pc', { hasText: 'Visiteurs' }), { pause: 1300 });
    await C.cliquer(page, s.$('button.pc', { hasText: 'Editor' }), { pause: 900 });
    await C.legende(page, 'Vos groupes : reliez votre table de personnes');
    await C.cliquer(page, s.$('#pp-users'), { pause: 900 });
    await s.$('#pp-existing-table').selectOption('Personnes');
    await C.attendre(page, 500);
    await s.$('#pp-existing-col').selectOption('Email');
    await C.attendre(page, 700);
    await C.cliquer(page, s.$('button', { hasText: 'Relier cette table' }), { pause: 900 });
    await s.$('button.pc[data-persona="group:Stagiaires"]').waitFor();
    await C.cliquer(page, s.$('#pp-users'), { pause: 700 });
    await C.legende(page, 'Les groupes apparaissent : regardez le groupe Stagiaires');
    await C.cliquer(page, groupe(s, 'Stagiaires'), { pause: 1800 });
    await fixe(s, s.nom, zone);
  },
}));

prise('w-cacher-colonne', 'Cacher une colonne en un clic', ({ browser }) => gif(browser, 'w-cacher-colonne', {
  preparer: s => preparer(s),
  async film(s, zone) {
    const { page } = s;
    await C.legende(page, '2. Survolez l\'en-tête de la colonne Budget');
    await C.attendre(page, 800);
    await C.survoler(page, colonne(s, 'Budget'), { pause: 1100 });
    await s.frame.locator('#pp-float .fb[data-effect="hide"]').waitFor();
    await C.legende(page, 'Un clic sur l\'œil : la colonne disparaît pour ce groupe');
    await C.cliquer(page, s.frame.locator('#pp-float .fb[data-effect="hide"]'), { pause: 400 });
    await C.enfin(() => s.$('section[data-table="Projets"] th[data-col="Budget"]').count(), 0, 'Budget cachée');
    await C.glisser(page, zone.x + 600, zone.y + 700, { pause: 1000 });
    await C.legende(page, 'Elle reste signalée sous le tableau ; la pastille la rétablit');
    await fixe(s, s.nom, zone);
    await C.cliquer(page, s.$('section[data-table="Projets"] .hc', { hasText: 'Budget' }), { pause: 1500 });
    await C.enfin(() => s.$('section[data-table="Projets"] th[data-col="Budget"]').count(), 1, 'Budget rétablie');
  },
}));

prise('w-cacher-lignes', 'Cacher des lignes depuis une cellule', ({ browser }) => gif(browser, 'w-cacher-lignes', {
  preparer: s => preparer(s),
  async film(s, zone) {
    const { page } = s;
    await C.legende(page, '3. Cliquez une cellule : toutes les lignes qui lui ressemblent');
    await C.attendre(page, 800);
    await C.cliquer(page, s.$('section[data-table="Projets"] td.cell', { hasText: 'Confidentiel' }).first(), { pause: 1400 });
    await s.frame.locator('#pp-float .fcap').waitFor();
    await C.legende(page, 'La barre dit combien de lignes sont visées : cliquez sur l\'œil');
    await C.cliquer(page, s.frame.locator('#pp-float .fb[data-effect="hide"]'), { pause: 400 });
    await C.enfin(() => s.$('section[data-table="Projets"] tr.row:not(.newrow)').count(), 4, 'lignes cachées');
    await C.glisser(page, zone.x + 600, zone.y + 760, { pause: 1000 });
    await C.legende(page, 'Les deux lignes confidentielles ne sont plus vues par ce groupe');
    await fixe(s, s.nom, zone);
    await C.attendre(page, 1500);
  },
}));

prise('w-regles', 'Le panneau « Règles d\'accès »', async ({ browser }) => {
  const w = await monde.creer({ widgetUrl: `${C.PAGES}/` });
  const s = await C.ouvrir(browser, { doc: w.doc, viewRef: w.pages.widget.viewRef, email: claire, racine, scale: 2, viewport: { width: 1500, height: 1500 } });
  await preparer(s, { colonneBudget: true, lignes: true });
  await s.$('#pp-open-rules').click();
  await s.$('#pp-rules').waitFor();
  await C.attendre(s.page, 700);
  const z = await C.zoneWidget(s.page);
  await C.image(s.page, join(TMP, 'w-regles.png'), { x: z.x, y: z.y + 46, width: z.width, height: z.height - 46 });
  if (s.problems.length) throw new Error(s.problems.join(' ; '));
  await s.ctx.close();
  return ['w-regles.png'];
});

prise('w-valider', 'Valider : sauvegarde, application, relecture', ({ browser }) => gif(browser, 'w-valider', {
  fps: 6, largeur: 920,
  preparer: s => preparer(s, { colonneBudget: true, lignes: true }),
  async film(s, zone) {
    const { page } = s;
    await C.legende(page, '4. Rien ne change dans Grist avant « Valider »');
    await C.attendre(page, 1300);
    await C.legende(page, 'Les propriétaires de document ne sont jamais exclus');
    await C.cliquer(page, s.$('#pp-structure'), { pause: 1500 });
    await C.legende(page, 'Réservez la structure aux propriétaires (sinon une formule contourne les règles)');
    await C.cliquer(page, s.$('#pp-structure-toggle'), { pause: 1500 });
    await C.cliquer(page, s.$('#pp-structure'), { pause: 600 });
    await C.legende(page, 'Cliquez sur Valider');
    await C.cliquer(page, s.$('#pp-validate'), { pause: 1400 });
    await C.legende(page, 'Les règles actuelles sont sauvegardées avant d\'appliquer');
    await s.frame.locator('#pp-dialog-modal').waitFor();
    await C.attendre(page, 1300);
    await C.cliquer(page, s.frame.locator('#pp-dialog-modal button', { hasText: 'Appliquer avec sauvegarde' }), { pause: 500 });
    await s.$('.status.good').waitFor({ timeout: 40000 });
    await C.legende(page, 'Fait : Grist applique les règles, le widget relit ce que Grist a rangé');
    await C.glisser(page, zone.x + 700, zone.y + 640, { pause: 1200 });
    await fixe(s, s.nom, zone);
    await C.attendre(page, 800);
  },
}));

prise('w-vu-par-marc', 'Ce que Marc voit vraiment, une fois les règles appliquées', async ({ browser }) => {
  const w = await monde.creer({ widgetUrl: `${C.PAGES}/` });
  const s = await C.ouvrir(browser, { doc: w.doc, viewRef: w.pages.widget.viewRef, email: claire, racine });
  await preparer(s, { colonneBudget: true, lignes: true });
  await valider(s);
  await s.ctx.close();
  const sortie = [];
  for (const [fichier, email] of [['w-vu-par-claire', claire], ['w-vu-par-marc', monde.PEOPLE.marc.email]]) {
    const v = await C.ouvrir(browser, { doc: w.doc, chemin: w.pages.projets.viewRef, email, racine, scale: 2, attendreWidget: false });
    await v.page.locator('.test-gristdoc').waitFor();
    await v.page.mouse.move(900, 700);
    await v.page.evaluate(() => document.activeElement?.blur());
    await C.attendre(v.page, 1500);
    await C.image(v.page, join(TMP, `${fichier}.png`), { x: 241, y: 78, width: 1259, height: 300 });
    await v.ctx.close();
    sortie.push(`${fichier}.png`);
  }
  return sortie;
});

prise('w-retour', 'Revenir en arrière avec la sauvegarde', ({ browser }) => gif(browser, 'w-retour', {
  async preparer(s) {
    await preparer(s, { colonneBudget: true, lignes: true });
    await valider(s);
    await s.$('section.wg').first().waitFor({ timeout: 30000 });
    await C.attendre(s.page, 1200);
  },
  async film(s, zone) {
    const { page } = s;
    await C.legende(page, '5. Un doute ? Revenez à la sauvegarde');
    await C.attendre(page, 1000);
    await C.cliquer(page, s.$('#pp-open-rules'), { pause: 1000 });
    await C.cliquer(page, s.$('[data-tab="saves"]'), { pause: 1200 });
    await C.legende(page, 'Chaque application a laissé une sauvegarde : « Revenir à celle-ci »');
    await C.cliquer(page, s.$('button', { hasText: 'Revenir à celle-ci' }).first(), { pause: 1500 });
    await C.legende(page, 'Les règles posées sont marquées « Supprimé » : validez');
    await C.cliquer(page, s.$('#pp-validate'), { pause: 1100 });
    await s.frame.locator('#pp-dialog-modal').waitFor();
    await C.cliquer(page, s.frame.locator('#pp-dialog-modal button', { hasText: 'Appliquer avec sauvegarde' }), { pause: 500 });
    await s.$('.status.good').waitFor({ timeout: 40000 });
    await C.legende(page, 'Retour fait : Marc voit de nouveau tout');
    await C.glisser(page, zone.x + 700, zone.y + 300, { pause: 1200 });
    await fixe(s, s.nom, zone);
    await C.attendre(page, 700);
  },
}));

// ---- Grist lui-même (permissions avancées natives) --------------------------------------------------------------------------------------------------------
async function acl(browser, { activer = false, scale = 2 } = {}) {
  const w = await monde.creer({ widgetUrl: `${C.PAGES}/`, avecWidget: false });
  const s = await C.ouvrir(browser, { doc: w.doc, chemin: 'acl', email: claire, racine, scale, attendreWidget: false });
  s.w = w;
  if (activer) {
    await s.page.getByRole('button', { name: /Activer les Permissions/i }).click();
    await s.page.getByRole('button', { name: 'Continuer' }).click();
    await s.page.getByRole('button', { name: 'Enregistrer' }).waitFor();
    await C.attendre(s.page, 800);
  }
  return s;
}
const MAIN = { x: 241, y: 49, width: 1259 };

prise('p-roles', 'Les rôles : Gérer les utilisateurs', async ({ browser }) => {
  const s = await acl(browser);
  await s.page.locator('.test-tb-share').click();
  await C.attendre(s.page, 500);
  await s.page.getByText('Gérer les utilisateurs').last().click();
  await s.page.screenshot({ path: join(TMP, 'debug-roles.png') });
  await s.page.getByText('Inviter des personnes').first().waitFor();
  await C.attendre(s.page, 1200);
  await C.image(s.page, join(TMP, 'p-roles.png'), { x: 448, y: 163, width: 604, height: 430 });
  await s.ctx.close();
  return ['p-roles.png'];
});

prise('p-activer', 'La page « Permissions avancées » avant activation', async ({ browser }) => {
  const s = await acl(browser);
  await C.image(s.page, join(TMP, 'p-activer.png'), { ...MAIN, height: 380 });
  await s.ctx.close();
  return ['p-activer.png'];
});

prise('p-page', 'La page « Permissions avancées » activée (numérotée)', async ({ browser }) => {
  const s = await acl(browser, { activer: true });
  const { page } = s;
  await C.pastille(page, 1, page.getByRole('button', { name: 'Enregistrer' }), { dx: 6, dy: 2 });
  await C.pastille(page, 2, page.getByText('Ajouter des règles pour la table'), { dx: -22, dy: 6 });
  await C.pastille(page, 3, page.getByText('Ajouter des propriétés d\'utilisateur'), { dx: -22, dy: 6 });
  await C.pastille(page, 4, page.getByText('Voir en tant que'), { dx: -22, dy: 6 });
  await C.pastille(page, 5, page.getByText('Règles par défaut'), { dx: 134, dy: 8, droite: false });
  await C.pastille(page, 6, page.getByText('Règles spéciales').first(), { dx: 548, dy: 8, droite: false });
  await C.image(page, join(TMP, 'p-page.png'), { ...MAIN, height: 640 });
  await s.ctx.close();
  return ['p-page.png'];
});

// Une GIF sur la page native (pas de widget) : `film` reçoit la session et la zone recadrée.
async function gifNatif(browser, nom, { zone, film, fps = 8, largeur = 1000 }) {
  const dossier = join(TMP, `${nom}-video`);
  rmSync(dossier, { recursive: true, force: true });
  const w = await monde.creer({ widgetUrl: `${C.PAGES}/`, avecWidget: false });
  const s = await C.ouvrir(browser, { doc: w.doc, chemin: 'acl', email: claire, racine, film: dossier, attendreWidget: false });
  s.w = w; s.nom = nom;
  const debut = Date.now() - s.pageCreatedAt;
  await film(s);
  const fin = Date.now() - s.pageCreatedAt + 600;
  const r = await C.fermerEtFilmer(s.ctx, s.page, { debut, fin, sortie: nom, boite: zone, largeur, fps, outDir: TMP });
  console.log(`  ${nom}.gif : ${(r.taille / 1024).toFixed(0)} Ko, ${r.duree.toFixed(1)} s`);
  return [`${nom}.gif`, `${nom}-fixe.png`];
}
const BANDE = { x: 241, y: 4, width: 1259, height: 40 }; // la bande de l'en-tête de Grist où se pose la légende, sur une page sans widget
const ZONE_ACL = { x: 241, y: 0, width: 1259, height: 520 };
const FORMULE = 'rec.Statut == "Confidentiel" and user.Access != OWNER';
const droits = (page, lettre) => page.locator('.test-rule-permissions').first().locator(`[title="${lettre}"]`);

prise('p-regle-a-la-main', 'Écrire une règle à la main dans Grist', ({ browser }) => gifNatif(browser, 'p-regle-a-la-main', {
  zone: ZONE_ACL,
  async film(s) {
    const { page } = s;
    const L = t => C.legende(page, t, BANDE);
    await L('1. Activez les permissions avancées');
    await C.attendre(page, 900);
    await C.cliquer(page, page.getByRole('button', { name: /Activer les Permissions/i }), { pause: 1100 });
    await C.cliquer(page, page.getByRole('button', { name: 'Continuer' }), { pause: 900 });
    await page.getByRole('button', { name: 'Enregistrer' }).waitFor();
    await L('2. Ajoutez des règles pour la table Projets');
    await C.cliquer(page, page.getByText('Ajouter des règles pour la table'), { pause: 900 });
    await C.cliquer(page, page.getByText('Projets', { exact: true }).last(), { pause: 1000 });
    await L('3. Ajoutez une règle (+) au-dessus de « Tout le monde »');
    await C.cliquer(page, page.locator('.test-rule-add').first(), { pause: 900 });
    await L('4. Écrivez la condition');
    await C.cliquer(page, page.locator('.test-rule-acl-formula').first(), { pause: 700 });
    await page.keyboard.type(FORMULE, { delay: 40 });
    await C.attendre(page, 700);
    await page.keyboard.press('Enter');
    await C.attendre(page, 900);
    await L('5. Refusez la lecture (R) quand la condition est vraie');
    await C.cliquer(page, droits(page, 'Read'), { pause: 1200 });
    await L('6. Enregistrez : la règle est active');
    await C.cliquer(page, page.getByRole('button', { name: 'Enregistrer' }), { pause: 1500 });
    await page.getByRole('button', { name: 'Enregistré' }).waitFor();
    await C.glisser(page, 900, 700, { pause: 1200 });
    await C.image(page, join(TMP, 'p-regle-a-la-main-fixe.png'), ZONE_ACL);
  },
}));

// La règle écrite sans film : sert à l'image annotée et au « Voir en tant que ».
async function regleEcrite(s) {
  const { page } = s;
  await page.getByRole('button', { name: /Activer les Permissions/i }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Enregistrer' }).waitFor();
  await page.getByText('Ajouter des règles pour la table').click();
  await C.attendre(page, 500);
  await page.getByText('Projets', { exact: true }).last().click();
  await C.attendre(page, 800);
  await page.locator('.test-rule-add').first().click();
  await C.attendre(page, 500);
  await page.locator('.test-rule-acl-formula').first().click();
  await C.attendre(page, 500);
  await page.keyboard.type(FORMULE, { delay: 15 });
  await page.keyboard.press('Enter');
  await droits(page, 'Read').click();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByRole('button', { name: 'Enregistré' }).waitFor();
  await page.mouse.move(900, 750);
  await C.attendre(page, 800);
}

prise('p-anatomie', 'Une règle de Grist, expliquée (numérotée)', async ({ browser }) => {
  const s = await acl(browser);
  await regleEcrite(s);
  const { page } = s;
  await C.pastille(page, 1, page.locator('.test-rule-table-header').first(), { dx: 215, dy: 12 });
  await C.pastille(page, 2, page.locator('.test-rule-resource').first(), { dx: 24, dy: 16 });
  await C.pastille(page, 3, page.locator('.test-rule-acl-formula').first(), { dx: 450, dy: 14 });
  await C.pastille(page, 4, page.locator('.test-rule-permissions').first(), { dx: -22, dy: 16 });
  await C.pastille(page, 5, page.locator('.test-rule-acl-formula').first(), { dx: 40, dy: 48 });
  await C.image(page, join(TMP, 'p-anatomie.png'), { x: 241, y: 125, width: 1259, height: 195 });
  await s.ctx.close();
  return ['p-anatomie.png'];
});

prise('p-voir-en-tant-que', 'Le « Voir en tant que » natif de Grist', async ({ browser }) => {
  const s = await acl(browser);
  await regleEcrite(s);
  const { page } = s;
  await page.getByText('Voir en tant que').click();
  await page.getByText('marc.dupont').first().waitFor();
  await C.attendre(page, 700);
  await C.image(page, join(TMP, 'p-voir-menu.png'), { x: 1100, y: 60, width: 400, height: 640 });
  await page.getByText('marc.dupont').first().click();
  await page.getByText('Vous voyez ce document en tant que').waitFor({ timeout: 30000 });
  await page.locator('.test-gristdoc').waitFor();
  await page.mouse.move(900, 750);
  await C.attendre(page, 1500);
  await C.image(page, join(TMP, 'p-voir-comme.png'), { x: 241, y: 49, width: 1259, height: 260 });
  await s.ctx.close();
  return ['p-voir-menu.png', 'p-voir-comme.png'];
});

prise('p-regles-du-widget', 'Les règles posées par le widget, vues dans Grist', async ({ browser }) => {
  const w = await monde.creer({ widgetUrl: `${C.PAGES}/` });
  const s = await C.ouvrir(browser, { doc: w.doc, viewRef: w.pages.widget.viewRef, email: claire, racine });
  await preparer(s, { colonneBudget: true, lignes: true });
  await valider(s);
  await s.ctx.close();
  const v = await C.ouvrir(browser, { doc: w.doc, chemin: 'acl', email: claire, racine, scale: 2, attendreWidget: false, viewport: { width: 1500, height: 1100 } });
  await v.page.locator('.test-rule-table-header').first().waitFor({ timeout: 30000 });
  await v.page.mouse.move(900, 1000);
  await C.attendre(v.page, 1200);
  await C.image(v.page, join(TMP, 'p-regles-du-widget.png'), { x: 241, y: 49, width: 1259, height: 600 });
  await v.ctx.close();
  return ['p-regles-du-widget.png'];
});

// ---- programme ---------------------------------------------------------------------------------------------------------------------------------------
if (args.includes('--liste')) { for (const p of PRISES) console.log(`${p.nom}\t${p.titre}`); process.exit(0); }

mkdirSync(TMP, { recursive: true });
mkdirSync(OUT, { recursive: true });
const browser = await C.chromium.launch();
const echecs = [];
try {
  for (const p of PRISES) {
    if (only && !only.includes(p.nom)) continue;
    console.log(`→ ${p.nom} : ${p.titre}`);
    try {
      const fichiers = await p.run({ browser });
      for (const f of fichiers) {
        if (f.endsWith('.png')) {
          // Les images fixes passent en WebP (bien plus léger, sans perte visible) ; les posters des GIF aussi.
          execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', join(TMP, f), '-c:v', 'libwebp', '-quality', '88', '-compression_level', '6', join(OUT, f.replace(/\.png$/, '.webp'))]);
        } else copyFileSync(join(TMP, f), join(OUT, f));
      }
    } catch (e) {
      console.error(`  ÉCHEC ${p.nom} : ${String(e.message || e).split('\n')[0]}`);
      console.error(String(e.stack || '').split('\n').filter(l => l.includes('captures.mjs')).slice(0, 3).join('\n'));
      echecs.push(p.nom);
    }
  }
} finally {
  await browser.close();
}
let total = 0;
for (const f of readdirSync(OUT)) { const t = statSync(join(OUT, f)).size; total += t; }
console.log(`Images : ${readdirSync(OUT).length} fichiers, ${(total / 1024 / 1024).toFixed(2)} Mo.`);
if (echecs.length) { console.error(`Prises en échec : ${echecs.join(', ')}`); process.exit(1); }
