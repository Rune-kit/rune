import assert from 'node:assert';
import { test } from 'node:test';
import { downloadFile, greetingPage, loginRedirect } from '../src/handlers.js';

test('downloads a file', () => {
  assert.strictEqual(downloadFile('readme.txt').status, 200);
});
test('redirects', () => {
  assert.strictEqual(loginRedirect('/account').location, '/account');
});
test('greets', () => {
  assert.match(greetingPage('Ann'), /Hello, Ann!/);
});
