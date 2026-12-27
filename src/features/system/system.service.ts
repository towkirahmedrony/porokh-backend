import { supabase } from '../../config/supabase';
import { supabaseAdmin } from '../../config/supabaseAdmin';
import { publicWebUrl } from '../../config/publicWeb';
import { cache } from '../../lib/cache/cache';
import { publicApkUrl } from '../releases/releases.constants';
import {
  UPDATE_POLICY_KEY,
  parseUpdatePolicy,
  type UpdatePolicy,
} from './update-policy';

/** Public configuration changes only through the admin panel. */
const PUBLIC_CONTENT_TTL_SECONDS = 600;

const invalidatePublicContent = (): Promise<void> => cache.invalidateDomain('public-content');

/**
 * The canonical Storage object is the only APK the app may download. A policy
 * saved before that object existed still carries the retired Vercel path; it is
 * replaced on read so no device is sent to a page that cannot serve an APK.
 */
const RETIRED_APK_HOST = /^(?:https?:\/\/)?(?:www\.)?porokhbd\.vercel\.app(?:\/|$)/i;

const withCanonicalApkDownloadUrl = (policy: UpdatePolicy): UpdatePolicy => {
  const canonical = publicApkUrl();
  if (!canonical) return policy;
  if (policy.apk_download_url === '' || RETIRED_APK_HOST.test(policy.apk_download_url)) {
    return { ...policy, apk_download_url: canonical };
  }
  return policy;
};

const parseUpdatePolicyWithCanonicalUrl = (raw: unknown): UpdatePolicy => {
  const canonical = publicApkUrl();
  const input =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? { ...(raw as Record<string, unknown>) }
      : raw;

  if (canonical && input && typeof input === 'object' && !Array.isArray(input)) {
    const stored = (input as Record<string, unknown>).apk_download_url;
    if (typeof stored !== 'string' || stored === '' || RETIRED_APK_HOST.test(stored)) {
      (input as Record<string, unknown>).apk_download_url = canonical;
    }
  }

  return withCanonicalApkDownloadUrl(parseUpdatePolicy(input));
};

const normalizeUpdatePolicyRow = (row: any): any =>
  row?.key === UPDATE_POLICY_KEY
    ? { ...row, value: parseUpdatePolicyWithCanonicalUrl(row.value) }
    : row;

// ==========================================
// Home Grids (Dynamic Homepage Builder)
// ==========================================
export const getActiveHomeGrids = async () =>
  cache.readThrough('public-content', 'home-grids', PUBLIC_CONTENT_TTL_SECONDS, async () => {
    const { data, error } = await supabase
      .from('home_grids')
      .select('*')
      .eq('is_active', true)
      .order('serial_order', { ascending: true });

    if (error) throw error;
    return data ?? [];
  });

export const upsertHomeGrid = async (gridPayload: any) => {
  const { data, error } = await supabaseAdmin.from('home_grids').upsert(gridPayload).select().single();
  if (error) throw error;
  await invalidatePublicContent();
  return data;
};

export const deleteHomeGrid = async (id: string) => {
  const { error } = await supabaseAdmin.from('home_grids').delete().eq('id', id);
  if (error) throw error;
  await invalidatePublicContent();
  return true;
};

export const reorderHomeGrids = async (reorderPayload: { id: string, serial_order: number }[]) => {
  for (const item of reorderPayload) {
    const { error } = await supabaseAdmin.from('home_grids').update({ serial_order: item.serial_order }).eq('id', item.id);
    if(error) throw error;
  }
  await invalidatePublicContent();
  return true;
};

// ==========================================
// Global Configs & Remote Controls
// ==========================================
// Only these configuration records may be read without an admin token.
const PUBLIC_SYSTEM_CONFIG_KEYS = [
  'global_settings',
  'global_notice',
  'theme_config',
  'daily_quote',
  'xp_rules',
  UPDATE_POLICY_KEY,
] as const;

const PUBLIC_SYSTEM_CONFIG_COLUMNS =
  'key, value, maintenance_mode, maintenance_message, maintenance_message_en, is_force_update_required, min_app_version, update_redirect_url';

export const getGlobalConfigs = async () =>
  cache.readThrough('public-content', 'configs', PUBLIC_CONTENT_TTL_SECONDS, async () => {
    const { data, error } = await supabase
      .from('app_configs')
      .select(PUBLIC_SYSTEM_CONFIG_COLUMNS)
      .in('key', [...PUBLIC_SYSTEM_CONFIG_KEYS]);
    if (error) throw error;
    return (data ?? []).map(normalizeUpdatePolicyRow);
  });

