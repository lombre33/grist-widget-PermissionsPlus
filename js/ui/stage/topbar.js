// La barre du haut, sur une seule rangée : « voir en tant que » en pastilles (les rôles de Grist, puis les groupes), le bouton « Types d'utilisateurs », puis à droite l'état de la structure,
// ce que le faux Grist montre (colonnes, données), l'aide et « Abandonner le brouillon » (voir renderGuide).
import { h } from '../../../kit/js/dom.js';
import { personaChips, publicShort } from '../../app/state/persona-chips.js';
import { samePersona, toneOf } from '../../app/state/persona.js';
import { icon } from '../parts/icons.js';
import { structureButton } from '../panels/structure-panel.js';
import { helpLink } from '../parts/basics.js';

function chip(store, person) {
  const checked = samePersona(person.persona, store.state.persona);
  return h(
    'button',
    {
      type: 'button',
      class: `pc tone-${toneOf(person.persona)}`,
      role: 'radio',
      'aria-checked': String(checked),
      title: person.desc,
      dataset: { persona: person.value },
      on: { click: () => store.set({ persona: { ...person.persona }, cell: null, pin: null }) },
    },
    h('i', {}, person.ini),
    person.name,
    person.sub ? h('small', {}, person.sub) : null,
  );
}

const check = (id, label, checked, onChange, title, extra) =>
  h(
    'label',
    { class: 'check', title },
    h('input', { type: 'checkbox', id, checked, on: { change: e => onChange(e.target.checked) } }),
    label,
    extra || null,
  );

// Le même choix, en liste déroulante groupée : quand les pastilles ne tiennent plus sur la rangée (fenêtre étroite, beaucoup de groupes), la barre garde une seule rangée
// (fitTopbar, dans main.js, choisit).
const GROUP_OF = { owner: 'Rôles', role: 'Rôles', anon: 'Rôles', all: 'Rôles', outsider: 'Connectés', group: 'Groupes' };
function whoSelect(store, chips) {
  const current = chips.find(person => samePersona(person.persona, store.state.persona));
  const labels = [...new Set(chips.map(person => GROUP_OF[person.kind] || 'Personnes'))];
  const option = person =>
    h(
      'option',
      { value: person.value, title: person.desc, selected: person === current },
      person.sub ? `${person.name} · ${person.sub}` : person.name,
    );
  return h(
    'span',
    { class: 'who-pick' },
    current ? h('i', { class: `pc-cur tone-${toneOf(current.persona)}`, 'aria-hidden': 'true' }, current.ini) : null,
    h(
      'select',
      {
        id: 'pp-who-select',
        'aria-labelledby': 'pp-who',
        on: {
          change: e => {
            const person = chips.find(item => item.value === e.target.value);
            if (person) store.set({ persona: { ...person.persona }, cell: null, pin: null });
          },
        },
      },
      labels.map(label => h('optgroup', { label }, chips.filter(person => (GROUP_OF[person.kind] || 'Personnes') === label).map(option))),
    ),
  );
}

// « Afficher » : « Colonnes » et « Données ». Quand la barre est compacte c'est un petit menu, ouvert par le bouton.
function showMenu(store) {
  const { state } = store;
  return h(
    'div',
    { class: `show${state.showOpen ? ' is-open' : ''}`, role: 'group', 'aria-label': 'Ce que le faux Grist montre' },
    h(
      'button',
      {
        type: 'button',
        class: 'show-btn',
        id: 'pp-show',
        'aria-expanded': String(Boolean(state.showOpen)),
        'aria-controls': 'pp-show-pop',
        on: { click: () => store.set({ showOpen: !state.showOpen }) },
      },
      'Afficher',
      h('span', { class: state.showOpen ? 'chev open' : 'chev' }, icon('chevron', { size: 14 })),
    ),
    h(
      'div',
      { class: 'show-pop', id: 'pp-show-pop' },
      h('span', { class: 'lbl' }, 'Afficher'),
      check(
        'pp-cols',
        'Colonnes',
        state.detail !== 'tables',
        on => store.setDetail(on ? 'columns' : 'tables'),
        'Montrer les colonnes de chaque table',
      ),
      check(
        'pp-data',
        'Données',
        state.detail === 'data',
        on => store.setDetail(on ? 'data' : 'columns'),
        'Charge les lignes du document : peut ralentir un gros document. Décochée par défaut, et jamais retenue.',
        h('small', { class: 'lbl' }, '(peut ralentir)'),
      ),
    ),
  );
}

