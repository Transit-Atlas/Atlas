#!/usr/bin/env bash
# CIV-6012: moves www.transitatlas.fyi and transitatlas.fyi from Vercel to the atlas-site-live Worker, and back. Run from
# the admin chat on the Mac.
#
#   scripts/ops/site-switch.sh plan                 reads only: saves the current records, shows the routes and the Worker
#   scripts/ops/site-switch.sh switch www|apex      onto the Worker (www first, apex once www checks out)
#   scripts/ops/site-switch.sh bot-check log        before going back: gets Vercel's bot check change ready, shows a preview
#   scripts/ops/site-switch.sh bot-check publish log D   makes that change live, D being the digest the preview gives
#   scripts/ops/site-switch.sh bot-check show|discard    shows, or throws away, a change that was got ready and not published
#   scripts/ops/site-switch.sh back www|apex        back to Vercel; ends by saying whether the bot check still has to go back
#   scripts/ops/site-switch.sh status www|apex      reads only: the route, the address and who answers
#   ... switch|back|status test                     the same steps on switchtest and the test Worker, to rehearse them
#   ... --live=YYYY-MM-DD                           must be added, with today's date, to anything that changes the live site:
#                                                   switch, back and bot-check refuse without it, before they reach any service
#   ... bot-check ... --project=atlas-beta          the same setting on the old beta project, to rehearse it
#   ... --anyway                                    back without waiting for the bot check to be on Log: the quick way if the
#                                                   Worker is broken. Some visitors may meet Vercel's bot check until it is
#
# How it works: the name keeps its own DNS record to Vercel the whole time. `switch` adds a Worker route, which does nothing
# while the record is "DNS only"; then the record is set to "Proxied" by hand and Cloudflare hands visitors to the Worker.
# `back` removes the route: Cloudflare then passes the same visitors to the record's target, Vercel. No address changes and
# nothing is deleted, so nobody is left holding an address that has stopped working (the Dec 24 rehearsal of the first
# method, a Worker custom domain, left visitors on an error for up to 5 minutes on the way back). Stopping halfway is safe:
# a route without the proxy, or the proxy without a route, both still show Vercel. Run the same command again to finish.
#
# Vercel's bot check (Bot Protection) doesn't work behind Cloudflare and can challenge real people there. So it goes from
# Challenge to Log before `back`, which removes the route, waits for the record to be set to "DNS only" by hand and waits
# out the old address; then it goes back to Challenge. `back` and `status` always end by saying what the setting is.
# Changing it needs Ryan's OK, and someone reads Vercel's preview each time: the script never approves it by itself.
#
# It uses wrangler's own sign-in (the Cloudflare account Atlas runs on) and never prints a token. That sign-in can manage
# Worker routes but not DNS records, so the Proxied switch is made in the dashboard. The bot check uses vercel's sign-in.
# `switch` and `back` change what visitors get: run them only on the day, with the manager's go (CIV-6012's checklist).
set -euo pipefail

ACCOUNT=334f99db1478f9e95eaea65b3b9e1fdd
ZONE_NAME=transitatlas.fyi
WORKER=atlas-site-live
WWW=www.transitatlas.fyi
APEX=transitatlas.fyi
TEST_HOST=switchtest.transitatlas.fyi
TEST_WORKER=atlas-site-test
LIVE_PROJECT=atlas
VERCEL_PROJECT=$LIVE_PROJECT
SAVED="${SITE_SWITCH_SAVED:-$HOME/Developer/Code/Platforms/Atlas-worktrees/_keep/civ-6012/dns-before.json}"
API=https://api.cloudflare.com/client/v4

live_day="" anyway="" args=()
for a in "$@"; do
  case "$a" in
    --live=*) live_day=${a#--live=} ;;
    --anyway) anyway=yes ;;
    --project=*) VERCEL_PROJECT=${a#--project=} ;;
    --*) echo "Unknown option $a" >&2; exit 2 ;;
    *) args+=("$a") ;;
  esac