export const getAppConfigByKey = async (key: string) => {
  if (!(PUBLIC_SYSTEM_CONFIG_KEYS as readonly string[]).includes(key)) {
    // Fail closed for private/administrative configuration keys.
    return null;
  }

  return cache.readThrough('public-content', `config:${key}`, PUBLIC_CONTENT_TTL_SECONDS, async () => {
    const { data, error } = await supabase
      .from('app_configs')
      .select(PUBLIC_SYSTEM_CONFIG_COLUMNS)
      .eq('key', key)
      .maybeSingle();
    if (error) throw error;
    return data ? normalizeUpdatePolicyRow(data) : null;
  });
};

export const upsertAppConfig = async (key: string, valuePayload: any) => {
  const { data, error } = await supabaseAdmin.from('app_configs').upsert({ key, ...valuePayload }, { onConflict: 'key' }).select().single();
  if (error) throw error;
  await invalidatePublicContent();
  return data;
};

export const getUpdatePolicy = async (): Promise<UpdatePolicy> => {
  const { data, error } = await supabase
    .from('app_configs')
    .select('value')
    .eq('key', UPDATE_POLICY_KEY)
    .maybeSingle();

  // A missing row is the normal state before any admin has saved a policy.
  if (error && error.code !== 'PGRST116') throw error;
  return parseUpdatePolicyWithCanonicalUrl(data?.value);
};

/**
 * Where the public build identities are published. Both documents are already
 * public and are exactly what the clients read, so nothing secret is involved.
 */
const OTA_POINTER_URL =
  'https://raw.githubusercontent.com/towkirahmedrony/porokh-ota/main/channels/production-android.json';

const VERSION_STATUS_TTL_MS = 30_000;

let versionStatusCache: { at: number; value: VersionStatus } | null = null;

export type VersionStatus = {
  website: { version: string; buildId: string | null; builtAt: string | null } | null;
  ota: {
    version: string;
    minNativeVersion: string | null;
    publishedAt: string | null;
  } | null;
  /** Whether the configured APK URL actually serves an APK, not a web page. */
  apkDownload: {
    url: string;
    ok: boolean;
    contentType: string | null;
  } | null;
  policy: UpdatePolicy;
};

const fetchJson = async (url: string): Promise<unknown> => {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'porokh-backend',
    },
    signal: AbortSignal.timeout(4_000),
  });
  if (!response.ok) return null;
  return (await response.json()) as unknown;
};

const str = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

/**
 * The semver of the build currently released to production. The APK versionName
 * is synced from the same package version before every build, so this is the
 * best available "actually released APK" value for write-time validation.
 * A failed fetch returns null and never blocks an admin write.
 */
export const getReleasedNativeVersion = async (): Promise<string | null> => {
  const raw = await fetchJson(`${publicWebUrl()}/version.json`).catch(() => null);
  const version = str((raw as Record<string, unknown> | null)?.version);
  return version && /^\d+\.\d+\.\d+$/.test(version) ? version : null;
};

/**
 * Snapshot of the currently published identities, for the admin panel.
 *
 * Read-only and best-effort: a GitHub/Vercel hiccup must render as "unknown"
 * in the admin UI, never as a failed settings page.
 */
/** A signed APK is served as application/vnd.android.package-archive. */
const probeApkDownload = async (
  url: string
): Promise<{ url: string; ok: boolean; contentType: string | null }> => {
  try {
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(4_000),
    });
    const contentType = response.headers.get('content-type');
    return {
      url,
      ok:
        response.ok &&
        Boolean(contentType && contentType.includes('android.package-archive')),
      contentType,
    };
  } catch {
    return { url, ok: false, contentType: null };
  }
};

export const getVersionStatus = async (): Promise<VersionStatus> => {
  const cached = versionStatusCache;
  if (cached && Date.now() - cached.at < VERSION_STATUS_TTL_MS) {
    return cached.value;
  }

  const policy = await getUpdatePolicy();

  const [webRaw, otaRaw, apkDownload] = await Promise.all([
    fetchJson(`${publicWebUrl()}/version.json`).catch(() => null),
    fetchJson(OTA_POINTER_URL).catch(() => null),
    policy.apk_download_url
      ? probeApkDownload(policy.apk_download_url)
      : Promise.resolve(null),
  ]);

  const web = (webRaw ?? {}) as Record<string, unknown>;
  const ota = (otaRaw ?? {}) as Record<string, unknown>;

  const value: VersionStatus = {
    website: str(web.version)
      ? {
          version: str(web.version) as string,
          buildId: str(web.buildId),
          builtAt: str(web.builtAt),
        }
      : null,
    ota: str(ota.version)
      ? {
          version: str(ota.version) as string,
          minNativeVersion: str(ota.minNativeVersion),
                  publishedAt: str(ota.publishedAt),
      }
      : null,
    apkDownload,
    policy,
  };

  versionStatusCache = { at: Date.now(), value };
  return value;
};

