// La structure du document : qui peut la changer (droit S), ce que ça change pour les gens, la règle que le widget pose et retire. Sans navigateur ni Grist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDraft, emptyDraft } from '../js/acl/rules/draft.js';
import { readModel } from '../js/acl/rules/model.js';
import { diffActions } from '../js/acl/rules/diff.js';
import { Ruler } from '../js/acl/simulate/ruler.js';
import { LOCK_FORMULA, hasReadLimits, structureImpacts, structureLabel, structureState } from '../js/acl/rules/structure.js';

const lockedModel = () => applyDraft(readModel([], []), { ...emptyDraft(), structure: 'lock' }, { people: null });

test('structure : par défaut les éditeurs la changent, les lecteurs non, les propriétaires toujours', () => {
  const state = structureState(readModel([], []));
  assert.deepEqual([state.owners, state.editors, state.viewers], ['allow', 'allow', 'deny']);
  assert.equal(state.locked, false);
  assert.equal(state.standard, null);
  assert.equal(structureLabel(state), 'ouverte aux éditeurs');
});

test("structure : la règle du widget (user.Access != OWNER, -S) la réserve aux propriétaires, sans rien retirer d'autre", () => {
  const model = lockedModel();
  const state = structureState(model);
  assert.deepEqual([state.owners, state.editors, state.viewers], ['allow', 'deny', 'deny']);
  assert.ok(state.locked);
  assert.equal(state.standard.aclFormula, LOCK_FORMULA);
  assert.equal(structureLabel(state), 'réservée aux propriétaires');
  const ruler = new Ruler(model);
  const editor = { Access: 'editors', IsLoggedIn: true };
  assert.equal(ruler.tableAccess('T', { user: editor }).update, 'allow', 'les éditeurs gardent la modification des données');
  assert.equal(ruler.tableAccess('T', { user: editor }).create, 'allow');
});

test("structure : une règle déjà posée n'est pas doublée par un brouillon qui la demande", () => {
  const posed = lockedModel();
  const again = applyDraft(posed, { ...emptyDraft(), structure: 'lock' }, { people: null });
  assert.equal(again.resources.find(r => r.tableId === '*').rules.filter(r => r.aclFormula === LOCK_FORMULA).length, 1);
});

test("structure : le lot d'actions crée la ressource du document entier et y pose la règle", () => {
  const actions = diffActions({ resources: [], rules: [] }, lockedModel());
  const flat = JSON.stringify(actions);
  assert.match(flat, /"tableId":\["\*"\],"colIds":\["\*"\]/, 'la ressource * / * est créée');
  assert.match(flat, /user\.Access != OWNER/);
  assert.match(flat, /-S/);
});

test('structure : une règle qui ne vise que les éditeurs est dite à part', () => {
  const model = readModel(
    [{ id: 1, tableId: '*', colIds: '*' }],
    [
      { id: 5, resource: 1, rulePos: 1, aclFormula: 'user.Access == EDITOR', permissionsText: '-S', memo: '' },
      { id: 6, resource: 1, rulePos: 2, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' },
    ],
  );
  const state = structureState(model);
  assert.equal(state.standard, null);
  assert.equal(state.locked, true, 'le droit est bien refusé aux éditeurs');
  assert.equal(state.custom.length, 1, "la règle des propriétaires n'est pas comptée, celle des éditeurs si");
});

test('structure : des colonnes ou lignes cachées rendent la structure ouverte dangereuse', () => {
  const open = structureState(readModel([], []));
  assert.deepEqual(structureImpacts(open, { readLimits: false })[1].kind, 'warn');
  const bad = structureImpacts(open, { readLimits: true, storage: true });
  assert.equal(bad[1].kind, 'bad');
  assert.match(bad[1].text, /formule.*ce que vos règles leur cachent/);
  assert.match(bad.at(-1).text, /table des sauvegardes.*supprimer/);
  const model = readModel(
    [{ id: 1, tableId: 'T', colIds: 'Salaire' }],
    [{ id: 2, resource: 1, rulePos: 1, aclFormula: 'user.Access == EDITOR', permissionsText: '-R', memo: '' }],
  );
  assert.equal(hasReadLimits(model), true);
  assert.equal(hasReadLimits(model, ['']), false, 'une règle écartée par son commentaire ne compte pas');
  assert.equal(hasReadLimits(readModel([], [])), false);
});

test('structure : verrouillée, on dit ce qui reste ouvert et ce que le verrou ne retire pas', () => {
  const notes = structureImpacts(structureState(lockedModel()), { readLimits: true, storage: true });
  assert.equal(notes[0].kind, 'good');
  assert.match(notes[0].text, /ne changent ni les colonnes, ni les formules, ni les tables/);
  assert.ok(notes.some(n => /cachées aux éditeurs le restent/.test(n.text)));
  assert.ok(
    notes.some(n => /formule ajoutée par un éditeur avant ce verrou reste lisible/.test(n.text)),
    "une formule d'éditeur déjà posée reste lisible",
  );
  assert.ok(notes.some(n => /ne peut plus être supprimée/.test(n.text)));
});
