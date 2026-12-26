#!/bin/bash
# CIV-6986 and CIV-6987 part 1: every card, list and MCP answer before (3802b72fa7) and after, one shard of 8. Both sides ask this checkout's questions.
B=tmp/also/3802b72fa7; rm -rf $B/scripts/audit/card-compare; cp -R scripts/audit/card-compare $B/scripts/audit/; mkdir -p /tmp/c6987/out
npm run -s build:agency-index; for s in "$@"; do npx tsx scripts/audit/card-compare.ts --base-src=$B --shard=$s/8 --out=tmp/o/$s 2>&1 | tail -24 | cut -c1-250; c=${PIPESTATUS[0]}; echo "EXIT $s $c"; wc -l tmp/o/$s/changes.jsonl; cp tmp/o/$s/report.md /tmp/c6987/out/report-$s.md; head -c 2000000 tmp/o/$s/changes.jsonl > /tmp/c6987/out/changes-$s.jsonl; done
