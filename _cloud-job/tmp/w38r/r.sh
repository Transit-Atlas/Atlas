mkdir -p tmp; cp /tmp/w38r/c.mts tmp/c40.mts; for w in 0 1 2 3; do npx tsx tmp/c40.mts $w 4 > /tmp/w38r/log-$w.txt 2>&1 & done; wait; tail -n 4 /tmp/w38r/log-*.txt
