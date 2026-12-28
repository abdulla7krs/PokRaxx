#!/data/data/com.termux/files/usr/bin/bash
# ezrun: run a project's start command (or install its libraries) inside an isolated proot.
# Only reachable through the dashboard's forced-command SSH key. Nothing from the project is evaluated outside proot.
set -u
read -r N MODE _ <<<"${SSH_ORIGINAL_COMMAND:-}"
MODE=${MODE:-run}
[[ "${N:-}" =~ ^[a-z0-9][a-z0-9_-]{1,40}$ ]] || { echo "bad project"; exit 2; }
[[ "${MODE:-run}" =~ ^(run|deps)$ ]] || { echo "bad mode"; exit 2; }
R=$PREFIX/var/lib/proot-distro/containers/ubuntu/rootfs
P="$R/root/apps/$N"
[ -d "$P" ] && [ ! -L "$P" ] || { echo "no project"; exit 2; }
H="$R/root/.project-homes/$N"; mkdir -p "$H/.tmp" "$H/apps/$N"
F=$PREFIX/var/lib/ezterm/proc; mkdir -p "$F"; for f in cpuinfo meminfo version; do cat /proc/$f > "$F/$f" 2>/dev/null; done
# Safety net for installs: the install step also writes its own exit code to a file, and the loop below stops waiting
# once that file appears, even if something keeps the sandbox open.
DONE="$H/.tmp/.ezdeps-exit"
if [ "${MODE:-run}" = deps ]; then
  rm -rf "$DONE"
  INNER='trap "echo \$? > /tmp/.ezdeps-exit" EXIT
cd "/root/apps/$EZ_PROJECT" || exit 2
if [ -f package.json ]; then echo "node $(node -v) / npm $(npm -v) (sandbox)"; if [ -f package-lock.json ]; then npm ci --omit=dev --no-audit --no-fund || { echo "npm ci failed, trying npm install"; npm install --omit=dev --no-audit --no-fund; }; else npm install --omit=dev --no-audit --no-fund; fi
elif [ -f requirements.txt ]; then [ -x venv/bin/python ] || python3 -m venv venv; venv/bin/pip install -r requirements.txt --disable-pip-version-check
else echo "no dependencies"; fi'
else
  INNER='cd "/root/apps/$EZ_PROJECT" || exit 2; [ -s .ezpanel-start ] || { echo "no start command (.ezpanel-start)"; exit 3; }; exec bash -c "$(cat .ezpanel-start)"'
fi
# proot-distro warns about our own bind mounts at every start; drop that line. The filter has to be a child of THIS script:
# written as "2> >(grep ...)" on the command below it became a child of proot, and then proot waited for the filter while the
# filter waited for proot. Because of that a finished install looked "running" for 15 minutes, and a bot that crashed inside
# the sandbox still looked "online", so PM2 never started it again (found 2026-12-23).
exec 3> >(exec grep --line-buffered -v "overlaps with an existing one" >&2)
# A planned restart of a website: the dashboard holds its port meanwhile, so that visitors wait instead of getting an error, and has
# left a note here. For this one start Node loads a small helper that asks for the port at the right moment (dashboard source:
# src/server/services/repair/frontDoor.ts and handover.ts). Without the note nothing changes.
HELPER=/usr/local/lib/node_modules/ezpm2gui/dist/server/services/repair/handover.js; EXTRA=()
if [ "$MODE" = run ] && [ -f "$H/.tmp/.ez-door" ] && [ ! -L "$H/.tmp/.ez-door" ] && [ -f "$R$HELPER" ]; then EXTRA=(-e "NODE_OPTIONS=--require=$HELPER"); fi
# run in its own process group; when the dashboard side hangs up (pm2 stop/restart), kill the whole sandbox
setsid proot-distro login ubuntu --isolated \
  -b "$H:/root" -b "$P:/root/apps/$N" -b "$H/.tmp:/tmp" -b "$F:/proc" \
  -w "/root/apps/$N" -e HOME=/root -e EZ_PROJECT="$N" -e LANG=C.UTF-8 -e NODE_ENV=production "${EXTRA[@]}" --hostname "$N" \
  -- bash -c "$INNER" 2>&3 3>&- &
PID=$!; exec 3>&-
cleanup() { trap - HUP TERM INT EXIT; kill -TERM -- -"$PID" 2>/dev/null; sleep 3; kill -KILL -- -"$PID" 2>/dev/null; }
trap cleanup HUP TERM INT EXIT
# also stop if the ssh session goes away without a signal
PARENT=$PPID
while kill -0 "$PID" 2>/dev/null; do
  kill -0 "$PARENT" 2>/dev/null || { cleanup; exit 0; }
  if [ "$MODE" = deps ] && [ -f "$DONE" ] && [ ! -L "$DONE" ]; then
    read -r -n 4 CODE < "$DONE"; [[ "$CODE" =~ ^[0-9]{1,3}$ ]] || CODE=1
    for _ in 1 2 3; do kill -0 "$PID" 2>/dev/null || break; sleep 1; done
    cleanup; rm -f "$DONE"; exit "$CODE"
  fi
  sleep 2
done
wait "$PID"; CODE=$?
rm -f "$DONE"
trap - HUP TERM INT EXIT
exit $CODE
