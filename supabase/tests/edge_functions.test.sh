#!/usr/bin/env bash
# Functional test of the two hardened Edge Functions on the VPS (no Supabase DB).
set -uo pipefail
export PATH="$HOME/.deno/bin:$PATH"
FN=/data/workspace/ws/porokh-backend/supabase/functions
pass=0; fail=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "PASS: $1 ($3)"; pass=$((pass+1));
  else echo "FAIL: $1 expected $2 got $3"; fail=$((fail+1)); fi
}

# --- secure-login: retired, always 410 --------------------------------------
PORT=8000 deno run --allow-net --allow-env "$FN/secure-login/index.ts" >/tmp/sl.log 2>&1 &
SL=$!
sleep 5
code=$(curl -s -o /tmp/sl.out -w "%{http_code}" -X POST "http://127.0.0.1:8000/" -H 'Content-Type: application/json' -d '{"identifier":"x","password":"y"}')
check "secure-login anonymous POST is refused" 410 "$code"
grep -q 'supabase' /tmp/sl.out && { echo "FAIL: body leaks"; fail=$((fail+1)); } || { echo "PASS: generic body"; pass=$((pass+1)); }
kill $SL 2>/dev/null

# --- sms-webhook: secret required -------------------------------------------
SUPABASE_URL=http://127.0.0.1:9 SUPABASE_SERVICE_ROLE_KEY=x PORT=8000 \
  deno run --allow-net --allow-env "$FN/sms-webhook/index.ts" >/tmp/sw1.log 2>&1 &
SW1=$!
sleep 6
code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "http://127.0.0.1:8000/" -H 'Content-Type: application/json' -d '{"sender":"bkash","message":"x"}')
check "sms-webhook fails closed when secret is unset" 503 "$code"
kill $SW1 2>/dev/null

SMS_WEBHOOK_SECRET=testsecret SUPABASE_URL=http://127.0.0.1:9 SUPABASE_SERVICE_ROLE_KEY=x PORT=8000 \
  deno run --allow-net --allow-env "$FN/sms-webhook/index.ts" >/tmp/sw2.log 2>&1 &
SW2=$!
sleep 6
code=$(curl -s -o /tmp/sw2a.out -w "%{http_code}" -X POST "http://127.0.0.1:8000/" -H 'Content-Type: application/json' -d '{"sender":"bkash","message":"x"}')
check "sms-webhook without the secret header is rejected" 401 "$code"
code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "http://127.0.0.1:8000/" -H 'Content-Type: application/json' -H 'x-webhook-secret: wrong' -d '{"sender":"bkash","message":"x"}')
check "sms-webhook with a wrong secret is rejected" 401 "$code"
code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "http://127.0.0.1:8000/" -H 'Content-Type: text/plain' -H 'x-webhook-secret: testsecret' -d 'not-json')
check "sms-webhook malformed payload is rejected" 400 "$code"
code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "http://127.0.0.1:8000/" -H 'Content-Type: application/json' -H 'x-webhook-secret: testsecret' -d '{"sender":"something","message":"hello"}')
check "sms-webhook ignores a non-payment message" 200 "$code"
out=$(curl -s -w "|%{http_code}" -X POST "http://127.0.0.1:8000/" -H 'Content-Type: application/json' -H 'x-webhook-secret: testsecret' -d '{"sender":"bkash","message":"You received Tk 500.00 TrxID ABC123"}')
code="${out##*|}"; body="${out%|*}"
check "sms-webhook authorised payment notification reaches the ledger write" 503 "$code"
case "$body" in *error*|*unavailable*) echo "PASS: generic error body ($body)"; pass=$((pass+1));; *) echo "FAIL: unexpected body $body"; fail=$((fail+1));; esac
kill $SW2 2>/dev/null

echo "—— pass=$pass fail=$fail"
[ "$fail" = 0 ]
