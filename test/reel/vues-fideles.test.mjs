// Les vues qui ne sont pas des tableaux, comparées à un vrai Grist : fiche, liste de fiches, graphiques (barres, courbe, secteurs) et calendrier du faux Grist doivent dire la même chose
// que ceux de Grist pour le même type d'utilisateur (un éditeur), avec et sans colonnes cachées. On compare ce qui se lit (étiquettes, compteurs, graduations, parts, titres, événements),
// pas les pixels : les captures côte à côte se font à part (voir la mémoire du projet, permissions-plus-vues-fideles).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { chromium, contextAs, dismissPrompts, newRun, openWidget, root, skip } from './aides.mjs';
import { serve } from './serveur.mjs';

const run = newRun();
const day = d => Math.round(Date.UTC(2026, 11, d) / 1000);
const COLUMNS = [
  { id: 'Nom', type: 'Text' },
  { id: 'Statut', type: 'Choice', widgetOptions: JSON.stringify({ choices: ['Ouvert', 'En cours', 'Fini'] }) },
  { id: 'Budget', type: 'Numeric' },
  { id: 'Actif', type: 'Bool' },
  { id: 'Debut', type: 'Date' },
  { id: 'Fin', type: 'Date' },
  { id: 'Notes', type: 'Text' },
];
const CHART = {
  multiseries: false,
  lineConnectGaps: false,
  lineMarkers: true,
  stacked: false,
  errorBars: false,
  invertYAxis: false,
  logYAxis: false,
  orientation: 'v',
  donutHoleSize: 0.5,
  showTotal: false,
  textSize: 24,
  isXAxisUndefined: false,
};
const trimmed = list => list.map(t => t.trim()).filter(Boolean);