done
set -- ${args[@]+"${args[@]}"}
# Only these two exact names: Vercel may also take a project's ID, which would get round the live check below.
case "$VERCEL_PROJECT" in "$LIVE_PROJECT"|atlas-beta) ;; *) echo "Refused: --project can only be atlas-beta." >&2; exit 2 ;; esac
[ "$VERCEL_PROJECT" = "$LIVE_PROJECT" ] || [ "${1:-}" = bot-check ] || { echo "Refused: --project is only for bot-check." >&2; exit 2; }
TODAY=$(TZ=America/Toronto date +%F)
live_only() { # live_only WHAT: stops unless today's date was given with --live
  [ "$live_day" = "$TODAY" ] || { echo "Refused, nothing changed: $1 is live. On the day, with the go, add --live=<today's date>." >&2; exit 3; }
}

patience() { echo "${SITE_SWITCH_PATIENCE:-$1}"; } # how long a wait may last, in seconds; the setting is for tests only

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
name_servers() { dig +short +time=3 +tries=2 NS "$ZONE_NAME" @1.1.1.1; }
own_target() { # own_target NAME: where the name's own record points, from the saved copy (the test name's is www's)
  [ -f "$SAVED" ] || return 0
  node -e 'const r=require(process.argv[1]),n=process.argv[2];console.log((n===process.argv[3]?r.apex:r.www)[0].content)' "$SAVED" "$1" "$APEX"
}
dns_state() { # dns_state NAME: proxied | direct (DNS only) | unsure; the first two only if both of the domain's name servers say so
  local ns got want p=0 d=0 all=0
  want=$(own_target "$1")
  for ns in $(name_servers); do
    all=$((all + 1))
    got=$(dig +short +time=3 +tries=2 "$1" "@$ns" 2>/dev/null | head -1) || got=""
    case "$got" in
      172.6[4-9].*|172.7[01].*|104.1[6-9].*|104.2[0-7].*|188.114.*) p=$((p + 1)) ;;
      *) [ -z "$want" ] || [ "${got%.}" != "$want" ] || d=$((d + 1)) ;;
    esac
  done
  if [ "$all" -ge 2 ] && [ "$p" = "$all" ]; then echo proxied
  elif [ "$all" -ge 2 ] && [ "$d" = "$all" ]; then echo direct
  else echo unsure; fi
}
proxied() { [ "$(dns_state "$1")" = proxied ]; }
read_answer() { # read_answer NAME, the answer's headers on stdin: who sent it. A name's right answer is 200, the bare address's a 308 to www.
  local head code place right=""
  head=$(tr -d '\r'); code=$(printf '%s\n' "$head" | sed -n 's/^HTTP[^ ]* \([0-9]*\).*/\1/p' | tail -1)
  place=$(printf '%s\n' "$head" | sed -n 's/^[Ll]ocation: //p' | head -1)
  if [ "$1" = "$APEX" ]; then case "$code $place" in "308 https://$WWW/"*) right=yes ;; esac
  else [ "$code" != 200 ] || right=yes; fi
  if printf '%s\n' "$head" | grep -qi '^x-vercel-mitigated: challenge'; then echo "Vercel's bot check"
  elif [ -z "$right" ]; then echo "an error ($code)"
  elif printf '%s\n' "$head" | grep -qi '^x-vercel-\|^server: vercel'; then echo Vercel
  else echo Worker; fi
}
address_now() { # the address a new visitor gets for the name: asked of the domain's own name servers, because this Mac may remember an old one
  local ns got
  for ns in $(name_servers); do
    got=$(dig +short +time=3 +tries=2 A "$1" "@$ns" 2>/dev/null) || continue
    got=$(printf '%s\n' "$got" | sed '/^;/d') # newer versions of dig can print a warning beside the answer
    case "$got" in
      "") ;;
      *[a-z]*) vercel_address "$1"; return ;;
      *) printf '%s\n' "$got" | head -1; return ;;
    esac
  done
}
LATE="no answer in time" # says more about a busy Mac or its network than about the site: wait_for doesn't count it as a wrong answer
who() { # who NAME [curl options]: which site answers it over https now. Vercel stamps every answer, its bot check's included.
  local name=$1 head ip code; shift
  if [ $# = 0 ]; then
    ip=$(address_now "$name"); [ -n "$ip" ] || { echo "$LATE (from the name servers)"; return; }
    set -- --resolve "$name:443:$ip"
  fi
  code=0; head=$(curl -sS -m 10 -D - -o /dev/null "$@" "https://$name/api/version?atlas_internal=1&t=$RANDOM$RANDOM" 2>&1) || code=$?
  case "$code" in
    0) printf '%s\n' "$head" | read_answer "$name" ;;
    28) echo "$LATE" ;;
    *) echo "nobody ($(printf '%s' "$head" | tail -1))" ;;
  esac
}
on_vercel() { # on_vercel ANSWER: Vercel's page, or its bot check where that is expected (DNS only as always, a rehearsal, or --anyway)
  [ "$1" = Vercel ] || { [ "$1" = "Vercel's bot check" ] && { [ "${state:-}" = direct ] || [ "$host" = "$TEST_HOST" ] || [ -n "$anyway" ]; }; }
}
wait_for() { # wait_for NAME Worker|Vercel SECONDS: ten right answers with no wrong one between them, one a second.
  # Up to five late ones are skipped, and time runs out only on an answer that isn't right, so a slow Mac alone can't fail it.
  local run=0 late=0 got end=$((SECONDS + $(patience "$3")))
  while [ "$run" -lt 10 ]; do
    got=$(who "$1"); asked=$((asked + 1))
    if [ "$got" = "$2" ] || { [ "$2" = Vercel ] && on_vercel "$got"; }; then run=$((run + 1))
    else
      echo "  $(date -u +%T) UTC: $got"
      case "$got" in "$LATE"*) late=$((late + 1)); too_late=$((too_late + 1)) ;; *) late=6 ;; esac
      [ "$late" -le 5 ] || { run=0; late=0; }
      [ "$SECONDS" -lt "$end" ] || return 1
    fi
    sleep 1
  done
}
asked=0 too_late=0 # by wait_for, over the whole run
late_note() { # a site that hangs now and then looks like a slow Mac from here, so the last line never hides it
  [ "$too_late" = 0 ] || echo " But $too_late of $asked answers came too late: go by the cloud check, not by this line."
}
vercel_address() { # an address Vercel answers on for the name: its own record's, or what that record's name leads to
  local to; to=$(own_target "$1")
  case "$to" in *[a-z]*) dig +short +time=3 +tries=2 A "$to" @1.1.1.1 | grep -E '^[0-9.]+$' | head -1 ;; *) echo "$to" ;; esac
}
vercel_ready() { # vercel_ready NAME: asked directly, Vercel answers it with a certificate that is still good
  local ip; ip=$(vercel_address "$1"); [ -n "$ip" ] || return 1
  case "$(who "$1" --resolve "$1:443:$ip")" in Vercel|"Vercel's bot check") ;; *) return 1 ;; esac
}
certificate_end() { # the last day of the certificate Vercel holds for the name
  local ip; ip=$(vercel_address "$1")
  { echo | openssl s_client -connect "$ip:443" -servername "$1" 2>/dev/null | openssl x509 -noout -enddate | sed 's/notAfter=//'; } || echo unreadable
}
pick() { # pick www|apex|test: sets the address and its Worker
  worker=$WORKER; host_key=${1:-}
  case "${1:-}" in
    www) host=$WWW ;;
    apex) host=$APEX ;;
    test) host=$TEST_HOST; worker=$TEST_WORKER ;;
    *) echo "usage: site-switch.sh switch|back|status www|apex|test" >&2; exit 2 ;;
  esac
}
routes() { api GET "/zones/$ZONE/workers/routes" | json 'for (const r of j.result) console.log(`${r.pattern} ${r.script ?? "(no Worker)"} ${r.id}`)'; }
route_line() { local all; all=$(routes) || return 1; printf '%s\n' "$all" | awk -v p="${1:-$host}/*" '$1 == p'; }
bot_setting() { # what Vercel's bot check does on the live site now
  vercel firewall status --project "$VERCEL_PROJECT" --json </dev/null 2>/dev/null | json 'console.log(j.botProtection.enabled ? j.botProtection.action : "off")' || echo unreadable
}
how_to() { if [ "$VERCEL_PROJECT" = "$LIVE_PROJECT" ]; then echo "--live=$TODAY"; else echo "--project=$VERCEL_PROJECT"; fi; }
unpublished() { # true | false, or nothing when it can't be read
  vercel firewall rules list --project "$VERCEL_PROJECT" --json </dev/null 2>/dev/null | json 'console.log(j.hasDraft)' || true
}
preview() { # preview log|challenge: Vercel's own preview of the unpublished change. Vercel ends it with an error on purpose: it waits for the digest.
  local out; out=$(vercel firewall publish --project "$VERCEL_PROJECT" </dev/null 2>&1) || true
  printf '%s\n' "$out"
  printf '%s' "$out" | grep -qi digest || { echo "Stopped, nothing published: Vercel gave no preview with a digest." >&2; return 1; }
  echo "Read the preview above. It must change one thing only: Bot Protection, to $1."
  echo "If it does:   $0 bot-check publish $1 <its digest> $(how_to)"
  echo "If it doesn't: $0 bot-check discard $(how_to)"
}
bot_check() { # bot_check log|challenge: gets the change ready and shows Vercel's preview of it; nothing is live yet
  [ "$(bot_setting)" != "$1" ] || { echo "Vercel's bot check is already on $1."; return; }
  # publish sends every unpublished change, so another chat's draft must not ride along.
  case "$(unpublished)" in
    false) ;;
    true) echo "Stopped: Vercel's firewall already has an unpublished change. See it, then finish or throw it away: $0 bot-check show, or discard, with $(how_to)" >&2; return 1 ;;
    *) echo "Stopped: Vercel's firewall can't be read." >&2; return 1 ;;
  esac
  # --yes only gets the change ready, unpublished: Vercel asks even for that. Publishing still waits for someone to read the preview.
  vercel firewall managed-rulesets update bot-protection --action "$1" --yes --project "$VERCEL_PROJECT" </dev/null
  preview "$1"
}
say_bot_setting() { # what the live site's bot check is on, and what it should be while either address is still on its way
  local now name route on_worker="" on_the_way=""
  now=$(VERCEL_PROJECT=$LIVE_PROJECT bot_setting)
  for name in "$WWW" "$APEX"; do
    case "$(dns_state "$name")" in
      direct) ;;
      proxied) route=$(route_line "$name" 2>/dev/null) || route=""; if [ -n "$route" ]; then on_worker="$on_worker $name"; else on_the_way="$on_the_way $name"; fi ;;
      *) on_the_way="$on_the_way $name" ;;
    esac
  done
  if [ -n "$on_the_way" ]; then
    if [ "$now" = log ]; then echo "Vercel's bot check is on Log. LEAVE IT THERE for now: not known to be off Cloudflare yet:$on_the_way."
    else echo "NOT RIGHT: Vercel's bot check is \"$now\", and it should be log until this is off Cloudflare:$on_the_way. $0 bot-check log --live=<that day>"; fi
  elif [ "$now" = challenge ]; then echo "Vercel's bot check is on Challenge, as it should be."
  elif [ -n "$on_worker" ]; then
    echo "Vercel's bot check is \"$now\", not Challenge. Leave it if this is going back next:$on_worker. If not: $0 bot-check challenge --live=<that day>"
  else echo "NOT FINISHED: Vercel's bot check is \"$now\", not Challenge. Both addresses are off Cloudflare, so: $0 bot-check challenge --live=<that day>"; fi
}
live_name() { [ "$host" = "$TEST_HOST" ] || live_only "$host"; }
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
    echo "Vercel's certificates end: www $(certificate_end "$WWW"); bare address $(certificate_end "$APEX"). While visitors are on the Worker, Vercel may not be able to renew them; back checks them first."
    echo "Worker routes now:"; routes | sed 's/^/  /'
    echo "The live Worker answers: $(curl -fsS "https://$WORKER.rhanna-334.workers.dev/api/version" 2>/dev/null || echo 'not deployed yet')"
    echo "switch would call: POST $API/zones/$ZONE/workers/routes {pattern: $WWW/* (then $APEX/*), script: $WORKER}; then the record is set to Proxied by hand."
    echo "back would call:   DELETE $API/zones/$ZONE/workers/routes/<that route>"
    ;;
  switch)
    pick "${2:-}"
    live_name
    [ "$host" = "$TEST_HOST" ] || [ -f "$SAVED" ] || { echo "Run plan first: no saved records at $SAVED" >&2; exit 2; }
    sign_in
    curl -fsS -m 10 "https://$worker.rhanna-334.workers.dev/api/version" >/dev/null || { echo "Stopped, nothing changed: $worker doesn't answer at its own address." >&2; exit 1; }
    if [ "$host" = "$APEX" ]; then
      [ "$(who "$WWW")" = Worker ] && [ -n "$(route_line "$WWW")" ] || { echo "Stopped, nothing changed: www goes first, and it isn't on the Worker yet." >&2; exit 1; }
    fi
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
      end=$((SECONDS + $(patience 300)))
      until proxied "$host"; do
        [ "$SECONDS" -lt "$end" ] || { 
          case "$(dns_state "$host")" in
            direct) echo "$host isn't proxied yet, so visitors are still on Vercel." >&2 ;;
            *) echo "Can't tell whether $host is proxied: the name servers don't agree, or didn't answer. Some visitors may be on the Worker." >&2 ;;
          esac
          echo "Run this again to finish, or back $2 to undo (both with --live on a live name)." >&2; exit 1; }
        sleep 1
      done
      echo "$(date -u +%T) UTC: both name servers give Cloudflare's address."
    fi
    # So that back still counts visitors who hold Cloudflare's address, even if the record was set to DNS only by hand first.
    date -u +%FT%TZ > "$(dirname "$SAVED")/back-$host_key.unfinished"
    wait_for "$host" Worker 420 || {
      echo "NOT SURE: this Mac didn't get ten right answers from the Worker. Nothing was undone. Go by the cloud check, not by this line." >&2
      echo "If the cloud check is good: run this again. If it meets the rule for going back: $0 back $2 --anyway (with --live on a live name)." >&2
      echo "--anyway doesn't wait for Vercel's bot check to be on Log, so some visitors may meet it: put it on Log straight after (bot-check log)." >&2; exit 1; }
    echo "$(date -u +%T) UTC: $host is on $worker.$(late_note)"
    ;;
  back)
    pick "${2:-}"
    live_name
    [ -f "$SAVED" ] || { echo "No saved records at $SAVED, so it can't tell when $host is back on its own record." >&2; exit 2; }
    sign_in
    if [ "$host" = "$APEX" ]; then
      www_route=$(route_line "$WWW") || { echo "Stopped, nothing changed: can't tell whether www is back yet, because Cloudflare's routes can't be read." >&2; exit 1; }
      [ -z "$www_route" ] || { echo "Stopped, nothing changed: take www back first, since the bare address only sends people to www." >&2; exit 2; }
      case "$(who "$WWW")" in Vercel|"Vercel's bot check") ;; *) echo "Stopped, nothing changed: can't tell that www is back on Vercel." >&2; exit 1 ;; esac
    fi
    [ "$host" = "$TEST_HOST" ] || trap say_bot_setting EXIT
    line=$(route_line)
    state=$(dns_state "$host")
    waiting="$(dirname "$SAVED")/back-$host_key.unfinished"
    # On its own record, but it was proxied and the wait below hasn't run since: some visitors may still come through Cloudflare.
    [ "$state" != direct ] || [ ! -f "$waiting" ] || state=draining
    [ -z "$line" ] || [ "$(printf '%s' "$line" | awk '{print $2}')" = "$worker" ] || { echo "Stopped, nothing changed: $line is another Worker's route." >&2; exit 1; }
    if [ "$host" = "$TEST_HOST" ]; then echo "(Rehearsal: on the day, the bot check must be on Log before this step.)"
    elif [ -n "$line" ] && [ "$state" != direct ] && [ "$(bot_setting)" != log ] && [ -z "$anyway" ]; then
      # Not needed while the record is DNS only: no visitor comes through Cloudflare then.
      echo "Stopped, nothing changed. First: $0 bot-check log --live=$TODAY (or add --anyway: some visitors may then meet Vercel's bot check)." >&2; exit 1
    fi
    if [ -n "$line" ] && [ -z "$anyway" ]; then
      vercel_ready "$host" || { echo "Stopped, nothing changed: asked directly, Vercel doesn't answer $host with a good certificate (its ends $(certificate_end "$host")). --anyway goes on regardless." >&2; exit 1; }
    fi
    # Kept until the wait below has run in full, so a run that was stopped in the middle waits again.
    [ "$state" = direct ] || date -u +%FT%TZ > "$waiting"
    if [ -z "$line" ]; then echo "No route for $host: nothing to remove."
    else
      api DELETE "/zones/$ZONE/workers/routes/$(printf '%s' "$line" | awk '{print $3}')" >/dev/null
      echo "$(date -u +%T) UTC: route removed."
    fi
    wait_for "$host" Vercel 120 || { echo "NOT FINISHED: Vercel isn't answering $host steadily yet: run status $2, and check it in Chrome." >&2; exit 1; }
    if [ "$(dns_state "$host")" != direct ]; then
      echo "$(date -u +%T) UTC: $host is on Vercel, through Cloudflare."
      echo "Check it in Chrome. Then, in the dashboard, set $host's record back to DNS only. Waiting up to an hour..."
      end=$((SECONDS + $(patience 3600)))
      until [ "$(dns_state "$host")" = direct ]; do
        [ "$SECONDS" -lt "$end" ] || { echo "NOT FINISHED: both name servers don't give $host's own record yet. Visitors are on Vercel; run this again to finish." >&2; exit 1; }
        sleep 2
      done
    fi
    if [ -f "$waiting" ]; then
      echo "$(date -u +%T) UTC: DNS only, on both name servers. Waiting $((${SITE_SWITCH_DRAIN:-600} / 60)) minutes for networks to drop Cloudflare's address..."
      sleep "${SITE_SWITCH_DRAIN:-600}"
      [ "$(dns_state "$host")" = direct ] || { echo "NOT FINISHED: both name servers don't give $host's own record any more. Run this again." >&2; exit 1; }
      wait_for "$host" Vercel 120 || { echo "NOT FINISHED: after the wait, Vercel isn't answering $host steadily. Run status $2, and check it in Chrome." >&2; exit 1; }
      rm -f "$waiting"
    fi
    echo "$(date -u +%T) UTC: $host is on Vercel, as before the move.$(late_note)"
    ;;
  bot-check)
    [ "$VERCEL_PROJECT" = atlas-beta ] || live_only "the $LIVE_PROJECT project's bot check"
    case "${2:-}" in
      log|challenge)
        trap 'echo "Nothing new is live: Vercel'"'"'s bot check on $VERCEL_PROJECT is still on $(bot_setting)."' EXIT
        bot_check "$2"
        ;;
      show) vercel firewall diff --project "$VERCEL_PROJECT" </dev/null; preview "log or challenge, whichever you asked for" ;;
      discard)
        vercel firewall diff --project "$VERCEL_PROJECT" </dev/null
        [ "${3:-}" = yes ] || { echo "That is what would be thrown away. If it's only our bot check change: $0 bot-check discard yes $(how_to)"; exit 0; }
        vercel firewall discard --yes --project "$VERCEL_PROJECT" </dev/null
        [ "$(unpublished)" = false ] || { echo "NOT DONE: Vercel's firewall still has an unpublished change." >&2; exit 1; }
        echo "Thrown away. Vercel's bot check is still on $(bot_setting)."
        ;;
      publish)
        want=${3:-}
        case "$want" in log|challenge) ;; *) echo "usage: site-switch.sh bot-check publish log|challenge <digest>" >&2; exit 2 ;; esac
        [ -n "${4:-}" ] || { echo "publish needs the digest from the preview." >&2; exit 2; }
        ok=yes; vercel firewall publish --project "$VERCEL_PROJECT" --confirm-name "$VERCEL_PROJECT" --effects-digest "$4" </dev/null || ok=""
        for _ in 1 2 3 4 5; do now=$(bot_setting); [ "$now" != "$want" ] || break; sleep 2; done
        if [ "$now" = "$want" ] && [ -n "$ok" ]; then echo "$(date -u +%T) UTC: done. Vercel's bot check on $VERCEL_PROJECT is on $now."
        else echo "NOT DONE: Vercel's bot check on $VERCEL_PROJECT is \"$now\", and $want was asked for.${ok:+ Vercel said it published.}" >&2; exit 1; fi
        ;;
      *) echo "usage: site-switch.sh bot-check log|challenge|show|discard, then bot-check publish log|challenge <digest>" >&2; exit 2 ;;
    esac
    ;;
  status)
    pick "${2:-}"
    sign_in
    line=$(route_line)
    echo "Route:   ${line:-none}"
    case "$(dns_state "$host")" in
      proxied) echo "Record:  Proxied" ;;
      direct) echo "Record:  DNS only, its own record" ;;
      *) echo "Record:  can't tell: the name servers don't agree, or didn't answer ($(dig +short "$host" @1.1.1.1 | tr '\n' ' '))" ;;
    esac
    echo "Answers: $(who "$host")"
    say_bot_setting
    ;;
  *) sed -n '2,34p' "$0"; exit 2 ;;
esac
