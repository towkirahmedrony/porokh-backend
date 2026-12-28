// Payment SMS webhook (bKash / Nagad notification parsing -> payment_sms_logs).
//
// Hardened after the security audit:
//   * requires a shared secret header (SMS_WEBHOOK_SECRET) compared in constant
//     time — the function URL is not authentication;
//   * rejects malformed input before touching the database;
//   * is idempotent per provider + transaction id, so a replayed or duplicated
//     SMS notification never creates a second ledger row;
//   * never returns internal error text to the caller.
//
// Deploy with:  supabase secrets set SMS_WEBHOOK_SECRET=<random> \
//                 --project-ref <project>
//               supabase functions deploy sms-webhook --project-ref <project>
// If the secret is not configured the function fails closed (503).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MAX_BODY_CHARS = 4096;

const constantTimeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
};

const json = (body: Record<string, unknown>, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

serve(async (req) => {
  try {
    const expected = (Deno.env.get("SMS_WEBHOOK_SECRET") ?? "").trim();
    if (!expected) {
      console.error("[sms-webhook] SMS_WEBHOOK_SECRET is not configured");
      return json({ error: "not_configured" }, 503);
    }

    const supplied = String(req.headers.get("x-webhook-secret") ?? "");
    if (!constantTimeEqual(supplied, expected)) {
      return json({ error: "unauthorized" }, 401);
    }

    let payload: Record<string, unknown>;
    try {
      payload = await req.json();
    } catch {
      return json({ error: "invalid_payload" }, 400);
    }

    const sender = typeof payload?.sender === "string" ? payload.sender.trim() : "";
    const message = typeof payload?.message === "string" ? payload.message.trim() : "";
    if (!sender || !message || message.length > MAX_BODY_CHARS) {
      return json({ error: "invalid_payload" }, 400);
    }

    const lowerSender = sender.toLowerCase();
    let trxId: string | null = null;
    let amount: number | null = null;
    let provider = "unknown";

    if (lowerSender.includes("bkash")) {
      provider = "bkash";
      const trxMatch = message.match(/TrxID (\w+)/i);
      const amountMatch = message.match(/Tk ([\d,.]+)/i);
      if (trxMatch) trxId = trxMatch[1];
      if (amountMatch) amount = parseFloat(amountMatch[1].replace(/,/g, ""));
    } else if (lowerSender.includes("nagad")) {
      provider = "nagad";
      const trxMatch = message.match(/TxnID: (\w+)/i);
      const amountMatch = message.match(/Amount: Tk ([\d,.]+)/i);
      if (trxMatch) trxId = trxMatch[1];
      if (amountMatch) amount = parseFloat(amountMatch[1].replace(/,/g, ""));
    }

    if (!trxId || !Number.isFinite(amount) || (amount as number) <= 0) {
      return json({ success: false });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !supabaseKey) {
      console.error("[sms-webhook] Supabase environment is not configured");
      return json({ error: "not_configured" }, 503);
    }
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Idempotency: one ledger row per provider transaction id.
    const { data: existing, error: lookupError } = await supabase
      .from("payment_sms_logs")
      .select("id")
      .eq("provider", provider)
      .eq("extracted_trx_id", trxId)
      .limit(1);
    if (lookupError) {
      console.error("[sms-webhook] duplicate lookup failed");
      return json({ error: "unavailable" }, 503);
    }
    if (existing && existing.length > 0) {
      return json({ success: true, duplicate: true });
    }

    const { error: insertError } = await supabase.from("payment_sms_logs").insert({
      provider,
      sms_sender_number: sender,
      message_body: message,
      extracted_trx_id: trxId,
      extracted_amount: amount,
      message_type: "cash_in",
      status: "unclaimed",
    });
    if (insertError) {
      console.error("[sms-webhook] insert failed");
      return json({ error: "unavailable" }, 503);
    }

    return json({ success: true });
  } catch {
    console.error("[sms-webhook] unexpected failure");
    return json({ error: "internal_error" }, 500);
  }
});
