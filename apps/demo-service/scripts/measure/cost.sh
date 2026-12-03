#!/bin/zsh
# Cost capture (spec M §5.4): one JSON line every INTERVAL seconds (default 10) until killed.
# Usage: cost.sh <out.jsonl> [interval_s]
#   head_series       /api/v1/status/tsdb headStats.numSeries
#   samples_appended  prometheus_tsdb_head_samples_appended_total (type=float), read from Prometheus' own /metrics
#                     (this stack does not scrape Prometheus into itself, so it is not queryable via /api/v1/query).
#                     The rate is computed afterwards from consecutive lines.
#   lgtm_cpu_pct/lgtm_mem_mib   docker stats --no-stream traceops-lgtm-1
#   demo_cpu_pct/demo_rss_mib   ps on whatever listens on :8080 (null when nothing does)
set -u
OUT=${1:?usage: cost.sh <out.jsonl> [interval_s]}
INTERVAL=${2:-10}
PROM=${PROMETHEUS_URL:-http://localhost:9090}
CONTAINER=${LGTM_CONTAINER:-traceops-lgtm-1}
: > "$OUT"
while true; do
  t0=$(date +%s)
  head_series=$(curl -sf --max-time 5 "$PROM/api/v1/status/tsdb" | jq -r '.data.headStats.numSeries // empty')
  appended=$(curl -sf --max-time 5 "$PROM/metrics" | awk '/^prometheus_tsdb_head_samples_appended_total\{type="float"\}/ {print $2}')
  ds=$(docker stats --no-stream --format '{{.CPUPerc}} {{.MemUsage}}' "$CONTAINER" 2>/dev/null)
  lgtm_cpu=${${ds%% *}%\%}
  lgtm_mem=$(print -r -- "$ds" | awk '{v=$2; if (v ~ /GiB$/) {sub(/GiB/,"",v); printf "%.1f", v*1024} else if (v ~ /MiB$/) {sub(/MiB/,"",v); print v}}')
  pid=$(lsof -nP -iTCP:8080 -sTCP:LISTEN -t 2>/dev/null | head -1)
  demo_cpu=""; demo_rss=""
  if [ -n "$pid" ]; then
    read demo_cpu rss_kb <<< "$(ps -o %cpu=,rss= -p "$pid" 2>/dev/null)"
    [ -n "${rss_kb:-}" ] && demo_rss=$(awk -v k="$rss_kb" 'BEGIN{printf "%.1f", k/1024}')
  fi
  jq -cn --arg t "$(date -u +%FT%TZ)" --arg hs "$head_series" --arg ap "$appended" --arg lc "$lgtm_cpu" --arg lm "$lgtm_mem" --arg dc "$demo_cpu" --arg dr "$demo_rss" \
    '{t:$t, head_series:($hs|tonumber? // null), samples_appended:($ap|tonumber? // null), lgtm_cpu_pct:($lc|tonumber? // null), lgtm_mem_mib:($lm|tonumber? // null), demo_cpu_pct:($dc|tonumber? // null), demo_rss_mib:($dr|tonumber? // null)}' >> "$OUT"
  elapsed=$(( $(date +%s) - t0 ))
  [ $elapsed -lt $INTERVAL ] && sleep $((INTERVAL - elapsed))
done
