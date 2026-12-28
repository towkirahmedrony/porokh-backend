// RETIRED: this Edge Function was an unauthenticated username/password login
// endpoint that returned a real Supabase session and used the service-role key.
// It is superseded by the backend's POST /api/v1/auth/username-login (rate
// limited, generic errors, no service-role client) and is not called by any
// client. It now refuses every request so a stale deployment is harmless.
//
// Undeploy:  supabase functions delete secure-login --project-ref <project>

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

serve(async () => {
  return new Response(JSON.stringify({ error: "This endpoint has been retired." }), {
    status: 410,
    headers: { "Content-Type": "application/json" },
  });
});
