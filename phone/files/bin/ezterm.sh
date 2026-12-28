#!/data/data/com.termux/files/usr/bin/bash
# ezterm: isolated per-project shell. Only reachable through the dashboard's forced-command SSH key.
set -u
read -r N COLS ROWS _ <<<"${SSH_ORIGINAL_COMMAND:-}"
[[ "${N:-}" =~ ^[a-z0-9][a-z0-9_-]{1,40}$ ]] || { echo "اسم مشروع غير صالح"; exit 1; }
[[ "${COLS:-}" =~ ^[0-9]{2,3}$ ]] || COLS=100
[[ "${ROWS:-}" =~ ^[0-9]{1,3}$ ]] || ROWS=30
R=$PREFIX/var/lib/proot-distro/containers/ubuntu/rootfs
P="$R/root/apps/$N"
[ -d "$P" ] && [ ! -L "$P" ] || { echo "المشروع غير موجود"; exit 1; }
H="$R/root/.project-homes/$N"
mkdir -p "$H/.tmp" "$H/apps/$N"
[ -f "$H/.bashrc" ] || cat > "$H/.bashrc" <<'RC'
export PS1='\[\e[1;32m\]'"$EZ_PROJECT"'\[\e[0m\]:\[\e[1;34m\]\w\[\e[0m\]$ '
alias ll='ls -la'
cd "/root/apps/$EZ_PROJECT" 2>/dev/null
echo "💻 طرفية معزولة لمشروع $EZ_PROJECT — تشوف ملفات هذا المشروع بس."
RC
# fake /proc so other processes (and their memory/env) are invisible
F=$PREFIX/var/lib/ezterm/proc; mkdir -p "$F"
for f in cpuinfo meminfo version; do cat /proc/$f > "$F/$f" 2>/dev/null; done
stty cols "$COLS" rows "$ROWS" 2>/dev/null
exec proot-distro login ubuntu --isolated \
  -b "$H:/root" -b "$P:/root/apps/$N" -b "$H/.tmp:/tmp" -b "$F:/proc" \
  -w "/root/apps/$N" -e HOME=/root -e TERM=xterm-256color -e EZ_PROJECT="$N" -e LANG=C.UTF-8 \
  --hostname "$N" -- bash -i
