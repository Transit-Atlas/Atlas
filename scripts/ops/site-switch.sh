#!/usr/bin/env bash
# CIV-6012: moves www.transitatlas.fyi and transitatlas.fyi from Vercel to the atlas-site-live Worker, and back, the way
# beta moved on Dec 18 (a Worker custom domain that takes over the DNS record). Run from the admin chat on the Mac.
#
#   scripts/ops/site-switch.sh plan                 reads only: saves the current records, checks the Worker, prints the calls
#   scripts/ops/site-switch.sh switch www|apex      one address onto the Worker (www first, apex once www checks out)
#   scripts/ops/site-switch.sh rollback www         takes www off the Worker, once the stand-in record answers (below)
#   scripts/ops/site-switch.sh rolled-back www      reads only: www's own record is back and the stand-in is gone
#   ... switch|rollback|rolled-back test            the same steps on www.switchtest and the test Worker, to rehearse them
#
# The way back has no moment without a www address. Networks remember "no such address" for up to 30 minutes, so first a
# stand-in record (CNAME *, DNS only, to Vercel) goes in by hand; www falls through to it when the Worker lets go. Then
# www's own record goes back and the stand-in comes out at once: while it's there, every unused name on the domain points
# at Vercel. The bare address stays on the Worker, which only sends people to www; the stand-in can't cover it.
#
# It uses wrangler's own sign-in (the Cloudflare account Atlas runs on) and never prints a token. That sign-in can manage
# Worker custom domains but not DNS records (Cloudflare answers "Authentication error"), so `plan` reads the records from
# public DNS (they are DNS only, not proxied) and `rollback` prints the record to add back in the dashboard. `switch` and
# `rollback` change public DNS: run them only on the day, with the manager's go (CIV-6012's checklist).
set -euo pipefail

ACCOUNT=334f99db1478f9e95eaea65b3b9e1fdd
ZONE_NAME=transitatlas.fyi
WORKER=atlas-site-live
WWW=www.transitatlas.fyi
APEX=transitatlas.fyi
TEST_HOST=www.switchtest.transitatlas.fyi
TEST_WORKER=atlas-site-test
SAVED="${SITE_SWITCH_SAVED:-$HOME/Developer/Code/Platforms/Atlas-worktrees/_keep/civ-6012/dns-before.json}"
API=https://api.cloudflare.com/client/v4

token() {
  # wrangler's sign-in lasts about an hour; whoami renews it when it has run out.
  npx --yes wrangler whoami >/dev/null 2>&1 || true
  local f
  for f in "$HOME/Library/Preferences/.wrangler/config/default.toml" "$HOME/.wrangler/config/default.toml"; do
    [ -f "$f" ] && { sed -n 's/^oauth_token = "\(.*\)"$/\1/p' "$f"; return; }
  done
  echo "No wrangler sign-in found: run npx wrangler login" >&2; exit 2
}
api() { # api METHOD PATH [JSON]; the token goes in through a file descriptor, never on the command line
  local method=$1 path=$2 body=${3:-} out
  out=$(curl -sS --fail-with-body -X "$method" -H @<(printf 'Authorization: Bearer %s\n' "${TOKEN:-$(token)}") -H 'Content-Type: application/json' \
    ${body:+--data "$body"} "$API$path") || { echo "Cloudflare refused $method $path: $out" >&2; return 1; }
  printf '%s\n' "$out"
}
json() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);'"$1"'})' "${@:2}"; }
zone_id() { api GET "/zones?name=$ZONE_NAME" | json 'console.log(j.result[0].id)'; }
records() { # a name's record in public DNS today, as JSON: its CNAME if it has one, else its A records
  local cname; cname=$(dig +short CNAME "$1" @1.1.1.1 | head -1)
  if [ -n "$cname" ]; then printf '[{"type":"CNAME","name":"%s","content":"%s"}]' "$1" "${cname%.}"; return; fi
  dig +short A "$1" @1.1.1.1 | grep -E '^[0-9.]+$' | node -e '
    let s=""; process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(
      s.split("\n").filter(Boolean).map(ip=>({type:"A",name:process.argv[1],content:ip})))));' "$1"
}
vercel_target() { node -e 'console.log(require(process.argv[1]).www[0].content)' "$SAVED"; }
name_servers() { dig +short NS "$ZONE_NAME" @1.1.1.1; }
answers_with() { # answers_with NAME TARGET: both of the domain's own name servers give NAME this CNAME
  local ns got n=0
  for ns in $(name_servers); do
    got=$(dig +short CNAME "$1" "@$ns" | head -1); echo "  $ns: $1 -> ${got:-no such address}"
    [ "${got%.}" = "$2" ] || return 1
    n=$((n + 1))
  done
  [ "$n" -ge 2 ]
}
pick() { # pick www|apex|test: sets host, worker and the name of its stand-in record
  worker=$WORKER; stand_in='*'
  case "${1:-}" in
    www) host=$WWW ;;
    apex) host=$APEX ;;
    test) host=$TEST_HOST; worker=$TEST_WORKER; stand_in='*.switchtest' ;;
    *) echo "usage: site-switch.sh switch www|apex|test, or rollback|rolled-back www|test" >&2; exit 2 ;;
  esac
}
unused_name() { echo "standin-$RANDOM$RANDOM.${host#www.}"; }
worker_domains() { api GET "/accounts/$ACCOUNT/workers/domains" | json 'for (const d of j.result) console.log(`${d.hostname} -> ${d.service} (${d.id})`)'; }

