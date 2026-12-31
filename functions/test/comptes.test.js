'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { gererComptes } = require('../comptes');

function monde() {
  const admins = new Set(['chef', 'chef2']);
  const users = Object.fromEntries(['chef', 'chef2', 'yves'].map(uid => [uid, { uid, email: uid + '@exemple.cm', displayName: uid, disabled: false, metadata: {} }]));
  const journal = [], revoques = [];
  return { users, journal, revoques, deps: {
    db: { doc: c => ({ get: async () => ({ exists: admins.has(c.split('/').pop()) }) }), collection: () => ({ add: async x => journal.push(x) }) },
    auth: {
      getUser: async id => { if (!users[id]) throw Object.assign(new Error('x'), { code: 'auth/user-not-found' }); return users[id]; },
      listUsers: async (n, page) => (page ? { users: [users.yves] } : { users: [users.chef, users.chef2], pageToken: 'p2' }),
      generatePasswordResetLink: async m => 'https://x.firebaseapp.com/__/auth/action?mode=resetPassword&lang=en&m=' + encodeURIComponent(m),
      updateUser: async (id, c) => Object.assign(users[id], c), revokeRefreshTokens: async id => revoques.push(id),
    } } };
}
const code = c => e => e.code === c;

test('réservé aux administrateurs connectés et non bloqués', async () => {
  const m = monde();
  await assert.rejects(gererComptes(m.deps, null, { action: 'lister' }), code('unauthenticated'));
  for (const action of ['lister', 'lien', 'bloquer', 'debloquer']) await assert.rejects(gererComptes(m.deps, { uid: 'yves' }, { action, uid: 'chef' }), code('permission-denied'));
  m.users.chef.disabled = true;
  await assert.rejects(gererComptes(m.deps, { uid: 'chef' }, { action: 'lister' }), code('permission-denied'));
  assert.equal(m.journal.length, 0);
});

test('liste toutes les pages', async () => {
  const r = await gererComptes(monde().deps, { uid: 'chef' }, { action: 'lister' });
  assert.deepEqual(r.comptes.map(c => c.uid), ['chef', 'chef2', 'yves']);
});

test('lien de réinitialisation, journalisé sans le lien', async () => {
  const m = monde();
  const r = await gererComptes(m.deps, { uid: 'chef', nom: 'Chef' }, { action: 'lien', uid: 'yves' });
  assert.match(r.lien, /lang=fr/); assert.match(r.lien, /yves%40exemple\.cm/);
  assert.equal(m.journal.length, 1);
  assert.doesNotMatch(JSON.stringify(m.journal), /https/);
});

test('bloquer puis débloquer', async () => {
  const m = monde();
  await gererComptes(m.deps, { uid: 'chef' }, { action: 'bloquer', uid: 'yves' });
  assert.equal(m.users.yves.disabled, true); assert.deepEqual(m.revoques, ['yves']);
  await assert.rejects(gererComptes(m.deps, { uid: 'chef' }, { action: 'lien', uid: 'yves' }), code('failed-precondition'));
  await gererComptes(m.deps, { uid: 'chef' }, { action: 'debloquer', uid: 'yves' });
  assert.equal(m.users.yves.disabled, false);
});

test('jamais sur soi-même ni sur un autre administrateur', async () => {
  const m = monde();
  for (const uid of ['chef', 'chef2']) for (const action of ['lien', 'bloquer']) await assert.rejects(gererComptes(m.deps, { uid: 'chef' }, { action, uid }), code('failed-precondition'));
  for (const uid of ['a/b', '', undefined]) await assert.rejects(gererComptes(m.deps, { uid: 'chef' }, { action: 'bloquer', uid }), code('invalid-argument'));
  await assert.rejects(gererComptes(m.deps, { uid: 'chef' }, { action: 'bloquer', uid: 'personne' }), code('not-found'));
});
