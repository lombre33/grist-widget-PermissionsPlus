// Démarrage : lie le port de Grist, l'état et l'interface, et porte les actions de la personne (valider, enregistrer, revenir…).
// La page : la barre du haut (types d'utilisateurs), le guide, le faux Grist (volet de gauche, tables), le panneau « Règles d'accès » qui se
// déplie, et la barre du bas (état, annuler, rétablir, valider).
import { h } from '../kit/js/dom.js';
import { Dialogs } from '../kit/js/dialogs.js';
import { I18n } from '../kit/js/i18n.js';
import { Theme } from '../kit/js/theme.js';
import * as gristPort from './grist/port.js';
import { withTidyPages } from './app/page-tidy.js';
import { createStore } from './app/store.js';
import { checkBeforeApply, saveItem, usableChoices, validate, verifyApplied } from './app/apply.js';
import { newChoiceId } from './acl/draft.js';
import { changeList, changesText } from './app/changes.js';
import { friendlyGristError, loadErrorText, roleBanner } from './app/role.js';
import { DEFAULT_PERSONA, DEFAULT_TYPES, toneOf } from './app/persona.js';
import { readPublicAccess } from './app/public-probe.js';
import { renderBottomBar } from './ui/bottombar.js';
import { createFloat } from './ui/float.js';
import { createWidgetHost } from './ui/widget-host.js';
import { renderNav } from './ui/nav.js';
import { applyGristTheme } from './ui/grist-theme.js';
import { renderRulesPanel } from './ui/rules-panel.js';
import { renderStructurePanel } from './ui/structure-panel.js';
import { renderLintPanel } from './ui/lint-panel.js';
import { renderImpactPanel } from './ui/impact-panel.js';
import { renderMatrixPanel } from './ui/matrix-panel.js';
import { STORAGE_TABLE } from './app/storage.js';
import { renderStage, renderWindow, stageView } from './ui/stage.js';
import { installGridKeys } from './ui/grid-keys.js';
import { installTips, withTip } from './ui/tips.js';
import { renderGuide, renderTopbar } from './ui/topbar.js';
import { renderUsersPanel } from './ui/users-panel.js';
import { keep, recall, setScope } from './app/persist.js';

// Les tables que le widget crée (personnes, groupes, sauvegardes) se rangent en sous-pages de la page du widget (js/app/page-tidy.js).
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
let scheduled = false;
let resumed = false; // tant que ce que la personne avait gardé n'est pas relu, on n'écrit rien par-dessus

// Ce qui garde la place de la personne quand tout est redessiné (à chaque clic) : les défilements et l'élément qui avait le focus.
const SCROLLERS = ['.gnav', '.stage', '.rp', '.up', '.spanel'];
function focusOf() {
  const el = document.activeElement;
  if (!el || el === document.body || !el.dataset) return null;
  if (el.id) return { sel: `#${CSS.escape(el.id)}` };
  const attr = ['key', 'fk', 'persona', 'restore', 'cell'].find(a => el.dataset[a]);
  return attr ? { sel: `${el.tagName.toLowerCase()}[data-${attr}="${CSS.escape(el.dataset[attr])}"]` } : null;
}
function remember() {
  return {
    spots: SCROLLERS.map(sel => {
      const el = root.querySelector(sel);
      return el ? [el.scrollTop, el.scrollLeft] : null;
    }),
    grids: [...root.querySelectorAll('.gridwrap')].map(el => [el.scrollTop, el.scrollLeft]),
  };
}
function restore({ spots, grids }, focus) {
  SCROLLERS.forEach((sel, i) => {
    const el = root.querySelector(sel);
    if (el && spots[i]) {
      el.scrollTop = spots[i][0];
      el.scrollLeft = spots[i][1];
    }
  });
  root.querySelectorAll('.gridwrap').forEach((el, i) => {
    if (grids[i]) {
      el.scrollTop = grids[i][0];
      el.scrollLeft = grids[i][1];
    }
  });
  const el = focus && root.querySelector(focus.sel);
  if (el) el.focus({ preventScroll: true });
}

// Le panneau ouvert à droite du faux Grist (un seul : voir onePanelAtATime dans store.js), ou null. `impact` : { list, toCheck } (changements en phrases et points de la relecture), pour l'impact avant validation.
function openPanel(state, store, actions, check, points, impact) {
  if (state.usersOpen) return renderUsersPanel(store, actions);
  if (state.structureOpen) return renderStructurePanel(store);
  if (state.lintOpen && store.lintAvailable()) return renderLintPanel(store, points);
  if (state.matrixOpen) return renderMatrixPanel(store, { matrix: store.matrix(), storageTable: STORAGE_TABLE });
  if (state.impactOpen)
    return renderImpactPanel(store, actions, { impact: store.impact(), list: impact.list, check, toCheck: impact.toCheck });
  return state.rulesOpen ? renderRulesPanel(store, actions, check) : null;
}

