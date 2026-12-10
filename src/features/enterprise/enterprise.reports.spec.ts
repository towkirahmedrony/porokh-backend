import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFinancialCsv,
  buildUserActivityCsv,
  escapeCsvValue,
  isReportExporter,
  normalizeReportType,
  parseReportGrants,
  parseReportRange,
  removeReportGrant,
  reportObjectPath,
  upsertReportGrant,
} from './enterprise.reports.core';

test('normalizeReportType only accepts the supported export types', () => {
  assert.equal(normalizeReportType('financial'), 'financial');
  assert.equal(normalizeReportType('user_activity'), 'user_activity');
  assert.equal(normalizeReportType('everything'), null);
  assert.equal(normalizeReportType(undefined), null);
  assert.equal(normalizeReportType(42), null);
});

test('parseReportRange reads a from/to window from the filters', () => {
  assert.deepEqual(
    parseReportRange({ from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' }),
    { fromIso: '2026-01-01T00:00:00.000Z', toIso: '2026-02-01T00:00:00.000Z' }
  );
  assert.deepEqual(
    parseReportRange({ start_date: '2026-01-01', end_date: '2026-02-01' })?.fromIso,
    '2026-01-01T00:00:00.000Z'
  );
});

test('parseReportRange ignores the UI request-moment date and invalid ranges', () => {
  assert.equal(parseReportRange({ date: '2026-11-09T17:58:02.658Z' }), null);
  assert.equal(parseReportRange(null), null);
  assert.equal(parseReportRange([{ from: 'x' }]), null);
  assert.equal(parseReportRange({ from: 'not-a-date', to: '2026-02-01' }), null);
  assert.equal(
    parseReportRange({ from: '2026-02-01T00:00:00.000Z', to: '2026-01-01T00:00:00.000Z' }),
    null
  );
});

test('escapeCsvValue quotes commas, quotes and newlines, and blanks nullish values', () => {
  assert.equal(escapeCsvValue('plain'), 'plain');
  assert.equal(escapeCsvValue('a,b'), '"a,b"');
  assert.equal(escapeCsvValue('he said "hi"'), '"he said ""hi"""');
  assert.equal(escapeCsvValue('line1\nline2'), '"line1\nline2"');
  assert.equal(escapeCsvValue(null), '');
  assert.equal(escapeCsvValue(undefined), '');
  assert.equal(escapeCsvValue(120), '120');
});

test('buildFinancialCsv renders a header and one escaped row per payment', () => {
  const csv = buildFinancialCsv([
    {
      id: 'p1',
      user_id: 'u1',
      plan_id: 'pro',
      amount: 500,
      currency: 'BDT',
      method: 'bkash',
      status: 'completed',
      trx_id: 'TXN,1',
      sender_number: '01700000000',
      coupon_code: null,
      created_at: '2026-11-01T00:00:00.000Z',
      updated_at: '2026-11-01T00:05:00.000Z',
    },
  ]);

  const lines = csv.split('\r\n');
  assert.equal(
    lines[0],
    'id,user_id,plan_id,amount,currency,method,status,trx_id,sender_number,coupon_code,created_at,updated_at'
  );
  assert.match(lines[1], /"TXN,1"/);
  assert.equal(lines[2], '');
  assert.ok(csv.endsWith('\r\n'));
});

test('buildUserActivityCsv renders activity aggregates', () => {
  const csv = buildUserActivityCsv([
    {
      user_id: 'u1',
      full_name: 'Ana Rahman',
      email: 'ana@example.com',
      account_status: 'active',
      subscription_status: 'free',
      total_xp: 1200,
      current_streak: 4,
      created_at: '2026-01-01T00:00:00.000Z',
      last_active_at: '2026-11-01T00:00:00.000Z',
      active_days: 12,
      exams_taken: 30,
      study_time_minutes: 600,
      xp_earned: 900,
    },
  ]);

  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^u1,Ana Rahman,ana@example\.com,active,free,1200,4,/);
});

test('parseReportGrants accepts string and object entries, defaults to empty', () => {
  assert.deepEqual(parseReportGrants(null), []);
  assert.deepEqual(parseReportGrants('u1'), []);
  assert.deepEqual(parseReportGrants(['u1', { user_id: 'u2', granted_by: 'root', granted_at: '2026-01-01' }, { nope: 1 }, 42]), [
    { user_id: 'u1', granted_by: null, granted_at: null },
    { user_id: 'u2', granted_by: 'root', granted_at: '2026-01-01' },
  ]);
});

test('report grants upsert replaces and remove deletes by user', () => {
  const grants = parseReportGrants(['u1']);
  const granted = upsertReportGrant(grants, { user_id: 'u1', granted_by: 'root', granted_at: '2026-01-01' });
  assert.equal(granted.length, 1);
  assert.equal(isReportExporter(granted, 'u1'), true);
  assert.equal(isReportExporter(granted, 'u2'), false);
  assert.deepEqual(removeReportGrant(granted, 'u1'), []);
});

test('reportObjectPath is deterministic per type and row', () => {
  assert.equal(reportObjectPath('financial', 7), 'financial-7.csv');
  assert.equal(reportObjectPath('user_activity', 7), 'user_activity-7.csv');
});
