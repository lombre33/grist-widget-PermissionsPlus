// Le document de démonstration des tutoriels : des personnes fictives (adresses en example.com), deux tables, un formulaire et la page du widget,
// créés dans un vrai Grist de test (GRIST_URL, lancé avec GRIST_TEST_LOGIN=1, voir test/reel/LISEZ-MOI.md).
import * as lab from '../../test/reel/lab.mjs';
import { config } from './cadre.mjs';

export const PEOPLE = {
  claire: { email: 'claire.martin@example.com', nom: 'Claire Martin', role: 'owner' },
  marc: { email: 'marc.dupont@example.com', nom: 'Marc Dupont', role: 'editors', groupes: ['Stagiaires'] },
  sophie: { email: 'sophie.leroy@example.com', nom: 'Sophie Leroy', role: 'editors', groupes: ['RH'] },
  karim: { email: 'karim.benali@example.com', nom: 'Karim Benali', role: 'editors', groupes: ['Chefs de projet'] },
};

export const PROJETS = [
  ['Refonte du site', 'Numérique', 42000, 'Ouvert', 'karim.benali@example.com'],
  ['Marchés publics 2027', 'Juridique', 18500, 'Ouvert', 'claire.martin@example.com'],
  ['Plan de formation', 'RH', 9000, 'Ouvert', 'sophie.leroy@example.com'],
  ['Réorganisation des services', 'RH', 65000, 'Confidentiel', 'claire.martin@example.com'],
  ['Audit de sécurité', 'Numérique', 27000, 'Confidentiel', 'karim.benali@example.com'],
  ['Nouvelle application métier', 'Numérique', 88000, 'Ouvert', 'karim.benali@example.com'],
];

// Crée le document et renvoie tout ce qu'il faut pour l'ouvrir. `widgetUrl` : l'adresse du widget Permissions+ à poser dans la page du widget.
export async function creer({ widgetUrl, nom = 'Suivi des projets', avecWidget = true } = {}) {
  const owner = await lab.person(PEOPLE.claire.email);
  const people = { claire: owner };
  for (const k of ['marc', 'sophie', 'karim']) people[k] = await lab.person(PEOPLE[k].email);
  const doc = await lab.newDoc(owner, nom);
  const names = Object.values(PEOPLE).filter(p => p.role !== 'owner');
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Service', type: 'Choice', widgetOptions: JSON.stringify({ choices: ['Numérique', 'Juridique', 'RH'] }) },
        { id: 'Budget', type: 'Numeric', widgetOptions: JSON.stringify({ numMode: 'currency', currency: 'EUR', decimals: 0 }) },
        { id: 'Statut', type: 'Choice', widgetOptions: JSON.stringify({ choices: ['Ouvert', 'Confidentiel'] }) },
        { id: 'Responsable', type: 'Text' },
      ],
    ],
    [
      'AddTable',
      'Personnes',
      [
        { id: 'Email', type: 'Text' },
        { id: 'Nom', type: 'Text' },
        { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: ['RH', 'Chefs de projet', 'Stagiaires'] }) },
      ],
    ],
    [
      'BulkAddRecord',
      'Personnes',
      Object.values(PEOPLE).map(() => null),
      {
        Email: Object.values(PEOPLE).map(p => p.email),
        Nom: Object.values(PEOPLE).map(p => p.nom),
        Groupes: Object.values(PEOPLE).map(p => (p.groupes ? ['L', ...p.groupes] : null)),
      },
    ],
    [
      'BulkAddRecord',
      'Projets',
      PROJETS.map(() => null),
      {
        Nom: PROJETS.map(p => p[0]),
        Service: PROJETS.map(p => p[1]),
        Budget: PROJETS.map(p => p[2]),
        Statut: PROJETS.map(p => p[3]),
        Responsable: PROJETS.map(p => p[4]),
      },
    ],
  ]);
  // Le document est en euros ; pour les captures françaises Grist écrit « 42 000 € », pour les anglaises « €42,000 ». Ses tables et ses groupes restent en français dans les deux cas (voir captures.mjs).
  await lab.apply(owner, doc, [
    [
      'UpdateRecord',
      '_grist_DocInfo',
      1,
      { documentSettings: JSON.stringify({ locale: config.lang === 'en' ? 'en-US' : 'fr-FR', currency: 'EUR' }) },
    ],
  ]);
  // On retire la « Table1 » vide que Grist crée avec le document, pour ne montrer que les tables du scénario.
  const t = (await owner.get(`/api/docs/${doc}/tables`)).json.tables.map(x => x.id);
  if (t.includes('Table1')) await lab.apply(owner, doc, [['RemoveTable', 'Table1']]);
  await lab.share(owner, doc, Object.fromEntries(names.map(p => [p.email, p.role])));
  // AddTable crée déjà une page par table (« Projets », « Personnes »). On ajoute le formulaire, puis la page du widget : CreateViewSection crée sa page.
  const rows = (await owner.get(`/api/docs/${doc}/tables/_grist_Views/data`)).json;
  const viewOf = name => rows.id[rows.name.indexOf(name)];
  const pages = { projets: { viewRef: viewOf('Projets') }, personnes: { viewRef: viewOf('Personnes') } };
  pages.formulaire = await lab.addPage(owner, doc, 'Projets', 'form');
  await lab.apply(owner, doc, [['UpdateRecord', '_grist_Views', pages.formulaire.viewRef, { name: 'Demande de projet' }]]);
  if (avecWidget) {
    const tables = (await owner.get(`/api/docs/${doc}/tables/_grist_Tables/data`)).json;
    const tableRef = tables.id[tables.tableId.indexOf('Projets')];
    const r = await lab.apply(owner, doc, [['CreateViewSection', tableRef, 0, 'custom', null, null]]);
    pages.widget = r.json.retValues[0];
    const customView = JSON.stringify({
      mode: 'url',
      url: widgetUrl,
      access: 'full',
      pluginId: '',
      sectionId: '',
      renderAfterReady: false,
    });
    await lab.apply(owner, doc, [
      ['UpdateRecord', '_grist_Views_section', pages.widget.sectionRef, { options: JSON.stringify({ customView }) }],
      ['UpdateRecord', '_grist_Views', pages.widget.viewRef, { name: 'Permissions+' }],
    ]);
  }
  return { doc, owner, people, pages };
}
