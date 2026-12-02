// L'étape 3 du panneau « Types d'utilisateurs » : les types à montrer dans la barre (les rôles de Grist, quelques autres, une personne ou une adresse précise), puis, à part,
// le partage public du document.
import { h } from '../../../kit/js/dom.js';
import { OTHER_CHIPS, PUBLIC_ACCESS, ROLE_CHIPS, personaChips } from '../../app/state/persona-chips.js';
import { samePersona } from '../../app/state/persona.js';
import { btn } from '../parts/basics.js';

// Les trois réponses à « Votre document est-il public ? » : ce que dit Permissions+, jamais un réglage de Grist.
const SHARING = {
  none: { title: 'Privé', note: "Seules les personnes invitées l'ouvrent : pas de « Visiteurs » dans la barre." },
  viewers: {
    title: 'Public, en lecture',
    note: 'Toute personne qui a le lien le lit sans compte : Permissions+ ajoute « Visiteurs » dans la barre, en lecture seule.',
  },
  editors: {
    title: 'Public, en modification',
    note: "Toute personne qui a le lien le modifie sans compte : Permissions+ ajoute « Visiteurs » dans la barre, avec les droits d'un éditeur.",
  },
};
const SHARING_WARNING =
  "Le partage se règle dans Grist (bouton « Partager »). Ici, vous dites seulement à Permissions+ s'il existe des visiteurs sans compte.";
const READ_TIP =
  "Une requête sans compte ni cookie vers votre serveur Grist : elle dit seulement si le document est public, et à quel niveau. Rien n'est modifié.";
const LABELLED_ROLES = ['group', 'person', 'email'];

// Une case à cocher par type : cocher un type l'ajoute à la barre ; décocher celui qu'on regardait fait passer à un autre.
function typeBox(store, chip) {
  const { state } = store;
  const toggle = on => {
    const types = { ...state.types, [chip.id]: on };
    const patch = { types };
    if (!on && samePersona(state.persona, chip.persona)) {
      const left = personaChips(store.people(), types, null, state.groupRole, state.publicAccess)[0];
      if (left) patch.persona = { ...left.persona };
    }
    store.set(patch);
  };
  return h(
    'label',
    { class: 'rc', title: chip.desc },
    h('input', {
      type: 'checkbox',
      checked: Boolean(state.types[chip.id]),
      dataset: { type: chip.id },
      on: { change: e => toggle(e.target.checked) },
    }),
    h('span', {}, h('b', {}, chip.name, chip.sub ? h('em', {}, chip.sub) : null)),
  );
}

// Le rôle que prennent les membres d'un groupe, une personne ou une adresse qu'on simule : éditeurs ou lecture seule.
function roleSelect(store) {
  const { state } = store;
  const change = e => {
    const role = e.target.value;
    store.set({ groupRole: role, persona: LABELLED_ROLES.includes(state.persona.kind) ? { ...state.persona, role } : state.persona });
  };
  return h(
    'label',
    { class: 'sel' },
    "Les membres d'un groupe ou une personne sont simulés comme",
    h(
      'select',
      { id: 'pp-role', 'aria-label': 'Rôle simulé', on: { change } },
      h('option', { value: 'editors', selected: state.groupRole === 'editors' }, 'Éditeurs'),
      h('option', { value: 'viewers', selected: state.groupRole === 'viewers' }, 'Lecture seule'),
    ),
  );
}

// « Une personne précise » : la liste des personnes de la table des personnes.
function personSelect(store) {
  const { state } = store;
  const people = store.people();
  if (!people || !people.rows.length) return null;
  const choose = e =>
    e.target.value &&
    store.set({ persona: { kind: 'person', personId: Number(e.target.value), role: state.groupRole }, cell: null, pin: null });
  const option = r =>
    h(
      'option',
      { value: String(r.id), selected: state.persona.kind === 'person' && state.persona.personId === r.id },
      String(r.values[people.lookupColId] || `#${r.id}`),
    );
  return h(
    'label',
    { class: 'sel' },
    'Une personne précise',
    h(
      'select',
      { id: 'pp-person', 'aria-label': 'Voir en tant que une personne précise', on: { change: choose } },
      h('option', { value: '' }, 'Choisir…'),
      ...people.rows.map(option),
    ),
  );
}

// « Ou une adresse e-mail » : simuler quelqu'un qui n'est pas dans la table des personnes.
function emailInput(store) {
  const { state } = store;
  const choose = e => {
    const email = e.target.value.trim();
    if (email) store.set({ persona: { kind: 'email', email, role: state.groupRole }, cell: null, pin: null });
  };
  return h(
    'label',
    { class: 'sel' },
    'Ou une adresse e-mail',
    h('input', {
      type: 'email',
      id: 'pp-persona-email',
      placeholder: 'prenom.nom@exemple.fr',
      'aria-label': 'Adresse e-mail simulée',
      value: state.persona.kind === 'email' ? state.persona.email || '' : '',
      on: { change: choose },
    }),
  );
}

export function typesColumn(store) {
  const people = store.people();
  const box = chip => typeBox(store, chip);
  return h(
    'div',
    {},
    h('h4', {}, '3. Types à montrer dans la barre'),
    ROLE_CHIPS.filter(c => c.id !== 'anon').map(box),
    OTHER_CHIPS.filter(c => !c.needsPeople || people).map(box),
    roleSelect(store),
    personSelect(store),
    emailInput(store),
  );
}

// Le partage public, à part : un widget ne peut pas le lire dans le document (il est dans les réglages du serveur). Permissions+ le lit comme un visiteur sans compte, ou la
// personne le dit ici. Ce n'est qu'une indication pour savoir s'il existe des visiteurs sans compte : rien n'est réglé dans Grist, et c'est écrit en toutes lettres.
export function publicColumn(store, actions) {
  const { state } = store;
  const read =
    state.publicSource === 'lu'
      ? "Lu dans Grist, comme le ferait un visiteur sans compte. Rien n'est modifié."
      : 'Lecture impossible : indiquez-le ci-dessus.';
  const choice = value =>
    h(
      'label',
      { class: 'rd', title: SHARING[value].note },
      h('input', {
        type: 'radio',
        name: 'pp-public',
        checked: state.publicAccess === value,
        dataset: { public: value },
        on: { change: () => store.setPublicAccess(value) },
      }),
      h('span', {}, h('b', {}, SHARING[value].title), h('small', {}, SHARING[value].note)),
    );
  return h(
    'div',
    { class: 'pubblock' },
    h('h4', {}, 'Votre document est-il public ?'),
    h(
      'p',
      { class: 'banner', id: 'pp-public-warn', title: SHARING_WARNING },
      h('b', {}, 'Ne règle rien dans Grist et ne change pas votre document : '),
      'indication pour Permissions+ seulement.',
    ),
    ...Object.keys(PUBLIC_ACCESS).map(choice),
    h(
      'p',
      { class: 'muted', id: 'pp-public-note' },
      state.publicNote || read,
      ' ',
      btn('Relire', () => actions.readSharing(), 'btn link', { id: 'pp-public-read', title: READ_TIP }),
    ),
  );
}
