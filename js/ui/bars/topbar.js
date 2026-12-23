// La barre du haut : une rangée d'outils (« Types d'utilisateurs », les droits, la structure, ce que le faux Grist montre, le partage, l'aide), puis, quand la place le permet, la rangée
// « Voir en tant que » en pastilles (les rôles de Grist, puis les groupes), juste au-dessus du faux Grist. Quand la place manque, les pastilles deviennent une liste déroulante et les outils
// qui ne tiennent pas passent dans « Plus » (bar-fit.js mesure et choisit).
import { h } from '../../../kit/js/dom.js';
import { personaChips, publicShort } from '../../app/state/persona-chips.js';
import { samePersona, toneOf } from '../../app/state/persona.js';
import { icon } from '../parts/icons.js';
import { rightsButton } from '../panels/rights-panel.js';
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

// Sans table des personnes reliée, il n'y a ni groupes ni personne précise : la fin de « Voir en tant que » propose de la relier (le bouton « Types d'utilisateurs » porte un point).
const LINK_PEOPLE = 'Relier une table de personnes…';
const NO_PEOPLE = 'Pas de table de personnes reliée : ni groupes ni personne précise.';
const openUsers = store => store.set({ usersOpen: true, moreOpen: false });

// Le même choix, en liste déroulante groupée : quand les pastilles ne tiennent plus (fenêtre basse, beaucoup de groupes), la barre garde une seule rangée (fitTopbar, dans bar-fit.js, choisit).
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
            if (person) return store.set({ persona: { ...person.persona }, cell: null, pin: null });
            e.target.value = current ? current.value : '';
            return openUsers(store);
          },
        },
      },
      labels.map(label => h('optgroup', { label }, chips.filter(person => (GROUP_OF[person.kind] || 'Personnes') === label).map(option))),
      store.people() ? null : h('option', { value: 'link-people', title: NO_PEOPLE }, LINK_PEOPLE),
    ),
  );
}

// « Afficher » : « Colonnes » et « Données ». Quand la barre est compacte c'est un petit menu, ouvert par le bouton.
function showMenu(store) {
  const { state } = store;
  return h(
    'div',
    {
      class: `show${state.showOpen ? ' is-open' : ''}`,
      role: 'group',
      'aria-label': 'Ce que le faux Grist montre',
      dataset: { fold: '3' },
    },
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
      ),
    ),
  );
}

// Les pastilles « Voir en tant que » ; une table des personnes reliée ajoute « Autres connectés » (pas dans la table), puis les groupes de la table.
function whoRow(store, chips) {
  const people = store.people();
  const nodes = [];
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
  return h(
    'div',
    { class: 'whorow' },
    h('span', { class: 'lbl', id: 'pp-who' }, 'Voir en tant que'),
    h('div', { class: 'who', role: 'radiogroup', 'aria-labelledby': 'pp-who' }, ...nodes),
    people
      ? null
      : h(
          'button',
          { type: 'button', class: 'btn link', id: 'pp-link-people', title: NO_PEOPLE, on: { click: () => openUsers(store) } },
          LINK_PEOPLE,
        ),
  );
}

function publicButton(store) {
  const { state } = store;
  const open = state.publicAccess !== 'none';
  return h(
    'button',
    {
      type: 'button',
      class: `pubpill ${open ? 'is-open' : ''}`,
      id: 'pp-public',
      dataset: { source: state.publicSource || 'dit', fold: '2' },
      title: `Indication seulement : cela ne règle rien dans Grist et ne change pas le document. Permissions+ considère qu'il ${open ? "est public, donc que des visiteurs sans compte peuvent l'ouvrir" : "n'est pas public : aucun visiteur sans compte"}${state.publicSource === 'lu' ? ' (lu dans Grist)' : ''}. Cliquez pour la voir ou la corriger.`,
      on: { click: () => store.set({ usersOpen: true }) },
    },
    icon(open ? 'eye' : 'lock', { size: 13 }),
    publicShort(state.publicAccess),
  );
}

function usersButton(store) {
  const { usersOpen } = store.state;
  const missing = !store.people();
  return h(
    'button',
    {
      type: 'button',
      class: 'mg',
      id: 'pp-users',
      'aria-expanded': String(usersOpen),
      title: missing ? `${NO_PEOPLE} Cliquez pour en relier une.` : null,
      on: { click: () => store.set({ usersOpen: !usersOpen }) },
    },
    icon('sliders', { size: 14 }),
    "Types d'utilisateurs",
    missing ? h('i', { class: 'dot', 'aria-hidden': 'true' }) : null,
  );
}

// « Plus » : ce qui ne tient pas sur la rangée. Il est dessiné vide et caché ; bar-fit.js y déplace les outils eux-mêmes (pas des copies). Un bouton choisi dans la liste la referme.
function moreMenu(store) {
  const { moreOpen } = store.state;
  const closeAfterChoice = e => {
    if (!e.target.closest('button, a')) return;
    store.state.moreOpen = false;
    e.currentTarget.parentElement.querySelector('#pp-more').focus({ preventScroll: true }); // sinon le focus se perd avec la liste refermée
    store.emit();
  };
  return h(
    'div',
    { class: `plus${moreOpen ? ' is-open' : ''}` },
    h(
      'button',
      {
        type: 'button',
        class: 'show-btn',
        id: 'pp-more',
        'aria-expanded': String(Boolean(moreOpen)),
        'aria-controls': 'pp-more-pop',
        title: 'Les autres réglages et les tutoriels',
        on: { click: () => store.set({ moreOpen: !moreOpen, showOpen: false }) },
      },
      'Plus',
      h('span', { class: moreOpen ? 'chev open' : 'chev' }, icon('chevron', { size: 14 })),
    ),
    h('div', { class: 'plus-pop', id: 'pp-more-pop', role: 'group', 'aria-label': 'Plus', on: { click: closeAfterChoice } }),
  );
}

export function renderTopbar(store, guide = { before: [], after: [] }) {
  const { state } = store;
  const chips = personaChips(store.people(), state.types, state.persona, state.groupRole, state.publicAccess);
  return h(
    'header',
    { class: 'top' },
    h(
      'div',
      { class: 'tools' },
      h('h1', { class: 'brand' }, 'Permissions', h('b', {}, '+')),
      whoSelect(store, chips),
      usersButton(store),
      ...guide.before,
      showMenu(store),
      publicButton(store),
      h('span', { class: 'gsp' }),
      ...guide.after,
      moreMenu(store),
    ),
    whoRow(store, chips),
  );
}

// Les outils que la barre du haut porte autour de « Afficher » : les droits sur tout le document, l'état de la structure (avec, quand elle rend les règles contournables et que la place le permet,
// le geste pour la réserver, qui est aussi dans son panneau), puis l'aide (« Abandonner le brouillon » est dans la barre du bas, à côté de la phrase qui compte les changements).
// `data-fold` : l'ordre dans lequel un outil quitte la rangée quand la place manque (le plus petit d'abord).
export function renderGuide(store, { structureRisk = false } = {}) {
  return {
    before: [
      rightsButton(store),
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
    after: [helpLink('Tutoriels', 'index.html', { id: 'pp-help', fold: '1' })],
  };
}
