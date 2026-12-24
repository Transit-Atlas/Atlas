#!/usr/bin/env bash
# CIV-6012: moves www.transitatlas.fyi and transitatlas.fyi from Vercel to the atlas-site-live Worker, and back. Run from
# the admin chat on the Mac.
#
#   scripts/ops/site-switch.sh plan                 reads only: saves the current records, shows the routes and the Worker
#   scripts/ops/site-switch.sh switch www|apex      onto the Worker (www first, apex once www checks out)
#   scripts/ops/site-switch.sh back www|apex        back to Vercel: one command, no dashboard step
#   scripts/ops/site-switch.sh status www|apex      reads only: the route, the address and who answers
#   ... switch|back|status test                     the same steps on switchtest and the test Worker, to rehearse them
#
# How it works: the name keeps its own DNS record to Vercel the whole time. `switch` adds a Worker route, which does nothing
# while the record is "DNS only"; then the record is set to "Proxied" by hand and Cloudflare hands visitors to the Worker.
# `back` removes the route: Cloudflare then passes the same visitors to the record's target, Vercel. No address changes and
# nothing is deleted, so nobody is left holding an address that has stopped working (the Dec 24 rehearsal of the first
# method, a Worker custom domain, left visitors on an error for up to 5 minutes on the way back). Stopping halfway is safe:
# a route without the proxy, or the proxy without a route, both still show Vercel. Run the same command again to finish.
#
# It uses wrangler's own sign-in (the Cloudflare account Atlas runs on) and never prints a token. That sign-in can manage
# Worker routes but not DNS records, so the Proxied switch is made in the dashboard. `switch` and `back` change what
# visitors get: run them only on the day, with the manager's go (CIV-6012's checklist).
set -euo pipefail

ACCOUNT=334f99db1478f9e95eaea65b3b9e1fdd
ZONE_NAME=transitatlas.fyi
WORKER=atlas-site-live
WWW=www.transitatlas.fyi
APEX=transitatlas.fyi
TEST_HOST=switchtest.transitatlas.fyi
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
name_servers() { dig +short NS "$ZONE_NAME" @1.1.1.1; }
proxied() { # proxied NAME: both of the domain's own name servers give Cloudflare's address, not the record's own target
  local ns got n=0
  for ns in $(name_servers); do
    got=$(dig +short "$1" "@$ns" | tr '\n' ' ')
    case "$got" in 172.6[4-9].*|172.7[01].*|104.1[6-9].*|104.2[0-7].*|188.114.*) n=$((n + 1)) ;; *) return 1 ;; esac
  done
  [ "$n" -ge 2 ]
}
who() { # who NAME: which site answers it over https now. Vercel stamps every answer, its bot check's included.
  local head
  head=$(curl -sS -m 10 -D - -o /dev/null "https://$1/api/version?t=$RANDOM$RANDOM" 2>&1) || { echo "nobody ($(printf '%s' "$head" | tail -1))"; return; }
  if printf '%s' "$head" | grep -qi '^x-vercel-\|^server: vercel'; then echo Vercel
  elif printf '%s' "$head" | grep -qiE '^HTTP/[0-9.]+ (200|308)'; then echo Worker
  else echo "an error ($(printf '%s' "$head" | head -1 | tr -d '\r'))"; fi
}
wait_for() { # wait_for NAME Worker|Vercel SECONDS: ten answers in a row, one a second
  local run=0 got end=$((SECONDS + $3))
  while [ "$run" -lt 10 ]; do
    got=$(who "$1")
    if [ "$got" = "$2" ]; then run=$((run + 1)); else run=0; echo "  $(date -u +%T) UTC: $got answers"; fi
    [ "$SECONDS" -lt "$end" ] || return 1
    sleep 1
  done
}
pick() { # pick www|apex|test: sets the address and its Worker
  worker=$WORKER
  case "${1:-}" in
    www) host=$WWW ;;
    apex) host=$APEX ;;
    test) host=$TEST_HOST; worker=$TEST_WORKER ;;
    *) echo "usage: site-switch.sh switch|back|status www|apex|test" >&2; exit 2 ;;
  esac
}
routes() { api GET "/zones/$ZONE/workers/routes" | json 'for (const r of j.result) console.log(`${r.pattern} ${r.script ?? "(no Worker)"} ${r.id}`)'; }
route_line() { routes | awk -v p="$host/*" '$1 == p'; }
sign_in() { TOKEN=$(token); ZONE=$(zone_id); }

