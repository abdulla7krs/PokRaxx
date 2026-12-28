#!/data/data/com.termux/files/usr/bin/bash
# PokRaxx watchdog (started by ~/bin/server-start.sh as "pokraxx-watchdog"). Checks every 60 s:
#  1) sshd answers on this phone and is not running wild (the sandboxed projects are started through it)      2) big logs are trimmed
#  3) the PM2 daemon is alive (else: clean orphans, start it in a long-lived session)
#  4) the dashboard answers on 127.0.0.1:3101, and on :3203, the door the address leads to, when there is one (else: pm2 restart that program only)
#  5) the way to the internet is open, when the owner linked an address (else: pm2 restart it, but only while the internet itself works)
EVERY=${WD_EVERY:-60}
LOG=${WD_LOG:-$HOME/watchdog.log}
SSHD_LOG=${WD_SSHD_LOG:-$HOME/sshd.log}
ROOTFS=$PREFIX/var/lib/proot-distro/containers/ubuntu/rootfs
log() { echo "$(date "+%F %T") $*" >> "$LOG"; if [ "$(wc -l < "$LOG")" -gt 600 ]; then tail -n 400 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi; return 0; }
pm2_up() { pgrep -f "PM2 v[0-9]" >/dev/null; }

# ---- sshd ----
ssh_ok() { timeout 10 bash -c "exec 3<>/dev/tcp/127.0.0.1/8022" 2>/dev/null; }
# only the listeners: open sessions are separate "sshd-session" processes and are never touched
sshd_pids() { local p; for p in $({ pgrep -x sshd; pgrep -f 'bin/sshd -E'; } | sort -un); do case "$(readlink /proc/$p/exe 2>/dev/null)" in */sshd|*"/sshd (deleted)") echo "$p";; esac; done; }
sshd_restart() {
  local p i; log "sshd: $1 -> restart"
  for p in $(sshd_pids); do kill "$p" 2>/dev/null; done
  for i in 1 2 3; do [ -z "$(sshd_pids)" ] && break; sleep 1; done
  for p in $(sshd_pids); do log "sshd $p ignored a normal kill -> kill -9"; kill -9 "$p" 2>/dev/null; done; sleep 1
  # drop the flood from the log, or the next check would take the old lines for a new problem
  if [ -s "$SSHD_LOG" ]; then
    i=$(stat -c %s "$SSHD_LOG"); [ "$i" -gt 5000000 ] && log "sshd.log had grown to $((i / 1048576)) MB"
    tail -c 200000 "$SSHD_LOG" | grep -av '^accept: ' > "$SSHD_LOG.tail"; cat "$SSHD_LOG.tail" > "$SSHD_LOG"; rm -f "$SSHD_LOG.tail"
  fi
  "$PREFIX/bin/sshd" -E "$SSHD_LOG"
}
declare -A CPU=(); CPU_T=0
# running wild = its log ends in a flood of accept errors, or it used 40%+ of a core since the last check
sshd_wild() {
  local now p c wild=1; now=$(date +%s)
  [ "$(tail -c 3000 "$SSHD_LOG" 2>/dev/null | grep -ac '^accept: ')" -ge 5 ] && wild=0
  for p in $(sshd_pids); do
    c=$(awk '{sub(/^.*\) /,""); print $12+$13}' "/proc/$p/stat" 2>/dev/null); [ -n "$c" ] || continue
    [ -n "${CPU[$p]:-}" ] && [ "$now" -gt "$CPU_T" ] && [ $(((c - CPU[$p]) / (now - CPU_T))) -ge 40 ] && wild=0
    CPU[$p]=$c
  done
  CPU_T=$now; return $wild
}

# ---- logs ---- keep the last 200 KB of a log that grew past the limit (in place, so its writer is not disturbed)
trim() {
  local s; s=$(stat -c %s "$1" 2>/dev/null) || return 0
  [ "$s" -gt "$2" ] || return 0
  tail -c 200000 "$1" > "$1.tail" 2>/dev/null && cat "$1.tail" > "$1"; rm -f "$1.tail"
  log "trimmed $(basename "$1"), it was $((s / 1048576)) MB"
}

