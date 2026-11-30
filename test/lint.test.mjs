// La relecture de sécurité (js/acl/lint.js) : chaque contrôle s'allume sur le piège et reste éteint sur la forme sûre.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readModel } from '../js/acl/model.js';
import { applyDraft } from '../js/acl/draft.js';
import { parseFormula } from '../js/acl/formula-parse.js';
import { emptyComparisons, lintRules, substringTests, targetsViewers, unknownNames } from '../js/acl/lint.js';
import { userForPersona } from '../js/app/simulated-user.js';

const LINK = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
const ATTRS = new Set(['Personne']);
const TABLES = [
  { tableId: 'Projets', columns: [{ colId: 'Nom', type: 'Text' }, { colId: 'Service', type: 'Text' }, { colId: 'Emails', type: 'Text' }, { colId: 'Tags', type: 'ChoiceList' }] },
  { tableId: 'Personnes', columns: [{ colId: 'Email', type: 'Text' }, { colId: 'Service', type: 'Text' }, { colId: 'Groupes', type: 'ChoiceList' }] },
  { tableId: 'PermissionsPlus', columns: [{ colId: 'Contenu', type: 'Text' }] },
];
const PEOPLE_ROWS = [{ id: 1, values: { Email: 'a@x.fr', Service: 'RH', Groupes: ['RH'] } }, { id: 2, values: { Email: 'b@x.fr', Service: '', Groupes: [] } }];

