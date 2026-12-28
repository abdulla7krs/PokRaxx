#!/data/data/com.termux/files/usr/bin/bash
# What the phone's own screen shows: the installation while it runs, then how the server is doing. Any key gives the normal command line.
P=$HOME/.pokraxx; c=$'\e[38;2;245;233;208m'; d=$'\e[38;2;128;142;134m'; g=$'\e[38;2;95;227;168m'; m=$'\e[38;2;220;201;162m'; x=$'\e[0m'; b=$'\e[1m'
trap 'printf "\e[?25h\e[?7h%s" "$x"' EXIT; printf '\e[?25l\e[?7l\e[2J'
size() { read -r H W < <(stty size 2>/dev/null); H=${H:-40}; W=${W:-60}; }
if [ -f "$P/installing" ]; then
  while [ -f "$P/installing" ]; do size; n=$((H - 7)); out="\e[H\n  $m${b}PokRaxx$x\n  ${d}making a server of this phone$x\n\n"; i=0; mapfile -t L < <(tail -n "$n" "$P/install.log" 2>/dev/null); k=${#L[@]}
    for l in "${L[@]}"; do i=$((i + 1)); l=${l//\\/}; if [[ $l == "  "* ]]; then s=$d; else s=$c$b; fi; [ $i = "$k" ] && s=$g; out+="  $s${l:0:$((W - 4))}$x\e[K\n"; done; printf '%b\e[J' "$out"; read -rsn1 -t 0.7 && break; done
  [ -f "$P/installing" ] || { sleep 1; [ -x "$HOME/bin/server-start.sh" ] && "$HOME/bin/server-start.sh"; printf '\e[2J'; }
fi
up() { local s=$1; if [ "$s" -ge 86400 ]; then echo "$((s / 86400))d $((s % 86400 / 3600))h"; else echo "$((s / 3600))h $((s % 3600 / 60))m"; fi; }
ok() { (exec 3<>/dev/tcp/127.0.0.1/3101) 2>/dev/null; }
t0=$SECONDS; [ -f "$P/server" ] || exit 0
while :; do size; A=$(grep -oE "\"host\": *\"[^\"]+\"" "$PREFIX/var/lib/proot-distro/containers/ubuntu/rootfs/root/.ezpm2gui/config/key-door.json" 2>/dev/null | cut -d\" -f4); if ok; then st="$g●$x ${c}running$x"; else st="$m●$x ${c}starting$x"; [ $((SECONDS - t0)) -gt 240 ] && st="\e[38;2;255;154;134m●$x ${c}not answering$x"; fi
  n=$(pgrep -fc 'ezrun-client.sh' 2>/dev/null); bat=$(cat /sys/class/power_supply/battery/capacity 2>/dev/null); u=$(cut -d. -f1 /proc/uptime 2>/dev/null)
  printf '%b\e[J' "\e[H\n  $m${b}PokRaxx$x\n\n  $st\n\n  ${d}address$x   $c${A:-over the USB cable}$x\e[K\n  ${d}projects$x  $c${n:-0}$x\e[K\n${bat:+  ${d}battery$x   $c$bat%$x\e[K\n}${u:+  ${d}phone up$x  $c$(up "$u")$x\e[K\n}\n  ${d}press a key for the command line$x\n"; read -rsn1 -t 12 && break; done; printf '\e[2J\e[H'
