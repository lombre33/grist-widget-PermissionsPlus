// Les bandeaux au-dessus du faux Grist, dans l'ordre : la bande « Premiers pas » (la première fois seulement : les trois gestes, un lien vers le tutoriel et « Compris »), le rôle de la
// personne (elle ne peut pas appliquer), une règle qui ne se lit pas, et l'absence de table de personnes. Chacun est une ligne ; le détail est dans l'infobulle.
import { h } from '../../../kit/js/dom.js';
import { roleBanner } from '../../app/state/role.js';
import { helpLink } from '../parts/basics.js';
import { withTip } from '../parts/tips.js';

// Elle remplace le bandeau d'astuce retiré pour la place : sans elle, rien sur l'écran d'arrivée ne dit quoi faire. `onDismiss` : « Compris ».
function firstSteps(onDismiss) {
  return h(
    'div',
    { class: 'banner firststeps', id: 'pp-first-steps', role: 'region', 'aria-label': 'Premiers pas' },
    h(
      'div',
      { class: 'stephead' },
      h('b', {}, 'Premiers pas'),
      h('span', { class: 'gsp' }),
      helpLink('Tutoriel', 'widget.html#tour'),
      h('button', { type: 'button', class: 'btn', id: 'pp-steps-ok', on: { click: onDismiss } }, 'Compris'),
    ),
    h(
      'div',
      { class: 'stepslist' },
      h('span', {}, '1. Choisissez qui regarder.'),
      h('span', {}, '2. Survolez, cliquez une icône.'),
      h('span', {}, '3. Relisez, puis « Valider ».'),
    ),
  );
}

export function renderBanners(store, sim, onDismissSteps) {
  const { state } = store;
  const notes = [];
  if (state.firstSteps) notes.push(firstSteps(onDismissSteps));
  // Une personne qui ne peut pas appliquer de règles le sait tout de suite, en une phrase (le détail est dans l'infobulle), au lieu de le découvrir à « Valider ».
  const role = roleBanner(state.role);
  if (role) notes.push(h('div', withTip({ class: 'banner warn', id: 'pp-role-banner', role: 'status' }, role.detail), role.text));
  if (sim.errors.length) notes.push(h('div', { class: 'banner warn' }, `Une règle ne se lit pas comme prévu : ${sim.errors[0].message}`));
  if (!store.people()) {
    const link = h(
      'button',
      {
        type: 'button',
        class: 'btn link',
        title: 'Pour donner des droits par groupe ou simuler une personne précise',
        on: { click: () => store.set({ usersOpen: true }) },
      },
      'En relier une',
    );
    notes.push(h('div', { class: 'banner' }, 'Pas de table de personnes reliée : ni groupes ni personne précise. ', link));
  }
  return notes;
}
