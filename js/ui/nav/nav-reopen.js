// « Rétablir » sur une page cachée du volet de gauche. Une page est cachée à ce type d'utilisateur parce qu'une de ses tables (ou celle d'une page parente) lui est fermée : la rétablir rouvre ces
// tables. La fenêtre le dit d'abord, table par table, avec la règle ou le choix qui sera retiré et les autres pages qui reparaîtront du même coup ; elle n'applique rien avant le « Rétablir » de la fenêtre,
// et un seul « Annuler le dernier » défait tout. Quand le geste est impossible d'ici, elle dit pourquoi et propose le geste qui y mène (voir la règle).
import { h } from '../../../kit/js/dom.js';
import { reopenPlan } from '../../app/pages/reopen.js';
import { viewFor } from '../../app/state/persona.js';
import { detailsBlock } from '../parts/basics.js';
import { icon } from '../parts/icons.js';
import { openWindow } from '../parts/window.js';

const quoted = names => names.map(name => `« ${name} »`).join(', ');
const nameOf = page => page.name || 'Sans titre';

// Pourquoi la page est cachée, en une phrase : sa table fermée, ou la page parente qui l'emporte.
function whyHidden(entry, who) {
  const name = nameOf(entry.page);
  const many = entry.why === 'table' && entry.tables.length > 1;
  if (entry.why === 'table')
    return `La page « ${name} » est cachée pour ${who} parce que ${many ? 'ses tables' : 'sa table'} ${quoted(entry.tables)} ${many ? 'sont fermées' : 'est fermée'}.`;
  const parent = entry.parent ? `« ${nameOf(entry.parent)} »` : 'une page cachée';
  return `La page « ${name} » est cachée pour ${who} : elle est sous la page ${parent}, cachée elle aussi, et Grist retire toute la branche d'une page cachée.`;
}

// Ce qui sera fait pour rouvrir une table : un choix du brouillon retiré, une règle du document retirée (à « Valider », pour tous ceux qu'elle vise), ou, quand une règle de tout le document
// ferme la table, une exception pour cette table seule (la règle reste pour les autres).
function removedText(flags) {
  const parts = flags.map(flag => {
    if (flag.docWide)
      return `exception posée pour cette table : la règle sur tout le document reste pour les autres${flag.who ? ` (elle vise ${flag.who})` : ''}`;
    if (flag.choiceId || flag.rawId) return 'choix du brouillon retiré';
    return `règle du document retirée à « Valider »${flag.who ? ` (elle vise ${flag.who})` : ''}`;
  });
  return [...new Set(parts)].join(' ; ');
}

// Ce que l'accord engage, en trois phrases au plus : les tables rouvertes et pour qui, les autres pages qui reviennent, et que rien n'est encore appliqué. Le reste est dans « Détails ».
const NAMED_TABLES = 3;
function whatReopens(plan, who) {
  const names = plan.reopened.map(t => t.tableId);
  const tables =
    names.length > NAMED_TABLES ? `${names.length} tables` : `${names.length > 1 ? 'les tables' : 'la table'} ${quoted(names)}`;
  const n = plan.appears.length;
  const others = n ? `${n > 1 ? `${n} autres pages reparaissent` : 'Une autre page reparaît'} aussi. ` : '';
  return `La rétablir rouvre ${tables} pour ${who}. ${others}Rien n'est appliqué avant « Valider ».`;
}

function reopenContent(entry, plan, who) {
  const tables = plan.reopened.map(({ tableId, flags }) => h('li', {}, h('b', {}, tableId), ' : ', removedText(flags)));
  return h(
    'div',
    { class: 'reopen' },
    h('p', {}, whatReopens(plan, who)),
    detailsBlock(
      h('p', {}, whyHidden(entry, who)),
      h('p', {}, `La rétablir rouvre ${plan.reopened.length > 1 ? `ces ${plan.reopened.length} tables` : 'cette table'} pour ${who} :`),
      h('ul', { class: 'reopen-tables' }, tables),
      plan.appears.length ? h('p', {}, `Reparaîtront aussi : ${quoted(plan.appears.map(nameOf))}.`) : null,
      h('p', { class: 'soft' }, "Rien n'est appliqué avant « Valider » ; « Annuler le dernier » défait ce geste."),
    ),
  );
}

