#!/bin/sh
# NEBULA CONTROL — Hardened Read-Only System Telemetry Publisher (<0.1% CPU, 32-bit mipsel safe)
# Writes /tmp/creality/original/sys_metrics.json every 5s (served at /downloads/original/sys_metrics.json).

OUT_DIR="/tmp/creality/original"
OUT="$OUT_DIR/sys_metrics.json"
TMP="$OUT_DIR/.sys_metrics.$$.tmp"
LOCKFILE="/var/run/nebula_sys_metrics.lock"

mkdir -p "$OUT_DIR" /var/run 2>/dev/null || true

# Singleton PID guard
if [ -f "$LOCKFILE" ]; then
  OLD_PID=$(cat "$LOCKFILE" 2>/dev/null)
  if [ -n "$OLD_PID" ] && [ "$OLD_PID" != "$$" ] && kill -0 "$OLD_PID" 2>/dev/null; then
    exit 0
  fi
fi
echo "$$" > "$LOCKFILE"
trap 'rm -f "$TMP" "$LOCKFILE"' EXIT
trap 'exit 0' INT TERM

# Sanitize device strings (alphanumeric + safe punctuation only -> zero JSON injection)
SN=$(/usr/bin/get_sn_mac.sh sn 2>/dev/null | tr -cd 'A-Za-z0-9._:-')
KERNEL=$(uname -r 2>/dev/null | tr -cd 'A-Za-z0-9._+-')

# Prime initial /proc/stat jiffies via 64-bit awk floats (avoids 32-bit ash overflow after 1.24 days)
read_cpu_pair() {
  awk '/^cpu /{idle=$5+$6; tot=$2+$3+$4+$5+$6+$7+$8; printf "%.0f %.0f", idle, tot; exit}' /proc/stat 2>/dev/null
}
set -- $(read_cpu_pair)
PREV_IDLE=${1:-0}
PREV_TOTAL=${2:-0}
sleep 1

while true; do
  mkdir -p "$OUT_DIR" 2>/dev/null || true

  # CPU % via awk float delta (immune to 32-bit signed integer wrap)
  set -- $(read_cpu_pair)
  CUR_IDLE=${1:-0}
  CUR_TOTAL=${2:-0}
  CPU_PCT=$(awk -v pi="$PREV_IDLE" -v pt="$PREV_TOTAL" -v ci="$CUR_IDLE" -v ct="$CUR_TOTAL" \
    'BEGIN{dt=ct-pt; di=ci-pi; if(dt>0){p=int((100*(dt-di))/dt+0.5); if(p<0)p=0; if(p>100)p=100; print p} else print 0}')
  PREV_IDLE=$CUR_IDLE
  PREV_TOTAL=$CUR_TOTAL

  # RAM from /proc/meminfo (KB)
  set -- $(awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} /^MemFree:/{f=$2} END{av=(a!=""?a:f); u=t-av; if(u<0)u=0; printf "%.0f %.0f", t+0, u+0}' /proc/meminfo 2>/dev/null)
  MEM_TOTAL=${1:-0}
  MEM_USED=${2:-0}

  # Storage (/usr/data) in KB — POSIX single-line df -Pk prevents long-mount line wrapping
  set -- $(df -Pk /usr/data 2>/dev/null | awk 'NR==2 {printf "%.0f %.0f %.0f", $2+0, $3+0, $4+0}')
  DISK_TOTAL=${1:-0}
  DISK_USED=${2:-0}
  DISK_FREE=${3:-0}

  # Uptime (seconds)
  UPTIME_S=$(awk '{printf "%.0f", $1+0}' /proc/uptime 2>/dev/null)
  UPTIME_S=${UPTIME_S:-0}

  # SoC Thermal (strict numeric validation + awk -v parameter passing)
  TEMP_C="null"
  if [ -r /sys/class/thermal/thermal_zone0/temp ]; then
    RAW_T=$(tr -d '\r\n ' < /sys/class/thermal/thermal_zone0/temp 2>/dev/null)
    case "$RAW_T" in
      ''|*[!0-9-]*) TEMP_C="null" ;;
      *) TEMP_C=$(awk -v t="$RAW_T" 'BEGIN{printf "%.1f", t/1000}') ;;
    esac
  fi
  [ -z "$TEMP_C" ] && TEMP_C="null"

  # Network RX/TX bytes — %.0f avoids 2 GiB 32-bit %d truncation on mipsel
  set -- $(awk '/wlan0:|eth0:/{gsub(/:/," "); rx+=$2; tx+=$10} END{printf "%.0f %.0f", rx+0, tx+0}' /proc/net/dev 2>/dev/null)
  NET_RX=${1:-0}
  NET_TX=${2:-0}

  TS=$(date +%s 2>/dev/null)
  TS=${TS:-0}

  cat > "$TMP" <<EOF
{"cpu_pct":${CPU_PCT:-0},"mem_total_kb":$MEM_TOTAL,"mem_used_kb":$MEM_USED,"disk_total_kb":$DISK_TOTAL,"disk_used_kb":$DISK_USED,"disk_free_kb":$DISK_FREE,"uptime_s":$UPTIME_S,"soc_temp_c":$TEMP_C,"net_rx_bytes":$NET_RX,"net_tx_bytes":$NET_TX,"sn":"$SN","kernel":"$KERNEL","ts":$TS}
EOF
  mv -f "$TMP" "$OUT"
  sleep 5
done