# ---- dashboard and tunnel ----
# any HTTP reply counts
http_ok() { timeout 15 bash -c "exec 3<>/dev/tcp/127.0.0.1/$1 && printf 'GET / HTTP/1.0\r\nHost: 127.0.0.1:$1\r\n\r\n' >&3 && head -c 5 <&3" 2>/dev/null | grep -aq "^HTTP/"; }
# the pages themselves, and the door the address leads to
LINK() { cat "$HOME/.pokraxx/link" 2>/dev/null; }
dash_ok() { http_ok 3101 && { [ -z "$(LINK)" ] || http_ok 3203; }; }
# cloudflared's own status page answers 200 while it has a connection to Cloudflare, 503 without one; it takes the first free of these ports
TUNNEL_PORTS=${WD_TUNNEL_PORTS:-"20241 20242 20243 20244 20245"}
tunnel_ok() { local p; if [ "$(LINK)" = ngrok ]; then curl -s -m 8 http://127.0.0.1:4040/api/tunnels 2>/dev/null | grep -q public_url; return; fi; for p in $TUNNEL_PORTS; do [ "$(curl -s -o /dev/null -m 8 -w '%{http_code}' "http://127.0.0.1:$p/ready" 2>/dev/null)" = 200 ] && return 0; done; return 1; }
net_ok() { local a; for a in ${WD_NET:-1.1.1.1/443 8.8.8.8/443}; do timeout 8 bash -c "exec 3<>/dev/tcp/$a" 2>/dev/null && return 0; done; return 1; }
# only talks to an existing daemon: a throwaway session must never spawn PM2
pm2_restart() { timeout 90 proot-distro login ubuntu -- bash -lc "pgrep -f 'PM2 v[0-9]' >/dev/null && pm2 restart $1" >/dev/null 2>&1 < /dev/null; }
# app processes left behind (parent = 1) when the PM2 daemon dies; they would run twice after resurrect
orphans() { ps -eo pid=,ppid=,args= | awk '$2==1' | grep -E "node |cloudflared tunnel|ngrok http|ssh -tt -i /root/.ezpm2gui/ezrun_key|npm start" | grep -v -E "pokraxx-watchdog|sshd" | awk '{print $1}'; }
declare -A FAILS=() TRIES=() WAIT=()
# check_app <pm2 name> <how to ask>: restart after so many failed checks in a row; after 3 useless restarts only retry every 15 checks
check_app() {
  local n=$1 need=$2; shift 2
  if "$@"; then
    [ "${TRIES[$n]:-0}" -gt 0 ] && log "$n is back"
    FAILS[$n]=0; TRIES[$n]=0; WAIT[$n]=0; return 0
  fi
  if [ "${WAIT[$n]:-0}" -gt 0 ]; then WAIT[$n]=$((WAIT[$n]-1)); return 0; fi
  FAILS[$n]=$((${FAILS[$n]:-0}+1))
  [ "${FAILS[$n]}" -lt "$need" ] && return 0
  # without internet the tunnel cannot connect and a restart does not help: it connects by itself when the internet is back, and gets the full time for it
  if [ "$n" != dashboard ] && ! net_ok; then FAILS[$n]=0; return 0; fi
  TRIES[$n]=$((${TRIES[$n]:-0}+1)); FAILS[$n]=0
  log "$n does not answer -> pm2 restart (try ${TRIES[$n]})"
  pm2_restart "$n" || log "pm2 restart $n failed"
  if [ "${TRIES[$n]}" -ge 3 ]; then WAIT[$n]=15; else WAIT[$n]=1; fi
}

if [ "${1:-}" = "--check" ]; then dash_ok && echo "dashboard OK" || echo "dashboard NOT ANSWERING"; [ -z "$(LINK)" ] || { tunnel_ok && echo "tunnel OK" || echo "tunnel NOT CONNECTED"; }; ssh_ok && echo "sshd OK" || echo "sshd NOT ANSWERING"; exit 0; fi

log "watchdog started"
while true; do
  sleep "$EVERY"
  if [ -z "$(sshd_pids)" ]; then sshd_restart "not running"
  elif sshd_wild; then sshd_restart "running wild"
  elif ! ssh_ok; then sshd_restart "not answering"
  fi
  trim "$SSHD_LOG" 5000000; trim "$HOME/.pokraxx/install.log" 3000000; trim "$ROOTFS/root/.pm2/pm2.log" 20000000
  if ! pm2_up; then
    sleep 20; pm2_up && continue
    O=$(orphans | tr '\n' ' ')
    log "PM2 daemon missing -> killing orphans [${O}] and resurrecting"
    [ -n "$O" ] && { kill $O 2>/dev/null; sleep 3; kill -9 $O 2>/dev/null; }
    nohup setsid proot-distro login ubuntu -- bash -lc "pm2 resurrect >/dev/null 2>&1; sleep infinity" >/dev/null 2>&1 < /dev/null &
    sleep 60
    pm2_up && log "PM2 back" || log "PM2 still missing"
    continue
  fi
  check_app dashboard 2 dash_ok
  [ -f "$HOME/.pokraxx/paused" ] || case "$(LINK)" in cloudflare|quick) check_app cloudflared 5 tunnel_ok;; ngrok) check_app ngrok 5 tunnel_ok;; esac
done