export function renderTopbar(store, guide = { before: [], after: [] }) {
  const { state } = store;
  const chips = personaChips(store.people(), state.types, state.persona, state.groupRole, state.publicAccess);
  const nodes = [];
  // Une table des personnes reliée ajoute « Autres connectés » (pas dans la table), puis les groupes de la table.
  const people = store.people();
  chips.forEach((person, i) => {
    const before = i ? chips[i - 1].kind : null;
    if (person.kind === 'outsider') nodes.push(h('span', { class: 'sep', 'aria-hidden': 'true' }));
    if (person.kind === 'group' && before !== 'group')
      nodes.push(
        h('span', { class: 'sep', 'aria-hidden': 'true' }),
        h('span', { class: 'cap' }, `Dans « ${people ? people.tableId : 'Personnes'} » :`),
      );
    nodes.push(chip(store, person));
  });
  const open = state.publicAccess !== 'none';
  return h(
    'header',
    { class: 'top' },
    h('h1', { class: 'brand' }, 'Permissions', h('b', {}, '+')),
    h('span', { class: 'lbl', id: 'pp-who' }, 'Voir en tant que'),
    h('div', { class: 'who', role: 'radiogroup', 'aria-labelledby': 'pp-who' }, ...nodes),
    whoSelect(store, chips),
    h(
      'button',
      {
        type: 'button',
        class: `pubpill ${open ? 'is-open' : ''}`,
        id: 'pp-public',
        dataset: { source: state.publicSource || 'dit' },
        title: `Indication seulement : cela ne règle rien dans Grist et ne change pas le document. Permissions+ considère qu'il ${open ? "est public, donc que des visiteurs sans compte peuvent l'ouvrir" : "n'est pas public : aucun visiteur sans compte"}${state.publicSource === 'lu' ? ' (lu dans Grist)' : ''}. Cliquez pour la voir ou la corriger.`,
        on: { click: () => store.set({ usersOpen: true }) },
      },
      icon(open ? 'eye' : 'lock', { size: 13 }),
      publicShort(state.publicAccess),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'mg',
        id: 'pp-users',
        'aria-expanded': String(state.usersOpen),
        on: { click: () => store.set({ usersOpen: !state.usersOpen }) },
      },
      icon('sliders', { size: 14 }),
      "Types d'utilisateurs",
    ),
    h('span', { class: 'gsp' }),
    ...guide.before,
    showMenu(store),
    ...guide.after,
  );
}

// Ce que la barre du haut porte à droite, à la place de l'ancienne ligne de conseils : l'état de la structure (avec, quand elle rend les règles contournables, le geste pour la réserver) avant
// « Afficher », puis l'aide et « Abandonner le brouillon » (tout le brouillon d'un coup ; « Annuler le dernier » défait un seul changement ; le bouton n'apparaît que s'il y a un brouillon).
export function renderGuide(store, actions, { structureRisk = false } = {}) {
  const dirty = store.isDirty();
  return {
    before: [
      structureButton(store, { risk: structureRisk }),
      structureRisk
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn',
              id: 'pp-structure-lock',
              title:
                'Pose la règle « user.Access != OWNER → -S » : plus personne que les propriétaires ne change tables, colonnes, formules et pages. Rien ne change avant « Valider ».',
              on: { click: () => store.setStructureLock(true) },
            },
            icon('lock', { size: 14 }),
            'Réserver aux propriétaires',
          )
        : null,
    ].filter(Boolean),
    after: [
      helpLink('Tutoriels', 'index.html', { id: 'pp-help' }),
      h(
        'button',
        {
          type: 'button',
          class: 'lk',
          id: 'pp-discard',
          title: "Retire tous les changements du brouillon d'un coup (« Annuler le dernier », en bas, les rend un par un)",
          disabled: !dirty,
          on: { click: () => actions.discard() },
        },
        'Abandonner le brouillon',
      ),
    ],
  };
}

// La barre du haut est compacte (une rangée : liste déroulante « Voir en tant que », menu « Afficher ») quand la place manque : fenêtre basse (portable : la hauteur est ce
// qui compte), étroite (téléphone), ou pastilles des types d'utilisateurs sur plus de deux lignes. Sinon, des pastilles à un clic. Mesuré à chaque dessin et à chaque
// changement de taille, pastilles montrées pour le mesurer (rien n'est peint entre les deux). Le css lit `data-compact`.
const LOW_WINDOW = 700;
const NARROW_WINDOW = 640;
const TWO_ROWS = 80;
export function fitTopbar(root) {
  const top = root.querySelector('header.top');
  const who = top && top.querySelector('.who');
  if (!who) return;
  delete top.dataset.compact;
  const cramped = who.getBoundingClientRect().height > TWO_ROWS || window.innerHeight < LOW_WINDOW || window.innerWidth < NARROW_WINDOW;
  if (cramped) top.dataset.compact = 'true';
}
