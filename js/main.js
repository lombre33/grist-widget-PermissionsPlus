// Démarrage : lie le port de Grist, l'état et l'interface, et porte les actions de la personne (valider, enregistrer, revenir…).
import { h } from '../kit/js/dom.js';
import { Dialogs } from '../kit/js/dialogs.js';
import { I18n } from '../kit/js/i18n.js';
import { Theme } from '../kit/js/theme.js';
import * as port from './grist/port.js';
import { createStore } from './app/store.js';
import { restoreActions, saveItem, usableChoices, validate, verifyApplied } from './app/apply.js';
import { newChoiceId } from './acl/draft.js';
import { renderBar } from './ui/bar.js';
import { renderNav } from './ui/nav.js';
import { renderPanel } from './ui/panel.js';
import { renderPreview } from './ui/preview.js';
import { openWindow } from './ui/window.js';
import { keep, recall, setScope } from './app/persist.js';

Theme.init({ storageKey: 'pp_theme' });
I18n.init({ storageKey: 'pp_lang' });

const store = createStore(port);
const root = document.getElementById('app');
let scheduled = false;
let resumed = false; // tant que ce que la personne avait gardé n'est pas relu, on n'écrit rien par-dessus

function render() {
  scheduled = false;
  const active = document.activeElement;
  const focus = active && (active.id || (active.dataset && active.dataset.key)) ? { id: active.id, key: active.dataset && active.dataset.key } : null;
  const { state } = store;
  if (!state.loaded) { root.replaceChildren(h('p', { class: 'banner' }, 'Chargement du document…')); return; }
  const sim = store.simulate();
  const banners = [];
  if (state.notice) banners.push(h('div', { class: `banner ${state.notice.kind || ''}`, role: 'status' }, state.notice.text, h('button', { type: 'button', class: 'btn link', on: { click: () => store.set({ notice: null }) } }, 'Fermer')));
  if (sim.errors.length) banners.push(h('div', { class: 'banner warn' }, `Une règle ne se lit pas comme prévu : ${sim.errors[0].message}`));
  if (!store.people()) banners.push(h('div', { class: 'banner' }, 'Astuce : reliez une table de personnes pour donner des droits par groupe ou simuler une personne précise. ',
    h('button', { type: 'button', class: 'btn link', on: { click: () => store.set({ tab: 'people' }) } }, 'Ouvrir l\'assistant')));
  const preview = h('main', { class: 'preview' }, ...banners, ...renderPreview(store, sim));
  const panel = h('aside', { class: 'panel', 'aria-label': 'Brouillon et réglages' }, ...renderPanel(store, actions));
  const scrolls = remember();
  root.replaceChildren(h('div', { class: 'app' }, renderBar(store, actions), h('div', { class: 'main' }, renderNav(store, sim), preview, panel)));
  restore(scrolls, focus);
  if (resumed) {
    keep('draft', { choices: state.draft.choices, removed: state.draft.removed, link: state.draft.link });
    keep('view', { persona: state.persona, detail: state.detail, ghost: state.ghost, selected: state.selected });
  }
}

// Redessiner à chaque clic ne doit ni faire sauter la page ni perdre la place de la personne : on garde les défilements et le focus.
const SCROLLERS = ['.nav', '.preview', '.tabbody'];
function remember() {
  const spots = SCROLLERS.map(sel => { const el = root.querySelector(sel); return el ? [el.scrollTop, el.scrollLeft] : null; });
  const grids = [...root.querySelectorAll('.gridwrap')].map(el => [el.scrollTop, el.scrollLeft]);
  return { spots, grids };
}
function restore({ spots, grids }, focus) {
  SCROLLERS.forEach((sel, i) => { const el = root.querySelector(sel); if (el && spots[i]) { el.scrollTop = spots[i][0]; el.scrollLeft = spots[i][1]; } });
  root.querySelectorAll('.gridwrap').forEach((el, i) => { if (grids[i]) { el.scrollTop = grids[i][0]; el.scrollLeft = grids[i][1]; } });
  if (!focus) return;
  const el = focus.id ? document.getElementById(focus.id) : root.querySelector(`[data-key="${CSS.escape(focus.key)}"]`);
  if (el) el.focus({ preventScroll: true });
}

store.subscribe(() => { if (!scheduled) { scheduled = true; requestAnimationFrame(render); } });

