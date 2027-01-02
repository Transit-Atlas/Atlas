export ATLAS_SKIP_ENV_CHECK=1 R2_PUBLIC_URL="${ATLAS_CLOUD_DATA:-https://data.transitatlas.fyi}" VITE_ATLAS_MODE=dev VITE_LIVE_ENABLED=true
ROOT=$PWD; P=()
node_modules/.bin/vite --base / --host 127.0.0.1 --strictPort --port 5460 > /tmp/v.txt 2>&1 & P+=($!)
if [ -d tmp/also/main ]; then (cd tmp/also/main && [ -e node_modules ] || ln -s $ROOT/node_modules tmp/also/main/node_modules 2>/dev/null; cd $ROOT/tmp/also/main && exec node_modules/.bin/vite --base / --host 127.0.0.1 --strictPort --port 5461 > /tmp/v2.txt 2>&1) & P+=($!); fi
for p in 5460 5461; do for i in $(seq 90); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$p/)" = 200 ] && echo up $p && break; sleep 1; done; done
node "$1"; R=$?; tail -3 /tmp/v2.txt; kill ${P[@]}; exit $R
