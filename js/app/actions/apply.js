// Validation : sauvegarder les règles actuelles, appliquer en un seul lot, relire ce que Grist a rangé et revenir en arrière si ce n'est pas ce qu'on voulait. Grist recharge le document
// après un changement de règles (donc le widget) : ce qui doit survivre au rechargement est écrit avant (voir persist.js). Ce qui empêche d'appliquer est dit d'avance par js/app/checks/before-apply.js.
import { diffActions, summarize } from '../../acl/rules/diff.js';
import { readModel } from '../../acl/rules/model.js';
import { detailed, joinTexts, withSentence } from '../../acl/words/details.js';
import { STORAGE_TABLE } from './storage.js';
import { NO_DESCRIPTION, backupContent } from './backups.js';
import { checkBeforeApply } from '../checks/before-apply.js';
import { knownRefusal, unknownRefusal } from '../state/role.js';

export { checkBeforeApply };

// Une règle du brouillon, en une ligne comparable à ce que Grist rendra.
const fingerprint = (res, rule) =>
  `${res.tableId}|${res.colIds === '*' ? '*' : res.colIds.join(',')}|${rule.aclFormula}|${rule.permissionsText}`;

function expectedRules(model) {
  return model.resources.flatMap(res => res.rules.filter(r => r.origin === 'draft' || r.origin === 'edited').map(r => fingerprint(res, r)));
}

// Le contenu d'une sauvegarde : les lignes des deux tables de règles, telles que Grist les a.
export function snapshot(state) {
  return {
    resources: state.rules.resources.map(r => ({ id: r.id, tableId: r.tableId, colIds: r.colIds })),
    rules: state.rules.rules.map(r => ({
      id: r.id,
      resource: r.resource,
      aclFormula: r.aclFormula,
      aclFormulaParsed: r.aclFormulaParsed,
      permissionsText: r.permissionsText,
      rulePos: r.rulePos,
      userAttributes: r.userAttributes,
      memo: r.memo,
    })),
  };
}

// Les règles du document telles que Grist les a maintenant, comparées à celles que le widget a lues à l'ouverture : quelqu'un d'autre (ou la page « Règles d'accès » de Grist) les a-t-il
// changées entre-temps ? Les changements du brouillon se calculent sur ce que le widget a lu : posés sur des règles qui ont bougé, ils seraient refusés (« refers to an invalid ACLResource »)
// ou, pire, réécriraient ce qu'une autre personne vient de poser. Les colonnes comparées sont celles que le widget utilise ; l'analyse faite par Grist (aclFormulaParsed) peut arriver plus tard.
const signatureOf = ({ resources, rules }) =>
  JSON.stringify([
    resources.map(r => [r.id, r.tableId || '', String(r.colIds || '')]).sort((a, b) => a[0] - b[0]),
    rules
      .map(r => [r.id, r.resource, r.rulePos, r.aclFormula || '', r.permissionsText || '', r.userAttributes || '', r.memo || ''])
      .sort((a, b) => a[0] - b[0]),
  ]);

async function rulesChangedElsewhere(port, state) {
  try {
    const [resources, rules] = await Promise.all([port.fetchRows('_grist_ACLResources'), port.fetchRows('_grist_ACLRules')]);
    return signatureOf({ resources, rules }) !== signatureOf(state.rules);
  } catch (e) {
    return false; // une lecture qui échoue ne bloque pas : Grist tranchera à l'envoi
  }
}

export const CHANGED_ELSEWHERE = detailed(
  "Les règles d'accès du document ont changé depuis que ce widget les a lues. Vos changements en cours sont gardés : rechargez la page du widget, puis refaites « Valider ».",
  "Elles ont été changées par une autre personne, ou dans la page « Règles d'accès » de Grist. Rien n'a été modifié : la page rechargée repart des règles actuelles.",
);

