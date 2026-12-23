// Démarrage : lie le port de Grist, l'état et l'interface.
// La page : la barre du haut (types d'utilisateurs), le guide, le faux Grist (volet de gauche, tables), le panneau « Règles d'accès » qui se
// déplie, et la barre du bas (état, annuler, rétablir, valider). Les actions de la personne sont dans app/actions/actions.js.
import { h } from '../kit/js/dom.js';
import { I18n } from '../kit/js/i18n.js';
import { Theme } from '../kit/js/theme.js';
import * as gristPort from './grist/port.js';
import { createActions } from './app/actions/actions.js';
import { checkBeforeApply } from './app/actions/apply.js';
import { changeList } from './app/actions/changes.js';
import { withTidyPages } from './app/actions/page-tidy.js';
import { SLOW_LOAD, SLOW_LOAD_MS, bootErrorText, worthReporting } from './app/boot/boot-errors.js';
import { toneOf } from './app/state/persona.js';
import { persistWork, resume } from './app/boot/resume.js';
import { keep, recall, setScope } from './app/boot/persist.js';
import { STORAGE_TABLE } from './app/actions/storage.js';
import { createStore } from './app/state/store.js';
import { renderBottomBar } from './ui/bars/bottombar.js';
import { createFloat } from './ui/float/float.js';
import { applyGristTheme } from './ui/stage/grist-theme.js';
import { installGridKeys } from './ui/stage/grid-keys.js';
import { renderImpactPanel } from './ui/review/impact-panel.js';
import { createLintFocus, renderLintPanel } from './ui/review/lint-panel.js';
import { renderMatrixPanel } from './ui/review/matrix-panel.js';
import { renderBanners } from './ui/stage/banners.js';
import { renderNav } from './ui/nav/nav.js';
import { renderRulesPanel, showRule } from './ui/panels/rules-panel.js';
import { createScreenMemory } from './ui/stage/screen-memory.js';
import { renderStage, renderWindow, stageView } from './ui/stage/stage.js';
import { renderRightsPanel } from './ui/panels/rights-panel.js';
import { renderStructurePanel } from './ui/panels/structure-panel.js';
import { installTips } from './ui/parts/tips.js';
import { confirmWindow, promptWindow } from './ui/parts/window.js';
import { fitBottomBar, fitTopbar } from './ui/bars/bar-fit.js';
import { renderGuide, renderTopbar } from './ui/bars/topbar.js';
import { renderUsersPanel } from './ui/users/users-panel.js';
import { createWidgetHost } from './ui/widget/widget-host.js';

// Les tables que le widget crée (personnes, groupes, sauvegardes) se rangent en sous-pages de la page du widget (js/app/actions/page-tidy.js).
const port = withTidyPages(gristPort);

Theme.init({ storageKey: 'pp_theme' });
port.onTheme(applyGristTheme); // les couleurs du volet des pages sont celles du Grist qui héberge le widget
I18n.init({ storageKey: 'pp_lang' });

const store = createStore(port);
const root = document.getElementById('app');
const float = createFloat(store, root);
installGridKeys(root);
const tips = installTips(root);
const widgetHost = createWidgetHost({ store, root });
const memory = createScreenMemory(root);
const lintFocus = createLintFocus(root);
const { actions, fail, report, resumePendingApply, publicUnreadable } = createActions({
  store,
  port,
  windows: { confirm: confirmWindow, prompt: promptWindow },
});

let scheduled = false;
let resumed = false; // tant que ce que la personne avait gardé n'est pas relu, on n'écrit rien par-dessus

// Le panneau ouvert à droite du faux Grist (un seul : voir onePanelAtATime dans store.js), ou null. La relecture de sécurité n'en est pas un : elle prend tout l'écran (voir layout).
// `impact` : { list, toCheck } (changements en phrases et points de la relecture), pour l'impact avant validation.
function openPanel(state, check, impact) {
  if (state.usersOpen) return renderUsersPanel(store, actions);
  if (state.structureOpen) return renderStructurePanel(store);
  if (state.rightsOpen) return renderRightsPanel(store);
  if (state.matrixOpen) return renderMatrixPanel(store, { matrix: store.matrix(), storageTable: STORAGE_TABLE });
  if (state.impactOpen)
    return renderImpactPanel(store, actions, { impact: store.impact(), list: impact.list, check, toCheck: impact.toCheck });
  return state.rulesOpen ? renderRulesPanel(store, actions, check) : null;
}

// La bande « Premiers pas » : montrée dans un onglet neuf, dans un document où Permissions+ n'a encore rien appliqué (sa table de sauvegardes n'existe pas), tant qu'il n'y a aucun
// changement ; fermée par « Compris » ou dès le premier changement, et alors retenue pour l'onglet (stockage de l'onglet : le widget n'écrit rien de durable dans le navigateur).
const showFirstSteps = store => !recall('steps') && !store.isDirty() && !store.state.schema.tables.has(STORAGE_TABLE);
function dismissSteps() {
  keep('steps', true);
  store.set({ firstSteps: false });
}

