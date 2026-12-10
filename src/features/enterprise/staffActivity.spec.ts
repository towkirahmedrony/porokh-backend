import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  summarizeStaffActivity,
  type StaffActivityLog,
} from './staffActivity.core.ts';

const base = (over: Partial<StaffActivityLog>): StaffActivityLog => ({
  user_id: 'user-1',
  staff_email: 'mod@example.com',
  staff_role: 'moderator',
  event_type: 'page_view',
  page_path: '/content',
  action: null,
  outcome: 'success',
  failure_reason: null,
  ip_address: '203.0.113.10',
  created_at: '2026-12-10T10:00:00.000Z',
  ...over,
});

const NOW = new Date('2026-12-10T12:00:00.000Z');

describe('summarizeStaffActivity', () => {
  test('empty log gives zero totals', () => {
    const s = summarizeStaffActivity([], NOW);
    assert.equal(s.totals.events, 0);
    assert.equal(s.totals.active_staff, 0);
    assert.deepEqual(s.staff, []);
  });

  test('counts per staff member and top pages', () => {
    const s = summarizeStaffActivity([
      base({ event_type: 'login_success', page_path: null }),
      base({ page_path: '/content' }),
      base({ page_path: '/content', created_at: '2026-12-10T10:05:00.000Z' }),
      base({ page_path: '/community', created_at: '2026-12-10T10:06:00.000Z' }),
      base({ event_type: 'action', action: 'POST /questions', page_path: null }),
    ], NOW);
    assert.equal(s.totals.logins, 1);
    assert.equal(s.totals.page_views, 3);
    assert.equal(s.totals.actions, 1);
    assert.equal(s.staff.length, 1);
    assert.equal(s.staff[0].distinct_pages, 2);
    assert.deepEqual(s.staff[0].top_pages[0], { path: '/content', count: 2 });
    assert.equal(s.staff[0].email, 'mod@example.com');
  });

  test('5 failed logins within an hour flag a burst and rank by email', () => {
    const logs = Array.from({ length: 5 }, (_, i) =>
      base({
        event_type: 'login_failed',
        outcome: 'failed',
        failure_reason: 'invalid_credentials',
        page_path: null,
        created_at: `2026-12-10T09:0${i}:00.000Z`,
        ip_address: `203.0.113.${20 + i}`,
      }),
    );
    const s = summarizeStaffActivity(logs, NOW);
    assert.equal(s.totals.failed_logins, 5);
    assert.equal(s.failed_by_email[0].email, 'mod@example.com');
    assert.equal(s.failed_by_email[0].count_last_24h, 5);
    assert.equal(s.failed_by_email[0].distinct_ips, 5);
    assert.ok(s.staff[0].flags.some((f) => f.kind === 'failed_login_burst'));
    assert.ok(s.suspicious.some((f) => f.kind === 'failed_login_burst'));
  });

  test('spread-out failures do not flag a burst', () => {
    const logs = Array.from({ length: 4 }, (_, i) =>
      base({
        event_type: 'login_failed',
        outcome: 'failed',
        page_path: null,
        created_at: `2026-12-10T0${i}:00:00.000Z`,
      }),
    );
    const s = summarizeStaffActivity(logs, NOW);
    assert.equal(s.staff[0].flags.some((f) => f.kind === 'failed_login_burst'), false);
  });

  test('10 permission denials within an hour flag a denied burst', () => {
    const logs = Array.from({ length: 10 }, (_, i) =>
      base({
        event_type: 'permission_denied',
        outcome: 'denied',
        created_at: `2026-12-10T11:0${i}:00.000Z`,
      }),
    );
    const s = summarizeStaffActivity(logs, NOW);
    assert.equal(s.totals.denied, 10);
    assert.ok(s.staff[0].flags.some((f) => f.kind === 'denied_burst'));
  });

  test('activity between midnight and 5am Dhaka time flags off-hours', () => {
    // 2026-12-09T19:30Z == 01:30 Asia/Dhaka (UTC+6)
    const s = summarizeStaffActivity([
      base({ created_at: '2026-12-09T19:30:00.000Z' }),
    ], NOW);
    assert.ok(s.staff[0].flags.some((f) => f.kind === 'off_hours'));
  });

  test('three IPs in 24h flag multiple_ips; unknown-email failures group by email', () => {
    const logs = [
      base({ ip_address: '198.51.100.1' }),
      base({ ip_address: '198.51.100.2', created_at: '2026-12-10T10:30:00.000Z' }),
      base({ ip_address: '198.51.100.3', created_at: '2026-12-10T11:00:00.000Z' }),
      base({
        user_id: null,
        staff_email: 'ghost@example.com',
        staff_role: null,
        event_type: 'login_failed',
        outcome: 'failed',
        page_path: null,
      }),
    ];
    const s = summarizeStaffActivity(logs, NOW);
    assert.ok(s.staff[0].flags.some((f) => f.kind === 'multiple_ips'));
    assert.ok(s.failed_by_email.some((f) => f.email === 'ghost@example.com'));
  });
});
