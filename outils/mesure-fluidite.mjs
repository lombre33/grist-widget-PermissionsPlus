// Mesure ce que la page bloque à chaque geste, sur un document chargé (26 tables, 195 règles à conditions sur les lignes, des tables de 1000 lignes), dans un vrai Grist :
//   GRIST_URL=http://localhost:8484 node outils/mesure-fluidite.mjs        (Grist lancé comme dans test/reel/LISEZ-MOI.md)
// Pour chaque geste : combien de fois la page s'est redessinée, et combien de temps ces dessins ont pris en tout (le plus long est la gêne que la personne ressent). Ce n'est pas un essai :
// les temps changent d'une machine à l'autre ; on compare deux versions sur la même machine (`PP_ROOT=<dossier d'une autre version>` sert celle-là à la place du dépôt).
import * as lab from '../test/reel/lab.mjs';
import { chromium, openWidget, root } from '../test/reel/aides.mjs';
import { serve } from '../test/reel/serveur.mjs';

const GROUPS = ['RH', 'Stagiaires', 'Finance', 'Direction', 'Projets', 'Achats', 'Juridique', 'DSI'];
const STATUTS = ['Ouvert', 'Secret', 'Clos', 'Brouillon'];
const TABLES = Array.from({ length: 24 }, (_, i) => `T${String(i + 1).padStart(2, '0')}`);
const COLUMNS = [
  { id: 'Nom', type: 'Text' },
  { id: 'Statut', type: 'Choice', widgetOptions: JSON.stringify({ choices: STATUTS }) },
  { id: 'Montant', type: 'Numeric' },
  { id: 'Resp', type: 'Ref:Personnes' },
  { id: 'Service', type: 'Text' },
  { id: 'Note', type: 'Text' },
  { id: 'Dossier', type: 'Text' },
  { id: 'Double', type: 'Numeric', isFormula: true, formula: '$Montant * 2' },
];

// Huit règles par table (lignes cachées, lecture seule, colonnes cachées au groupe, ajout limité), en plus de la table des personnes reliée par l'adresse.
const rulesOf = table => [
  [table, '*', 'user.Access != OWNER and "Stagiaires" in user.Personne.Groupes and $Statut == "Secret"', '-R'],
  [table, '*', 'user.Access != OWNER and $Resp.Service != user.Personne.Service and $Statut == "Brouillon"', '-R'],
  [table, '*', 'user.Access != OWNER and "RH" not in user.Personne.Groupes and $Montant > 5000', '-U'],
  [table, '*', 'user.Access == EDITOR and $Resp.Email != user.Email', '-D'],
  [table, 'Montant,Note', 'user.Access != OWNER and "Stagiaires" in user.Personne.Groupes', '-R'],
  [table, 'Dossier', 'user.Access != OWNER', '-U'],
  [table, 'Double', 'user.Access != OWNER and "Finance" not in user.Personne.Groupes', '-R'],
  [table, '*', 'user.Access != OWNER and newRec.Statut == "Secret"', '-C'],
];

async function seed(owner) {
  const doc = await lab.newDoc(owner, `fluidite-${Date.now().toString(36)}`);
  const people = Array.from({ length: 80 }, (_, i) => i);
  const personColumns = ['Email', 'Nom', 'Service'].map(id => ({ id, type: 'Text' }));
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Personnes',
      [...personColumns, { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: GROUPS }) }],
    ],
    ...TABLES.map(t => ['AddTable', t, COLUMNS]),
  ]);
  await lab.apply(owner, doc, [
    [
      'BulkAddRecord',
      'Personnes',
      people.map(() => null),
      {
        Email: people.map(i => `p${i}@exemple.fr`),
        Nom: people.map(i => `Personne ${i}`),
        Service: people.map(i => `S${i % 5}`),
        Groupes: people.map(i => ['L', GROUPS[i % 8], GROUPS[(i + 3) % 8]]),
      },
    ],
  ]);
  for (const [at, table] of TABLES.entries()) {
    const rows = Array.from({ length: at < 4 ? 1000 : 100 }, (_, k) => k);
    const values = {
      Nom: k => `Dossier ${k}`,
      Statut: k => STATUTS[k % 4],
      Montant: k => k * 10,
      Resp: k => 1 + (k % 80),
      Service: k => `S${k % 5}`,
      Note: k => `note ${k}`,
      Dossier: k => `d${k}`,
    };
    const columns = Object.fromEntries(Object.entries(values).map(([id, of]) => [id, rows.map(of)]));
    await lab.apply(owner, doc, [['BulkAddRecord', table, rows.map(() => null), columns]]);
  }
  await lab.setRules(owner, doc, TABLES.flatMap(rulesOf));
  return doc;
}

// Le dessin de la page (`safeRender` de js/main.js) mesuré dans la page même : chaque dessin note sa durée.
const timeRenders = () => {
  const raf = window.requestAnimationFrame.bind(window);
  window.__renders = [];
  window.requestAnimationFrame = callback =>
    raf(at => {
      if (callback.name !== 'safeRender') return callback(at);
      const start = performance.now();
      try {
        return callback(at);
      } finally {
        window.__renders.push(performance.now() - start);
      }
    });
};

async function main() {
  if (!lab.enabled()) throw new Error('GRIST_URL manque : lancez un Grist de test (test/reel/LISEZ-MOI.md).');
  const owner = await lab.person(`mesure-${Date.now().toString(36)}@example.com`);
  const doc = await seed(owner);
  const server = await serve(process.env.PP_ROOT || root);
  const browser = await chromium.launch();
  try {
    const { page, $ } = await openWidget(browser, { server, doc, who: owner, table: 'T01', listen: p => p.addInitScript(timeRenders) });
    const frame = page.frames().find(f => f.url().startsWith(server.url));
    const take = () => frame.evaluate(() => window.__renders.splice(0));
    const gestures = [
      ['regarder le groupe Stagiaires', () => $('button.pc[data-persona="group:Stagiaires"]').click()],
      ['cocher « Données » (lit 1000 lignes)', () => $('#pp-data').check()],
      ["ouvrir « Règles d'accès »", () => $('#pp-open-rules').click()],
      ['la refermer (Échap)', () => page.keyboard.press('Escape')],
      ['changer de page', () => $('.gnav li.pg .gp[data-page]', { hasText: 'T02' }).first().click()],
      [
        'poser « Cacher » sur une colonne',
        () =>
          $('section[data-table] th.col[data-col="Statut"]')
            .hover()
            .then(() => $('#pp-float button', { hasText: 'Cacher' }).click()),
      ],
      ['« Valider » (ce qui change pour qui)', () => $('#pp-validate').click()],
    ];
    await take();
    console.log('geste'.padEnd(44), 'dessins', 'total (ms)', 'le plus long (ms)');
    for (const [name, gesture] of gestures) {
      await gesture();
      await page.waitForTimeout(900);
      const spent = await take();
      const total = spent.reduce((a, b) => a + b, 0);
      console.log(
        name.padEnd(44),
        String(spent.length).padStart(7),
        total.toFixed(0).padStart(10),
        Math.max(0, ...spent)
          .toFixed(0)
          .padStart(17),
      );
    }
  } finally {
    await browser.close();
    server.close();
  }
}

await main();
