// Le rangement des pages des tables créées par le widget (js/app/actions/page-tidy.js) : où est la page du widget, où vont les nouvelles pages, et ce qui se passe quand ça ne va pas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createdViews, ownPage, sameWidgetUrl, tidyPages, tuckUpdates, withTidyPages } from '../js/app/actions/page-tidy.js';

const URL_ = 'https://lombre33.github.io/grist-widget-PermissionsPlus/';
const custom = (id, parentId, url, tableRef = 1) => ({
  id,
  parentId,
  parentKey: 'custom',
  tableRef,
  options: JSON.stringify({ customView: JSON.stringify({ mode: 'url', url, access: 'full' }) }),
});
const page = (id, viewRef, indentation, pagePos) => ({ id, viewRef, indentation, pagePos });

test("l'adresse du widget se compare sans paramètres, sans index.html ni barre finale", () => {
  assert.equal(sameWidgetUrl(URL_, 'https://lombre33.github.io/grist-widget-PermissionsPlus/index.html?access=full&readonly=false'), true);
  assert.equal(sameWidgetUrl('https://lombre33.github.io/grist-widget-PermissionsPlus', URL_), true);
  assert.equal(
    sameWidgetUrl('https://LOMBRE33.github.io/grist-widget-PermissionsPlus/', URL_),
    true,
    "le nom d'hôte ne tient pas à la casse",
  );
  assert.equal(sameWidgetUrl('https://lombre33.github.io/autre-widget/', URL_), false);
  assert.equal(
    sameWidgetUrl('http://lombre33.github.io/grist-widget-PermissionsPlus/', URL_),
    false,
    'un autre protocole est un autre widget',
  );
  assert.equal(sameWidgetUrl('', URL_), false);
  assert.equal(sameWidgetUrl('pas une adresse', 'pas une adresse'), false, "rien d'illisible ne se vaut");
});

test('la page du widget : celle dont une section personnalisée a son adresse', () => {
  const pages = [page(1, 10, 0, 1), page(2, 11, 0, 2), page(3, 12, 0, 3)];
  const sections = [
    { id: 1, parentId: 10, parentKey: 'record', tableRef: 1, options: '' },
    custom(2, 11, `${URL_}index.html`),
    custom(3, 12, 'https://ailleurs.example/widget/'),
  ];
  assert.deepEqual(ownPage({ sections, pages, url: URL_ }), pages[1], "la page de la section qui porte l'adresse du widget");
  assert.equal(ownPage({ sections: [sections[0], sections[2]], pages, url: URL_ }), null, 'aucune section ne la porte : on ne devine pas');
  assert.equal(
    ownPage({
      sections: [{ id: 9, parentId: 0, parentKey: 'custom', options: JSON.stringify({ customView: JSON.stringify({ url: URL_ }) }) }],
      pages,
      url: URL_,
    }),
    null,
    'une section de la vue brute (sans page) ne compte pas',
  );
  assert.equal(
    ownPage({ sections: [{ id: 9, parentId: 11, parentKey: 'custom', options: 'pas du JSON' }], pages, url: URL_ }),
    null,
    'des options illisibles ne font pas échouer',
  );
});

test('le widget sur deux pages : la table du widget départage, sinon on ne choisit pas', () => {
  const pages = [page(1, 10, 0, 1), page(2, 11, 0, 2)];
  const tables = [
    { id: 1, tableId: 'Projets' },
    { id: 2, tableId: 'Budgets' },
  ];
  const sections = [custom(1, 10, URL_, 1), custom(2, 11, URL_, 2)];
  assert.deepEqual(ownPage({ sections, tables, pages, url: URL_, tableId: 'Budgets' }), pages[1]);
  assert.deepEqual(ownPage({ sections, tables, pages, url: URL_, tableId: 'Projets' }), pages[0]);
  assert.equal(ownPage({ sections, tables, pages, url: URL_ }), null, 'sans la table, deux pages possibles : on ne choisit pas');
  assert.equal(ownPage({ sections, tables, pages, url: URL_, tableId: 'Inconnue' }), null);
  assert.deepEqual(
    ownPage({ sections: [custom(1, 10, URL_, 1), custom(2, 10, URL_, 2)], tables, pages, url: URL_ }),
    pages[0],
    'deux sections de la même page : une seule page',
  );
});

