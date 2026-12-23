import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidIban, parseIban, normalizeIban, formatIban } from '../src/utils/iban.js';

test('normalize and format an IBAN', () => {
  assert.equal(normalizeIban('fr76 3000-6000 0112 3456 7890 189'), 'FR7630006000011234567890189');
  assert.equal(formatIban('FR7630006000011234567890189'), 'FR76 3000 6000 0112 3456 7890 189');
});

test('accepts a valid French IBAN and extracts its parts', () => {
  const info = parseIban('FR76 3000 4000 0312 3456 7890 143', 'fr');
  assert.equal(info.status, 'valid');
  assert.equal(info.country, 'FR');
  assert.equal(info.bankCode, '30004');
  assert.equal(info.branchCode, '00003');
  assert.equal(info.ribKey, '43');
  assert.equal(info.bankName, 'BNP Paribas');
});

test('rejects a French IBAN with a wrong check key', () => {
  assert.equal(isValidIban('FR7630006000011234567890188'), false);
  const info = parseIban('FR7630006000011234567890188', 'fr');
  assert.equal(info.status, 'invalid');
  assert.equal(info.valid, false);
});

test('flags an IBAN that is still being typed as incomplete', () => {
  const info = parseIban('FR76 3000', 'fr');
  assert.equal(info.status, 'incomplete');
  assert.equal(info.valid, false);
});

test('returns a neutral bank name when the French bank code is unknown', () => {
  const info = parseIban('FR7630006000011234567890189', 'fr');
  assert.equal(info.status, 'valid');
  assert.equal(info.bankCode, '30006');
  assert.equal(info.bankName, null);
});

test('recognises a Finvex generated IBAN', () => {
  const info = parseIban('FR7630006012340000000000184', 'fr');
  assert.equal(info.status, 'valid');
  assert.equal(info.bankCode, '30006');
  assert.equal(info.branchCode, '01234');
  assert.equal(info.bankName, 'Finvex Bank');
});

test('handles non-French IBANs without a bank table', () => {
  const info = parseIban('DE89370400440532013000', 'fr');
  assert.equal(info.status, 'valid');
  assert.equal(info.country, 'DE');
  assert.equal(info.bankName, null);
  assert.equal(info.bankCode, null);
});