// Une personne qui peut changer la structure peut écrire une formule, qui lit tout : ce qu'on lui cache n'est alors plus caché. Un seul avertissement,
// dans la barre du haut, à côté de l'état de la structure (voir renderGuide).
function structureAtRisk(state, sim) {
  const limited = [...sim.tables.values()].some(v => v.hidden || v.hiddenColumns.length || v.removedRows.length);
  return sim.structure === 'allow' && limited && state.persona.kind !== 'owner';
}

// La page : la barre du haut, le faux Grist qui garde toute la hauteur, le panneau ouvert qui se glisse à sa droite (un seul à la fois),
// et la barre du bas. La relecture de sécurité les recouvre tous, plein écran ; le reste de la page est alors inerte
// (ni focus ni clic, ignoré des lecteurs d'écran).
function layout({ sim, stage, drawer, check, changes, points }) {
  const { state } = store;
  const drawerClass = state.matrixOpen ? ' wide' : drawer && drawer.id === 'pp-rules' ? ' rules' : '';
  const lint = state.lintOpen && store.lintAvailable() ? renderLintPanel(store, points) : null;
  const page = [
    renderTopbar(store, renderGuide(store, { structureRisk: structureAtRisk(state, sim) })),
    h(
      'div',
      { class: `work${drawer ? ' has-drawer' : ''}` },
      renderWindow(store, sim, renderNav(store, sim), stage, toneOf(state.persona), { drawer: Boolean(drawer) }),
      drawer ? h('aside', { class: `drawer${drawerClass}`, id: 'pp-drawer' }, drawer) : null,
    ),
    renderBottomBar(store, actions, check, changes, points),
  ];
  if (lint) page.forEach(part => (part.inert = true));
  return h('div', { class: 'app' }, ...page, lint);
}

// Les lignes ne se chargent que si « Données » est coché, et seulement pour les tables que le centre montre. Les références que des règles lisent se disent par leur valeur,
// pas par leur numéro : on lit les lignes des tables qu'elles désignent, même sans « Données ».
// Une table dont la lecture a échoué n'est pas redemandée à chaque dessin (le dessin qui suit l'échec la redemanderait, et l'échec dessinerait encore) : l'échec est dit une fois,
// et la table se retente à la prochaine relecture du document.
function loadWantedRows(sim) {
  const { rowsFailed } = store.state;
  const wanted = tables => store.wantRows(tables.filter(id => !rowsFailed.has(id))).catch(fail);
  if (store.state.detail === 'data') {
    const view = stageView(store, sim);
    wanted([...view.tables, ...(view.also || [])]);
  }
  const refTables = store.refTables();
  if (refTables.length) wanted(refTables);
}

// Ce qui ne tient pas sur la rangée d'une barre se replie (mesuré, voir bar-fit.js).
function fitBars() {
  fitTopbar(root);
  fitBottomBar(root);
}

function render() {
  scheduled = false;
  const { state } = store;
  if (!state.loaded) {
    root.replaceChildren(h('p', { class: 'banner' }, 'Chargement du document…'));
    return;
  }
  // Un premier changement posé : les gestes sont compris, la bande « Premiers pas » ne reviendra plus.
  if (state.firstSteps && store.isDirty()) dismissSteps();
  // Plus rien à valider (tout a été annulé ou abandonné) : le volet d'impact se referme.
  if (state.impactOpen && !store.isDirty() && !state.busy) state.impactOpen = false;
  // Le menu « Colonnes » de « Qui voit quoi » se referme avec la grille.
  if (!state.matrixOpen) state.matrixColumnsOpen = false;
  const sim = store.simulate();
  const check = store.isDirty() ? checkBeforeApply(store) : { errors: [], warnings: [] };
  const view = store.rulesView();
  const points = store.lint();
  const changes = changeList(store, view);
  const stage = renderStage(store, sim);
  stage.prepend(...renderBanners(store, sim, dismissSteps));
  const drawer = openPanel(state, check, { list: changes, toCheck: points.filter(p => p.level !== 'info').length });
  // Le volet de gauche ne reste ramené que le temps du panneau : le panneau suivant le replie de nouveau.
  if (!drawer) state.navShown = false;
  tips.hide();

  const saved = memory.save();
  root.replaceChildren(layout({ sim, stage, drawer, check, changes, points }));
  fitBars();
  memory.restore(saved);
  lintFocus();
  if (state.ruleFocus) {
    const target = state.ruleFocus;
    state.ruleFocus = null;
    if (state.rulesOpen) showRule(root, target);
  }
  float.refresh(sim);
  widgetHost.sync();
  loadWantedRows(sim);
  if (resumed) persistWork(state);
}

// Le menu « Colonnes » de « Qui voit quoi » se referme sans redessiner : un clic sur « Exporter » le ferme aussi, et un redessin refermerait le menu qu'il vient d'ouvrir.
function closeColumnsMenu() {
  store.state.matrixColumnsOpen = false;
  root.querySelector('.mx-cols')?.removeAttribute('open');
}

