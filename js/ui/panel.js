// Le panneau de droite : le brouillon (et sa validation), les règles existantes, les personnes et groupes, les sauvegardes et modèles.
import { h } from '../../kit/js/dom.js';
import { Dialogs } from '../../kit/js/dialogs.js';
import { permissionsLabel, choiceLabel } from '../acl/describe.js';
import { checkBeforeApply } from '../app/apply.js';
import { renderPeople } from './people-tab.js';
import { renderStorage } from './storage-tab.js';

const TABS = [['draft', 'Brouillon'], ['rules', 'Règles'], ['people', 'Personnes'], ['saves', 'Sauvegardes']];

export function renderPanel(store, actions) {
  const { state } = store;
  const draftCount = state.draft.choices.length + state.draft.removed.length + (state.draft.link ? 1 : 0) + (state.draft.restore ? 1 : 0);
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([id, label]) => h('button', {
    type: 'button', role: 'tab', 'aria-selected': String(state.tab === id), on: { click: () => store.set({ tab: id }) },
  }, label, id === 'draft' && draftCount ? h('span', { class: 'chip warn count' }, String(draftCount)) : null)));
  const body = { draft: draftTab, rules: rulesTab, people: renderPeople, saves: renderStorage }[state.tab](store, actions);
  return [tabs, h('div', { class: 'tabbody', role: 'tabpanel' }, body)];
}

function draftTab(store, actions) {
  const { state } = store;
  const people = store.people();
  const items = [];
  if (state.draft.restore) items.push(h('li', { class: 'item draft' }, h('div', { class: 'row' }, h('span', {}, `Revenir à la sauvegarde « ${state.draft.restore.name} »`), button('Annuler', () => store.discard()))));
  if (state.draft.link) items.push(h('li', { class: 'item draft' }, h('div', { class: 'row' }, h('span', {}, `Relier la table « ${state.draft.link.tableId} » aux règles (colonne ${state.draft.link.lookupColId})`), button('Retirer', () => store.setLink(null)))));
  for (const c of state.draft.choices) {
    items.push(h('li', { class: 'item draft' }, h('div', { class: 'row' }, h('span', {}, choiceLabel(c, people)), button('Retirer', () => store.removeChoice(c.id))),
      c.condition ? h('details', { class: 'formula' }, h('summary', {}, 'Voir la formule'), h('code', {}, c.condition)) : null));
  }
  for (const id of state.draft.removed) {
    const found = findRule(state, id);
    items.push(h('li', { class: 'item draft' }, h('div', { class: 'row' }, h('span', {}, `Retirer la règle existante : ${found ? ruleSentence(found) : `n° ${id}`}`), button('Garder', () => store.keepExisting(id)))));
  }
  const pend = store.isDirty() ? store.pending() : null;
  const summary = pend && pend.actions.length
    ? h('p', {}, `À l'application : ${pend.summary.added} règle${pend.summary.added > 1 ? 's' : ''} ajoutée${pend.summary.added > 1 ? 's' : ''}, ${pend.summary.changed} modifiée${pend.summary.changed > 1 ? 's' : ''}, ${pend.summary.removed} retirée${pend.summary.removed > 1 ? 's' : ''}.`) : null;
  const check = store.isDirty() ? checkBeforeApply(store) : { errors: [], warnings: [] };
  return [
    items.length ? h('ul', { class: 'list' }, items) : h('p', { class: 'empty' }, 'Le brouillon est vide. Choisissez en haut qui vous voulez regarder, puis cliquez sur une icône d\'une table, d\'une colonne ou d\'une ligne : la règle se pose pour cette personne et l\'aperçu change aussitôt.'),
    summary,
    store.isDirty() ? h('p', { class: 'hint' }, 'Brouillon enregistré automatiquement dans ce navigateur : vous pouvez fermer et revenir. Rien ne change dans le document avant « Valider et appliquer ».') : null,
    ...check.errors.map(e => h('p', { class: 'banner warn', role: 'alert' }, e)),
    state.problems.length ? h('p', {}, button('Réparer les règles cassées', () => actions.repair(), 'btn')) : null,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn primary', disabled: !store.isDirty() || check.errors.length > 0 || state.busy, on: { click: () => actions.validate() } }, 'Valider et appliquer'),
      h('button', { type: 'button', class: 'btn', disabled: !state.draft.choices.length, on: { click: () => actions.saveModel() } }, 'Enregistrer comme modèle'),
      h('button', { type: 'button', class: 'btn danger', disabled: !store.isDirty(), on: { click: () => actions.discard() } }, 'Tout annuler')),
  ];
}

const button = (label, onClick, cls = 'btn link') => h('button', { type: 'button', class: cls, on: { click: onClick } }, label);

function findRule(state, id) {
  for (const res of state.model.resources) {
    const rule = res.rules.find(r => r.id === id);
    if (rule) return { res, rule };
  }
  return state.model.userAttributes.find(u => u.id === id) ? { res: null, rule: null, ua: state.model.userAttributes.find(u => u.id === id) } : null;
}

export function ruleSentence({ res, rule, ua }) {
  if (ua) return `Les règles lisent la fiche de la personne dans « ${ua.tableId} » (colonne ${ua.lookupColId}) sous le nom « ${ua.name} »`;
  const where = res.tableId === '*' ? 'tout le document' : res.colIds === '*' ? `la table « ${res.tableId} »` : `${res.colIds.length > 1 ? 'les colonnes' : 'la colonne'} ${res.colIds.join(', ')} de « ${res.tableId} »`;
  const who = rule.aclFormula ? `quand ${rule.aclFormula}` : 'pour tout le monde';
  return `${where} : ${who}, ${permissionsLabel(rule.permissionsText)}`;
}

function rulesTab(store) {
  const { state } = store;
  const list = [];
  for (const res of state.model.resources) {
    for (const rule of res.rules) {
      if (!rule.aclFormula && !rule.permissionsText) continue; // la règle vide des documents neufs
      const removed = state.draft.removed.includes(rule.id);
      const mine = String(rule.memo || '').startsWith('Permissions+');
      list.push(h('li', { class: `item ${removed ? 'removed' : ''}` },
        h('div', { class: 'row' }, h('span', {}, ruleSentence({ res, rule })), removed ? button('Garder', () => store.keepExisting(rule.id)) : button('Retirer', () => confirmRemove(store, rule.id))),
        h('small', {}, mine ? 'Posée par Permissions+' : 'Posée à la main dans Grist'),
        h('details', { class: 'formula' }, h('summary', {}, 'Voir la formule'), h('code', {}, `${rule.aclFormula || '(toujours)'} → ${rule.permissionsText}`))));
    }
  }
  for (const ua of state.model.userAttributes) {
    list.push(h('li', { class: 'item' }, h('span', {}, ruleSentence({ ua })), h('small', {}, 'Lien entre la personne connectée et sa fiche')));
  }
  return [
    h('p', { class: 'hint' }, 'Ce que le document applique déjà. Chaque règle est dite avec des mots ; les règles posées à la main sont gardées telles quelles tant que vous ne les retirez pas.'),
    list.length ? h('ul', { class: 'list' }, list) : h('p', { class: 'empty' }, 'Aucune règle d\'accès : par défaut, les propriétaires et les éditeurs voient tout, les lecteurs voient tout sans pouvoir modifier.'),
  ];
}

async function confirmRemove(store, id) {
  const ok = await Dialogs.confirm({ title: 'Retirer cette règle ?', message: 'La règle sera retirée du document quand vous validerez le brouillon (une sauvegarde est faite avant).', confirmLabel: 'Retirer', danger: true });
  if (ok) store.removeExisting(id);
}
