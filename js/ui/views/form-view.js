// Un formulaire tel que Grist l'affiche dans la page : une carte avec son titre, sa description, ses sections, ses champs (un contrôle par type de colonne :
// texte, nombre, date, interrupteur, liste de choix, cases à cocher, références) et son bouton d'envoi, d'après la mise en page enregistrée dans le document
// (`layoutSpec`) et les options de chaque champ. Pour le type d'utilisateur regardé : les champs des colonnes qui lui sont cachées disparaissent (Grist les
// retire aussi), un lecteur le voit grisé, et une note dit ce que ses droits changent à l'envoi. Les contrôles sont dessinés, pas de vrais champs : rien ne
// s'envoie d'ici. Les textes sont écrits en Markdown léger (titres, gras, italique), dessiné en texte, jamais comme du HTML.
import { h } from '../../../kit/js/dom.js';
import { refRowLabel } from '../../acl/formula/ref-labels.js';
import { icon } from '../parts/icons.js';
import { tipMark } from '../parts/tips.js';

// Les textes d'un formulaire neuf, ceux de Grist en français (FormView, Section et FormRenderer de fr.client.json).
const TITLE = '# **Titre du formulaire**';
const DESCRIPTION = 'Votre description se place ici.';
const SECTION_HEADER = '## **Titre**';
const SECTION_DESCRIPTION = 'Description';
const INITIAL_FIELDS = 9; // Grist met les neuf premiers champs dans un formulaire neuf

// La mise en page quand le document n'en a pas encore (formulaire jamais modifié) : celle que Grist construit (un titre, sa description, une section avec son titre et sa
// description puis les champs, le bouton d'envoi).
export function defaultLayout(widget) {
  return {
    type: 'Layout',
    children: [
      { type: 'Paragraph', text: TITLE, alignment: 'center' },
      { type: 'Paragraph', text: DESCRIPTION, alignment: 'center' },
      {
        type: 'Section',
        children: [
          { type: 'Paragraph', text: SECTION_HEADER },
          { type: 'Paragraph', text: SECTION_DESCRIPTION },
          ...widget.fieldDefs.slice(0, INITIAL_FIELDS).map(f => ({ type: 'Field', leaf: f.id })),
        ],
      },
      { type: 'Submit' },
    ],
  };
}

// **gras**, *italique*, _italique_ : des morceaux de texte, jamais du HTML.
function inline(text) {
  return String(text)
    .split(/(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_)/)
    .filter(Boolean)
    .map(part => {
      if (/^\*\*[^*]+\*\*$/.test(part)) return h('strong', {}, part.slice(2, -2));
      if (/^(\*[^*]+\*|_[^_]+_)$/.test(part)) return h('em', {}, part.slice(1, -1));
      return part;
    });
}

// Un texte Markdown léger : des lignes, des titres (#, ##, ###), le reste en paragraphes.
function markdown(text, alignment) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter(l => l.trim() !== '');
  return h(
    'div',
    { class: `fmd a-${alignment || 'left'}` },
    lines.map(line => {
      const head = /^(#{1,3})\s+(.*)$/.exec(line);
      return head ? h(`h${head[1].length}`, {}, inline(head[2])) : h('p', {}, inline(line));
    }),
  );
}

const optionsOf = (column, def) => {
  let own = {};
  try {
    own = JSON.parse(column.widgetOptions || '{}') || {};
  } catch (e) {
    own = {};
  }
  return { ...own, ...def.options };
};

// Les fiches qu'une référence propose, par la valeur que la référence montre (les tables visées sont chargées avec « Données »), celles que la personne regardée
// peut lire : une table cachée ne propose rien, une ligne cachée n'est pas proposée.
export function references(store, sim, column) {
  const target = String(column.type).split(':')[1];
  const view = target && sim.tables.get(target);
  if (!view || view.hidden || !store.state.rows.has(target)) return [];
  const removed = new Set(view.removedRows || []);
  return store
    .rowsOf(target)
    .filter(r => !removed.has(r.id))
    .map(r => refRowLabel(column, r))
    .slice(0, 50);
}

const fake = (cls, ...kids) => h('div', { class: `fc ${cls}`, 'aria-hidden': 'true' }, ...kids);
const select = text => fake('fsel', h('span', {}, text), icon('chevron', { size: 12 }));
const list = (kind, labels, horizontal) =>
  h(
    'div',
    { class: `fl ${horizontal ? 'fhz' : ''}`, 'aria-hidden': 'true' },
    labels.map(l => h('span', { class: `fo ${kind}` }, h('i'), l)),
  );

const isRefType = type => type.startsWith('Ref:') || type.startsWith('RefList:');
const radioOrSelect = (opts, labels, horizontal) =>
  opts.formSelectFormat === 'radio' ? list('fradio', labels, horizontal) : select('Sélectionner...');

// Le contrôle d'un champ, d'après le type de la colonne et les options du formulaire.
function control(store, sim, column, opts) {
  const type = String(column.type || 'Text');
  const horizontal = opts.formOptionsAlignment === 'horizontal';
  const choices = (opts.choices || column.choices || []).map(String);
  if (type === 'Bool')
    return opts.formToggleFormat === 'checkbox' ? list('fbox', [''], false) : h('span', { class: 'fsw', 'aria-hidden': 'true' }, h('i'));
  if (type === 'Choice') return radioOrSelect(opts, choices, horizontal);
  if (type === 'ChoiceList') return list('fbox', choices, horizontal);
  if (isRefType(type)) return refControl(references(store, sim, column), type, opts, horizontal);
  return plainControl(type, opts);
}

