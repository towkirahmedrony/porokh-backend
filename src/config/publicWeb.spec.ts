import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_PUBLIC_WEB_URL, publicWebUrl } from './publicWeb';

test('the production website origin is the default', () => {
  assert.equal(DEFAULT_PUBLIC_WEB_URL, 'https://porokh.pages.dev');
  assert.equal(publicWebUrl(''), 'https://porokh.pages.dev');
  assert.equal(publicWebUrl(undefined), 'https://porokh.pages.dev');
});

test('an explicit https deployment override is used', () => {
  assert.equal(publicWebUrl('https://staging.porokh.pages.dev/'), 'https://staging.porokh.pages.dev');
  assert.equal(publicWebUrl('https://staging.porokh.pages.dev/path'), 'https://staging.porokh.pages.dev');
});

test('a local development override remains possible', () => {
  assert.equal(publicWebUrl('http://localhost:5173'), 'http://localhost:5173');
});

test('invalid or insecure overrides fall back to production', () => {
  assert.equal(publicWebUrl('not-a-url'), 'https://porokh.pages.dev');
  assert.equal(publicWebUrl('http://example.com'), 'https://porokh.pages.dev');
  assert.equal(publicWebUrl('ftp://example.com'), 'https://porokh.pages.dev');
});