// La barre du haut est compacte (une rangée : liste déroulante « Voir en tant que », menu « Afficher ») quand la place manque : fenêtre basse (portable : la hauteur est ce qui
// compte), étroite (téléphone), ou pastilles des types d'utilisateurs sur plus de deux lignes. Sinon, des pastilles à un clic. Mesuré à chaque dessin et à chaque changement de
// taille, pastilles montrées pour le mesurer (rien n'est peint entre les deux). Le css lit `data-compact`.
const LOW_WINDOW = 700;
const NARROW_WINDOW = 640;
const TWO_ROWS = 80;
function fitTopbar() {
  const top = root.querySelector('header.top');
  const who = top && top.querySelector('.who');
  if (!who) return;
  delete top.dataset.compact;
  if (who.getBoundingClientRect().height > TWO_ROWS || window.innerHeight < LOW_WINDOW || window.innerWidth < NARROW_WINDOW)
    top.dataset.compact = 'true';
}
window.addEventListener('resize', fitTopbar);

// « Voir la règle » (relecture de sécurité) : le panneau des règles défile jusqu'à la règle en cause et la met en évidence un instant ; sans elle, jusqu'aux règles de sa table, puis aux
// règles par défaut de Grist (celles qui s'appliquent quand aucune règle ne dit le droit). Le focus y entre : un lecteur d'écran lit la règle.
function showFocusedRule(target) {
  const found =
    (target.rule && root.querySelector(`[data-rule="${CSS.escape(target.rule)}"]`)) ||
    (target.tableId && root.querySelector(`[data-section="${CSS.escape(target.tableId)}"]`)) ||
    root.querySelector('[data-defaults]');
  if (!found) return;
  found.setAttribute('tabindex', '-1');
  found.scrollIntoView({ block: 'center', inline: 'nearest' });
  found.focus({ preventScroll: true });
  found.classList.add('is-shown');
  setTimeout(() => found.classList.remove('is-shown'), 2500);
}

