import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';

test('authentication throttling excludes current-user lookups but limits login attempts', async (t) => {
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/api/auth`;

  const currentUserResponses = await Promise.all(
    Array.from({ length: 35 }, () => fetch(`${baseUrl}/me`))
  );
  assert.ok(currentUserResponses.every((response) => response.status === 401));

  const loginResponses = [];
  for (let attempt = 0; attempt < 31; attempt += 1) {
    loginResponses.push(await fetch(`${baseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    }));
  }
  assert.ok(loginResponses.slice(0, 30).every((response) => response.status === 400));
  assert.equal(loginResponses[30].status, 429);

  const registrationResponse = await fetch(`${baseUrl}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(registrationResponse.status, 429);
});