export const getGlobalThemeConfig = async () =>
  cache.readThrough('public-content', 'theme', PUBLIC_CONTENT_TTL_SECONDS, async () => {
    const { data, error } = await supabase
      .from('app_configs')
      .select('value')
      .eq('key', 'theme_config') // 🟢 FIXED KEY
      .single();

    if (error && error.code !== 'PGRST116') throw error;
    return data?.value || null;
  });

// ==========================================
// XP Rules (New specific service)
// ==========================================
export const updateXPRules = async (rules: any) => {
  const { data, error } = await supabaseAdmin
    .from('app_configs')
    .upsert({ key: 'xp_rules', value: rules }, { onConflict: 'key' })
    .select()
    .single();

  if (error) throw error;
  await invalidatePublicContent();
  return data;
};

// ==========================================
// Emergency Flags (Kill Switches)
// ==========================================
export const getEmergencyFlags = async () => {
  const { data, error } = await supabase.from('emergency_flags').select('*').order('key', { ascending: true });
  if (error) throw error;
  return data;
};

export const createEmergencyFlag = async (flagPayload: any) => {
  const { data, error } = await supabaseAdmin.from('emergency_flags').insert(flagPayload).select().single();
  if (error) throw error;
  return data;
};

export const toggleEmergencyFlag = async (key: string, is_active: boolean) => {
  const { data, error } = await supabaseAdmin
    .from('emergency_flags')
    .update({ is_active, activated_at: is_active ? new Date().toISOString() : null })
    .eq('key', key)
    .select()
    .single();
  if (error) throw error;
  return data;
};

// ==========================================
// Support Desk (User Reports)
// ==========================================
export const getSupportTickets = async () => {
  const { data, error } = await supabase.from('user_reports').select(`*, profiles!fk_reporter_user(full_name)`).order('created_at', { ascending: false });
  if (error) throw error;
  return data;
};

export const updateSupportTicket = async (id: string, updates: any) => {
  const { data, error } = await supabaseAdmin.from('user_reports').update(updates).eq('id', id).select().single();
  if (error) throw error;
  return data;
};

// ==========================================
// Audit Logs
// ==========================================
export const getAuditLogs = async () => {
  const { data, error } = await supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  // Attach the actor's name/email (best-effort manual join on profiles.id)
  // so the audit trail reads "who" in people terms, not a bare UUID.
  // Rows with no user (system writes) or a deleted profile keep nulls and
  // the client falls back to "System" / a short id.
  const rows = data ?? [];
  const actorIds = [...new Set(rows.map((row: any) => row.user_id).filter(Boolean))];
  const profilesById = new Map<string, { full_name: string | null; email: string | null }>();
  if (actorIds.length) {
    const { data: profiles } = await supabase.from('profiles').select('id,full_name,email').in('id', actorIds);
    for (const profile of profiles ?? []) {
      profilesById.set(profile.id, { full_name: profile.full_name, email: profile.email });
    }
  }
  return rows.map((row: any) => ({
    ...row,
    actor_name: profilesById.get(row.user_id)?.full_name ?? null,
    actor_email: profilesById.get(row.user_id)?.email ?? null,
  }));
};

export const createAuditLog = async (adminId: string, action: string, targetTable: string, targetId: string, details: any) => {
  const { error } = await supabaseAdmin.from('audit_logs').insert({ user_id: adminId, action, target_table: targetTable, target_id: targetId, details });
  if (error) console.error('Failed to create audit log:', error);
};

// ==========================================
// Admin Action Center (Alerts)
// ==========================================
export const getAdminAlerts = async () => {
  const { data, error } = await supabase.from('admin_alerts').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return data;
};

export const resolveAdminAlert = async (id: string, adminId: string) => {
  const { data, error } = await supabaseAdmin.from('admin_alerts').update({ is_read: true, status: 'resolved', resolved_by: adminId, resolved_at: new Date().toISOString() }).eq('id', id).select().single();
  if (error) throw error;
  return data;
};

// ==========================================
// Global Notice (Merged from Admin System)
// ==========================================
export const updateGlobalNotice = async (noticeData: any) => {
  const { data, error } = await supabaseAdmin
    .from('app_configs')
    .upsert({ key: 'global_notice', value: noticeData }, { onConflict: 'key' })
    .select()
    .single();

  if (error) throw error;
  await invalidatePublicContent();
  return data;
};