// Une référence : une liste de choix tirés des fiches de la table visée (une case à cocher par fiche pour une liste de références).
function refControl(labels, type, opts, horizontal) {
  if (!labels.length) return select('Sélectionner...');
  if (type.startsWith('RefList:')) return list('fbox', labels, horizontal);
  return radioOrSelect(opts, labels, horizontal);
}

// Les types sans choix : pièces jointes, dates, texte court ou long.
function plainControl(type, opts) {
  if (type === 'Attachments') return fake('ffile', icon('page', { size: 14 }), 'Choisir un fichier');
  if (type === 'Date') return fake('finp', 'jj/mm/aaaa');
  if (type.startsWith('DateTime')) return fake('finp', 'jj/mm/aaaa --:--');
  return opts.formTextFormat === 'multiline' ? fake('finp ftall') : fake('finp');
}

function field(store, ctx, node) {
  const def = ctx.widget.fieldDefs.find(f => f.id === node.leaf);
  const column = def && ctx.table.columns.find(c => c.colId === def.colId);
  if (!column || ctx.view.hiddenColumns.includes(column.colId)) {
    if (column) ctx.removed.push(column.label);
    return null;
  }
  const opts = optionsOf(column, def);
  if (opts.formIsHidden) return null;
  const bool = column.type === 'Bool' && opts.formToggleFormat !== 'checkbox';
  const label = h('label', { class: `flab ${opts.formRequired ? 'req' : ''}` }, opts.question || column.label || column.colId);
  return h(
    'div',
    { class: 'ffield', dataset: { col: column.colId } },
    bool ? h('div', { class: 'frow' }, control(store, ctx.sim, column, opts), label) : [label, control(store, ctx.sim, column, opts)],
    opts.description ? h('small', {}, opts.description) : null,
  );
}

function render(store, ctx, node) {
  const kids = () => (node.children || []).map(c => render(store, ctx, c));
  switch (node.type) {
    case 'Layout':
      return kids();
    case 'Section':
      return h('div', { class: 'fsec' }, kids());
    case 'Columns':
      return h('div', { class: `fcols n${Math.min((node.children || []).length || 1, 4)}` }, kids());
    case 'Field':
      return field(store, ctx, node);
    case 'Label':
      return node.text ? markdown(node.text) : null;
    case 'Paragraph':
      return markdown(node.text, node.alignment);
    case 'Submit':
      return h('div', { class: 'fsubmit' }, h('span', { class: 'fbtn', 'aria-hidden': 'true' }, ctx.submitText));
    default:
      return null; // Placeholder et genres inconnus : rien à dessiner
  }
}

// Ce que les droits de la personne regardée changent à ce formulaire : [{ kind: 'good' | 'warn' | 'bad', text }]. Les deux faits sur l'envoi sont mesurés dans un vrai
// Grist (test/reel/formulaires.test.mjs) : un envoi qui passe par le lien public ignore les règles du document ; un envoi fait depuis le document y est soumis.
export function formNotes({ widget, view, tableId, removed }) {
  const notes = [];
  const create = view.table.create;
  if (widget.published) {
    notes.push({
      kind: 'warn',
      text: `Formulaire publié : son lien public ajoute des lignes sans compte, hors des règles du document.`,
      tip: `Par son lien public, n'importe qui ajoute une ligne dans « ${tableId} » sans compte, et les règles du document ne s'y appliquent pas${create === 'deny' ? " (ici elles refuseraient l'ajout, mais pas par le lien)" : ''}.`,
    });
  } else if (create === 'deny') {
    notes.push({
      kind: 'bad',
      text: `Pas d'ajout dans « ${tableId} » : Grist refuserait la ligne de cette personne.`,
      tip: "Envoyé depuis le document (bouton « Aperçu »), le formulaire serait refusé. Il n'est pas publié.",
    });
  } else {
    notes.push({
      kind: 'good',
      text: 'Cette personne peut ajouter des lignes. Formulaire non publié : pas de lien public.',
      tip: 'Envoyé depuis le document (bouton « Aperçu »), le formulaire serait accepté.',
    });
  }
  if (removed.length) notes.push({ kind: 'warn', text: `Champs retirés pour cette personne (colonnes cachées) : ${removed.join(', ')}.` });
  return notes;
}

export function renderForm(store, sim, widget, table, view) {
  const layout = widget.layoutSpec && Array.isArray(widget.layoutSpec.children) ? widget.layoutSpec : defaultLayout(widget);
  const ctx = { sim, widget, table, view, removed: [], submitText: layout.submitText || 'Soumettre' };
  const nodes = render(store, ctx, layout);
  const readonly = sim.user && sim.user.Access === 'viewers';
  const notes = formNotes({ widget, view, tableId: table.tableId, removed: ctx.removed });
  return h(
    'div',
    { class: 'fwrap' },
    h('div', { class: `fcard ${readonly ? 'faded' : ''}`, role: 'group', 'aria-label': 'Aperçu du formulaire' }, nodes),
    readonly ? h('p', { class: 'fnote muted' }, 'Rôle Viewer : Grist grise le formulaire (lecture seule).') : null,
    notes.map(n => h('p', { class: `fnote ${n.kind}` }, n.text, n.tip ? tipMark(n.tip) : null)),
  );
}