case "${1:-}" in
  plan)
    w=$(records "$WWW"); a=$(records "$APEX")
    [ "$w" != "[]" ] && [ "$a" != "[]" ] || { echo "A name has no record in public DNS." >&2; exit 1; }
    mkdir -p "$(dirname "$SAVED")"
    printf '{"www":%s,"apex":%s}\n' "$w" "$a" > "$SAVED.new"
    if [ -f "$SAVED" ] && ! cmp -s "$SAVED" "$SAVED.new"; then echo "The records differ from the saved copy; keeping both (.new)."; else mv "$SAVED.new" "$SAVED"; fi
    echo "Saved records ($SAVED):"
    node -e 'const r=require(process.argv[1]);for(const x of [...r.www,...r.apex])console.log(`  ${x.type} ${x.name} -> ${x.content}`)' "$SAVED"
    echo "Worker custom domains now:"; worker_domains | sed 's/^/  /'
    echo "The live Worker answers: $(curl -fsS "https://$WORKER.rhanna-334.workers.dev/api/version" 2>/dev/null || echo 'not deployed yet')"
    echo "switch www would call:  PUT $API/accounts/$ACCOUNT/workers/scripts/$WORKER/domains/records {origins: [$WWW], override_existing_dns_record: true}"
    echo "switch apex would call: PUT $API/accounts/$ACCOUNT/workers/scripts/$WORKER/domains/records {origins: [$WWW, $APEX], override_existing_dns_record: true}"
    echo "rollback www would: check the stand-in record answers, DELETE www's Worker domain; then its saved record goes back in the dashboard (DNS only)."
    ;;
  switch)
    pick "${2:-}"
    [ -f "$SAVED" ] || { echo "Run plan first: no saved records at $SAVED" >&2; exit 2; }
    if [ "$host" != "$APEX" ] && ! answers_with "$(unused_name)" "$(vercel_target)"; then
      echo "Stopped, nothing changed. First add the stand-in in the dashboard, DNS only: CNAME  $stand_in  $(vercel_target)" >&2; exit 1
    fi
    TOKEN=$(token); z=$(zone_id)
    # Cloudflare won't take over a name that still has a record (409, code 100117, whatever override is asked for: the Dec
    # 24 rehearsal), so this keeps asking while the record is deleted by hand, and gets the name within a second or two.
    echo "Now delete $host's own record in the dashboard. Waiting up to 5 minutes for it..."
    end=$((SECONDS + 300))
    until out=$(api PUT "/accounts/$ACCOUNT/workers/domains" \
      "{\"environment\":\"production\",\"hostname\":\"$host\",\"service\":\"$worker\",\"zone_id\":\"$z\"}" 2>&1); do
      case "$out" in *100117*) ;; *) echo "$out" >&2; exit 1 ;; esac
      [ "$SECONDS" -lt "$end" ] || { echo "Stopped, nothing changed: $host still has its own record." >&2; exit 1; }
      sleep 0.5
    done
    echo "$(date -u +%T) UTC: $host is on $worker."
    [ "$host" = "$APEX" ] || echo "Now delete the stand-in: CNAME $stand_in"
    ;;
  rollback)
    pick "${2:-}"
    [ "$host" != "$APEX" ] || { echo "The bare address stays on the Worker: it only sends people to www." >&2; exit 2; }
    [ -f "$SAVED" ] || { echo "No saved records at $SAVED" >&2; exit 2; }
    target=$(vercel_target)
    if ! answers_with "$(unused_name)" "$target"; then
      echo "Stopped, nothing changed. First add this in the dashboard (dash.cloudflare.com > $ZONE_NAME > DNS > Records), DNS only (grey cloud):" >&2
      echo "  CNAME  $stand_in  $target" >&2
      exit 1
    fi
    id=$(api GET "/accounts/$ACCOUNT/workers/domains" \
      | json 'for (const d of j.result) if (d.hostname === process.argv[1] && d.service === process.argv[2]) console.log(d.id)' "$host" "$worker")
    [ -n "$id" ] || { echo "Stopped, nothing changed: $host isn't on $worker." >&2; exit 1; }
    api DELETE "/accounts/$ACCOUNT/workers/domains/$id" >/dev/null
    echo "$host is off the Worker. In the dashboard, now:"
    echo "  1. Add, DNS only (grey cloud):  CNAME  ${host%.$ZONE_NAME}  $target"
    echo "  2. Delete the stand-in:         CNAME  $stand_in  $target"
    echo "Then: scripts/ops/site-switch.sh rolled-back $2"
    ;;
  rolled-back)
    pick "${2:-}"
    [ "$host" != "$APEX" ] || { echo "The bare address stays on the Worker." >&2; exit 2; }
    target=$(vercel_target)
    name=$(unused_name)
    for ns in $(name_servers); do
      left=$(dig +short CNAME "$name" "@$ns")
      [ -z "$left" ] || { echo "$ns: the stand-in is still there: delete CNAME $stand_in" >&2; exit 1; }
    done
    answers_with "$host" "$target" || { echo "$host doesn't have its own record back yet." >&2; exit 1; }
    echo "$host is back on Vercel, and the stand-in is gone."
    ;;
  *) sed -n '2,19p' "$0"; exit 2 ;;
esac