test("les nouvelles pages se glissent juste après la page du widget et ses sous-pages, d'un cran", () => {
  const pages = [page(1, 10, 0, 1), page(2, 11, 0, 2), page(3, 12, 0, 3), page(4, 13, 0, 4), page(5, 14, 0, 5)]; // 4 et 5 viennent d'être créées
  const own = pages[1];
  const update = tuckUpdates({ pages, own, moving: [4, 5] });
  assert.deepEqual(update.ids, [4, 5]);
  assert.deepEqual(update.indentation, [1, 1], 'sous la page du widget');
  assert.ok(
    update.pagePos[0] > 2 && update.pagePos[0] < update.pagePos[1] && update.pagePos[1] < 3,
    `entre la page du widget (2) et la suivante (3) : ${update.pagePos}`,
  );
});

test('une page du widget qui a déjà des sous-pages : les nouvelles viennent à la suite', () => {
  const pages = [page(1, 10, 0, 1), page(2, 11, 0, 2), page(3, 12, 1, 3), page(4, 13, 1, 4), page(5, 14, 0, 5), page(6, 15, 0, 6)];
  const update = tuckUpdates({ pages, own: pages[1], moving: [6] });
  assert.deepEqual(update.indentation, [1]);
  assert.ok(
    update.pagePos[0] > 4 && update.pagePos[0] < 5,
    `après la dernière sous-page (4), avant la page suivante (5) : ${update.pagePos}`,
  );
  const last = tuckUpdates({ pages: [page(1, 10, 0, 1), page(2, 11, 0, 2), page(3, 12, 0, 3)], own: page(2, 11, 0, 2), moving: [3] });
  assert.ok(last.pagePos[0] > 2, "la page du widget est la dernière avant celle qu'on range : la nouvelle vient après");
});

test("une page du widget déjà dans l'arbre : les nouvelles pages y prennent un cran de plus", () => {
  const pages = [page(1, 10, 0, 1), page(2, 11, 1, 2), page(3, 12, 0, 3), page(4, 13, 0, 4)];
  const update = tuckUpdates({ pages, own: pages[1], moving: [4] });
  assert.deepEqual(update.indentation, [2], 'sous une sous-page : encore un cran');
  assert.ok(update.pagePos[0] > 2 && update.pagePos[0] < 3);
});

test('rien à ranger, ou la page du widget est elle-même à ranger : pas de changement', () => {
  const pages = [page(1, 10, 0, 1), page(2, 11, 0, 2)];
  assert.equal(tuckUpdates({ pages, own: pages[0], moving: [] }), null);
  assert.equal(tuckUpdates({ pages, own: pages[0], moving: [1] }), null, 'la page du widget ne se range pas sous elle-même');
});

test('le numéro de vue de la page de chaque table créée est lu dans la réponse de Grist', () => {
  const actions = [
    ['AddTable', 'Groupes', []],
    ['BulkAddRecord', 'Groupes', [], {}],
    ['AddTable', 'Personnes', []],
  ];
  const result = {
    retValues: [
      { id: 3, table_id: 'Groupes', views: [{ id: 7, sections: [9] }] },
      [1],
      { id: 4, table_id: 'Personnes', views: [{ id: 8, sections: [10] }] },
    ],
  };
  assert.deepEqual(createdViews(actions, result), [7, 8]);
  assert.deepEqual(createdViews([['AddRecord', 'T', null, {}]], { retValues: [1] }), [], 'pas de table créée');
  assert.deepEqual(createdViews(actions, null), [], 'pas de réponse lisible');
  assert.deepEqual(createdViews([['AddTable', 'X', []]], { retValues: [{ id: 1 }] }), [], 'une réponse sans vue');
});

