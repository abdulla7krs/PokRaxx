#!/data/data/com.termux/files/usr/bin/bash
# PokRaxx: makes a server of this phone. Runs inside Termux, started by the computer over the USB cable:
#   adb shell run-as com.termux files/usr/bin/bash /data/local/tmp/pokraxx/setup.sh PART
# parts: state | view | base | ubuntu | back | server | started   the installation.   stop | keep   before it is made new or taken away. Each can be started again; what is done already is not done twice.
#        programs | link-login | link-make | link-quick | link-ngrok | unlink | code | door   the address, once the server runs
#        keys | key-drop | key-name   the fingerprints.   dash   a newer dashboard over an older one
# To the computer: lines that begin with @ (part of the work, failures). Everything else is shown as it is, and also on the phone's own screen.
set -u
S=${PX_SRC:-/data/local/tmp/pokraxx}; B=/data/data/com.termux/files; export PREFIX=$B/usr HOME=$B/home TMPDIR=$B/usr/tmp LANG=C.UTF-8 PATH=$B/usr/bin:/system/bin:/system/xbin; unset LD_LIBRARY_PATH
for l in libtermux-exec-ld-preload.so libtermux-exec.so; do [ -f "$PREFIX/lib/$l" ] && { export LD_PRELOAD=$PREFIX/lib/$l; break; }; done
P=$HOME/.pokraxx; C=ubuntu; DOOR=3203; BOX=$PREFIX/var/lib/proot-distro/containers/$C; R=$BOX/rootfs; ME=$(id -un); umask 077; cd "$B" || { echo "@fail termux no-termux"; exit 1; }
say() { echo "$*"; [ -d "$P" ] && echo "$*" >> "$P/install.log"; return 0; }
part() { [ "$1" = "${LASTPART:-}" ] || echo "@part $1"; LASTPART=$1; }
fail() { say "stopped: $2"; echo "@fail $1 $2"; exit 1; }
again() { "$B/usr/bin/bash" "$S/setup.sh" "$@"; }   # another part of this file, which the phone may read but not start by itself
D=$R/usr/local/lib/node_modules/ezpm2gui; ver() { sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' | head -n 1; }   # the dashboard, and which one it is
show() { while IFS= read -r l; do l=${l//$'\r'/}; [ -n "$l" ] && say "  $l"; done; }

case "${1:-}" in
state) # what is here already
  echo "user $ME"; [ -x usr/bin/dpkg ] && echo "ready yes"; [ -f "$P/done" ] && echo "server pokraxx $(cat "$P/done")"; [ ! -f "$P/done" ] && { [ -e home/bin/watchdog.sh ] || [ -d usr/var/lib/proot-distro/containers/ubuntu/rootfs/root/.ezpm2gui ] && [ ! -f "$P/ours" ]; } && echo "server other"
  used=$([ -f "$P/ours" ] || ls -A home 2>/dev/null | grep -vxE 'storage|bin|\.(bash_history|bash_logout|bashrc|cache|config|local|profile|suroot|termux|pokraxx|ssh|hushlogin)' | head -n 3 | tr '\n' ' '); [ -z "$used" ] || echo "used $used"
  [ -f "$P/base" ] && echo "have base"; [ -f "$BOX/.px-ready" ] || [ -f "$P/ubuntu" ] && echo "have ubuntu"; [ -f "$P/server" ] && echo "have server"; echo "free $(df -Pk "$B" | awk 'NR==2 {print int($4 / 1024)}')"; echo "link $(cat "$P/link" 2>/dev/null)"; [ -f "$B/px-keep/ok" ] && echo "kept yes"; [ -f "$P/paused" ] && echo "paused yes"
  echo "projects $(ls "$R/root/apps" 2>/dev/null | tr '\n' ' ')"; echo "host $(grep -oE '"host": *"[^"]+"' "$R/root/.ezpm2gui/config/key-door.json" 2>/dev/null | cut -d'"' -f4)"; echo "tunnel $(sed -n 's/^tunnel: //p' "$R/root/cloudflared/config.yml" 2>/dev/null | head -n 1)"; echo "dash $(ver < "$D/package.json" 2>/dev/null)"; exit 0;;

view) # the phone's own screen shows what happens
  mkdir -p "$P"; : > "$P/ours"; : >> "$P/install.log"; : > "$P/installing"; cp "$S/files/view.sh" "$P/view.sh"; touch home/.hushlogin home/.bashrc
  grep -q 'pokraxx/view.sh' home/.bashrc || printf '%s\n' '# PokRaxx: starts the server when Termux opens, and shows how it is doing' '[ -x ~/bin/server-start.sh ] && [ ! -e ~/.pokraxx/installing ] && ~/bin/server-start.sh' '[ -f ~/.pokraxx/view.sh ] && [ -t 1 ] && bash ~/.pokraxx/view.sh' >> home/.bashrc
  mkdir -p home/.termux; cp "$S/files/colors.properties" home/.termux/colors.properties; [ -f home/.termux/font.ttf ] || true; exit 0;;

base) # Termux's own packages, all from the computer: no internet needed
  mkdir -p "$P"; [ -f "$P/base" ] && { part 1; exit 0; }; say "Checking the files"; (cd "$S" && grep ' debs/' SUMS | sha256sum -c --quiet -) >/dev/null 2>&1 || fail damaged "a package arrived incomplete"
  A=$P/apt; mkdir -p "$A/lists/partial" "$A/cache/archives/partial"; echo "deb [trusted=yes] file:$S/debs ./" > "$A/local.list"; rm -f usr/var/lib/dpkg/lock* 2>/dev/null; dpkg --configure -a < /dev/null 2>&1 | show
  own=(-o "Dir::Etc::sourcelist=$A/local.list" -o Dir::Etc::sourceparts=- -o "Dir::State::lists=$A/lists" -o "Dir::Cache=$A/cache" -o Acquire::Languages=none -o APT::Get::List-Cleanup=0 -o Dpkg::Options::=--force-confnew -o Dpkg::Options::=--force-overwrite -o Dpkg::Use-Pty=0 -y --no-install-recommends); export DEBIAN_FRONTEND=noninteractive
  apt-get "${own[@]}" -q update < /dev/null 2>&1 | grep -E '^[EW]:' | show; say "Installing $(ls "$S"/debs/*.deb | wc -l) packages"
  run() { local from=$1 long=$2; shift 2; { apt-get "${own[@]}" -o APT::Status-Fd=3 "$@" 3>&1 < /dev/null 2>&1; echo "end:$?"; } | { e=1; while IFS= read -r l; do case "$l" in pmstatus:*) q=${l#*:*:}; part "$(awk -v f="$from" -v g="$long" -v x="${q%%:*}" 'BEGIN{printf "%.3f", f + g * x / 100}')";; dlstatus:*) ;; end:*) e=${l#end:};; "Unpacking "*|"Setting up "*) say "  ${l% ...}";; "("*|"Preparing "*|"Selecting "*|"") ;; *) echo "$l" >> "$P/apt.log";; esac; done; return "$e"; }; }
  run 0 .55 dist-upgrade && run .55 .45 install proot-distro openssh zstd procps termux-api || { tail -n 6 "$P/apt.log" | show; fail termux "the tools could not be installed"; }
 for t in proot-distro proot sshd ssh-keygen zstd; do command -v $t >/dev/null || fail termux "$t is missing"; done; echo ok | zstd -q | zstd -dqc >/dev/null 2>&1 || fail termux "the tools do not run"; : > "$P/base"; part 1; exit 0;;

ubuntu) # the ready-made system; how much is read of the archive is how far it is
  [ -f "$P/ubuntu" ] && [ -d "$R/root/.ezpm2gui" ] && { part 1; exit 0; }; A=$S/ubuntu.tar.zst; say "Checking the system"; (cd "$S" && grep ' ubuntu.tar.zst' SUMS | sha256sum -c --quiet -) >/dev/null 2>&1 || fail damaged "the system arrived incomplete"
  free=$(df -Pk "$B" | awk 'NR==2 {print int($4 / 1024)}'); [ "$free" -ge 2500 ] || fail space "$free MB free"; [ -d "$BOX" ] && { say "Clearing what an earlier try left"; proot-distro remove "$C" < /dev/null 2>&1 | show; rm -rf "$BOX"; }
  say "Unpacking Ubuntu"; all=$(stat -c %s "$A"); T=$(mktemp); (proot-distro install --name "$C" "$A" < /dev/null > "$T" 2>&1; echo $? > "$T.end") & w=$!
  b=0; while [ ! -s "$T.end" ]; do sleep 1; for q in $(pgrep -f 'proot-distro install|proot_distro' 2>/dev/null); do x=$(awk '/^rchar/{print $2}' "/proc/$q/io" 2>/dev/null); [ "${x:-0}" -gt "$b" ] && b=$x; done; part "$(awk -v a="$b" -v b="$all" 'BEGIN{x=a/b*.97; x=x>.97?.97:x; printf "%.3f", x}')"; kill -0 $w 2>/dev/null || break; done
  wait $w; tail -n 4 "$T" | show; e=$(cat "$T.end" 2>/dev/null); rm -f "$T" "$T.end"; [ "$e" = 0 ] && [ -x "$R/usr/local/bin/node" ] || fail unknown "Ubuntu could not be unpacked"
  say "Starting it once"; v=$(proot-distro login "$C" -- bash -lc 'node --version && . /etc/os-release && echo "$PRETTY_NAME"' < /dev/null 2>/dev/null | tr '\n' ' '); case "$v" in v[0-9]*Ubuntu*) say "  $v";; *) say "  not from the cable, Termux itself will start it";; esac; : > "$P/ubuntu"; part 1; exit 0;;