function render() {
  scheduled = false;
  const { state } = store;
  if (!state.loaded) {
    root.replaceChildren(h('p', { class: 'banner' }, 'Chargement du document…'));
    return;
  }
  const focus = focusOf();
  // Plus rien à valider (tout a été annulé ou abandonné) : le volet d'impact se referme.
  if (state.impactOpen && !store.isDirty() && !state.busy) state.impactOpen = false;
  const sim = store.simulate();
  const check = store.isDirty() ? checkBeforeApply(store) : { errors: [], warnings: [] };
  const view = store.rulesView();
  const points = store.lint();
  const notes = [];
  // Une personne qui ne peut pas appliquer de règles le sait tout de suite, en une phrase (le détail est dans l'infobulle), au lieu de le découvrir à « Valider ».
  const role = roleBanner(state.role);
  if (role) notes.push(h('div', withTip({ class: 'banner warn', id: 'pp-role-banner', role: 'status' }, role.detail), role.text));
  if (sim.errors.length) notes.push(h('div', { class: 'banner warn' }, `Une règle ne se lit pas comme prévu : ${sim.errors[0].message}`));
  if (!store.people())
    notes.push(
      h(
        'div',
        { class: 'banner' },
        'Pas de table de personnes reliée : ni groupes ni personne précise. ',
        h(
          'button',
          {
            type: 'button',
            class: 'btn link',
            title: 'Pour donner des droits par groupe ou simuler une personne précise',
            on: { click: () => store.set({ usersOpen: true }) },
          },
          'En relier une',
        ),
      ),
    );
  // Une personne qui peut changer la structure peut écrire une formule, qui lit tout : ce qu'on lui cache n'est alors plus caché. Un seul avertissement,
  // dans la ligne des étapes, à côté de l'état de la structure (voir renderGuide).
  const limited = [...sim.tables.values()].some(v => v.hidden || v.hiddenColumns.length || v.removedRows.length);
  const structureRisk = sim.structure === 'allow' && limited && state.persona.kind !== 'owner';
  const changes = changeList(store, view);
  const stage = renderStage(store, sim);
  stage.prepend(...notes);
  const drawer = openPanel(state, store, actions, check, points, { list: changes, toCheck: points.filter(p => p.level !== 'info').length });
  tips.hide();
  const scrolls = remember();
  root.replaceChildren(
    h(
      'div',
      { class: 'app' },
      renderTopbar(store),
      renderGuide(store, actions, { structureRisk }),
      // Le faux Grist garde toute la hauteur ; le panneau ouvert se glisse à sa droite (un seul à la fois), ou le recouvre sur une fenêtre étroite.
      h(
        'div',
        { class: `work${drawer ? ' has-drawer' : ''}` },
        renderWindow(store, sim, renderNav(store, sim), stage, toneOf(state.persona)),
        drawer
          ? h('aside', { class: `drawer${state.matrixOpen ? ' wide' : drawer.id === 'pp-rules' ? ' rules' : ''}`, id: 'pp-drawer' }, drawer)
          : null,
      ),
      renderBottomBar(store, actions, check, changes, points),
    ),
  );
  fitTopbar();
  restore(scrolls, focus);
  if (state.ruleFocus) {
    const target = state.ruleFocus;
    state.ruleFocus = null;
    if (state.rulesOpen) showFocusedRule(target);
  }
  float.refresh(sim);
  widgetHost.sync();
  // Les lignes ne se chargent que si « Données » est coché, et seulement pour les tables que le centre montre.
  if (state.detail === 'data') {
    const view = stageView(store, sim);
    store.wantRows([...view.tables, ...(view.also || [])]).catch(fail);
  }
  // Les références que des règles lisent se disent par leur valeur, pas par leur numéro : on lit les lignes des tables qu'elles désignent, même sans « Données ».
  const refTables = store.refTables();
  if (refTables.length) store.wantRows(refTables).catch(fail);
  if (resumed) {
    keep('draft', {
      choices: state.draft.choices,
      removed: state.draft.removed,
      edits: state.draft.edits,
      link: state.draft.link,
      structure: state.draft.structure,
    });
    // « Données » n'est jamais retenue : à chaque ouverture, on repart sans charger les lignes (un gros document ralentirait).
    keep('view', {
      persona: state.persona,
      selected: state.selected,
      types: state.types,
      groupRole: state.groupRole,
      publicAccess: state.publicAccess,
    });
  }
}

// Échap referme le panneau de droite ou le menu « Afficher » (sauf si la barre flottante, qui a son propre Échap, est ouverte) ; un clic ailleurs referme « Afficher ».
root.addEventListener('keydown', e => {
  const { state } = store;
  if (e.key !== 'Escape' || e.defaultPrevented || state.pin || state.cell) return;
  if (state.showOpen) store.set({ showOpen: false });
  else if (state.usersOpen || state.structureOpen || state.lintOpen || state.impactOpen || state.matrixOpen || state.rulesOpen)
    store.set({
      usersOpen: false,
      structureOpen: false,
      lintOpen: false,
      impactOpen: false,
      matrixOpen: false,
      matrixCell: null,
      rulesOpen: false,
    });
});
document.addEventListener('click', e => {
  if (store.state.showOpen && !e.target.closest('.show')) store.set({ showOpen: false });
});

store.subscribe(() => {
  if (!scheduled) {
    scheduled = true;
    requestAnimationFrame(render);
  }
});

const counts = c => ({ new: c.new || c.added || 0, mod: c.mod || c.changed || 0, del: c.del || c.removed || 0 });

