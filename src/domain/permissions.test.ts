import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from './seed';
import {
  canCreateDa,
  canDecideQuarantine,
  canReceiveGoods,
  getAllowedIaSubTabs,
  getAllowedNavTabs,
  getAllowedStockSubTabs,
  getWorkspaceTitleForUser,
  resolveActiveTabForUser,
} from './permissions';

test('DEMANDEUR sees only Demandeur workspace tabs and cannot access Pro-formas, Factures, Emails, or Admin', () => {
  const state = createSeedState();
  const demandeur = state.utilisateurs.find((u) => u.id === 'u-dem1')!;
  const tabs = getAllowedNavTabs(state, demandeur);

  assert.deepEqual(tabs, ['dashboard', 'demandes', 'stock', 'ia']);
  assert.deepEqual(getAllowedStockSubTabs(state, demandeur), ['distributions', 'stock']);
  assert.deepEqual(getAllowedIaSubTabs(state, demandeur), ['assistant']);
  assert.equal(resolveActiveTabForUser(state, demandeur, 'factures'), 'dashboard');
  assert.equal(getWorkspaceTitleForUser(state, demandeur), 'Espace Demandeur');
});

test('COMPTABLE sees Factures, Emails, and accounting AI tools without warehouse or DA clutter', () => {
  const state = createSeedState();
  const comptable = state.utilisateurs.find((u) => u.id === 'u-compta')!;
  const tabs = getAllowedNavTabs(state, comptable);

  assert.deepEqual(tabs, ['dashboard', 'factures', 'emails', 'ia']);
  assert.deepEqual(getAllowedIaSubTabs(state, comptable), ['extraction', 'tabulaire', 'email']);
  assert.equal(canCreateDa(state, comptable), false);
});

test('CONTROLEUR_QUALITE focuses on Réceptions & Qualité and Stock without warehouse intake form', () => {
  const state = createSeedState();
  const qc = state.utilisateurs.find((u) => u.id === 'u-qc')!;

  assert.deepEqual(getAllowedNavTabs(state, qc), ['dashboard', 'receptions', 'stock']);
  assert.deepEqual(getAllowedStockSubTabs(state, qc), ['stock']);
  assert.equal(canReceiveGoods(state, qc), false);
  assert.equal(canDecideQuarantine(state, qc), true);
});

test('MAGASINIER can receive goods, manage stock/inventories, and use warehouse AI tools', () => {
  const state = createSeedState();
  const mag = state.utilisateurs.find((u) => u.id === 'u-mag1')!;

  assert.deepEqual(getAllowedNavTabs(state, mag), ['dashboard', 'demandes', 'receptions', 'stock', 'ia']);
  assert.deepEqual(getAllowedStockSubTabs(state, mag), ['distributions', 'stock', 'inventaires']);
  assert.deepEqual(getAllowedIaSubTabs(state, mag), ['assistant', 'extraction', 'reappro']);
  assert.equal(canReceiveGoods(state, mag), true);
  assert.equal(canDecideQuarantine(state, mag), false);
});

test('Active delegation dynamically expands workspace tabs and title', () => {
  const state = createSeedState();
  const demandeur = state.utilisateurs.find((u) => u.id === 'u-dem1')!;
  state.delegations.push({
    id: 'DEL-1',
    delegantId: 'u-chef1',
    delegataireId: 'u-dem1',
    role: 'CHEF_SERVICE',
    departementId: 'DEP-1',
    dateDebut: '2026-12-01',
    dateFin: '2026-12-31',
    revoquee: false,
  });

  const tabs = getAllowedNavTabs(state, demandeur);
  assert.ok(tabs.includes('proformas'));
  assert.ok(getWorkspaceTitleForUser(state, demandeur).includes('délégation Chef de service'));
});