// Un faux port : des tables système en mémoire, les lots reçus gardés.
function fakePort({
  pages,
  sections,
  tables = [],
  spot = { url: `${URL_}index.html?access=full`, tableId: 'Projets' },
  applyResult = null,
  failTidy = false,
} = {}) {
  const calls = [];
  return {
    calls,
    async fetchRows(name) {
      return { _grist_Pages: pages, _grist_Views_section: sections, _grist_Tables: tables }[name];
    },
    async ownSpot() {
      return spot;
    },
    async apply(actions) {
      calls.push(actions);
      if (failTidy && actions[0][0] === 'BulkUpdateRecord') throw new Error('refusé');
      return applyResult || { retValues: actions.map(() => null) };
    },
  };
}
const ADD = [['AddTable', 'Personnes', [{ id: 'Email', type: 'Text' }]]];
const MADE = { retValues: [{ id: 3, table_id: 'Personnes', views: [{ id: 13, sections: [20] }] }] };
const PAGES = [page(1, 10, 0, 1), page(2, 11, 0, 2), page(3, 12, 0, 3), page(4, 13, 0, 4)];
const SECTIONS = [custom(2, 11, URL_)];

test('un lot qui crée une table : la page se range juste après, dans un second lot', async () => {
  const port = fakePort({ pages: PAGES, sections: SECTIONS, applyResult: MADE });
  const wrapped = withTidyPages(port);
  assert.equal(await wrapped.apply(ADD), MADE, 'la réponse de Grist est rendue telle quelle');
  assert.equal(port.calls.length, 2);
  assert.deepEqual(port.calls[0], ADD, "le lot de la personne part d'abord, inchangé");
  const [action, table, ids, values] = port.calls[1][0];
  assert.deepEqual([action, table, ids], ['BulkUpdateRecord', '_grist_Pages', [4]]);
  assert.deepEqual(values.indentation, [1]);
  assert.ok(values.pagePos[0] > 2 && values.pagePos[0] < 3);
});

test("un lot sans table créée : rien n'est lu ni rangé", async () => {
  const port = fakePort({ pages: PAGES, sections: SECTIONS });
  await withTidyPages(port).apply([['AddRecord', 'Personnes', null, { Email: 'a@x.fr' }]]);
  assert.equal(port.calls.length, 1);
});

test("la page du widget n'est pas reconnue : les pages restent où Grist les a mises", async () => {
  const port = fakePort({ pages: PAGES, sections: [custom(2, 11, 'https://ailleurs.example/w/')], applyResult: MADE });
  await withTidyPages(port).apply(ADD);
  assert.equal(port.calls.length, 1);
  assert.equal(await tidyPages(port, [13]), false);
});

test('un rangement qui échoue ne fait pas échouer le lot de la personne', async () => {
  const port = fakePort({ pages: PAGES, sections: SECTIONS, applyResult: MADE, failTidy: true });
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await withTidyPages(port).apply(ADD), MADE, 'le lot a réussi : on le rend');
  } finally {
    console.warn = warn;
  }
  const noSpot = { ...fakePort({ pages: PAGES, sections: SECTIONS, applyResult: MADE }), ownSpot: undefined };
  await withTidyPages(noSpot).apply(ADD);
  assert.equal(noSpot.calls.length, 1, 'un port qui ne sait pas où tourne le widget : pas de rangement');
});

test("un lot qui échoue : l'erreur est rendue, rien n'est rangé", async () => {
  const port = {
    ...fakePort({ pages: PAGES, sections: SECTIONS }),
    async apply() {
      throw new Error('Grist refuse');
    },
  };
  await assert.rejects(withTidyPages(port).apply(ADD), /Grist refuse/);
});
