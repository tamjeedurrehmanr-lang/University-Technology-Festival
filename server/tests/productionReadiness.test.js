import test from 'node:test';
import assert from 'node:assert/strict';
import { isTransactionCapableTopology } from '../src/config/database.js';

test('production transaction topology accepts replica sets and mongos only', () => {
  assert.equal(isTransactionCapableTopology({ setName: 'utf-rs' }), true);
  assert.equal(isTransactionCapableTopology({ msg: 'isdbgrid' }), true);
  assert.equal(isTransactionCapableTopology({ isWritablePrimary: true }), false);
  assert.equal(isTransactionCapableTopology(null), false);
});
