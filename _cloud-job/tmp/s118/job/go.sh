#!/bin/bash
export NODE_OPTIONS="$NODE_OPTIONS --max-old-space-size=10000"; mkdir -p /tmp/s118/o; npx tsx /tmp/s118/job/c.mts tmp/dry-run/$1/change $PWD
