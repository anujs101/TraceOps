#!/bin/zsh
# Spec M measurement matrix: sequential, unattended. Run from anywhere, under caffeinate, with NOTHING else on the machine:
#   caffeinate -i apps/demo-service/scripts/measure/run-matrix.sh            # the 8 default runs
#   caffeinate -i apps/demo-service/scripts/measure/run-matrix.sh S2:2000    # explicit runs ("<scenario>:<export ms>"...)
# Default runs: S2:5000 x3 (control), S2:1000 x3, S1:1000 x2. The optional S2:2000 run is NOT in the default list.
#   --dry-run    pass --dry-run to the runner and skip cost/analysis (plumbing check; touches nothing live)
#   MEASURE_DIR  append into an existing docs/runs/measure-<UTC> (with START_N=<next run number>)
# Per run (docs/runs/measure-<UTC>/<n>-<S>-<ms>/): summary.json, app.log, scenario.out, cost.jsonl, series.json,
# analysis.json, gate.json, meta.json.  Needs only lgtm + Postgres up; no TraceOps app, no LLM, reads no .env.
# The matrix aborts ONLY on infrastructure failure (stack down, port busy, runner produced no summary).
# A measurement result (invalid run, S2 not resolved within the 8 min cap, S1 never resolving) is recorded, never an abort.
# STALE since the v1.8 runner (spec J §5.6, merged after M): the runner now needs the TraceOps API on :4000
# (check_stack below refuses it), drops until resolved (cap 480 s) and rolls back. A re-run needs that reconciled.
set -u
setopt null_glob
HERE=${0:A:h}
REPO=${HERE:h:h:h:h}
SVC=$REPO/apps/demo-service
DROP_S=480  # the runner's own drop cap (DROP_CAP_S), for the cap check below; NOT passed to the runner any more
RECOVER_S=${RECOVER_S:-120}
PROM=${PROMETHEUS_URL:-http://localhost:9090}
DRY=0
SPECS=()
for a in "$@"; do if [ "$a" = "--dry-run" ]; then DRY=1; else SPECS+=("$a"); fi; done
[ ${#SPECS[@]} -eq 0 ] && SPECS=(S2:5000 S2:5000 S2:5000 S2:1000 S2:1000 S2:1000 S1:1000 S1:1000)
# export ms must be a whole number of seconds: the analysis step (and so the lead unit) is MS/1000 in integer seconds
for s in $SPECS; do [[ $s =~ '^S[12]:[1-9][0-9]*000$' ]] || { echo "bad run spec '$s' (want S1|S2:<ms>, ms a multiple of 1000)"; exit 64; }; done

STAMP=$(date -u +%Y%m%dT%H%M%SZ)
M=${MEASURE_DIR:-$REPO/docs/runs/measure-$STAMP}
mkdir -p $M
LOG=$M/matrix.log
say() { echo "$@" | tee -a $LOG; }
cd $REPO
say "matrix start $(date -u +%FT%TZ) on $(git rev-parse --short HEAD) runs: $SPECS dry=$DRY drop_s=$DROP_S"

busy() { lsof -nP -iTCP:4000 -iTCP:8080 -sTCP:LISTEN >/dev/null 2>&1; }
check_stack() {  # infrastructure only
  local up; up=$(docker ps --format '{{.Names}}' | sort | tr '\n' ' ')
  [ "$up" = "traceops-lgtm-1 traceops-postgres-1 " ] || { say "ABORT: expected exactly lgtm + postgres up, got: $up"; return 1; }
  curl -sf --max-time 5 $PROM/api/v1/status/buildinfo >/dev/null || { say "ABORT: Prometheus not reachable at $PROM"; return 1; }
  busy && { say "ABORT: :4000 or :8080 is busy (no TraceOps app, no demo-service may run)"; return 1; }
  return 0
}
stop_app() {
  pkill -INT -f "load/cli.ts" 2>/dev/null
  for p in $(lsof -nP -iTCP:8080 -sTCP:LISTEN -t 2>/dev/null); do kill $p 2>/dev/null; done
  for i in $(seq 1 40); do lsof -nP -iTCP:8080 -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done
}

n=${START_N:-0}
for spec in $SPECS; do
  n=$((n+1)); SC=${spec%%:*}; MS=${spec##*:}; TAG=$n-$SC-$MS; D=$M/$TAG; mkdir -p $D
  check_stack || exit 2
  say "[$TAG] start $(date -u +%FT%TZ) load: $(uptime | sed 's/.*load/load/')"
  echo "{\"n\":$n,\"scenario\":\"$SC\",\"export_interval_ms\":$MS,\"drop_s\":$DROP_S,\"started\":\"$(date -u +%FT%TZ)\",\"uptime\":\"$(uptime | sed 's/"//g')\"}" > $D/meta.json

  before_list=($SVC/runs/$SC-*-summary.json(N)); before=$(print -l -- $before_list | sort)
  COSTPID=""
  if [ $DRY = 0 ]; then ./apps/demo-service/scripts/measure/cost.sh $D/cost.jsonl 10 & COSTPID=$!; fi
  OTEL_METRIC_EXPORT_INTERVAL_MS=$MS npm run scenario -w apps/demo-service -- $SC $([ $DRY = 1 ] && echo --dry-run) > $D/scenario.out 2>&1
  rc=$?
  [ -n "$COSTPID" ] && { sleep 12; kill $COSTPID 2>/dev/null; wait $COSTPID 2>/dev/null; }
  stop_app
  after_list=($SVC/runs/$SC-*-summary.json(N)); new=$(comm -13 <(echo "$before") <(print -l -- $after_list | sort) | grep . | tail -1)
  if [ -z "$new" ]; then say "[$TAG] ABORT: runner produced no summary (exit $rc); infrastructure failure, see $D/scenario.out"; exit 2; fi
  cp $new $D/summary.json; cp ${new%-summary.json}-app.log $D/app.log 2>/dev/null
  say "[$TAG] runner exit $rc; $(grep 'scenarioValid' $D/scenario.out | tail -1)"

  if [ $DRY = 0 ]; then
    # gate: the verdict as printed (v1.8) and the v1.7 conditions (S2: baseline clean, alert fired, ELU max >= 0.9; S1: as printed)
    jq '{v18_printed: .verdict, v17: (if .scenario=="S2" then (.summary as $s | ([ (if $s.baseline_clean then empty else "baseline not clean" end), (if $s.latency_alert_fired then empty else "latency alert did not fire" end), (if $s.eventloop_utilization_max>=0.9 then empty else "event loop not saturated" end) ]) as $r | {valid: ($r|length==0), reasons: $r}) else .verdict end)}' $D/summary.json > $D/gate.json
    npx tsx apps/demo-service/scripts/measure/onsets-cli.ts $D/summary.json $((MS/1000 > 0 ? MS/1000 : 1)) --out $D > $D/analysis.out 2>&1
    arc=$?; say "[$TAG] analysis exit $arc; gate $(jq -c '{v18:.v18_printed.valid, v17:.v17.valid}' $D/gate.json)"
    if [ $arc = 0 ]; then
      d2r=$(jq -r '.replay.drop_to_resolved_s' $D/analysis.json); det=$(jq -r '.replay.detected_at' $D/analysis.json)
      say "[$TAG] replay detected_at=$det drop_to_resolved_s=$d2r"
      if [ $SC = S2 ]; then
        if [ "$d2r" = "null" ] || [ "$d2r" -gt $DROP_S ]; then say "[$TAG] S2 NOT RESOLVED WITHIN CAP ($DROP_S s): recorded, matrix continues"; fi
        # resolve_after (4) x 15 s: a resolve sooner than this after the drop means the healthy streak began before it
        if [ "$d2r" != "null" ] && [ "$d2r" -lt 60 ]; then say "[$TAG] WARNING: resolved at drop+${d2r}s (< 60 s): healthy streak began before the drop, not a drop-driven resolve"; fi
      else
        [ "$d2r" = "null" ] && say "[$TAG] S1 did not resolve under the fault: expected (pass)" || say "[$TAG] S1 RESOLVED at drop+${d2r}s: unexpected, recorded"
      fi
    fi
  fi

  # healthy recovery: FAULT=none at 6 rps, then stop; the next run's own 5 min cool-down ages the samples out
  if [ $DRY = 0 ]; then
    (cd $SVC && FAULT=none SERVICE_VERSION=1.0.0 OTEL_METRIC_EXPORT_INTERVAL_MS=$MS npm start > $D/recover-app.log 2>&1 &)
    up=0; for i in $(seq 1 120); do curl -sf localhost:8080/healthz >/dev/null && { up=1; break; }; sleep 0.25; done
    [ $up = 1 ] || say "[$TAG] WARNING: recovery instance never answered /healthz in 30 s; recovery load runs against nothing (see recover-app.log)"
    env RPS=6 SECONDS=$RECOVER_S npm run load -w apps/demo-service > $D/recover-load.log 2>&1
    stop_app
  fi
  say "[$TAG] done $(date -u +%FT%TZ)"
done
say "matrix done $(date -u +%FT%TZ) load: $(uptime | sed 's/.*load/load/')"
