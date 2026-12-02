import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resetTokenFromHash } from '../src/js/password-reset.js';

test('токен з адреси account.html#reset=<токен>', () => {
  assert.equal(resetTokenFromHash('#reset=Ab_c-123'), 'Ab_c-123');
  assert.equal(resetTokenFromHash('#reset='), null);
  assert.equal(resetTokenFromHash('#forgot'), null);
  assert.equal(resetTokenFromHash(''), null);
  assert.equal(resetTokenFromHash('#reset=abc<script>'), null, 'лише символи base64url');
});