const WIDER_RULE =
  "Une règle de toutes les tables, une règle à condition, ou le rôle : il n'y a pas de choix du brouillon ni de règle propre à la table à retirer d'ici.";

// Le geste impossible d'ici : chaque table qui resterait fermée, et pourquoi.
function stuckContent(entry, plan, who) {
  const why = stuck =>
    stuck.why === 'widget'
      ? `« ${stuck.tableId} » est la table des sauvegardes de Permissions+ : le widget la réserve lui-même aux propriétaires.`
      : `« ${stuck.tableId} » reste fermée par une règle plus large qu'elle.`;
  return h(
    'div',
    { class: 'reopen' },
    h('p', {}, `La page « ${nameOf(entry.page)} » reste cachée pour ${who} :`),
    h(
      'ul',
      { class: 'reopen-tables' },
      plan.stuck.map(s => h('li', {}, why(s))),
    ),
    plan.stuck.some(s => s.why !== 'widget') ? detailsBlock(WIDER_RULE) : null,
  );
}

// Rétablir : les éléments retirés d'un seul geste, puis la page s'ouvre au centre, et la barre du bas dit ce qui a été rouvert (en peu de mots : la fenêtre a déjà tout dit).
function reopen(store, entry, plan) {
  store.restoreItems(plan.reopened.flatMap(t => t.flags));
  store.select({ kind: 'page', viewId: entry.page.viewId });
  const names = plan.reopened.map(t => t.tableId);
  store.set({
    notice: {
      kind: 'good',
      text: `Page « ${nameOf(entry.page)} » rétablie : ${names.length > 1 ? 'tables' : 'table'} ${quoted(names)} ${names.length > 1 ? 'rouvertes' : 'rouverte'}.`,
    },
  });
}

// Ouvre la fenêtre de la page cachée `entry` (une ligne de `hiddenPages`) ; le plan est calculé ici, au clic, sur l'état du moment (il simule le geste).
export async function askReopen(store, entry) {
  const plan = reopenPlan(store, store.simulate(), entry);
  const who = viewFor(store.state.persona, store.people());
  if (plan.possible && plan.reopened.length) {
    const done = await openWindow({
      title: `Rétablir la page « ${nameOf(entry.page)} »`,
      content: reopenContent(entry, plan, who),
      okLabel: 'Rétablir la page',
    });
    if (done) reopen(store, entry, plan);
    return;
  }
  const rule = plan.stuck.find(s => s.why === 'rule');
  const seeRules = Boolean(rule) && store.rulesReadable();
  const done = await openWindow({
    title: `La page « ${nameOf(entry.page)} » ne se rétablit pas d'ici`,
    content: plan.stuck.length
      ? stuckContent(entry, plan, who)
      : h('p', {}, `La page « ${nameOf(entry.page)} » n'est plus cachée pour ${who} : il n'y a rien à rouvrir.`),
    okLabel: seeRules ? `Voir les règles de « ${rule.tableId} »` : 'Compris',
  });
  if (done && seeRules) store.showRule({ tableId: rule.tableId });
}

// Le bouton « Rétablir » d'une ligne de « Pages cachées » : il dit, dans son nom, ce que la page rouvre.
export function reopenButton(store, entry) {
  const name = nameOf(entry.page);
  const tables =
    entry.why === 'table'
      ? ` (rouvre ${quoted(entry.tables)})`
      : ` (sous « ${entry.parent ? nameOf(entry.parent) : '?'} », cachée : rouvre aussi cette page)`;
  return h(
    'button',
    {
      type: 'button',
      class: 'back',
      'aria-label': `Rétablir la page « ${name} »${tables}`,
      title: `Rétablir la page « ${name} »${tables} : la fenêtre dit ce qui sera rouvert avant de le faire.`,
      dataset: { reopen: String(entry.page.viewId) },
      on: { click: () => askReopen(store, entry) },
    },
    icon('restore', { size: 12 }),
    'Rétablir',
  );
}
