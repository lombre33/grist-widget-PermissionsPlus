// La grille « qui voit quoi » : ce que chaque sujet (un type d'utilisateur ou une personne) obtient de chaque table, des pages et de la structure,
// avec un seul jeu de règles. Aucun DOM.
import { Ruler } from './ruler.js';
import { rowViews } from './formula-eval.js';
import { detailLines, sideOf, snapshot, structureSide } from './access-snapshot.js';

// `model` : les règles à lire (le brouillon compris) ; `subjects` : comme pour impactOf (impact.js). Rend { subjects, tables: [{ tableId, cells }], pages: [{ viewId, name, cells }], structure: [case] } :
// une case de table est { tone, label, sub, hidden, detail: [phrase…] } ; une case de page { visible, because } (`because` : la première table cachée qui la fait disparaître) ;
// une case de structure { tone, label } (« Réservée », « Ouverte », « En partie »).
export function matrixOf({ model, schema, subjects, rowsOf = () => [], pages = [] }) {
  const ruler = new Ruler(model);
  const hiddenFor = subjects.map(() => new Set()); // par sujet, les tables qui lui sont cachées
  const tables = [...schema.tables.values()]
    .filter(t => !t.summary)
    .map(table => {
      const rows = rowViews(rowsOf(table.tableId));
      const cells = subjects.map((subject, i) => {
        const snap = snapshot(ruler, table, rows, subject.user);
        if (snap.hidden) hiddenFor[i].add(table.tableId);
        return { ...sideOf(snap), hidden: snap.hidden, detail: detailLines(snap) };
      });
      return { tableId: table.tableId, cells };
    });
  return {
    subjects: subjects.map(({ id, label, group, public: open, persona }) => ({ id, label, group, public: Boolean(open), persona })),
    tables,
    pages: pages.map(page => pageRow(page, hiddenFor)),
    structure: subjects.map(subject => structureSide(ruler.schemaAccess({ user: subject.user }))),
  };
}

// Une page disparaît pour un sujet dès qu'une table qu'elle montre lui est cachée.
function pageRow(page, hiddenFor) {
  const cells = hiddenFor.map(hidden => {
    const because = page.widgets.map(w => w.tableId).find(id => hidden.has(id));
    return because ? { visible: false, because } : { visible: true };
  });
  return { viewId: page.viewId, name: page.name || 'Sans titre', indentation: page.indentation || 0, cells };
}
