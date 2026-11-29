// Le schéma du document tel que le widget l'affiche : tables, colonnes, pages et leurs vues, personnes.
// Lu dans les tables internes de Grist (_grist_Tables, _grist_Tables_column, _grist_Views,
// _grist_Views_section, _grist_Pages). Ce fichier ne dépend pas du navigateur : il reçoit les lignes.

const HIDDEN_COLUMN = /^(gristHelper_|manualSort$)/;

const parse = (text, fallback) => {
  try { const v = JSON.parse(text); return v === null || v === undefined ? fallback : v; } catch (e) { return fallback; }
};

// `meta` : { tables, columns, views, sections, fields, pages, shares? } = lignes de chaque table interne.
export function buildSchema(meta) {
  const tables = new Map();
  const byRef = new Map();
  for (const t of meta.tables) {
    const info = {
      id: t.id, tableId: t.tableId, summary: Boolean(t.summarySourceTable), columns: [], pages: [], widgets: [],
    };
    tables.set(t.tableId, info);
    byRef.set(t.id, info);
  }
  const colRef = new Map(meta.columns.map(c => [c.id, c]));
  for (const c of [...meta.columns].sort((a, b) => (a.parentPos || 0) - (b.parentPos || 0))) {
    const table = byRef.get(c.parentId);
    if (!table || HIDDEN_COLUMN.test(c.colId)) continue;
    table.columns.push({
      id: c.id, colId: c.colId, label: c.label || c.colId, type: c.type || 'Text', isFormula: Boolean(c.isFormula && c.formula),
      choices: choicesOf(c.widgetOptions), widgetOptions: c.widgetOptions || '',
      display: c.displayCol && colRef.get(c.displayCol) ? colRef.get(c.displayCol).colId : null, // la colonne cachée qui porte la valeur affichée d'une référence
      visible: c.visibleCol && colRef.get(c.visibleCol) ? colRef.get(c.visibleCol).colId : null, // la colonne de la table visée que la référence montre
    });
  }
  const viewById = new Map(meta.views.map(v => [v.id, v]));
  const pageOfView = new Map(meta.pages.map(p => [p.viewRef, p]));
  const sections = meta.sections.filter(s => s.tableRef && byRef.get(s.tableRef));
  const colById = new Map(meta.columns.map(c => [c.id, c]));
  const fieldsOf = new Map();
  const fieldDefsOf = new Map(); // les champs d'une vue avec leur numéro (la mise en page d'un formulaire les cite par numéro) et leurs options
  for (const f of [...(meta.fields || [])].sort((a, b) => (a.parentPos || 0) - (b.parentPos || 0))) {
    const col = colById.get(f.colRef);
    if (!col || HIDDEN_COLUMN.test(col.colId)) continue;
    if (!fieldsOf.has(f.parentId)) { fieldsOf.set(f.parentId, []); fieldDefsOf.set(f.parentId, []); }
    fieldsOf.get(f.parentId).push(col.colId);
    fieldDefsOf.get(f.parentId).push({ id: f.id, colId: col.colId, options: parse(f.widgetOptions, {}) });
  }
  const shares = new Map((meta.shares || []).map(x => [x.id, parse(x.options, {})]));
  const widgets = sections.map(s => {
    const view = viewById.get(s.parentId);
    const options = parse(s.options, {});
    const shareOptions = parse(s.shareOptions, {});
    const customView = s.parentKey === 'custom' ? parse(options.customView, {}) : null;
    const page = pageOfView.get(s.parentId);
    return {
      fields: fieldsOf.get(s.id) || [], fieldDefs: fieldDefsOf.get(s.id) || [],
      description: s.description || '', layoutSpec: s.parentKey === 'form' ? parse(s.layoutSpec, null) : null,
      // Un formulaire publié a un lien public : Grist y applique ses propres règles, pas celles du document.
      published: s.parentKey === 'form' && Boolean(shareOptions.form && shareOptions.publish && page && page.shareRef && (shares.get(page.shareRef) || {}).publish),
      customView: customView && { mode: customView.mode || 'url', url: customView.url || '', access: customView.access || 'none', widgetId: customView.widgetId || '', mapping: customView.columnsMapping || null },
      id: s.id, tableId: byRef.get(s.tableRef).tableId, viewId: s.parentId, title: s.title || '', kind: s.parentKey,
      pageName: view ? view.name : '', onPage: pageOfView.has(s.parentId), pagePos: pageOfView.get(s.parentId)?.pagePos || 0,
      custom: s.parentKey === 'custom', raw: s.rawViewSectionRef === s.id,
    };
  }).filter(w => !w.raw);
  for (const w of widgets) {
    const table = tables.get(w.tableId);
    table.widgets.push(w);
    if (w.onPage && !table.pages.includes(w.pageName)) table.pages.push(w.pageName);
  }
  // Les pages comme le volet de gauche de Grist les range : dans l'ordre, avec leur retrait (une page « imbriquée » est sous la précédente moins
  // retirée). Une vue peut figurer deux fois dans les pages : on garde la première.
  const pages = [];
  const seen = new Set();
  for (const p of [...meta.pages].sort((a, b) => (a.pagePos || 0) - (b.pagePos || 0))) {
    const view = viewById.get(p.viewRef);
    if (!view || seen.has(p.viewRef)) continue;
    seen.add(p.viewRef);
    pages.push({ viewId: p.viewRef, name: view.name || '', indentation: Math.max(0, p.indentation || 0), pagePos: p.pagePos || 0, widgets: widgets.filter(w => w.viewId === p.viewRef) });
  }
  return { tables, widgets: widgets.sort((a, b) => a.pagePos - b.pagePos), pages };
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
  return found ? { attrName: found.name, tableId: found.tableId, lookupColId: found.lookupColId, charId: found.charId, ruleId: found.id } : null;
}

// Colonnes de la table des personnes qui peuvent porter les groupes, la plus probable d'abord.
export function groupColumnCandidates(table, schema) {
  if (!table) return [];
  const rank = c => (/group|équipe|equipe|service|rôle|role|profil/i.test(c.colId) ? 0 : 1);
  return table.columns.filter(c => ['Choice', 'ChoiceList'].includes(c.type) || c.type.startsWith('Ref:') || c.type.startsWith('RefList:'))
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
    type: isList ? 'RefList' : 'Ref', target, labelCol: pick || 'Nom',
    groups: rows.map(r => ({ value: r.id, label: pick && r[pick] ? String(r[pick]) : `#${r.id}` })),
  };
}