// Échap referme les menus « Afficher » et « Plus », sinon le panneau de droite, sinon le message du bas (sauf si la barre flottante, qui a son propre Échap, est ouverte) ; un clic ailleurs
// referme les menus.
const ALL_PANELS_CLOSED = {
  usersOpen: false,
  structureOpen: false,
  rightsOpen: false,
  lintOpen: false,
  impactOpen: false,
  matrixOpen: false,
  matrixCell: null,
  rulesOpen: false,
};
root.addEventListener('keydown', e => {
  const { state } = store;
  if (e.key !== 'Escape' || e.defaultPrevented || state.pin || state.cell) return;
  if (state.showOpen || state.moreOpen) store.set({ showOpen: false, moreOpen: false });
  else if (state.matrixColumnsOpen) closeColumnsMenu();
  else if (Object.keys(ALL_PANELS_CLOSED).some(flag => state[flag])) store.set(ALL_PANELS_CLOSED);
  else if (state.notice) store.set({ notice: null });
});
document.addEventListener('click', e => {
  if (store.state.showOpen && !e.target.closest('.show')) store.set({ showOpen: false });
  if (store.state.moreOpen && !e.target.closest('.plus')) store.set({ moreOpen: false });
  if (store.state.matrixColumnsOpen && !e.target.closest('.mx-cols')) closeColumnsMenu();
});
window.addEventListener('resize', fitBars);

// Une réussite sans geste à proposer (« Rapport copié ») s'efface au clic suivant : la bulle ne reste pas devant ce qu'on fait ensuite. Un refus, ou un message qui propose un geste, attend
// « Fermer ». Le message est noté avant le clic, retiré après, sans redessin (un redessin refermerait la liste déroulante qu'on vient d'ouvrir).
let readNotice = null;
document.addEventListener('click', () => (readNotice = store.state.notice), true);
document.addEventListener('click', e => {
  const { notice, lintOpen } = store.state;
  if (!notice || notice !== readNotice || notice.kind !== 'good' || notice.actions?.length || lintOpen || e.target.closest('#pp-notice'))
    return;
  store.state.notice = null;
  root.querySelector('#pp-notice')?.remove();
});

// Un message qui remplace la page, avec le geste qui débloque : « Recharger » (il n'y a jamais de page figée sans issue).
const reloadButton = () =>
  h('button', { type: 'button', class: 'btn primary', id: 'pp-reload', on: { click: () => window.location.reload() } }, 'Recharger');
let bootFailed = false;
const showBanner = text => {
  bootFailed = true;
  root.replaceChildren(h('p', { class: 'banner bad', role: 'alert' }, text), reloadButton());
};

// Un dessin qui échoue ne laisse pas un écran figé et muet : on le dit, avec le moyen de recharger. Le prochain changement d'état redessine (et remplace ce message si tout va bien).
function safeRender() {
  try {
    render();
  } catch (e) {
    console.error(e);
    root.replaceChildren(
      h('p', { class: 'banner bad', role: 'alert' }, `L'affichage a rencontré une erreur (${(e && e.message) || e}). Rechargez la page.`),
      reloadButton(),
    );
  }
}

store.subscribe(() => {
  if (!scheduled) {
    scheduled = true;
    requestAnimationFrame(safeRender);
  }
});

// Une promesse perdue (une écriture ou une lecture que personne n'attendait) est dite à la personne au lieu de disparaître dans la console.
window.addEventListener('unhandledrejection', event => report(event.reason));
// Une erreur d'un geste (un clic, une touche) n'est pas une promesse : sans cela elle ne se lirait que dans la console. Même message que ci-dessus, dit une fois.
window.addEventListener('error', event => {
  if (worthReporting(event)) report(event.error);
});

// Le chargement qui dure : la page le dit au bout de SLOW_LOAD_MS (sans l'abandonner : le prochain dessin remplace ce message si le document arrive).
function watchSlowLoad() {
  setTimeout(() => {
    if (store.state.loaded || bootFailed) return;
    root.replaceChildren(h('p', { class: 'banner warn', role: 'status', id: 'pp-slow-load' }, SLOW_LOAD), reloadButton());
  }, SLOW_LOAD_MS);
}

async function boot() {
  // Le script d'API de Grist n'est pas chargé (adresse filtrée par un pare-feu, politique de sécurité qui refuse `'unsafe-eval'`, page ouverte hors de Grist) :
  // on le dit, avec l'adresse, au lieu de rester sur « Chargement… ».
  try {
    port.start();
  } catch (e) {
    showBanner(
      "Le script d'API de Grist n'a pas pu être chargé (https://docs.getgrist.com/grist-plugin-api.js). " +
        'Ce widget doit être ouvert dans un document Grist, et cette adresse ne doit pas être bloquée par le réseau.',
    );
    return;
  }
  watchSlowLoad();
  setScope(await port.docName());
  try {
    await store.load();
  } catch (e) {
    showBanner(bootErrorText((e && e.message) || e, { framed: window.parent !== window }));
    return;
  }
  await resume(store);
  store.state.firstSteps = showFirstSteps(store);
  resumed = true;
  actions.readSharing().catch(() => {
    store.state.publicNote = publicUnreadable;
    store.emit();
  });
  if (await resumePendingApply(recall('verify'))) return;
  store.emit();
}

boot().catch(report);