const actions = {
  discard() {
    store.discard();
  },
  // Le partage public du document, lu comme le voit un visiteur sans compte (js/app/public-probe.js, page partage/) : ce qui est lu remplace ce qui avait été dit ; si rien ne peut
  // être lu (réseau, serveur qui refuse), on garde ce que la personne a indiqué et on le dit.
  async readSharing() {
    store.state.publicNote = 'Lecture en cours…';
    store.emit();
    const found = await readPublicAccess(await port.docBase());
    if (found.state === 'public') store.setPublicAccess(found.role, 'lu');
    else if (found.state === 'private') store.setPublicAccess('none', 'lu');
    else {
      store.state.publicNote = 'Lecture impossible depuis ce navigateur : indiquez le partage vous-même.';
      store.emit();
    }
    return found.state;
  },
  async setGroupsColumn(colId) {
    store.state.groupsColId = colId;
    await port.setOption('groupsColId', colId);
    store.emit();
  },
  // Des changements de données (jamais de règles) : on les applique, on relit, le brouillon reste.
  async data(list, { link = null } = {}) {
    try {
      await port.apply(list);
    } catch (e) {
      fail(e);
      return;
    }
    await store.load();
    if (link) await store.setLink(link);
    store.emit();
  },
  // « Valider » ouvre l'impact avant validation (ce qui change pour qui) ; c'est son bouton « Appliquer » qui applique.
  validate() {
    if (!store.canApply()) {
      store.set({ notice: { kind: 'warn', text: 'Seul un propriétaire peut appliquer des règles.' } });
      return;
    }
    store.set({ impactOpen: true, impactText: null });
  },
  // Applique le brouillon, avec ou sans sauvegarde des règles actuelles.
  async apply(backup = true) {
    if (!store.canApply()) {
      store.set({ notice: { kind: 'warn', text: 'Seul un propriétaire peut appliquer des règles.' } });
      return;
    }
    const list = changeList(store);
    store.set({ busy: true });
    const result = await validate(store, port, {
      backup,
      label: 'Avant application',
      persist: v => keep('verify', v && { ...v, counts: list.length, backup, data: store.state.detail === 'data' }),
    });
    store.set({ busy: false });
    if (!result.ok) {
      store.set({ notice: { kind: 'warn', text: `Rien n'a été appliqué : ${result.error}` } });
      return;
    }
    store.set({ impactOpen: false, impactText: null });
    await finishApply(result.expected, list.length, backup);
  },
  async countRows() {
    try {
      await store.countRows();
    } catch (e) {
      fail(e);
    }
  },
  // « Autres options… » : appliquer sans sauvegarde, après une confirmation qui dit ce qu'on perd.
  async applyOptions() {
    const other = await Dialogs.choose({
      title: 'Appliquer sans sauvegarde ?',
      message:
        "Vos règles actuelles ne seraient pas sauvegardées : vous ne pourriez pas revenir en arrière d'un clic. Une sauvegarde reste recommandée.",
      choices: [{ value: 'no-backup', label: 'Appliquer sans sauvegarde' }],
      cancelLabel: 'Retour',
    });
    if (other === 'no-backup') await actions.apply(false);
  },
  async saveModel() {
    const name = await Dialogs.prompt({ title: 'Enregistrer comme modèle', label: 'Nom du modèle', confirmLabel: 'Enregistrer' });
    if (!name || !name.trim()) return;
    const content = {
      choices: store.state.draft.choices.map(({ id, ...c }) => c),
      people: store.people() ? { attrName: store.people().attrName } : null,
    };
    try {
      await saveItem(store, port, { type: 'modele', name: name.trim(), content });
    } catch (e) {
      fail(e);
      return;
    }
    await store.load();
    store.set({ panelTab: 'saves', rulesOpen: true, notice: { kind: 'good', text: `Modèle « ${name.trim()} » enregistré.` } });
  },
  applyModel(item) {
    const { keep: usable, skipped } = usableChoices(store.state, item.content.choices);
    usable.forEach(c => store.addChoice({ ...c, id: newChoiceId() }));
    store.set({
      panelTab: 'rules',
      notice: {
        kind: skipped.length ? 'warn' : 'good',
        text: `${usable.length} choix ajouté(s) au brouillon${skipped.length ? `, ${skipped.length} ignoré(s) (table ou colonne absente)` : ''}.`,
      },
    });
  },
  restoreBackup(item) {
    store.state.draft.restore = { name: item.name, resources: item.content.resources, rules: item.content.rules };
    store.set({ panelTab: 'rules', rulesOpen: true });
  },
  async removeItem(item) {
    const ok = await Dialogs.confirm({
      title: 'Supprimer ?',
      message: `« ${item.name} » sera supprimé définitivement.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    await store.storage.remove(item.id);
    await store.load();
  },
};

function fail(e) {
  store.set({ notice: { kind: 'warn', text: `Grist a refusé : ${friendlyGristError(String((e && e.message) || e))}` } });
}

// Après l'application : Grist a rechargé le document, on relit ce qu'il a rangé, puis une ligne courte avec le geste « revenir en arrière ».
async function finishApply(expected, saved, backup = true) {
  const check = await verifyApplied(port, expected);
  keep('verify', null);
  store.discard();
  keep('draft', null);
  await store.load();
  const total = typeof saved === 'number' ? saved : counts(saved || {}).new + counts(saved || {}).mod + counts(saved || {}).del;
  const undo = backup ? [{ label: 'Revenir en arrière', run: () => store.set({ panelTab: 'saves', rulesOpen: true, notice: null }) }] : [];
  store.set({
    notice: check.ok
      ? { kind: 'good', text: `Appliqué${total ? ` (${changesText(total)})` : ''}.`, actions: undo }
      : {
          kind: 'warn',
          text: `Grist n'a pas rangé toutes les règles attendues (${check.missing.length} manquante${check.missing.length > 1 ? 's' : ''}).`,
          actions: undo,
        },
  });
}