case "${1:-}" in
  plan)
    sign_in
    w=$(records "$WWW"); a=$(records "$APEX")
    [ "$w" != "[]" ] && [ "$a" != "[]" ] || { echo "A name has no record in public DNS." >&2; exit 1; }
    if proxied "$WWW" || proxied "$APEX"; then echo "An address is already proxied, so public DNS no longer shows its record: the saved copy is kept."
    else
      mkdir -p "$(dirname "$SAVED")"
      node -e 'const add=x=>JSON.parse(x).map(r=>({...r,proxied:false,ttl:"Auto"}));
        console.log(JSON.stringify({www:add(process.argv[1]),apex:add(process.argv[2])}))' "$w" "$a" > "$SAVED.new"
      if [ -f "$SAVED" ] && ! cmp -s "$SAVED" "$SAVED.new"; then echo "The records differ from the saved copy; keeping both (.new)."; else mv "$SAVED.new" "$SAVED"; fi
    fi
    echo "Saved records ($SAVED), DNS only, TTL Auto:"
    node -e 'const r=require(process.argv[1]);for(const x of [...r.www,...r.apex])console.log(`  ${x.type} ${x.name} -> ${x.content}`)' "$SAVED"
    echo "Worker routes now:"; routes | sed 's/^/  /'
    echo "The live Worker answers: $(curl -fsS "https://$WORKER.rhanna-334.workers.dev/api/version" 2>/dev/null || echo 'not deployed yet')"
    echo "switch would call: POST $API/zones/$ZONE/workers/routes {pattern: $WWW/* (then $APEX/*), script: $WORKER}; then the record is set to Proxied by hand."
    echo "back would call:   DELETE $API/zones/$ZONE/workers/routes/<that route>"
    ;;
  switch)
    pick "${2:-}"
    [ "$host" = "$TEST_HOST" ] || [ -f "$SAVED" ] || { echo "Run plan first: no saved records at $SAVED" >&2; exit 2; }
    sign_in
    line=$(route_line)
    if [ -z "$line" ]; then
      api POST "/zones/$ZONE/workers/routes" "{\"pattern\":\"$host/*\",\"script\":\"$worker\"}" >/dev/null
      echo "$(date -u +%T) UTC: route added, $host/* to $worker."
    else
      [ "$(printf '%s' "$line" | awk '{print $2}')" = "$worker" ] || { echo "Stopped, nothing changed: $line is another Worker's route." >&2; exit 1; }
      echo "The route is already there."
    fi
    if ! proxied "$host"; then
      echo "Now, in the dashboard (dash.cloudflare.com > $ZONE_NAME > DNS > Records): edit $host's record, set it to Proxied, save. Waiting up to 5 minutes..."
      end=$((SECONDS + 300))
      until proxied "$host"; do
        [ "$SECONDS" -lt "$end" ] || { echo "$host isn't proxied yet, so visitors are still on Vercel. Run this again to finish, or back $2 to undo." >&2; exit 1; }
        sleep 1
      done
      echo "$(date -u +%T) UTC: both name servers give Cloudflare's address."
    fi
    # This Mac may hold Vercel's address for up to 5 minutes more.
    wait_for "$host" Worker 420 || { echo "The Worker isn't answering $host steadily. To go back: $0 back $2" >&2; exit 1; }
    echo "$(date -u +%T) UTC: $host is on $worker."
    ;;
  back)
    pick "${2:-}"
    sign_in
    line=$(route_line)
    if [ -z "$line" ]; then echo "No route for $host: nothing to remove."
    else
      [ "$(printf '%s' "$line" | awk '{print $2}')" = "$worker" ] || { echo "Stopped, nothing changed: $line is another Worker's route." >&2; exit 1; }
      api DELETE "/zones/$ZONE/workers/routes/$(printf '%s' "$line" | awk '{print $3}')" >/dev/null
      echo "$(date -u +%T) UTC: route removed."
    fi
    wait_for "$host" Vercel 120 || { echo "Vercel isn't answering $host steadily yet: run status $2, and check it in Chrome." >&2; exit 1; }
    echo "$(date -u +%T) UTC: $host is on Vercel. Leave its record on Proxied: visitors reach Vercel through Cloudflare."
    ;;
  status)
    pick "${2:-}"
    sign_in
    line=$(route_line)
    echo "Route:   ${line:-none}"
    if proxied "$host"; then echo "Record:  Proxied"; else echo "Record:  DNS only, or not on both name servers yet: $(dig +short "$host" @1.1.1.1 | tr '\n' ' ')"; fi
    echo "Answers: $(who "$host")"
    ;;
  *) sed -n '2,20p' "$0"; exit 2 ;;
esac
