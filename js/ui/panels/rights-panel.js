// « Droits de tout le document » : pour le type d'utilisateurs regardé, tout donner ou tout retirer chacun des droits (ajouter, lire, modifier, supprimer) sur toutes les tables, pour repartir de zéro
// d'un côté ou de l'autre ; et copier les droits d'un autre groupe. Une pastille dans la barre du haut (à côté de « Structure ») ouvre ce volet. Rien ne change avant « Valider » : ce sont
// des règles du brouillon, relues dans « Règles d'accès » et « Ce qui change pour qui ». Les gestes sont dans js/app/rights/document-rights-actions.js et copy-rights-actions.js.
import { h } from '../../../kit/js/dom.js';
import { DOC_RIGHTS } from '../../acl/rules/document-rights.js';
import { listed } from '../../acl/words/wording.js';
import { WORDS } from '../parts/basics.js';
import { icon } from '../parts/icons.js';
import { tipMark } from '../parts/tips.js';
import { openCopyWindow } from './rights-copy.js';

const lower = word => word.charAt(0).toLowerCase() + word.slice(1);
const NO_SOMEONE =
  "Choisissez d'abord, en haut, qui vous voulez regarder (un groupe, un rôle, une personne) : « Tout donner » et « Tout retirer » valent pour ce type d'utilisateur, sur tout le document.";
const OWNERS =
  "Les propriétaires gardent tous les droits sur tout le document : on ne peut ni leur en retirer ni leur en donner. Choisissez un autre type d'utilisateur, en haut.";

// Ce que les règles disent des quatre droits, en peu de mots (la pastille de la barre du haut) : « tout retiré », « Lire retiré », « Modifier donné ».
function shortState(states) {
  const of = value => DOC_RIGHTS.filter(r => states[r.key] === value);
  const parts = [];
  for (const [value, word] of [
    ['take', 'retiré'],
    ['give', 'donné'],
  ]) {
    const list = of(value);
    if (list.length === DOC_RIGHTS.length) parts.push(`tout ${word}`);
    else if (list.length) parts.push(`${listed(list.map(r => r.word))} ${word}`);
  }
  return parts.join(' · ');
}

const same = (a, b) => DOC_RIGHTS.every(r => a[r.key] === b[r.key]);

// La pastille de la barre du haut, en haut à droite à côté de « Afficher » (la rangée des boutons du document n'a pas de place à perdre) : « Droits » tant que rien n'est réglé, puis ce qui l'est (« Droits : tout retiré (au brouillon) »).
export function rightsButton(store) {
  const rights = store.documentRights();
  const open = store.state.rightsOpen;
  const said = rights ? shortState(rights.states) : '';
  const draft = rights && !same(rights.states, rights.saved);
  return h(
    'button',
    {
      type: 'button',
      class: `step struct ${open ? 'is-open' : ''}`,
      id: 'pp-rights',
      dataset: { fold: '4' },
      'aria-expanded': String(Boolean(open)),
      title: `${draft ? 'Réglé au brouillon, pas encore validé. ' : ''}Tout donner ou tout retirer chaque droit (ajouter, lire, modifier, supprimer) à ce type d'utilisateur, sur toutes les tables, pour repartir de zéro ; ou copier les droits d'un autre groupe`,
      on: { click: () => store.set({ rightsOpen: !open }) },
    },
    h('b', {}, icon('sliders', { size: 12 })),
    h('span', {}, said ? ['Droits : ', h('em', {}, said), draft ? ' (au brouillon)' : ''] : 'Droits'),
  );
}

// Ce que dit une ligne de l'état d'un droit : « donné », « retiré », « retiré avec « Lire » », avec « (au brouillon) » quand ce n'est pas encore dans le document.
function stateText(right, rights) {
  const value = rights.states[right.key];
  if (!value) return 'selon les règles du document';
  const inherited = value === 'take' && right.key !== 'read' && rights.states.read === 'take';
  const word = value === 'give' ? 'donné' : inherited ? 'retiré avec « Lire »' : 'retiré';
  return rights.saved[right.key] === value ? word : `${word} (au brouillon)`;
}

// Un bouton « Tout donner » ou « Tout retirer » : enfoncé quand les règles disent déjà cela ; un deuxième clic revient à « comme avant ».
function goalButton(store, right, goal, rights) {
  const wanted = goal === 'give' ? 'give' : 'take';
  const pressed = rights.states[right.key] === wanted;
  const label = goal === 'give' ? 'Tout donner' : 'Tout retirer';
  return h(
    'button',
    {
      type: 'button',
      class: `btn rg ${pressed ? 'is-on' : ''}`,
      'aria-pressed': String(pressed),
      'aria-label': `${label} « ${right.word} » pour ${rights.who}`,
      title: pressed
        ? `Déjà réglé. Cliquer de nouveau enlève ce réglage sur tout le document. Les règles que le geste avait remplacées ne reviennent pas : « Annuler le dernier » (barre du bas) défait le geste en entier.`
        : `${label} : ${lower(right.verb)} sur toutes les tables, celles d'aujourd'hui et celles de demain, pour ${rights.who}. Rien n'est appliqué avant « Valider ».`,
      dataset: { right: right.key, goal },
      on: { click: () => store.setDocumentRight(right.key, pressed ? 'clear' : goal) },
    },
    pressed ? icon('check', { size: 12 }) : null,
    label,
  );
}