server) # the dashboard's settings and its keys. Everything secret is made here, on this phone, now
  [ -f "$P/server" ] && { part 1; exit 0; }; [ -d "$R/root/.ezpm2gui" ] || fail unknown "Ubuntu is missing"; E=$R/root/.ezpm2gui; mkdir -p "$E/config" "$R/root/apps"
  mkdir -p home/bin home/.ssh home/.termux/boot
  say "Putting the server's files in place"; cp "$S"/files/bin/*.sh home/bin/; chmod 700 home/bin/*.sh home/.ssh "$E" "$E/config"; again dash || exit 1; part 0.2
  say "Making new keys"; [ -s usr/etc/ssh/ssh_host_ed25519_key ] || ssh-keygen -q -t ed25519 -N '' -f usr/etc/ssh/ssh_host_ed25519_key < /dev/null; for k in ezrun ezterm; do [ -s "$E/${k}_key" ] || ssh-keygen -q -t ed25519 -N '' -C "$k" -f "$E/${k}_key" < /dev/null; done; [ -s "$E/secret" ] || head -c 48 /dev/urandom | base64 | tr -d '+/=\n' | head -c 48 > "$E/secret"; part 0.5
  { echo '# PokRaxx: only the two keys of the dashboard, each for one script, and only from this phone itself'; for k in ezrun ezterm; do echo "restrict,pty,from=\"127.0.0.1,::1\",command=\"~/bin/$k.sh\" $(cat "$E/${k}_key.pub")"; done; } > home/.ssh/authorized_keys
  cat > usr/etc/ssh/sshd_config <<X
# PokRaxx: this phone only, by key only
Port 8022
ListenAddress 127.0.0.1
ListenAddress ::1
HostKey $PREFIX/etc/ssh/ssh_host_ed25519_key
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
MaxAuthTries 3
AllowTcpForwarding no
AllowAgentForwarding no
X11Forwarding no
PermitTunnel no
PrintMotd no
X
  chmod 600 home/.ssh/authorized_keys "$E"/*_key "$E/secret"; printf '#!/bin/bash\n# a project runs in its own sandbox: Termux opens it, so the way goes through its ssh\nexec ssh -tt -i /root/.ezpm2gui/ezrun_key -p 8022 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ServerAliveInterval=30 %s@127.0.0.1 "$1 $2"\n' "$ME" > "$E/ezrun-client.sh"; chmod 700 "$E/ezrun-client.sh"
  sed "s/@USER@/$ME/" "$S/files/ecosystem.config.js" > "$E/ecosystem.config.js"; cp "$S/files/boot.sh" home/.termux/boot/start.sh; chmod 700 home/.termux/boot/start.sh; for f in home/bin/*.sh home/.termux/boot/start.sh; do bash -n "$f" || fail damaged "$f"; done; sshd -t 2>&1 | show; part 0.8
  rm -f "$P/installing"; echo "${PX_VERSION:-1}" > "$P/server"; say "Ready to start"; part 1; exit 0;;

started) echo "${PX_VERSION:-1}" > "$P/done"; rm -f "$P/installing"; say "The server is running"; exit 0;;
stop) # everything this server runs, the watchdog first, or it would start PM2 again
  [ -f "$P/ours" ] || fail used "not made by PokRaxx"; ALL='PM2 v[0-9]|ezrun-client\.sh|bin/ezrun\.sh|\.project-homes/|cloudflared tunnel|ngrok http|ezpm2gui/dist/server'; for p in $(pgrep -f '^pokraxx-watchdog'); do kill "$p" 2>/dev/null; done; say "Stopping the server"
  timeout 90 proot-distro login "$C" -- bash -lc 'pgrep -f "PM2 v[0-9]" >/dev/null && pm2 kill' < /dev/null >/dev/null 2>&1; for i in $(seq 1 15); do pgrep -f "$ALL" >/dev/null || break; sleep 1; done; for p in $(pgrep -f "$ALL"); do kill -9 "$p" 2>/dev/null; done; exit 0;;
keep) # [address]: projects, password and settings go beside the installation, in one move each, and come back with "back"
  [ -f "$P/ours" ] || fail used "not made by PokRaxx"; K=$B/px-keep; [ -d "$R/root/.ezpm2gui" ] || { [ -f "$K/ok" ] || [ ! -d "$K" ] || : > "$K/ok"; exit 0; }; [ -f "$K/ok" ] && mv "$K" "$K-$(date +%s)"; mkdir -p "$K"; say "Keeping your projects"
  for d in apps .project-homes .ezpm2gui; do [ -e "$R/root/$d" ] || continue; [ ! -e "$K/$d" ] || mv "$K/$d" "$K/$d.$(date +%s)"; mv "$R/root/$d" "$K/$d" || fail unknown "could not keep $d"; done; cp "$R/root/.pm2/dump.pm2" "$K/dump.pm2" 2>/dev/null; cp "$P/link" "$K/link" 2>/dev/null
  if [ "${2:-}" = address ]; then for d in cloudflared/config.yml cloudflared/start.sh .cloudflared ngrok; do [ -e "$R/root/$d" ] && mkdir -p "$K/address/$(dirname "$d")" && cp -r "$R/root/$d" "$K/address/$d"; done; else rm -f "$K/link"; fi
  : > "$K/ok"; exit 0;;
back) K=$B/px-keep; [ -f "$K/ok" ] || exit 0; [ -d "$R/root" ] || fail unknown "Ubuntu is missing"; say "Putting your projects back"
  for d in apps .project-homes .ezpm2gui; do [ -e "$K/$d" ] || continue; rm -rf "${R:?}/root/$d"; mv "$K/$d" "$R/root/$d" || fail unknown "could not put $d back"; done; [ -d "$K/address" ] && cp -r "$K/address/." "$R/root/"; [ -s "$K/link" ] && cp "$K/link" "$P/link"
  # the projects start as before; the dashboard and the tunnel are set up new
  [ -s "$K/dump.pm2" ] && cp "$K/dump.pm2" "$R/root/.px-dump" && mkdir -p "$R/root/.pm2" && proot-distro login "$C" -- node -e 'const f=require("fs"),own=["dashboard"].concat(process.argv[1]?[]:["cloudflared","ngrok"]),l=JSON.parse(f.readFileSync("/root/.px-dump","utf8")).filter(p=>!own.includes(p.name));f.writeFileSync("/root/.pm2/dump.pm2",JSON.stringify(l))' "$([ -d "$K/address" ] && echo 1)" < /dev/null; rm -f "$R/root/.px-dump"; ls "$R/root/apps" | while read -r q; do say "  $q"; done; rm -rf "$K"; part 1; exit 0;;
dash) # [restart]: the dashboard that came with this version of the app, if the one here is older. Projects, password, fingerprints and addresses stay as they are
  A=$S/files/dashboard.tgz; [ -s "$A" ] && [ -d "$D/node_modules" ] || exit 0; n=$(tar -xzOf "$A" package/package.json 2>/dev/null | ver); [ -n "$n" ] && [ "$n" != "$(ver < "$D/package.json")" ] || exit 0; (cd "$S" && grep ' files/dashboard.tgz' SUMS | sha256sum -c --quiet -) >/dev/null 2>&1 || fail damaged "the dashboard arrived incomplete"
  say "Bringing the dashboard up to date"; T="${D:?}.new"; O="${D:?}.old"; rm -rf "${T:?}" "${O:?}"; mkdir "$T" "$O" && tar -xzf "$A" -C "$T" --strip-components=1 && [ -s "$T/dist/server/index.js" ] && [ -s "$T/src/client/build/index.html" ] || { rm -rf "${T:?}" "${O:?}"; fail unknown "the dashboard could not be unpacked"; }
  for d in dist src bin; do [ ! -e "$D/$d" ] || mv "$D/$d" "$O/$d"; mv "$T/$d" "$D/$d" || fail unknown "the dashboard could not be put in place"; done; for f in package.json LICENSE NOTICE README.md; do [ ! -e "$T/$f" ] || mv -f "$T/$f" "$D/$f"; done; rm -rf "${T:?}" "${O:?}"
  [ "${2:-}" != restart ] || proot-distro login "$C" -- bash -lc "pgrep -f 'PM2 v[0-9]' >/dev/null || exit 3; pm2 restart dashboard >/dev/null 2>&1" < /dev/null || fail unknown "the dashboard did not start again"; say "  $n"; exit 0;;
programs) # one line for each program that really runs here
  for x in "dashboard ezpm2gui/dist/server/index" "keeper PM2 v[0-9]" "logs pm2-logrotate" "tunnel (cloudflared tunnel|ngrok http)"; do pgrep -f "${x#* }" >/dev/null && echo "ok ${x%% *}"; done; for q in $(ls "$R/root/apps" 2>/dev/null); do pgrep -f "ezrun-client.sh $q run" >/dev/null && echo "ok $q" || echo "off $q"; done; exit 0;;

link-login) # the owner signs in at Cloudflare in his own browser and picks his domain; Cloudflare then hands the phone a note for that one domain
  rm -f "$R/root/.cloudflared/cert.pem"; box() { proot-distro login "$C" -- bash -lc "$1" < /dev/null 2>&1; }; box 'timeout 900 /root/cloudflared/cloudflared tunnel login' | while IFS= read -r l; do u=$(grep -oE 'https://dash\.cloudflare\.com/argotunnel[^ ]*' <<<"$l"); [ -n "$u" ] && echo "@url $u"; done
  A=$R/root/.cloudflared/cert.pem; [ -s "$A" ] || fail address "not approved"; echo "@cert $(base64 -w0 "$A")"; rm -f "$A"; exit 0;;
link-have) # LABEL: this phone has made that name before, and holds the key of its tunnel
  h=$(sed -n 's/^  - hostname: //p' "$R/root/cloudflared/config.yml" 2>/dev/null | head -n 1); f=$(sed -n 's/^credentials-file: //p' "$R/root/cloudflared/config.yml" 2>/dev/null | head -n 1); [ -n "$h" ] && [ "${h%%.*}" = "${2:-}" ] && [ -s "$R$f" ] && [ -s "$R/root/cloudflared/start.sh" ] && again link-on cloudflare "$h"; exit 0;;
link-make) # LABEL: the tunnel, and the name in front of the domain. A name that is taken is never overwritten
  L=${2:-server}; [[ "$L" =~ ^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$ ]] || fail address "bad name"; read -r K; A=$R/root/.cloudflared/cert.pem; mkdir -p "${A%/*}"; trap 'rm -f "$A"' EXIT; base64 -d <<<"$K" > "$A" 2>/dev/null; [ -s "$A" ] || fail address "not approved"; box() { proot-distro login "$C" -- bash -lc "$1" < /dev/null 2>&1; }; n=pokraxx-$(head -c 4 /dev/urandom | od -An -tx1 | tr -d ' \n'); o=$(box "/root/cloudflared/cloudflared tunnel create $n"); id=$(grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' <<<"$o" | tail -n 1); [ -n "$id" ] || { echo "$o" | tail -n 2 | show; fail address "no tunnel"; }
  o=$(box "/root/cloudflared/cloudflared tunnel route dns $id $L"); h=$(grep -oE 'Added CNAME [^ ]+' <<<"$o" | cut -d' ' -f3); if [ -z "$h" ]; then echo "$o" | tail -n 2 | show; box "/root/cloudflared/cloudflared tunnel delete -f $id" >/dev/null; grep -qi 'already exists' <<<"$o" && fail address "taken"; fail address "no name"; fi
  printf 'tunnel: %s\ncredentials-file: /root/.cloudflared/%s.json\ningress:\n  - hostname: %s\n    service: http://127.0.0.1:%s\n  - service: http_status:404\n' "$id" "$id" "$h" "$DOOR" > "$R/root/cloudflared/config.yml"
  printf '#!/bin/bash\nexec /root/cloudflared/cloudflared --no-autoupdate --protocol http2 --config /root/cloudflared/config.yml tunnel run\n' > "$R/root/cloudflared/start.sh"; rm -f "$A"; echo "@made $id $h"; again link-on cloudflare "$h";;
link-quick) # an address that is new after every start, so the start itself writes it down
  cat > "$R/root/cloudflared/start.sh" <<X
#!/bin/bash
F=/root/.ezpm2gui/config/key-door.json; rm -f \$F
/root/cloudflared/cloudflared tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:$DOOR 2>&1 | while IFS= read -r l; do echo "\$l"; h=\$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' <<<"\$l" | head -n 1 | cut -c9-); if [ -n "\$h" ] && [ "\$h" != api.trycloudflare.com ]; then printf '{"host":"%s","kind":"quick","keys":[]}' "\$h" > \$F.tmp && mv \$F.tmp \$F; fi; done
X
  again link-on quick "";;
link-ngrok) # the owner's key comes on the standard input, never on a command line
  read -r K; [[ "$K" =~ ^[A-Za-z0-9_]{30,90}$ ]] || fail address "bad key"; N=$R/root/ngrok; mkdir -p "$N"; case $(uname -m) in aarch64) a=arm64;; *) a=amd64;; esac; if [ ! -x "$N/ngrok" ]; then say "Fetching ngrok"; curl -fsSL --retry 3 "https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-linux-$a.tgz" | tar -xz -C "$N" || fail address "ngrok could not be fetched"; fi
  printf 'version: "3"\nagent:\n  authtoken: %s\n  web_addr: 127.0.0.1:4040\n' "$K" > "$N/ngrok.yml"; chmod 600 "$N/ngrok.yml"; printf '#!/bin/bash\nexec /root/ngrok/ngrok http %s --config /root/ngrok/ngrok.yml --inspect=false --log stdout\n' "$DOOR" > "$N/start.sh"; again link-on ngrok "";;
link-on) # KIND HOST: PM2 keeps the way open; the watchdog looks after it
  k=$2; h=$3; case $k in ngrok) n=ngrok; f=/root/ngrok/start.sh;; *) n=cloudflared; f=/root/cloudflared/start.sh;; esac; F=$R/root/.ezpm2gui/config/key-door.json; keys='[]'; [ -n "$h" ] && { grep -q "\"host\": *\"$h\"" "$F" 2>/dev/null || printf '{"host":"%s","kind":"%s","keys":%s}' "$h" "$k" "$keys" > "$F"; }; [ "$k" = ngrok ] && ! grep -q '"kind": *"ngrok"' "$F" 2>/dev/null && rm -f "$F"
  proot-distro login "$C" -- bash -lc "pgrep -f 'PM2 v[0-9]' >/dev/null || exit 3; chmod 700 $f; pm2 delete cloudflared ngrok >/dev/null 2>&1; pm2 start $f --name $n --interpreter bash --restart-delay 5000 >/dev/null 2>&1 && pm2 save >/dev/null 2>&1" < /dev/null || fail address "the server does not run"
  if [ "$k" = ngrok ]; then for i in $(seq 1 25); do sleep 1; h=$(curl -s -m 4 http://127.0.0.1:4040/api/tunnels 2>/dev/null | grep -oE 'https://[a-z0-9.-]+' | head -n 1 | cut -c9-); [ -n "$h" ] && break; done; [ -n "$h" ] || { tail -n 3 "$R/root/.pm2/logs/ngrok-out.log" 2>/dev/null | sed -E 's/[A-Za-z0-9_]{30,}/…/g' | show; again unlink >/dev/null; fail address "ngrok did not start"; }; grep -q "\"host\": *\"$h\"" "$F" 2>/dev/null || printf '{"host":"%s","kind":"ngrok","keys":[]}' "$h" > "$F"; fi
  if [ "$k" = quick ]; then for i in $(seq 1 40); do sleep 1; h=$(grep -oE '"host": *"[^"]+"' "$F" 2>/dev/null | cut -d'"' -f4); [ -n "$h" ] && break; done; [ -n "$h" ] || { again unlink >/dev/null; fail address "no quick address"; }; fi
  echo "$k" > "$P/link"; rm -f "$P/paused"; echo "@host $h"; exit 0;;
link-pause|link-go) # the way in from outside, off and on; the server itself goes on
  [ "$1" = link-pause ] && w=stop || w=restart; proot-distro login "$C" -- bash -lc "pgrep -f 'PM2 v[0-9]' >/dev/null || exit 3; for n in cloudflared ngrok; do pm2 $w \$n >/dev/null 2>&1; done; pm2 save >/dev/null 2>&1" < /dev/null || fail address "the server does not run"; [ "$1" = link-pause ] && : > "$P/paused" || rm -f "$P/paused"; exit 0;;
unlink) proot-distro login "$C" -- bash -lc "pgrep -f 'PM2 v[0-9]' >/dev/null && { pm2 delete cloudflared ngrok >/dev/null 2>&1; pm2 save --force >/dev/null 2>&1; }" < /dev/null; rm -f "$P/link" "$P/paused" "$R/root/cloudflared/config.yml" "$R/root/.ezpm2gui/config/key-door.json" "$R/root/.ezpm2gui/config/key-door-code.json" "$R/root/ngrok/ngrok.yml"; exit 0;;
code) # lets one more phone in: ten minutes, once. Only somebody with this phone in his hand gets here
  F=$R/root/.ezpm2gui/config/key-door.json; h=$(grep -oE '"host": *"[^"]+"' "$F" 2>/dev/null | cut -d'"' -f4); [ -n "$h" ] || fail address "no address"; c=$(head -c 24 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n'); u=$(($(date +%s) + 600)); printf '{"hash":"%s","until":%s000}' "$(printf %s "$c" | sha256sum | cut -d' ' -f1)" "$u" > "$F.code.tmp" && mv "$F.code.tmp" "${F%.json}-code.json"; grep -q '"kind": *"quick"' "$F" && w=in || w=add; echo "@code https://$h/_door/$w#$c ${u}000"; exit 0;;
keys) # the fingerprints that open the address of this server: its number, when it was added, when it was used last, its name
  [ -s "$R/root/.ezpm2gui/config/key-door.json" ] || exit 0; proot-distro login "$C" -- node -e 'for(const k of JSON.parse(require("fs").readFileSync("/root/.ezpm2gui/config/key-door.json","utf8")).keys||[])console.log("@key",k.id,k.made||0,k.used||0,String(k.name||"").replace(/\s+/g," "))' < /dev/null; exit 0;;
key-drop|key-name) # ID, and the new name on the standard input. Whoever is in with a removed one is out: the dashboard sees to it, and one that is too old for that starts again
  i=${2:-}; [[ "$i" =~ ^[A-Za-z0-9_-]+$ ]] && [ ${#i} -ge 8 ] && [ ${#i} -le 900 ] || fail address "no such fingerprint"; N=; [ "$1" = key-drop ] || { read -r N; N=${N:0:40}; [ -n "$N" ] || fail address "no name"; }; proot-distro login "$C" -- node -e 'const f=require("fs"),p="/root/.ezpm2gui/config/key-door.json",[w,i,n]=process.argv.slice(1),d=JSON.parse(f.readFileSync(p,"utf8")),k=(d.keys||[]).find(x=>x.id===i);if(!k)process.exit(4);if(w==="key-drop")d.keys=d.keys.filter(x=>x!==k);else k.name=n;f.writeFileSync(p+".tmp",JSON.stringify(d,null,1),{mode:0o600});f.renameSync(p+".tmp",p)' "$1" "$2" "$N" < /dev/null || fail address "no such fingerprint"
  v=$(ver < "$D/package.json"); v=${v##*.}; [ "$1" = key-name ] || [ "${v:-0}" -ge 28 ] 2>/dev/null || proot-distro login "$C" -- bash -lc "pgrep -f 'PM2 v[0-9]' >/dev/null && pm2 restart dashboard >/dev/null 2>&1" < /dev/null; exit 0;;
door) F=$R/root/.ezpm2gui/config/key-door.json; echo "link $(cat "$P/link" 2>/dev/null)"; echo "host $(grep -oE '"host": *"[^"]+"' "$F" 2>/dev/null | cut -d'"' -f4)"; echo "keys $(grep -oE '"id": *"' "$F" 2>/dev/null | wc -l)"; echo "ssh $(sshd -T 2>/dev/null | grep -ciE '^(passwordauthentication no|kbdinteractiveauthentication no|allowtcpforwarding no)$')"; echo "listen $(sshd -T 2>/dev/null | grep -i '^listenaddress' | grep -vcE '127\.0\.0\.1|\[?::1')"; exit 0;;
*) echo "@fail unknown bad-part"; exit 2;;
esac