// Reprendre où la personne s'était arrêtée : le brouillon (les choix dont la table ou la colonne a disparu sont écartés, et on le dit) et ses
// réglages de l'aperçu.
async function resume() {
  const saved = recall('draft');
  const view = recall('view');
  if (hasDraftContent(saved)) await resumeDraft(saved);
  if (view && view.persona && view.persona.kind) resumeView(view);
  resumed = true;
}

// Le brouillon gardé contient-il quelque chose (un choix, une règle retirée ou modifiée, un lien, la structure) ?
const hasDraftContent = saved =>
  Boolean(saved) &&
  (saved.choices || []).length +
    (saved.removed || []).length +
    Object.keys(saved.edits || {}).length +
    (saved.link ? 1 : 0) +
    (saved.structure ? 1 : 0) >
    0;

async function resumeDraft(saved) {
  const { keep: usable, skipped } = usableChoices(store.state, saved.choices || []);
  Object.assign(store.state.draft, {
    choices: usable,
    removed: saved.removed || [],
    edits: saved.edits || {},
    link: saved.link || null,
    structure: saved.structure === 'lock' ? 'lock' : null,
  });
  await store.setLink(store.state.draft.link);
  store.state.notice = {
    kind: skipped.length ? 'warn' : 'good',
    text: `Brouillon retrouvé (gardé dans cet onglet) : ${usable.length} choix${skipped.length ? `, ${skipped.length} écarté(s) car leur table ou colonne n'existe plus` : ''}.`,
  };
}

// Sans partage public, il n'y a pas de visiteur sans compte à regarder.
const restoredPersona = (persona, publicAccess) => {
  if (persona.kind !== 'anon') return persona;
  return publicAccess === 'none' ? { ...DEFAULT_PERSONA } : { kind: 'anon', role: publicAccess };
};

// Ce que l'aperçu montre (« Colonnes », « Données ») n'est jamais repris : on rouvre toujours sur les tables et leurs colonnes (un ancien réglage « tables seules » gardé dans l'onglet est ignoré).
function resumeView(view) {
  const { persona, selected, types, groupRole } = view;
  const publicAccess = view.publicAccess === 'viewers' || view.publicAccess === 'editors' ? view.publicAccess : 'none';
  Object.assign(store.state, {
    publicAccess,
    persona: restoredPersona(persona, publicAccess),
    selected: selected && selected.kind ? selected : { kind: 'raw' },
    types: { ...DEFAULT_TYPES, ...(types || {}) },
    groupRole: groupRole === 'viewers' ? 'viewers' : 'editors',
  });
}

async function boot() {
  // Le script d'API de Grist n'est pas chargé (adresse filtrée par un pare-feu, politique de sécurité qui refuse `'unsafe-eval'`, page ouverte hors de Grist) :
  // on le dit, avec l'adresse, au lieu de rester sur « Chargement… ».
  try {
    port.start();
  } catch (e) {
    root.replaceChildren(
      h(
        'p',
        { class: 'banner warn', role: 'alert' },
        "Le script d'API de Grist n'a pas pu être chargé (https://docs.getgrist.com/grist-plugin-api.js). Ce widget doit être ouvert dans un document Grist, et cette adresse ne doit pas être bloquée par le réseau.",
      ),
    );
    return;
  }
  setScope(await port.docName());
  try {
    await store.load();
  } catch (e) {
    root.replaceChildren(h('p', { class: 'banner warn', role: 'alert' }, loadErrorText((e && e.message) || e)));
    return;
  }
  await resume();
  actions.readSharing().catch(() => {
    store.state.publicNote = 'Lecture impossible depuis ce navigateur : indiquez le partage vous-même.';
    store.emit();
  });
  const pendingCheck = recall('verify');
  // Grist recharge la page après « Valider » : si « Données » était cochée, on la remet (c'est la seule fois où elle est reprise).
  if (pendingCheck && Date.now() - pendingCheck.at < 10 * 60 * 1000) {
    if (pendingCheck.data) store.state.detail = 'data';
    await finishApply(pendingCheck.expected, pendingCheck.counts ?? pendingCheck.summary, pendingCheck.backup !== false);
    return;
  }
  store.emit();
}

boot();
