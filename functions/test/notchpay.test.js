'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { signatureValide, statutDbMeet, verifierDemande, adresseRetour } = require('../notchpay');

test('signature du webhook', () => {
  const corps = '{"type":"payment.complete","data":{"reference":"trx.1"}}';
  const sig = crypto.createHmac('sha256', 'secret').update(corps).digest('hex');
  assert.equal(signatureValide(corps, sig, 'secret'), true);
  assert.equal(signatureValide(corps, sig, 'autre'), false);
  assert.equal(signatureValide(corps + ' ', sig, 'secret'), false);
  assert.equal(signatureValide(corps, 'zz', 'secret'), false);
  assert.equal(signatureValide(corps, sig, ''), false);
});

test('statuts', () => {
  assert.equal(statutDbMeet('complete'), 'valide');
  assert.equal(statutDbMeet('failed'), 'echoue');
  assert.equal(statutDbMeet('expired'), 'echoue');
  assert.equal(statutDbMeet('pending'), 'en_attente');
});

test('contrôle de la demande', () => {
  assert.equal(verifierDemande({ montant: 5000, caisse: 'secours' }, ['secours']), null);
  assert.match(verifierDemande({ montant: 50, caisse: 'secours' }, ['secours']), /Montant/);
  assert.match(verifierDemande({ montant: 5000, caisse: 'pirate' }, ['secours']), /Caisse/);
  assert.match(verifierDemande({ montant: 5000, caisse: 'secours', telephone: 'abc' }, ['secours']), /téléphone/);
});

test('adresse de retour limitée à l’application', () => {
  const ok = ['https://ledilan.github.io/db-meet/'];
  assert.equal(adresseRetour('https://ledilan.github.io/db-meet/#/paiements', ok), 'https://ledilan.github.io/db-meet/#/paiements');
  assert.equal(adresseRetour('https://pirate.example/', ok), ok[0]);
  assert.equal(adresseRetour('javascript:alert(1)', ok), ok[0]);
});