// Applique le brouillon. `backup` : enregistrer la sauvegarde dans le document (avec l'accord de la personne), sous le nom `label` (la description que la personne a écrite)
// et avec `changes` (changeList : ce que cette application change, en phrases) ; `persist` garde ce qui doit survivre au rechargement.
// Rend { ok, summary } ou { ok: false, error }.
export async function validate(store, port, { backup = true, label = '', changes = [], persist = null } = {}) {
  const { state, storage } = store;
  const check = checkBeforeApply(store);
  if (check.errors.length) return { ok: false, error: joinTexts(check.errors) };
  if (await rulesChangedElsewhere(port, state))
    return {
      ok: false,
      error: state.draft.restore ? withSentence(CHANGED_ELSEWHERE, 'Le retour à une sauvegarde, lui, est à refaire.') : CHANGED_ELSEWHERE,
      reload: true,
    };
  const before = snapshot(state);
  const pend = store.pending();
  const needsStorage = backup;
  const model = needsStorage ? storage.withProtection(pend.next) : pend.next;
  const aclActions = diffActions(state.rules, model);
  if (!aclActions.length && !needsStorage) return { ok: false, error: 'Aucun changement à appliquer.' };
  const actions = [];
  if (needsStorage && !storage.exists)
    actions.push([
      'AddTable',
      STORAGE_TABLE,
      [
        { id: 'Type', type: 'Text' },
        { id: 'Nom', type: 'Text' },
        { id: 'Date', type: 'Text' },
        { id: 'Contenu', type: 'Text' },
      ],
    ]);
  if (needsStorage) {
    actions.push([
      'AddRecord',
      STORAGE_TABLE,
      null,
      {
        Type: 'sauvegarde',
        Nom: label || NO_DESCRIPTION,
        Date: new Date().toISOString(),
        Contenu: JSON.stringify(backupContent(before, changes)),
      },
    ]);
  }
  actions.push(...aclActions);
  const expected = expectedRules(model);
  if (persist) persist({ expected, summary: summarize(aclActions), at: Date.now() });
  try {
    await port.apply(actions);
  } catch (e) {
    if (persist) persist(null);
    return { ok: false, error: friendlyError(e) };
  }
  return { ok: true, summary: summarize(aclActions), expected };
}

// Relit les règles de Grist et vérifie que celles du brouillon y sont, analysées par Grist.
export async function verifyApplied(port, expected) {
  const [resources, rules] = await Promise.all([port.fetchRows('_grist_ACLResources'), port.fetchRows('_grist_ACLRules')]);
  const model = readModel(resources, rules);
  const found = new Set(model.resources.flatMap(res => res.rules.map(r => fingerprint(res, r))));
  const missing = expected.filter(e => !found.has(e));
  const unparsed = rules.filter(r => r.aclFormula && !r.aclFormulaParsed).length;
  return { ok: !missing.length && !unparsed, missing, unparsed };
}

// Revient à une sauvegarde : les actions qui font repasser le document à ces règles.
export function restoreActions(state, content) {
  return diffActions(state.rules, readModel(content.resources, content.rules));
}

// Ce que Grist a répondu, dit en français avec le geste à faire (js/app/state/role.js).
function friendlyError(e) {
  const text = String((e && e.message) || e || '');
  const raw = refusalText(text);
  return knownRefusal(raw) || unknownRefusal(raw);
}

// Le texte du refus, sans l'enveloppe : Grist répond { "error": "…" }, parfois précédé d'un code ou d'un nom d'erreur.
function refusalText(text) {
  const at = text.indexOf('{');
  if (at >= 0) {
    try {
      const body = JSON.parse(text.slice(at));
      if (body && typeof body.error === 'string') return body.error;
    } catch (e) {
      /* pas du JSON entier : on cherche le champ ci-dessous */
    }
  }
  const found = /"error":"((?:[^"\\]|\\.)*)"/.exec(text);
  return found ? found[1].replace(/\\"/g, '"') : text;
}

// Enregistre un modèle (ou une sauvegarde) dans la table du widget, qu'il faut parfois créer et protéger : le tout en un lot.
export async function saveItem(store, port, { type, name, content }) {
  const { state, storage } = store;
  const actions = [];
  if (!storage.exists)
    actions.push([
      'AddTable',
      STORAGE_TABLE,
      [
        { id: 'Type', type: 'Text' },
        { id: 'Nom', type: 'Text' },
        { id: 'Date', type: 'Text' },
        { id: 'Contenu', type: 'Text' },
      ],
    ]);
  actions.push([
    'AddRecord',
    STORAGE_TABLE,
    null,
    { Type: type, Nom: name, Date: new Date().toISOString(), Contenu: JSON.stringify(content) },
  ]);
  if (!storage.isProtected) actions.push(...diffActions(state.rules, storage.withProtection(state.model)));
  await port.apply(actions);
}

// Les choix d'un modèle qu'on peut rejouer ici : ceux dont la table et la colonne existent encore.
export function usableChoices(state, choices) {
  const keep = [];
  const skipped = [];
  for (const choice of choices) {
    const table = state.schema.tables.get(choice.tableId);
    const okTable = Boolean(table);
    const okCol = choice.scope !== 'column' || (okTable && table.columns.some(col => col.colId === choice.colId));
    (okTable && okCol ? keep : skipped).push(choice);
  }
  return { keep, skipped };
}
