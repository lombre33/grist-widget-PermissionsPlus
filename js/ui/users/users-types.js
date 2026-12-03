// Les étapes 3 et 4 du panneau « Types d'utilisateurs » : les types à montrer dans la barre (les rôles de Grist, quelques autres) avec le rôle des groupes et des personnes, puis une
// personne précise à regarder ; et, à part, le partage public du document.
import { h } from '../../../kit/js/dom.js';
import { OTHER_CHIPS, PUBLIC_ACCESS, ROLE_CHIPS, personaChips } from '../../app/state/persona-chips.js';
import { addressOf, personaFromAddress, samePersona } from '../../app/state/persona.js';
import { btn } from '../parts/basics.js';
import { withTip } from '../parts/tips.js';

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

// Le détail d'une rubrique, derrière un « ? » : en info-bulle à la souris, et au toucher ou au clavier (Entrée, Espace).
const tipMark = text => h('span', withTip({ class: 'qm', 'aria-label': 'Détail' }, text), '?');

const ROLES = [
  { value: 'editors', label: 'Éditeur' },
  { value: 'viewers', label: 'Lecture seule' },
];
const ROLE_TIP =
  'Le rôle que Grist donne à ces personnes dans le document (bouton « Partager »). Permissions+ ne peut pas le lire : dites-le ici. Il vaut pour les groupes, les personnes et les adresses regardés.';
const PERSON_TIP =
  "Une personne de la table, ou n'importe quelle adresse e-mail : le faux Grist montre le document comme Grist le lui montrerait, avec le rôle choisi plus haut. Rien n'est écrit dans le document.";
const INVALID_ADDRESS = 'Saisissez une adresse e-mail valide.';
const EMPTY_ADDRESS = 'Choisissez une personne ou saisissez une adresse e-mail.';

// Le rôle que prennent les membres d'un groupe, une personne ou une adresse qu'on regarde : éditeur ou lecture seule, deux pastilles accolées.
function roleChoice(store) {
  const { state } = store;
  const choose = role =>
    store.set({
      groupRole: role,
      persona: LABELLED_ROLES.includes(state.persona.kind) ? { ...state.persona, role } : state.persona,
    });
  const option = ({ value, label }) =>
    h(
      'label',
      {},
      h('input', {
        type: 'radio',
        name: 'pp-role',
        checked: state.groupRole === value,
        dataset: { role: value },
        on: { change: () => choose(value) },
      }),
      h('span', {}, label),
    );
  return h(
    'div',
    { class: 'rolerow' },
    h('span', {}, h('span', { id: 'pp-role-label' }, 'Rôle des groupes et des personnes'), tipMark(ROLE_TIP)),
    h('div', { class: 'seg', id: 'pp-role', role: 'radiogroup', 'aria-labelledby': 'pp-role-label' }, ROLES.map(option)),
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
    roleChoice(store),
  );
}

// Un choix dans la liste du navigateur (datalist) arrive comme un « input » de remplacement (Chromium, Safari) ou sans type (Firefox) ; une frappe ou un collage ont leur type.
const isListPick = e => e.inputType === 'insertReplacementText' || e.inputType === undefined;

// Les adresses de la table des personnes, proposées par le champ.
const suggestions = people =>
  h(
    'datalist',
    { id: 'pp-people' },
    people.rows
      .map(r => String(r.values[people.lookupColId] || '').trim())
      .filter(Boolean)
      .map(address => h('option', { value: address })),
  );

// L'étape 4 : regarder le document comme une personne précise : une adresse de la table des personnes (proposée par la liste) ou n'importe quelle adresse e-mail.
export function personColumn(store) {
  const { state } = store;
  const people = store.people();
  const note = h('p', { class: 'err', id: 'pp-person-note', role: 'alert', hidden: true });
  const say = text => {
    note.textContent = text;
    note.hidden = !text;
  };
  const view = persona => {
    say('');
    store.set({ persona, cell: null, pin: null });
  };
  const input = h('input', {
    type: 'email',
    id: 'pp-person',
    autocomplete: 'off',
    spellcheck: 'false',
    maxlength: 254,
    list: people ? 'pp-people' : null,
    placeholder: people ? 'Personne ou adresse e-mail' : 'prenom.nom@exemple.fr',
    'aria-label': 'Voir comme : une personne ou une adresse e-mail',
    value: addressOf(state.persona, people),
    on: {
      input: e => {
        say('');
        const picked = isListPick(e) && personaFromAddress(input.value, people, state.groupRole);
        if (picked && picked.kind === 'person') view(picked);
      },
    },
  });
  const submit = e => {
    e.preventDefault();
    const persona = personaFromAddress(input.value, people, state.groupRole);
    if (persona) view(persona);
    else say(input.value.trim() ? INVALID_ADDRESS : EMPTY_ADDRESS);
  };
  return h(
    'div',
    {},
    h('h4', {}, '4. Voir comme une personne', tipMark(PERSON_TIP)),
    h(
      'form',
      { class: 'gform', novalidate: true, on: { submit } },
      input,
      people ? suggestions(people) : null,
      h('button', { type: 'submit', class: 'btn', id: 'pp-person-view' }, 'Voir'),
    ),
    note,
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
