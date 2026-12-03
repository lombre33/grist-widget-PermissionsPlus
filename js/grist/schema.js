// Le schéma du document tel que le widget l'affiche : tables, colonnes, pages et leurs vues, personnes.
// Lu dans les tables internes de Grist (_grist_Tables, _grist_Tables_column, _grist_Views,
// _grist_Views_section, _grist_Pages). Ce fichier ne dépend pas du navigateur : il reçoit les lignes.

const HIDDEN_COLUMN = /^(gristHelper_|manualSort$)/;
const STYLE_RULE_COLUMN = /^gristHelper_ConditionalRule/; // la colonne cachée qui calcule une règle de mise en forme conditionnelle

const parse = (text, fallback) => {
  try {
    const v = JSON.parse(text);
    return v === null || v === undefined ? fallback : v;
  } catch (e) {
    return fallback;
  }
};

// `meta` : { tables, columns, views, sections, fields, pages, shares? } = lignes de chaque table interne.
export function buildSchema(meta) {
  const { tables, byRef } = readTables(meta);
  addColumns(meta, byRef);
  const context = {
    byRef,
    fields: readFields(meta),
    viewById: new Map(meta.views.map(v => [v.id, v])),
    pageOfView: new Map(meta.pages.map(p => [p.viewRef, p])),
    shares: new Map((meta.shares || []).map(x => [x.id, parse(x.options, {})])),
  };
  const widgets = meta.sections
    .filter(s => s.tableRef && byRef.get(s.tableRef))
    .map(s => widgetOf(s, context))
    .filter(w => !w.raw);
  for (const w of widgets) {
    const table = tables.get(w.tableId);
    table.widgets.push(w);
    if (w.onPage && !table.pages.includes(w.pageName)) table.pages.push(w.pageName);
  }
  const pages = readPages(meta, context.viewById, widgets); // avant le tri : les widgets d'une page gardent l'ordre des sections
  return { tables, widgets: widgets.sort((a, b) => a.pagePos - b.pagePos), pages };
}

const byParentPos = (a, b) => (a.parentPos || 0) - (b.parentPos || 0);

// Les tables, par nom et par numéro de ligne interne.
function readTables(meta) {
  const tables = new Map();
  const byRef = new Map();
  for (const t of meta.tables) {
    const info = {
      id: t.id,
      tableId: t.tableId,
      summary: Boolean(t.summarySourceTable),
      summarySource: null,
      columns: [],
      styleRules: [],
      pages: [],
      widgets: [],
    };
    tables.set(t.tableId, info);
    byRef.set(t.id, info);
  }
  for (const t of meta.tables) if (byRef.get(t.summarySourceTable)) byRef.get(t.id).summarySource = byRef.get(t.summarySourceTable).tableId; // la table dont une table de synthèse est le résumé
  return { tables, byRef };
}

// Le nom de la colonne désignée par un numéro de colonne, ou null.
const colIdOf = (ref, colRef) => (ref && colRef.get(ref) ? colRef.get(ref).colId : null);

function columnInfo(column, colRef) {
  return {
    id: column.id,
    colId: column.colId,
    label: column.label || column.colId,
    type: column.type || 'Text',
    isFormula: Boolean(column.isFormula && column.formula),
    formula: column.formula || '', // le texte de la formule d'une colonne calculée, ou de la formule d'une colonne de donnée qui se calcule à la création (déclencheur)
    trigger: Boolean(!column.isFormula && column.formula),
    summarySourceCol: colIdOf(column.summarySourceCol, colRef), // dans une table de synthèse : la colonne de la table source qu'elle regroupe
    choices: choicesOf(column.widgetOptions),
    widgetOptions: column.widgetOptions || '',
    display: colIdOf(column.displayCol, colRef), // la colonne cachée qui porte la valeur affichée d'une référence
    visible: colIdOf(column.visibleCol, colRef), // la colonne de la table visée que la référence montre
  };
}

