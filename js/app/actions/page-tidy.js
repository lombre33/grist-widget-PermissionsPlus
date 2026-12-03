// Les pages des tables que le widget crée. Quand une table est ajoutée (la table des personnes, des groupes, celle des sauvegardes), Grist lui crée aussitôt une page, à la racine de la
// liste des pages, à la suite des autres. Le widget range ces pages en sous-pages indentées de la page où il tourne, pour ne pas encombrer le document de la personne.
// Rangement de confort : s'il échoue, ou si la page du widget ne se reconnaît pas avec certitude, les pages restent où Grist les a mises et rien d'autre ne change.
//
// Une page est une ligne de `_grist_Pages` : { id, viewRef, indentation, pagePos }. L'arbre des pages se lit dans l'ordre de `pagePos` : une page est la fille de la précédente
// d'indentation plus faible. `pagePos` est un nombre à virgule (Grist en glisse un entre deux pages sans renuméroter les autres : mesuré).

const SERVE_INDEX = /\/index\.html?$/i;

// Une adresse de widget comparable : sans paramètres ni ancre, sans « index.html » ni barre finale, nom d'hôte en minuscules.
export function sameWidgetUrl(a, b) {
  const norm = text => {
    try {
      const url = new URL(String(text || ''));
      return `${url.protocol}//${url.host.toLowerCase()}${url.pathname.replace(SERVE_INDEX, '').replace(/\/+$/, '')}`;
    } catch (e) {
      return null;
    }
  };
  const left = norm(a);
  return left !== null && left === norm(b);
}

// L'adresse du widget d'une section « personnalisée » : ses options gardent un second JSON, `customView`.
function urlOfSection(section) {
  try {
    const options = JSON.parse(section.options || '{}');
    const custom = typeof options.customView === 'string' ? JSON.parse(options.customView) : options.customView;
    return custom && custom.url ? String(custom.url) : '';
  } catch (e) {
    return '';
  }
}

// La page où tourne ce widget : celle dont une section personnalisée a l'adresse du widget (et, s'il y en a plusieurs, la table du widget). null quand ce n'est pas certain :
// aucune section, ou plusieurs pages sans moyen de choisir. `sections`, `tables`, `pages` : les lignes de `_grist_Views_section`, `_grist_Tables` et `_grist_Pages`.
export function ownPage({ sections, tables = [], pages, url, tableId = null }) {
  let found = sections.filter(s => s.parentKey === 'custom' && s.parentId > 0 && sameWidgetUrl(urlOfSection(s), url));
  const ref = tableId ? (tables.find(t => t.tableId === tableId) || {}).id : null;
  if (found.length > 1 && ref) {
    const same = found.filter(s => s.tableRef === ref);
    if (same.length) found = same;
  }
  const views = [...new Set(found.map(s => s.parentId))];
  if (views.length !== 1) return null;
  const own = pages.filter(p => p.viewRef === views[0]);
  return own.length ? own[own.length - 1] : null;
}

// Les nouvelles positions des pages à ranger : juste après la page du widget et ses sous-pages, un cran plus loin dans l'indentation, dans l'ordre donné.
// Rend { ids, indentation, pagePos } (une valeur par page, pour une seule action `BulkUpdateRecord`), ou null s'il n'y a rien à changer.
export function tuckUpdates({ pages, own, moving }) {
  const ids = moving.filter(id => id !== own.id);
  if (!ids.length) return null;
  const rest = pages.filter(p => !ids.includes(p.id)).sort((a, b) => a.pagePos - b.pagePos);
  const at = rest.findIndex(p => p.id === own.id);
  if (at < 0) return null;
  let last = at;
  while (last + 1 < rest.length && rest[last + 1].indentation > own.indentation) last++;
  const from = rest[last].pagePos;
  const to = last + 1 < rest.length ? rest[last + 1].pagePos : from + ids.length + 1;
  const step = (to - from) / (ids.length + 1);
  return { ids, indentation: ids.map(() => own.indentation + 1), pagePos: ids.map((id, i) => from + step * (i + 1)) };
}

// Les pages (lignes de `_grist_Pages`) des vues données, dans l'ordre des vues.
const pagesOfViews = (pages, viewRefs) => viewRefs.flatMap(ref => pages.filter(p => p.viewRef === ref).map(p => p.id));

// Range les pages des tables qui viennent d'être créées. `created` : les numéros de vue (`viewRef`) de leurs pages, tels que Grist les rend à la création.
export async function tidyPages(port, created) {
  if (!created.length || !port.ownSpot) return false;
  const [pages, sections, tables, spot] = await Promise.all([
    port.fetchRows('_grist_Pages'),
    port.fetchRows('_grist_Views_section'),
    port.fetchRows('_grist_Tables'),
    port.ownSpot(),
  ]);
  const own = ownPage({ sections, tables, pages, url: spot.url, tableId: spot.tableId });
  if (!own) return false;
  const moving = pagesOfViews(pages, created).filter(id => id !== own.id);
  const update = tuckUpdates({ pages, own, moving });
  if (!update) return false;
  await port.apply([['BulkUpdateRecord', '_grist_Pages', update.ids, { indentation: update.indentation, pagePos: update.pagePos }]]);
  return true;
}

// Le numéro de vue de la page de chaque table créée par un lot d'actions : Grist le rend, action par action, dans `retValues`.
export function createdViews(actions, result) {
  const values = (result && result.retValues) || [];
  return actions.flatMap((action, i) => {
    const made = action[0] === 'AddTable' ? values[i] : null;
    return made && Array.isArray(made.views) ? made.views.map(v => v.id).filter(Number.isInteger) : [];
  });
}

// Le port de Grist, avec le rangement des pages après chaque lot qui crée des tables. Le rangement ne fait jamais échouer le lot : il vient après, et se tait s'il échoue.
export function withTidyPages(port) {
  return {
    ...port,
    async apply(actions) {
      const result = await port.apply(actions);
      const views = createdViews(actions, result);
      if (views.length) {
        try {
          await tidyPages(port, views);
        } catch (e) {
          console.warn('Rangement des pages :', e);
        }
      }
      return result;
    },
  };
}