function rightRow(store, right, rights) {
  return h(
    'li',
    { class: 'rrow', dataset: { right: right.key } },
    h(
      'span',
      { class: 'rname' },
      h('b', {}, right.word),
      h('small', {}, ` (${right.letter})`),
      h('span', { class: 'rstate', dataset: { state: rights.states[right.key] || 'none' } }, stateText(right, rights)),
    ),
    goalButton(store, right, 'give', rights),
    goalButton(store, right, 'take', rights),
  );
}

// Ce que le dernier geste a fait : une phrase, et le détail (une ligne par règle retirée ou changée) en dépliant.
function lastNote(rights) {
  const note = rights.note;
  if (!note) return null;
  return h(
    'div',
    { class: 'rnote', id: 'pp-rights-note' },
    h('p', { class: `fnote ${note.kind}` }, note.text),
    note.lines && note.lines.length
      ? h(
          'details',
          { class: 'swhy' },
          h('summary', {}, `Le détail (${note.lines.length})`),
          h(
            'ul',
            { class: 'snotes' },
            note.lines.map(line => h('li', { class: 'fnote' }, line)),
          ),
        )
      : null,
  );
}

// La copie des droits d'un autre groupe : le choix du groupe, puis la fenêtre qui dit d'avance ce qui sera copié.
function copyBlock(store, rights) {
  const sources = store.copySources();
  const head = h(
    'h4',
    {},
    "Copier les droits d'un autre groupe",
    tipMark("Ajoute au brouillon, pour ce type d'utilisateur, les règles qui visent un autre groupe. Rien n'est remplacé."),
  );
  if (!sources.length)
    return h(
      'div',
      { class: 'rcopy' },
      head,
      h(
        'p',
        { class: 'fnote muted', id: 'pp-copy-none' },
        store.people()
          ? "Il n'y a pas d'autre groupe : créez-en un dans « Types d'utilisateurs » pour copier ses droits."
          : "La table des personnes n'est pas encore reliée : « Types d'utilisateurs » permet de la relier, puis de créer des groupes.",
      ),
    );
  const labelOf = audience =>
    (store.people().groups.find(g => String(g.value) === String(audience.value)) || { label: audience.value }).label;
  const select = h(
    'select',
    { id: 'pp-copy-from', 'aria-label': 'Groupe dont on copie les droits' },
    sources.map(audience => h('option', { value: String(audience.value) }, labelOf(audience))),
  );
  const open = () => {
    const from = sources.find(a => String(a.value) === select.value);
    if (from) openCopyWindow(store, from);
  };
  return h(
    'div',
    { class: 'rcopy' },
    head,
    h(
      'div',
      { class: 'rcopyrow' },
      h('label', { for: 'pp-copy-from' }, `Donner à ${rights.who} les droits de `),
      select,
      h('button', { type: 'button', class: 'btn', id: 'pp-copy-open', on: { click: open } }, 'Voir ce qui sera copié…'),
    ),
  );
}

export function renderRightsPanel(store) {
  const rights = store.documentRights();
  const head = h(
    'div',
    { class: 'uph' },
    h(
      'h3',
      {},
      'Droits de tout le document',
      tipMark(
        "Donner ou retirer un droit à un type d'utilisateur sur toutes les tables d'un coup, pour repartir de zéro ; les règles déjà posées pour lui sur ce droit sont remplacées.",
      ),
    ),
    h('button', { type: 'button', class: 'lk', id: 'pp-rights-close', on: { click: () => store.set({ rightsOpen: false }) } }, WORDS.close),
  );
  const panel = (...body) =>
    h('section', { class: 'spanel', id: 'pp-rights-panel', 'aria-label': 'Droits de tout le document' }, head, ...body);
  if (!rights)
    return panel(h('p', { class: 'fnote warn', id: 'pp-rights-none' }, store.state.persona.kind === 'owner' ? OWNERS : NO_SOMEONE));
  const anyTaken = DOC_RIGHTS.some(r => rights.states[r.key] === 'take');
  return panel(
    h(
      'p',
      { class: 'sstate' },
      'Pour ',
      h('b', {}, rights.who),
      " : toutes les tables, celles d'aujourd'hui et celles de demain. Les propriétaires gardent tout.",
    ),
    h(
      'ul',
      { class: 'rrows', 'aria-label': `Droits de ${rights.who} sur tout le document` },
      DOC_RIGHTS.map(right => rightRow(store, right, rights)),
    ),
    lastNote(rights),
    anyTaken
      ? h(
          'p',
          { class: 'fnote muted', id: 'pp-rights-reopen' },
          "Pour rouvrir une table : « Rétablir » dans « Tables cachées » (à gauche). Elle reprend ses droits pour ce type d'utilisateur ; les autres restent fermées.",
        )
      : null,
    h(
      'p',
      { class: 'fnote muted' },
      "Rien ne change avant « Valider ». Les personnes du groupe qui sont lecteurs du document n'ajoutent, ne modifient et ne suppriment jamais, quoi que disent les règles.",
    ),
    copyBlock(store, rights),
  );
}