// Les colonnes visibles de chaque table, dans l'ordre de Grist.
function addColumns(meta, byRef) {
  const colRef = new Map(meta.columns.map(c => [c.id, c]));
  for (const column of [...meta.columns].sort(byParentPos)) {
    const table = byRef.get(column.parentId);
    if (!table) continue;
    if (!HIDDEN_COLUMN.test(column.colId)) table.columns.push(columnInfo(column, colRef));
    else if (STYLE_RULE_COLUMN.test(column.colId) && column.formula)
      table.styleRules.push({ colId: column.colId, formula: column.formula });
  }
}

// Les champs de chaque vue : les noms des colonnes, et les champs avec leur numéro (la mise en page d'un formulaire les cite par numéro) et leurs options.
function readFields(meta) {
  const colById = new Map(meta.columns.map(c => [c.id, c]));
  const fieldsOf = new Map();
  const fieldDefsOf = new Map();
  for (const field of [...(meta.fields || [])].sort(byParentPos)) {
    const col = colById.get(field.colRef);
    if (!col || HIDDEN_COLUMN.test(col.colId)) continue;
    if (!fieldsOf.has(field.parentId)) {
      fieldsOf.set(field.parentId, []);
      fieldDefsOf.set(field.parentId, []);
    }
    fieldsOf.get(field.parentId).push(col.colId);
    fieldDefsOf.get(field.parentId).push({ id: field.id, colId: col.colId, options: parse(field.widgetOptions, {}) });
  }
  return { fieldsOf, fieldDefsOf };
}

// Un formulaire publié a un lien public : Grist y applique ses propres règles, pas celles du document.
function isPublished(section, page, shares) {
  const shareOptions = parse(section.shareOptions, {});
  return (
    section.parentKey === 'form' &&
    Boolean(shareOptions.form && shareOptions.publish && page && page.shareRef && (shares.get(page.shareRef) || {}).publish)
  );
}

const customViewOf = view => ({
  mode: view.mode || 'url',
  url: view.url || '',
  access: view.access || 'none',
  widgetId: view.widgetId || '',
  mapping: view.columnsMapping || null,
});

// Les vues dont `layoutSpec` range les champs (formulaire, fiche, liste de fiches) ; la fiche a trois thèmes (`theme` : « form » à défaut, « compact », « blocks »).
const LAID_OUT = ['form', 'single', 'detail'];
const CALENDARS = ['custom.calendar', 'calendar'];
const CARD_THEMES = ['compact', 'blocks'];

// Ce que le graphique et le calendrier lisent de leurs options : le type de graphique et ses options ; la perspective du calendrier (« week » à défaut) et les colonnes associées.
function chartOf(s, options) {
  return s.parentKey === 'chart' ? { type: s.chartType || 'bar', options } : null;
}
function calendarOf(s, options) {
  if (!CALENDARS.includes(s.parentKey)) return null;
  const mapping = parse(options.customView, {}).columnsMapping;
  return { perspective: options.calendarViewPerspective || 'week', mapping: mapping && typeof mapping === 'object' ? mapping : {} };
}

// Un widget (une section de vue de Grist) avec ce qu'il montre : ses champs, sa page, son lien public, son widget personnalisé.
function widgetOf(s, { byRef, viewById, pageOfView, fields, shares }) {
  const view = viewById.get(s.parentId);
  const page = pageOfView.get(s.parentId);
  const options = parse(s.options, {});
  const customView = s.parentKey === 'custom' ? parse(options.customView, {}) : null;
  return {
    fields: fields.fieldsOf.get(s.id) || [],
    fieldDefs: fields.fieldDefsOf.get(s.id) || [],
    description: s.description || '',
    layoutSpec: LAID_OUT.includes(s.parentKey) ? parse(s.layoutSpec, null) : null,
    theme: CARD_THEMES.includes(s.theme) ? s.theme : 'form',
    chart: chartOf(s, options),
    calendar: calendarOf(s, options),
    published: isPublished(s, page, shares),
    customView: customView && customViewOf(customView),
    id: s.id,
    tableId: byRef.get(s.tableRef).tableId,
    viewId: s.parentId,
    title: s.title || '',
    kind: s.parentKey,
    pageName: view ? view.name : '',
    onPage: pageOfView.has(s.parentId),
    pagePos: page?.pagePos || 0,
    parentPos: s.parentPos || 0, // sa place parmi les widgets de la page : l'ordre où Grist range ceux que la disposition ne cite pas
    custom: s.parentKey === 'custom',
    raw: s.rawViewSectionRef === s.id,
  };
}

