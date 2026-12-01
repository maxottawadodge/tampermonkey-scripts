import assert from 'node:assert/strict';
import test from 'node:test';
import { hashPassword, verifyPassword } from '../src/index.js';

test('password hashes verify only for the right password and are salted', async () => {
    const stored = await hashPassword('correct horse battery');
    assert.equal(await verifyPassword('correct horse battery', stored), true);
    assert.equal(await verifyPassword('wrong password', stored), false);
    assert.notEqual(stored, await hashPassword('correct horse battery'));
});
