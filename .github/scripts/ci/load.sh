#!/usr/bin/env bash
# Print CPU use by process type every few seconds.
while sleep 4; do
  echo "LOAD $(cut -d' ' -f1-3 /proc/loadavg) $(top -bcn1 -w 400 | awk 'NR>7{n=$12; if(n ~ /chrom/){t="main"; if(match($0,/--type=[a-z-]+/)) t=substr($0,RSTART+7,RLENGTH-7); if(match($0,/--utility-sub-type=[a-zA-Z_.]+/)) t=substr($0,RSTART+19,RLENGTH-19); n="chrome:" t} else {k=split(n,a,"/"); n=a[k]} c[n]+=$9} END{for(k in c) if(c[k]>8) printf "%s=%d ",k,c[k]}')"
done