// Les pages comme le volet de gauche de Grist les range : dans l'ordre, avec leur retrait (une page « imbriquée » est sous la précédente moins
// retirée). Une vue peut figurer deux fois dans les pages : on garde la première. `collapsed` : la page est repliée par défaut (`options.collapsed` de
// _grist_Pages, posé par « Replier par défaut » dans le menu de la page) ; `special` : les pages de visite guidée et de tutoriel, que Grist ne liste pas.
const SPECIAL_PAGES = ['GristDocTour', 'GristDocTutorial'];
const collapsedByDefault = options => {
  try {
    return Boolean((JSON.parse(options || '{}') || {}).collapsed);
  } catch (e) {
    return false;
  }
};
function readPages(meta, viewById, widgets) {
  const pages = [];
  const seen = new Set();
  for (const p of [...meta.pages].sort((a, b) => (a.pagePos || 0) - (b.pagePos || 0))) {
    const view = viewById.get(p.viewRef);
    if (!view || seen.has(p.viewRef)) continue;
    seen.add(p.viewRef);
    pages.push({
      viewId: p.viewRef,
      name: view.name || '',
      indentation: Math.max(0, p.indentation || 0),
      pagePos: p.pagePos || 0,
      collapsed: collapsedByDefault(p.options),
      layout: parse(view.layoutSpec, null), // la disposition des widgets de la page (_grist_Views.layoutSpec) : voir app/pages/page-layout.js
      special: SPECIAL_PAGES.includes(view.name),
      widgets: widgets.filter(w => w.viewId === p.viewRef),
    });
  }
  return pages;
}

function choicesOf(widgetOptions) {
  if (!widgetOptions) return [];
  try {
    const parsed = JSON.parse(widgetOptions);
    return Array.isArray(parsed.choices) ? parsed.choices.map(String) : [];
  } catch (e) {
    return [];
  }
}

// La table des personnes d'après les règles existantes : une règle « attribut d'utilisateur » qui relie
// l'adresse e-mail de la personne connectée à une colonne d'une table.
export function findPeopleLink(model) {
  const found = model.userAttributes.find(u => !u.broken && u.charId === 'Email' && u.tableId && u.lookupColId);
  return found
    ? { attrName: found.name, tableId: found.tableId, lookupColId: found.lookupColId, charId: found.charId, ruleId: found.id }
    : null;
}

// Colonnes de la table des personnes qui peuvent porter les groupes, la plus probable d'abord.
export function groupColumnCandidates(table, schema) {
  if (!table) return [];
  const rank = c => (/group|équipe|equipe|service|rôle|role|profil/i.test(c.colId) ? 0 : 1);
  return table.columns
    .filter(c => ['Choice', 'ChoiceList'].includes(c.type) || c.type.startsWith('Ref:') || c.type.startsWith('RefList:'))
    .sort((a, b) => rank(a) - rank(b));
}

// Les groupes d'une colonne : ses choix (liste de choix), ou les lignes de la table visée (références).
// `rowsOf(tableId)` rend les lignes déjà lues ; `labelOf` le nom d'une ligne.
export function groupsOf(column, rowsOf) {
  if (!column) return { type: null, groups: [] };
  if (column.type === 'Choice' || column.type === 'ChoiceList') {
    return { type: column.type, groups: column.choices.map(c => ({ value: c, label: c })) };
  }
  const isList = column.type.startsWith('RefList:');
  const target = column.type.split(':')[1];
  const rows = rowsOf(target);
  const labelCol = rows.length ? ['Nom', 'Name', 'Titre', 'Label', 'Libelle', 'Libellé'].find(c => c in rows[0]) || null : null;
  const fallback = rows.length ? Object.keys(rows[0]).find(k => k !== 'id' && typeof rows[0][k] === 'string') : null;
  const pick = labelCol || fallback;
  return {
    type: isList ? 'RefList' : 'Ref',
    target,
    labelCol: pick || 'Nom',
    groups: rows.map(r => ({ value: r.id, label: pick && r[pick] ? String(r[pick]) : `#${r.id}` })),
  };
}