test('fiche, liste de fiches, graphiques et calendrier : le faux Grist dit ce que dit Grist', { skip, timeout: 420000 }, async t => {
  const owner = await lab.person(`o-vf-${run}@example.com`);
  const ed = await lab.person(`e-vf-${run}@example.com`);
  const doc = await lab.newDoc(owner, `vues-fideles-${run}`);
  await lab.apply(owner, doc, [
    ['AddTable', 'Projets', COLUMNS],
    [
      'BulkAddRecord',
      'Projets',
      [null, null, null, null, null],
      {
        Nom: ['Refonte du site', 'Migration serveur', 'Audit sécurité', 'Formation équipe', 'Budget 2027'],
        Statut: ['En cours', 'Ouvert', 'Fini', 'En cours', 'Ouvert'],
        Budget: [12000, 8500.5, 4300, 1500, 25000],
        Actif: [true, true, false, true, false],
        Debut: [day(1), day(5), day(10), day(14), day(20)],
        Fin: [day(4), day(9), day(12), day(18), day(26)],
        Notes: ['Première phase livrée.', 'À planifier', 'Rapport remis', 'Deux sessions prévues.', ''],
      },
    ],
  ]);
  await lab.share(owner, doc, { [ed.email]: 'editors' });
  const cols = await lab.metaTable(owner, doc, '_grist_Tables_column');
  const tables = await lab.metaTable(owner, doc, '_grist_Tables');
  const tableRef = tables.find(x => x.tableId === 'Projets').id;
  const colRef = c => cols.find(x => x.parentId === tableRef && x.colId === c).id;

  // Les pages : une par vue, avec leurs réglages (graphiques : champs et type ; calendrier : colonnes associées, perspective « mois »).
  const pages = {};
  let pos = 1;
  for (const [name, kind] of [
    ['fiche', 'single'],
    ['liste', 'detail'],
    ['barres', 'chart'],
    ['courbe', 'chart'],
    ['secteurs', 'chart'],
    ['calendrier', 'custom.calendar'],
  ]) {
    const r = await lab.apply(owner, doc, [['CreateViewSection', tableRef, 0, kind, null, null]]);
    const { viewRef, sectionRef } = r.json.retValues[0];
    await lab.apply(owner, doc, [
      ['UpdateRecord', '_grist_Views', viewRef, { name }],
      ['AddRecord', '_grist_Pages', null, { viewRef, indentation: 0, pagePos: pos++ }],
    ]);
    pages[name] = { viewRef, sectionRef };
  }
  const fieldsOf = async (sectionRef, ids) => {
    const fields = (await lab.metaTable(owner, doc, '_grist_Views_section_field')).filter(f => f.parentId === sectionRef);
    if (fields.length) await lab.apply(owner, doc, [['BulkRemoveRecord', '_grist_Views_section_field', fields.map(f => f.id)]]);
    await lab.apply(owner, doc, [
      [
        'BulkAddRecord',
        '_grist_Views_section_field',
        ids.map(() => null),
        { parentId: ids.map(() => sectionRef), colRef: ids.map(colRef), parentPos: ids.map((_, i) => i + 1) },
      ],
    ]);
  };
  for (const [name, type] of [
    ['barres', 'bar'],
    ['courbe', 'line'],
    ['secteurs', 'pie'],
  ]) {
    await lab.apply(owner, doc, [
      ['UpdateRecord', '_grist_Views_section', pages[name].sectionRef, { chartType: type, options: JSON.stringify(CHART) }],
    ]);
    await fieldsOf(pages[name].sectionRef, ['Nom', 'Budget']);
  }
  const mapping = { startDate: colRef('Debut'), endDate: colRef('Fin'), title: colRef('Nom') };
  const customView = JSON.stringify({
    mode: 'url',
    url: '',
    access: 'none',
    columnsMapping: mapping,
    pluginId: '',
    sectionId: '',
    renderAfterReady: false,
  });
  await lab.apply(owner, doc, [
    [
      'UpdateRecord',
      '_grist_Views_section',
      pages.calendrier.sectionRef,
      { options: JSON.stringify({ customView, calendarViewPerspective: 'month' }) },
    ],
  ]);

  const server = await serve(root);
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close();
    server.close?.();
  });

  // Ce que lit un éditeur dans le vrai Grist sur une page, après que `ready` est apparu.
  const real = async (viewRef, ready, read) => {
    const ctx = await contextAs(browser, ed, { width: 1500, height: 1000 });
    const page = await ctx.newPage();
    await page.goto(`${process.env.GRIST_URL}/o/docs/${doc}/x/p/${viewRef}`);
    await page.locator(ready).first().waitFor({ timeout: 30000 });
    await dismissPrompts(page);
    await page.waitForTimeout(2500);
    const out = await page.evaluate(read);
    await ctx.close();
    return out;
  };
  // Le faux Grist, regardé comme un éditeur (la personne par défaut), avec « Données » cochée.
  const fake = async () => {
    const opened = await openWidget(browser, { server, doc, who: owner, table: 'Projets' });
    await opened.$('#pp-data').check();
    const look = async (viewRef, ready, read) => {
      await opened.$(`.gp[data-page="${viewRef}"]`).click();
      await opened.$(ready).first().waitFor({ timeout: 30000 });
      await opened.page.waitForTimeout(1200);
      return opened.$(ready).first().evaluate(read);
    };
    return { ...opened, look };
  };

  const readCards = () => ({
    labels: [...document.querySelectorAll('.g_record_detail_label')].map(e => e.textContent),
    count: (document.querySelector('.grist-single-record__menu__count') || {}).textContent || '',
    rows: document.querySelectorAll('.detail_row_num').length,
  });
  const readFake = {
    cards: pane => ({
      labels: [...pane.parentElement.querySelectorAll('.cv-label')].map(e => e.textContent),
      count: (pane.parentElement.querySelector('.cv-count') || {}).textContent || '',
      rows: pane.parentElement.querySelectorAll('.cv-num').length,
    }),
    chart: pane => ({
      x: [...pane.querySelectorAll('[data-axis="x"]')].map(e => e.textContent),
      bars: pane.querySelectorAll('.ch-bar').length,
      pct: [...pane.querySelectorAll('.ch-pct')].map(e => e.textContent),
      legend: [...pane.querySelectorAll('.ch-legend text')].map(e => e.textContent),
    }),
    calendar: pane => ({
      title: pane.querySelector('.cal-title').textContent,
      events: [...pane.querySelectorAll('.cal-bar')].map(e => e.getAttribute('title')),
    }),
  };
  const readChart = () => ({
    x: [...document.querySelectorAll('.xtick text')].map(e => e.textContent),
    bars: document.querySelectorAll('.barlayer .point').length,
    pct: [...document.querySelectorAll('text.slicetext')].map(e => e.textContent),
    legend: [...document.querySelectorAll('.legendtext')].map(e => e.textContent),
  });
  const readCalendar = () => ({
    title: document.querySelector('.test-calendar-title').textContent,
    events: [...document.querySelectorAll('.toastui-calendar-weekday-event-title')].map(e => e.textContent),
  });

  const compare = async (fakeSide, name, ready, fakeReady, readReal, readFakeFn, check) => {
    const [r, f] = [await real(pages[name].viewRef, ready, readReal), await fakeSide.look(pages[name].viewRef, fakeReady, readFakeFn)];
    check(r, f);
  };

  await t.test('sans règle : fiche, liste, graphiques et calendrier disent la même chose', async () => {
    const f = await fake();
    await compare(f, 'fiche', '.g_record_detail_label', '.cv-pane', readCards, readFake.cards, (r, x) => {
      assert.deepEqual(trimmed(x.labels), trimmed(r.labels), 'mêmes étiquettes, dans le même ordre');
      assert.equal(x.count.trim().toLowerCase(), r.count.trim().toLowerCase(), 'le compteur « 1 of 5 »');
    });
    await compare(f, 'liste', '.g_record_detail_label', '.cv-pane.is-list', readCards, readFake.cards, (r, x) => {
      assert.equal(x.rows, r.rows, 'autant de fiches numérotées');
      assert.deepEqual(trimmed(x.labels).slice(0, 6), trimmed(r.labels).slice(0, 6));
    });
    await compare(f, 'barres', '.xtick text', '.ch-pane svg', readChart, readFake.chart, (r, x) => {
      assert.deepEqual(trimmed(x.x), trimmed(r.x), 'mêmes catégories, dans l’ordre des lignes');
      assert.equal(x.bars, r.bars, 'autant de barres');
    });
    await compare(f, 'courbe', '.xtick text', '.ch-pane svg', readChart, readFake.chart, (r, x) =>
      assert.deepEqual(trimmed(x.x), trimmed(r.x), 'courbe : catégories triées comme Grist le fait'),
    );
    await compare(f, 'secteurs', '.slicetext', '.ch-pane svg', readChart, readFake.chart, (r, x) => {
      assert.deepEqual(trimmed(x.pct), trimmed(r.pct), 'mêmes parts, dans le même ordre');
      assert.deepEqual(trimmed(x.legend), trimmed(r.legend), 'même légende');
    });
    await compare(f, 'calendrier', '.test-calendar-title', '.cal-pane', readCalendar, readFake.calendar, (r, x) => {
      assert.equal(x.title, r.title, 'même titre');
      assert.deepEqual(x.events, r.events, 'mêmes événements');
    });
    await f.ctx.close();
  });

  await t.test(
    'colonnes cachées à un éditeur : les champs disparaissent, le graphique perd sa série, le calendrier reste là sans événement',
    async () => {
      await lab.setRules(owner, doc, [['Projets', 'Budget,Notes,Debut', 'user.Access == "editors"', '-R']], null);
      const f = await fake();
      await compare(f, 'fiche', '.g_record_detail_label', '.cv-pane', readCards, readFake.cards, (r, x) => {
        assert.deepEqual(trimmed(x.labels), trimmed(r.labels));
        assert.ok(!trimmed(x.labels).includes('Budget') && !trimmed(x.labels).includes('Notes'), 'colonnes cachées retirées');
      });
      await compare(f, 'barres', '.js-plotly-plot .main-svg', '.ch-pane svg', readChart, readFake.chart, (r, x) => {
        assert.equal(x.bars, r.bars, 'sans la colonne des valeurs, aucune barre');
        assert.equal(x.bars, 0);
      });
      await compare(f, 'secteurs', '.js-plotly-plot .main-svg', '.ch-pane svg', readChart, readFake.chart, (r, x) =>
        assert.deepEqual(trimmed(x.pct), trimmed(r.pct), 'sans valeurs, une part égale par ligne (20 %)'),
      );
      await compare(f, 'calendrier', '.test-calendar-title', '.cal-pane', readCalendar, readFake.calendar, (r, x) => {
        assert.equal(x.title, r.title, 'sans début, le mois d’aujourd’hui');
        assert.deepEqual(x.events, r.events);
        assert.equal(x.events.length, 0);
      });
      await f.ctx.close();
      await lab.clearRules(owner, doc);
    },
  );
});
