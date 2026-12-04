// Les sauvegardes décrites, dans un vrai Grist, sans interface : « Appliquer » garde la description et les changements dans la table des sauvegardes (réservée aux
// propriétaires), ils se relisent, une sauvegarde plus ancienne se relit en comparant les règles, « Simuler » ne touche à rien dans Grist, et « Revenir à ces règles » les applique.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, people, seedPeopleAndProjects } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/state/store.js';
import { createActions } from '../../js/app/actions/actions.js';
import { backupsOf, recordedChanges, recordedCount } from '../../js/app/actions/backups.js';
import { changeList } from '../../js/app/actions/changes.js';
import { STORAGE_TABLE } from '../../js/app/actions/storage.js';

const skip = !lab.enabled();
const run = newRun();
const STAGIAIRES = { kind: 'group', value: 'Stagiaires' };
const windows = { confirm: async () => true, prompt: async () => null };

test(
  'sauvegardes décrites : description et changements gardés, relus, simulés sans rien appliquer, puis appliqués',
  { skip, timeout: 120000 },
  async () => {
    const { owner, stag, rh } = await people(`sv-${run}`, ['owner', 'stag', 'rh']);
    const doc = await lab.newDoc(owner, `sauvegardes-${run}`);
    await seedPeopleAndProjects(owner, doc, stag, rh);
    const port = await restPort(owner, doc);
    const store = createStore(port);
    await store.load();
    await store.setLink({ attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' });
    const { actions } = createActions({ store, port, windows });

    // 1. Première application : le salaire est caché aux stagiaires, avec une description.
    store.addChoice({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire', audience: STAGIAIRES });
    store.state.saveNote = '  Cacher le salaire\n aux stagiaires ';
    const firstList = changeList(store);
    await actions.apply(true);
    assert.match(store.state.notice.text, /^Appliqué/, JSON.stringify(store.state.notice));
    assert.equal(store.state.saveNote, '', 'la description est vidée après la sauvegarde');
    assert.ok(!('Salaire' in (await lab.records(stag, doc, 'Projets')).json.records[0].fields), 'Grist cache vraiment le salaire');

    // 2. Deuxième application, sans description : « Sans description ».
    store.addChoice({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Statut', audience: STAGIAIRES });
    await actions.apply(true);

    // Ce que la table des sauvegardes garde (lu comme propriétaire) : la plus récente en premier.
    const fresh = createStore(port);
    await fresh.load();
    const saves = backupsOf(fresh.storage.items);
    assert.deepEqual(
      saves.map(s => s.name),
      ['Sans description', 'Cacher le salaire aux stagiaires'],
    );
    const [second, first] = saves;
    assert.deepEqual(recordedChanges(first.content), firstList, 'les phrases du brouillon, gardées avec la sauvegarde');
    assert.equal(firstList.length, 2, 'relier la table des personnes, puis cacher le salaire');
    assert.equal(recordedCount(first.content), 2);
    assert.match(recordedChanges(second.content)[0].text, /^Masquer la colonne « Statut » de « Projets »/);
    assert.ok(first.content.rules.length > 0 && first.content.resources.length > 0, 'les règles gardées sont toujours là');
    assert.equal(
      (await lab.records(stag, doc, STORAGE_TABLE)).status === 200 && (await lab.records(stag, doc, STORAGE_TABLE)).json.records.length > 0,
      false,
    );

    // 3. Une sauvegarde plus ancienne (sans changements gardés) : on les retrouve en comparant avec la suivante.
    const legacy = { resources: first.content.resources, rules: first.content.rules };
    assert.equal(recordedChanges(legacy), null);
    const found = fresh.changesBetween(legacy, second.content);
    assert.ok(
      found.some(c => c.kind === 'new' && /^Ajouter une règle \(Table Projets · colonne Salaire\)/.test(c.text)),
      JSON.stringify(found),
    );
    const sinceSecond = fresh.changesBetween(second.content, null);
    assert.equal(sinceSecond.length, 1, JSON.stringify(sinceSecond));
    assert.match(sinceSecond[0].text, /Statut/, 'la plus récente se compare aux règles du document');

    // 4. Simuler la première sauvegarde : le document est montré avec ses règles (le Statut redevient visible), rien n'est écrit dans Grist.
    const rulesBefore = JSON.stringify((await lab.records(owner, doc, '_grist_ACLRules')).json?.records ?? null);
    await createActions({ store: fresh, port, windows }).actions.simulateBackup(second);
    assert.equal(fresh.state.draft.restore.name, 'Sans description');
    assert.equal(fresh.rulesView().counts.del, 1, 'la règle « Statut » est à supprimer dans la simulation');
    assert.equal(
      JSON.stringify((await lab.records(owner, doc, '_grist_ACLRules')).json?.records ?? null),
      rulesBefore,
      'simuler ne change rien dans le document',
    );
    const stagStill = (await lab.records(stag, doc, 'Projets')).json.records[0].fields;
    assert.ok(!('Statut' in stagStill) && !('Salaire' in stagStill), 'les stagiaires voient encore ce que voyaient les règles du document');
    await fresh.loadAllRows();
    fresh.set({ persona: { kind: 'group', value: 'Stagiaires', role: 'editors' } });
    assert.equal(
      JSON.stringify(fresh.simulate().tables.get('Projets').hiddenColumns),
      JSON.stringify(['Salaire']),
      'la simulation montre le document avec les règles de la sauvegarde',
    );

    // 5. « Revenir à ces règles » applique la simulation : Grist rend de nouveau le Statut aux stagiaires.
    fresh.state.saveNote = 'Retour avant le Statut';
    await createActions({ store: fresh, port, windows }).actions.apply(true);
    const after = (await lab.records(stag, doc, 'Projets')).json.records[0].fields;
    assert.ok('Statut' in after, 'le Statut est revenu');
    assert.ok(!('Salaire' in after), 'le Salaire reste caché');
    const last = createStore(port);
    await last.load();
    const names = backupsOf(last.storage.items).map(s => s.name);
    assert.equal(names[0], 'Retour avant le Statut', 'le retour a lui-même laissé une sauvegarde décrite');
    assert.match(
      recordedChanges(backupsOf(last.storage.items)[0].content)[0].text,
      /^Revenir aux règles de la sauvegarde « Sans description »/,
    );

    // 6. La toute première sauvegarde date d'avant la table des sauvegardes (donc d'avant sa réserve) : y revenir ne rouvre pas la table aux éditeurs.
    const lastStore = createStore(port);
    await lastStore.load();
    const oldest = backupsOf(lastStore.storage.items).at(-1);
    assert.equal(oldest.name, 'Cacher le salaire aux stagiaires');
    await createActions({ store: lastStore, port, windows }).actions.simulateBackup(oldest);
    assert.equal(
      lastStore.impact().entries.filter(e => e.kind === 'opens' && /PermissionsPlus/.test(JSON.stringify(e))).length,
      0,
      "l'impact n'annonce pas l'ouverture de la table des sauvegardes",
    );
    await createActions({ store: lastStore, port, windows }).actions.apply(true);
    const afterFirst = (await lab.records(stag, doc, 'Projets')).json.records[0].fields;
    assert.ok('Salaire' in afterFirst && 'Statut' in afterFirst, "les règles d'avant sont revenues : tout est de nouveau visible");
    const asStag = await lab.records(stag, doc, STORAGE_TABLE);
    assert.ok(
      asStag.status >= 400 || asStag.json.records.length === 0,
      `la table des sauvegardes reste fermée aux éditeurs (${asStag.status})`,
    );
  },
);
