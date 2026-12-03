// Les échelles d'un graphique comme Plotly (donc Grist 1.7) les choisit : les valeurs ci-dessous sont celles mesurées dans un vrai Grist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { paddedRange, tickFormat, tickStep, tickText, valueAxis } from '../js/app/views/chart-scale.js';

const texts = axis => axis.ticks.map(t => t.text);

test('barres de 0 à 25 000 sur 801 pixels : pas de 5 000, « 5k », étendue jusqu’à 26 316 (la plus haute barre à 95 %)', () => {
  const axis = valueAxis(0, 25000, 801, { zero: true });
  assert.deepEqual(texts(axis), ['0', '5k', '10k', '15k', '20k', '25k']);
  assert.equal(Math.round(axis.range[1]), 26316);
  assert.equal(axis.range[0], 0);
});

test('les graduations sont des multiples de 2, 5 ou 10 puissances de dix, une par 80 pixels au plus', () => {
  assert.equal(tickStep(0, 26316, 801), 5000);
  assert.equal(tickStep(0, 100, 400), 20);
  assert.equal(tickStep(0, 1, 400), 0.2);
});

test('sous 10 000 les nombres sont écrits en entier, au-delà le milliers devient « k » et le million « M »', () => {
  assert.deepEqual(texts(valueAxis(0, 8000, 400, { zero: true })), ['0', '2000', '4000', '6000', '8000']);
  assert.deepEqual(texts(valueAxis(0, 1500000, 400, { zero: true })), ['0', '0.5M', '1M', '1.5M']);
  assert.equal(tickText(2500, tickFormat(0, 30000, 2500)), '2.5k');
  assert.equal(tickText(-5000, tickFormat(-10000, 10000, 5000)), '−5k');
});

test('les courbes gardent une marge de chaque côté, un seul point élargit à ±1, une aire part de zéro', () => {
  const [lo, hi] = paddedRange(1500, 25000);
  assert.ok(lo < 1500 && hi > 25000);
  assert.deepEqual(paddedRange(5, 5), [4, 6]);
  assert.deepEqual(paddedRange(0, 5, { zero: true })[0], 0);
});
