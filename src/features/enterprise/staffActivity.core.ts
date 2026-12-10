// Pure aggregation + suspicious-activity detection over staff_activity_logs.
//
// The monitoring tab reads logs through here so the rules for flagging a
// staff account are unit-testable without a database (see
// staffActivity.spec.ts). Thresholds are deliberately simple counts over
// rolling windows; they produce review hints, never automatic punishments.

export interface StaffActivityLog {
  user_id: string | null;
  staff_email: string | null;
  staff_role: string | null;
  event_type: string;
  page_path: string | null;
  action: string | null;
  outcome: string;
  failure_reason: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface SuspiciousFlag {
  kind:
    | 'failed_login_burst'
    | 'denied_burst'
    | 'multiple_ips'
    | 'new_ip'
    | 'off_hours';
  detail: string;
  at: string | null;
}

export interface StaffSummary {
  user_id: string | null;
  email: string | null;
  role: string | null;
  logins: number;
  failed_logins: number;
  page_views: number;
  actions: number;
  denied: number;
  distinct_ips: string[];
  distinct_pages: number;
  top_pages: Array<{ path: string; count: number }>;
  last_seen_at: string | null;
  last_page: string | null;
  flags: SuspiciousFlag[];
}

export interface FailedLoginSummary {
  email: string | null;
  user_id: string | null;
  count: number;
  count_last_24h: number;
  distinct_ips: number;
  last_at: string | null;
  last_reason: string | null;
}

export interface StaffActivityTotals {
  events: number;
  logins: number;
  failed_logins: number;
  page_views: number;
  actions: number;
  denied: number;
  active_staff: number;
}

export interface StaffActivitySummary {
  totals: StaffActivityTotals;
  staff: StaffSummary[];
  failed_by_email: FailedLoginSummary[];
  suspicious: Array<{ user_id: string | null; email: string | null; role: string | null } & SuspiciousFlag>;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const timeOf = (log: StaffActivityLog): number => {
  const t = Date.parse(log.created_at);
  return Number.isFinite(t) ? t : 0;
};

/** Count events in any rolling 1-hour window; returns the densest window size. */
const maxInHourWindow = (times: number[]): { count: number; at: number | null } => {
  if (times.length === 0) return { count: 0, at: null };
  const sorted = [...times].sort((a, b) => a - b);
  let best = 1;
  let bestAt = sorted[0];
  let left = 0;
  for (let right = 0; right < sorted.length; right += 1) {
    while (sorted[right] - sorted[left] > HOUR_MS) left += 1;
    const size = right - left + 1;
    if (size > best) {
      best = size;
      bestAt = sorted[right];
    }
  }
  return { count: best, at: bestAt };
};

const dhakaHour = (epochMs: number): number => {
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(epochMs));
  return Number.parseInt(hour, 10) || 0;
};

const iso = (epochMs: number | null): string | null =>
  epochMs == null ? null : new Date(epochMs).toISOString();

interface StaffAccumulator {
  userId: string | null;
  email: string | null;
  role: string | null;
  logins: number;
  failedLogins: number;
  pageViews: number;
  actions: number;
  denied: number;
  ips: Set<string>;
  ipsLast24h: Set<string>;
  loginIps: Map<string, number>;
  pages: Map<string, number>;
  lastSeenAt: number | null;
  lastPage: string | null;
  failedTimes: number[];
  deniedTimes: number[];
  offHoursCount: number;
  offHoursFirstAt: number | null;
}

export const summarizeStaffActivity = (
  logs: StaffActivityLog[],
  now: Date = new Date(),
): StaffActivitySummary => {
  const nowMs = now.getTime();
  const byKey = new Map<string, StaffAccumulator>();
  const failedByEmail = new Map<string, FailedLoginSummary>();
  let logins = 0;
  let failedLogins = 0;
  let pageViews = 0;
  let actions = 0;
  let denied = 0;

  const accFor = (log: StaffActivityLog): StaffAccumulator => {
    const key = log.user_id ?? `email:${(log.staff_email ?? '').toLowerCase()}`;
    let acc = byKey.get(key);
    if (!acc) {
      acc = {
        userId: log.user_id,
        email: log.staff_email,
        role: log.staff_role,
        logins: 0,
        failedLogins: 0,
        pageViews: 0,
        actions: 0,
        denied: 0,
        ips: new Set(),
        ipsLast24h: new Set(),
        loginIps: new Map(),
        pages: new Map(),
        lastSeenAt: null,
        lastPage: null,
        failedTimes: [],
        deniedTimes: [],
        offHoursCount: 0,
        offHoursFirstAt: null,
      };
      byKey.set(key, acc);
    }
    if (log.staff_email) acc.email = log.staff_email;
    if (log.staff_role) acc.role = log.staff_role;
    return acc;
  };

  for (const log of logs) {
    const at = timeOf(log);
    const acc = accFor(log);
    if (acc.lastSeenAt == null || at >= acc.lastSeenAt) {
      acc.lastSeenAt = at;
      if (log.page_path) acc.lastPage = log.page_path;
    }
    if (log.ip_address) {
      acc.ips.add(log.ip_address);
      if (nowMs - at <= DAY_MS) acc.ipsLast24h.add(log.ip_address);
    }
    const hour = dhakaHour(at);
    if (hour < 5) {
      acc.offHoursCount += 1;
      if (acc.offHoursFirstAt == null || at < acc.offHoursFirstAt) acc.offHoursFirstAt = at;
    }

    switch (log.event_type) {
      case 'login_success': {
        logins += 1;
        acc.logins += 1;
        if (log.ip_address) {
          acc.loginIps.set(log.ip_address, (acc.loginIps.get(log.ip_address) ?? 0) + 1);
        }
        break;
      }
      case 'login_failed': {
        failedLogins += 1;
        acc.failedLogins += 1;
        acc.failedTimes.push(at);
        const emailKey = (log.staff_email ?? '').toLowerCase() || log.user_id || '(unknown)';
        let row = failedByEmail.get(emailKey);
        if (!row) {
          row = {
            email: log.staff_email,
            user_id: log.user_id,
            count: 0,
            count_last_24h: 0,
            distinct_ips: 0,
            last_at: null,
            last_reason: null,
          };
          failedByEmail.set(emailKey, row);
        }
        row.count += 1;
        if (nowMs - at <= DAY_MS) row.count_last_24h += 1;
        if (log.staff_email) row.email = log.staff_email;
        if (log.user_id) row.user_id = log.user_id;
        if (row.last_at == null || at >= Date.parse(row.last_at)) {
          row.last_at = log.created_at;
          row.last_reason = log.failure_reason;
        }
        break;
      }
      case 'page_view': {
        pageViews += 1;
        acc.pageViews += 1;
        if (log.page_path) {
          acc.pages.set(log.page_path, (acc.pages.get(log.page_path) ?? 0) + 1);
        }
        break;
      }
      case 'action': {
        actions += 1;
        acc.actions += 1;
        break;
      }
      case 'permission_denied': {
        denied += 1;
        acc.denied += 1;
        acc.deniedTimes.push(at);
        break;
      }
      default:
        break;
    }
  }

  // Distinct IPs per failed-email row needs a second pass over failed logs
  // grouped by the same key used above.
  const failedIps = new Map<string, Set<string>>();
  for (const log of logs) {
    if (log.event_type !== 'login_failed' || !log.ip_address) continue;
    const emailKey = (log.staff_email ?? '').toLowerCase() || log.user_id || '(unknown)';
    const set = failedIps.get(emailKey) ?? new Set<string>();
    set.add(log.ip_address);
    failedIps.set(emailKey, set);
  }
  for (const [key, row] of failedByEmail) {
    row.distinct_ips = failedIps.get(key)?.size ?? 0;
  }

  const staff: StaffSummary[] = [];
  const suspicious: StaffActivitySummary['suspicious'] = [];

  for (const acc of byKey.values()) {
    const flags: SuspiciousFlag[] = [];

    const failedBurst = maxInHourWindow(acc.failedTimes);
    if (failedBurst.count >= 5) {
      flags.push({
        kind: 'failed_login_burst',
        detail: `${failedBurst.count} failed logins within one hour`,
        at: iso(failedBurst.at),
      });
    }
    const deniedBurst = maxInHourWindow(acc.deniedTimes);
    if (deniedBurst.count >= 10) {
      flags.push({
        kind: 'denied_burst',
        detail: `${deniedBurst.count} permission-denied events within one hour`,
        at: iso(deniedBurst.at),
      });
    }
    if (acc.ipsLast24h.size >= 3) {
      flags.push({
        kind: 'multiple_ips',
        detail: `Active from ${acc.ipsLast24h.size} different IPs in the last 24 hours`,
        at: null,
      });
    }
    if (acc.loginIps.size >= 2) {
      const sortedIps = [...acc.loginIps.entries()].sort((a, b) => b[1] - a[1]);
      const [mainIp, mainCount] = sortedIps[0];
      const rare = sortedIps.find(([, count]) => count < mainCount);
      if (rare) {
        flags.push({
          kind: 'new_ip',
          detail: `Usually logs in from ${mainIp}, also seen from ${rare[0]}`,
          at: null,
        });
      }
    }
    if (acc.offHoursCount > 0) {
      flags.push({
        kind: 'off_hours',
        detail: `${acc.offHoursCount} event(s) between 12am-5am (Asia/Dhaka)`,
        at: iso(acc.offHoursFirstAt),
      });
    }

    const topPages = [...acc.pages.entries()]
      .map(([path, count]) => ({ path, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    staff.push({
      user_id: acc.userId,
      email: acc.email,
      role: acc.role,
      logins: acc.logins,
      failed_logins: acc.failedLogins,
      page_views: acc.pageViews,
      actions: acc.actions,
      denied: acc.denied,
      distinct_ips: [...acc.ips],
      distinct_pages: acc.pages.size,
      top_pages: topPages,
      last_seen_at: iso(acc.lastSeenAt),
      last_page: acc.lastPage,
      flags,
    });

    for (const flag of flags) {
      suspicious.push({ user_id: acc.userId, email: acc.email, role: acc.role, ...flag });
    }
  }

  staff.sort((a, b) => {
    const at = a.last_seen_at ? Date.parse(a.last_seen_at) : 0;
    const bt = b.last_seen_at ? Date.parse(b.last_seen_at) : 0;
    return bt - at;
  });

  const failedByEmailList = [...failedByEmail.values()]
    .sort((a, b) => b.count_last_24h - a.count_last_24h || b.count - a.count);

  return {
    totals: {
      events: logs.length,
      logins,
      failed_logins: failedLogins,
      page_views: pageViews,
      actions,
      denied,
      active_staff: staff.filter((s) => s.user_id).length,
    },
    staff,
    failed_by_email: failedByEmailList,
    suspicious,
  };
};