const actions = {
  discard() { store.discard(); keep('draft', null); },
  async setGroupsColumn(colId) { store.state.groupsColId = colId; await port.setOption('groupsColId', colId); store.emit(); },
  // Des changements de données (jamais de règles) : on les applique, on relit, le brouillon reste.
  async data(list, { link = null } = {}) {
    try { await port.apply(list); } catch (e) { fail(e); return; }
    await store.load();
    if (link) await store.setLink(link);
    store.emit();
  },
  repair() {
    for (const p of store.state.problems) p.resource.rules.forEach(r => r.id && store.removeExisting(r.id));
  },
  async validate() {
    const pend = store.pending();
    const s = pend.summary;
    const choice = await Dialogs.choose({
      title: 'Appliquer ces règles ?',
      message: `${s.added} règle(s) ajoutée(s), ${s.changed} modifiée(s), ${s.removed} retirée(s).\nGrist rechargera le document. Les règles actuelles sont sauvegardées avant (table « PermissionsPlus », réservée aux propriétaires), pour pouvoir revenir en arrière.`,
      choices: [{ value: 'no-backup', label: 'Sans sauvegarde' }, { value: 'backup', label: 'Appliquer avec sauvegarde', primary: true }],
    });
    if (!choice) return;
    store.set({ busy: true });
    const result = await validate(store, port, { backup: choice === 'backup', label: 'Avant application', persist: v => keep('verify', v) });
    store.set({ busy: false });
    if (!result.ok) { store.set({ notice: { kind: 'warn', text: `Rien n'a été appliqué : ${result.error}` } }); return; }
    await finishApply(result.expected, result.summary);
  },
  async saveModel() {
    const name = await Dialogs.prompt({ title: 'Enregistrer comme modèle', label: 'Nom du modèle', confirmLabel: 'Enregistrer' });
    if (!name || !name.trim()) return;
    const content = { choices: store.state.draft.choices.map(({ id, ...c }) => c), people: store.people() ? { attrName: store.people().attrName } : null };
    try { await saveItem(store, port, { type: 'modele', name: name.trim(), content }); } catch (e) { fail(e); return; }
    await store.load();
    store.set({ tab: 'saves', notice: { kind: 'good', text: `Modèle « ${name.trim()} » enregistré.` } });
  },
  applyModel(item) {
    const { keep: usable, skipped } = usableChoices(store.state, item.content.choices);
    usable.forEach(c => store.addChoice({ ...c, id: newChoiceId() }));
    store.set({ tab: 'draft', notice: { kind: skipped.length ? 'warn' : 'good', text: `${usable.length} choix ajouté(s) au brouillon${skipped.length ? `, ${skipped.length} ignoré(s) (table ou colonne absente)` : ''}.` } });
  },
  restoreBackup(item) {
    store.state.draft.restore = { name: item.name, resources: item.content.resources, rules: item.content.rules };
    store.set({ tab: 'draft' });
  },
  async removeItem(item) {
    const ok = await Dialogs.confirm({ title: 'Supprimer ?', message: `« ${item.name} » sera supprimé définitivement.`, confirmLabel: 'Supprimer', danger: true });
    if (!ok) return;
    await store.storage.remove(item.id);
    await store.load();
  },
};

function fail(e) {
  store.set({ notice: { kind: 'warn', text: `Grist a refusé : ${String((e && e.message) || e).slice(0, 300)}` } });
}

async function finishApply(expected, summary) {
  const check = await verifyApplied(port, expected);
  keep('verify', null);
  store.discard();
  keep('draft', null);
  await store.load();
  store.set({ notice: check.ok
    ? { kind: 'good', text: `Règles appliquées (${summary.added} ajoutée(s), ${summary.changed} modifiée(s), ${summary.removed} retirée(s)). Une sauvegarde est dans l'onglet « Sauvegardes ».` }
    : { kind: 'warn', text: `Grist n'a pas rangé toutes les règles attendues (${check.missing.length} manquante(s)). Revenez à la sauvegarde si besoin.` } });
}

// Reprendre où la personne s'était arrêtée : le brouillon (les choix dont la table ou la colonne a disparu sont écartés, et on le dit) et ses
// réglages de l'aperçu.
async function resume() {
  const saved = recall('draft');
  const view = recall('view');
  if (saved && (saved.choices || []).length + (saved.removed || []).length + (saved.link ? 1 : 0) > 0) {
    const { keep: usable, skipped } = usableChoices(store.state, saved.choices || []);
    Object.assign(store.state.draft, { choices: usable, removed: saved.removed || [], link: saved.link || null });
    await store.setLink(store.state.draft.link);
    store.state.notice = { kind: skipped.length ? 'warn' : 'good', text: `Brouillon retrouvé (enregistré automatiquement dans ce navigateur) : ${usable.length} choix${skipped.length ? `, ${skipped.length} écarté(s) car leur table ou colonne n'existe plus` : ''}.` };
  }
  if (view && view.persona && view.persona.kind) {
    const { persona, detail, ghost, selected } = view;
    Object.assign(store.state, { persona, ghost: ghost !== false, selected: selected && selected.kind ? selected : { kind: 'raw' } });
    if (['columns', 'data'].includes(detail)) await store.setDetail(detail);
  }
  resumed = true;
}

async function boot() {
  port.start();
  setScope(await port.docName());
  try {
    await store.load();
  } catch (e) {
    root.replaceChildren(h('p', { class: 'banner warn' }, `Impossible de lire le document : ${String((e && e.message) || e)}. Le widget a besoin de l'accès complet, et d'un compte propriétaire pour poser des règles.`));
    return;
  }
  await resume();
  const pendingCheck = recall('verify');
  if (pendingCheck && Date.now() - pendingCheck.at < 10 * 60 * 1000) { await finishApply(pendingCheck.expected, pendingCheck.summary); return; }
  store.emit();
}

boot();
void openWindow;