// Un contexte de relecture : `rules` = [tableId, colIds, aclFormula, permissionsText] dans l'ordre ; le lien « Personne » est posé sauf `link: false`.
function context({ rules = [], link = true, rows = PEOPLE_ROWS, publicAccess = 'none', tables = TABLES, draft = null } = {}) {
  const keys = [...new Set(rules.map(r => `${r[0]}|${r[1]}`))];
  const resources = keys.map((k, i) => ({ id: i + 1, tableId: k.split('|')[0], colIds: k.split('|')[1] }));
  const rows2 = rules.map(([t, c, f, p], i) => ({ id: i + 1, resource: keys.indexOf(`${t}|${c}`) + 1, aclFormula: f, permissionsText: p, rulePos: i + 2 }));
  if (link) rows2.push({ id: 99, rulePos: 1, userAttributes: JSON.stringify(LINK) });
  let model = readModel(resources, rows2);
  const schema = { tables: new Map(tables.map(t => [t.tableId, { ...t, summary: false }])) };
  const people = link ? { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', groupsColId: 'Groupes', groupsType: 'ChoiceList', groups: [], rows } : null;
  if (draft) model = applyDraft(model, { choices: draft, removed: [], edits: {} }, { people, memoOf: () => 'test' });
  return { model, schema, people, publicAccess, storageTable: 'PermissionsPlus', userOf: persona => userForPersona(persona, link ? LINK : null, people) };
}
const codes = ctx => lintRules(ctx).map(p => p.code);
const tree = f => parseFormula(f);

test('valeurs vides égales : la comparaison nue s\'allume, la forme gardée reste éteinte', () => {
  const hits = f => emptyComparisons(tree(f), ATTRS).map(h => h.rec);
  assert.deepEqual(hits('rec.Service == user.Personne.Service'), ['Service']);
  assert.deepEqual(hits('user.Personne.Service == rec.Service'), ['Service'], 'dans l\'autre sens');
  assert.deepEqual(hits('user.Access != OWNER and rec.Service == user.Personne.Service'), ['Service'], 'un « et » sans garde ne protège pas');
  assert.deepEqual(hits('rec.Service == user.Personne.Service or rec.Resp == user.Email'), ['Service'], 'dans un « ou » aussi');
  assert.deepEqual(hits('rec.Service or user.Personne.Service and rec.Service == user.Personne.Service'), [], 'le « et » garde sa branche (il lie plus fort que « ou »)');
  assert.deepEqual(hits('rec.Service.lower() == user.Personne.Service.lower()'), ['Service'], 'lower() ne change rien');
  assert.deepEqual(hits('rec.Service and user.Personne.Service and rec.Service == user.Personne.Service'), []);
  assert.deepEqual(hits('user.Personne.Service and rec.Service == user.Personne.Service'), [], 'une seule des deux gardes suffit : les deux ne peuvent plus être vides');
  assert.deepEqual(hits('rec.Service != "" and rec.Service == user.Personne.Service'), []);
  assert.deepEqual(hits('user.Personne.Service is not None and rec.Service == user.Personne.Service'), []);
  assert.deepEqual(hits('rec.Resp == user.Email'), [], 'user.Email n\'est jamais vide (même pour un visiteur : anon@getgrist.com)');
  assert.deepEqual(hits('rec.Service == "RH"'), [], 'une valeur fixe');
  assert.deepEqual(hits('not (rec.Service and rec.Service == user.Personne.Service)'), [], 'la garde reste dans le « et »');
});

test('noms inconnus : user.Acces et une colonne de personne qui n\'existe pas', () => {
  const columnsOf = name => (name === 'Personne' ? ['Email', 'Service', 'Groupes'] : null);
  const found = f => unknownNames(tree(f), ATTRS, columnsOf);
  assert.deepEqual(found('user.Acces == OWNER'), ['user.Acces']);
  assert.deepEqual(found('user.Personne.Serv == "RH"'), ['user.Personne.Serv']);
  assert.deepEqual(found('user.Access == OWNER and user.Email.lower() == "a@x.fr" and "RH" in user.Personne.Groupes and user.LinkKey.UUID'), [], 'les champs de user et les colonnes qui existent');
  assert.deepEqual(found('user.Personne.Email.lower() == "a@x.fr" and user.Personne.id == 1'), [], 'id et lower() ne sont pas des fautes');
});

test('« in » sur du texte : une partie du texte, pas l\'égalité', () => {
  const typeOf = c => ({ Emails: 'Text', Tags: 'ChoiceList' }[c] || '');
  const found = f => substringTests(tree(f), typeOf);
  assert.deepEqual(found('user.Email in "a@x.fr,b@x.fr"'), ['"a@x.fr,b@x.fr"']);
  assert.deepEqual(found('user.Email in rec.Emails'), ['rec.Emails'], 'une colonne de texte');
  assert.deepEqual(found('"RH" in rec.Tags'), [], 'une liste de choix');
  assert.deepEqual(found('user.Email in ["a@x.fr", "b@x.fr"]'), [], 'une vraie liste');
  assert.deepEqual(found('"RH" in user.Personne.Groupes'), []);
});

test('règle pour les lecteurs qui donne l\'écriture : sans effet', () => {
  assert.equal(targetsViewers(tree('user.Access == VIEWER')), true);
  assert.equal(targetsViewers(tree('user.Access in [VIEWER]')), true);
  assert.equal(targetsViewers(tree('user.Access == EDITOR')), false);
  assert.equal(targetsViewers(tree('user.Access in [EDITOR, VIEWER]')), false);
  assert.equal(targetsViewers(['Eq', ['Attr', ['Name', 'user'], 'Access'], ['Name', 'VIEWER']]), true, 'l\'arbre de Grist garde le nom VIEWER');
  assert.ok(codes(context({ rules: [['Projets', '*', 'user.Access == VIEWER', '+U']] })).includes('viewer-write'));
  assert.ok(!codes(context({ rules: [['Projets', '*', 'user.Access == VIEWER', '+R']] })).includes('viewer-write'), 'la lecture est permise');
  assert.ok(!codes(context({ rules: [['Projets', '*', 'user.Access == EDITOR', '+U']] })).includes('viewer-write'));
});

test('table des personnes : modifiable par les éditeurs = danger, réservée = rien', () => {
  const group = ['Projets', '*', '"RH" in user.Personne.Groupes', '+R'];
  const open = lintRules(context({ rules: [group] })).find(p => p.code === 'people-open');
  assert.equal(open.level, 'danger');
  assert.deepEqual(open.fix.choice, { effect: 'hide', scope: 'table', tableId: 'Personnes', audience: { kind: 'all' } });
  assert.ok(!codes(context({ rules: [['Projets', '*', 'user.Access == OWNER', '+R']] })).includes('people-open'), 'aucune règle ne lit la table des personnes : rien à protéger');
  assert.ok(!codes(context({ rules: [['Personnes', '*', 'user.Access != OWNER', '-CRUD'], group] })).includes('people-open'), 'réservée aux propriétaires');
  assert.ok(codes(context({ rules: [['Personnes', 'Groupes,Email', 'user.Access != OWNER', '-U'], ['Personnes', '*', 'user.Access != OWNER', '-C'], group] })).includes('people-open'), 'colonnes verrouillées mais suppression encore permise (mesuré : 200)');
  assert.ok(!codes(context({ rules: [group], draft: [open.fix.choice] })).includes('people-open'), 'le correctif du brouillon règle le point');
});

test('sauvegardes de règles : lisibles ou modifiables par des non-propriétaires = danger', () => {
  const open = lintRules(context({ rules: [] })).find(p => p.code === 'backup-open');
  assert.equal(open.level, 'danger');
  assert.equal(open.fix.choice.tableId, 'PermissionsPlus');
  assert.ok(!codes(context({ rules: [['PermissionsPlus', '*', 'user.Access != OWNER', '-CRUDS']] })).includes('backup-open'));
  assert.ok(!codes(context({ rules: [], draft: [open.fix.choice] })).includes('backup-open'));
  assert.ok(!codes(context({ rules: [], tables: TABLES.slice(0, 2) })).includes('backup-open'), 'pas de table de sauvegardes : rien à dire');
});

test('propriétaires : une règle de lecture qui les cache aussi', () => {
  const owners = rules => lintRules(context({ rules, link: false })).filter(p => p.code === 'owners-limited').map(p => [p.tableId, p.level]);
  assert.deepEqual(owners([['Projets', 'Nom', 'user.Access == EDITOR', '-R']]), [], 'la règle vise les éditeurs');
  assert.deepEqual(owners([['Projets', 'Nom', '', '-R']]), [['Projets', 'warn']], 'une colonne cachée à tous, propriétaires compris');
  assert.deepEqual(owners([['Projets', '*', 'rec.Service == "RH"', '-R']]), [['Projets', 'warn']], 'des lignes cachées à tous');
  assert.deepEqual(owners([['Projets', '*', '', '-R']]), [['Projets', 'danger']], 'la table entière');
  assert.deepEqual(owners([['Projets', 'Nom', 'user.Access != OWNER', '-R']]), []);
});

test('document public : un visiteur lit en entier une table que des règles limitent', () => {
  const rules = [['Projets', 'Nom', 'user.Access == EDITOR', '-R']];
  const open = lintRules(context({ rules, publicAccess: 'viewers', link: false })).filter(p => p.code === 'open-public');
  assert.deepEqual(open.map(p => p.tableId), ['Projets']);
  assert.ok(!codes(context({ rules, publicAccess: 'none', link: false })).includes('open-public'), 'document privé');
  assert.ok(!codes(context({ rules: [...rules, ['Projets', 'Nom', 'not user.IsLoggedIn', '-R']], publicAccess: 'viewers', link: false })).includes('open-public'), 'une règle vise les visiteurs');
  assert.ok(!codes(context({ rules: [['Projets', '*', 'user.Access == EDITOR', '-D']], publicAccess: 'viewers', link: false })).includes('open-public'), 'une règle qui ne cache rien ne compte pas');
});

test('table des personnes : adresse en double et adresse avec une espace', () => {
  const rows = [{ id: 1, values: { Email: 'a@x.fr' } }, { id: 2, values: { Email: 'A@X.fr' } }, { id: 3, values: { Email: 'b@x.fr ' } }, { id: 4, values: { Email: 'c@x.fr' } }, { id: 5, values: { Email: '' } }, { id: 6, values: { Email: '' } }];
  const points = lintRules(context({ rules: [], rows }));
  const dup = points.find(p => p.code === 'people-duplicates');
  const spaced = points.find(p => p.code === 'people-spaces');
  assert.match(dup.title, /a@x\.fr/, 'la casse ne distingue pas deux adresses');
  assert.ok(!/c@x\.fr/.test(dup.title) && !/ {2}/.test(dup.title), 'deux lignes vides ne comptent pas comme un doublon');
  assert.match(spaced.title, /b@x\.fr/);
  assert.ok(!codes(context({ rules: [] })).some(c => c.startsWith('people-') && c !== 'people-open'), 'des données propres : rien');
});

test('une table fermée aux propriétaires perd son nom : danger', () => {
  const ctx = context({ rules: [], link: false });
  ctx.schema.tables.set('', { tableId: '', columns: [], summary: false });
  const point = lintRules(ctx).find(p => p.code === 'owners-censored');
  assert.equal(point.level, 'danger');
  assert.ok(!codes(context({ rules: [], link: false })).includes('owners-censored'));
});

test('des droits mal écrits ne font pas échouer la relecture', () => {
  const ctx = context({ rules: [['Projets', '*', 'user.Access == VIEWER', 'n\'importe quoi'], ['Projets', 'Nom', '', '+R-X']], publicAccess: 'viewers' });
  assert.doesNotThrow(() => lintRules(ctx));
});

test('les points sont rangés du plus grave au moins grave, chacun avec un titre et un détail', () => {
  const points = lintRules(context({ rules: [['Projets', '*', 'user.Access == VIEWER', '+U'], ['Projets', '*', '"RH" in user.Personne.Groupes', '+R']], publicAccess: 'viewers' }));
  const order = points.map(p => p.level);
  assert.deepEqual(order, [...order].sort((a, b) => ['danger', 'warn', 'info'].indexOf(a) - ['danger', 'warn', 'info'].indexOf(b)));
  assert.ok(points.every(p => p.title && p.detail && p.id && p.code));
  assert.equal(new Set(points.map(p => p.id)).size, points.length, 'des identifiants distincts');
});

test('relecture et rôle : un éditeur ne lit pas les règles, la relecture n\'est pas proposée ; une relecture qui échoue devient un point d\'information', async () => {
  const { createLint } = await import('../js/app/store-lint.js');
  const ctx = context({ rules: [] });
  const base = role => ({ state: { role, schema: ctx.schema, publicAccess: 'none' }, link: () => null, people: () => null, effectiveModel: () => ctx.model, addChoice: () => {} });
  const editor = createLint(base('editor'));
  assert.equal(editor.lintAvailable(), false);
  assert.deepEqual(editor.lint(), [], 'rien n\'est dit sur des règles qu\'on ne lit pas (la table des sauvegardes aurait l\'air ouverte)');
  const owner = createLint(base('owner'));
  assert.equal(owner.lintAvailable(), true);
  assert.ok(owner.lint().some(p => p.code === 'backup-open'));
  const broken = createLint({ ...base('owner'), effectiveModel: () => { throw new Error('boum'); } });
  assert.deepEqual(broken.lint().map(p => [p.code, p.level]), [['lint-failed', 'info']]);
  const added = [];
  createLint({ ...base('owner'), addChoice: c => added.push(c) }).fixPoint({ fix: { choice: { effect: 'hide' } } });
  assert.deepEqual(added, [{ effect: 'hide' }]);
});
