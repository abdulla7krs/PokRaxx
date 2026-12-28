#!/bin/bash
# everything that goes on top of Ubuntu: Node, PM2, the dashboard with only the libraries it needs on a phone, and the tunnel program.
#   parts.sh amd64|arm64 DASHBOARD.tgz OUTDIR
set -euo pipefail
A=$1; TGZ=$(readlink -f "$2"); O=$3/$A; DL=$3/../dl; NODE=24.24.0; PM2=7.1.4; CF=2026.12.2; case $A in arm64) NA=arm64;; amd64) NA=x64;; *) exit 2;; esac
rm -rf "$O"; mkdir -p "$O/usr/local" "$O/root/cloudflared" "$O/root/.ezpm2gui" "$O/root/apps" "$DL"; DL=$(readlink -f "$DL")
get() { [ -s "$DL/$2" ] || curl -fsSL --retry 4 -o "$DL/$2" "$1"; }
N=node-v$NODE-linux-$NA; get "https://nodejs.org/dist/v$NODE/$N.tar.xz" "$N.tar.xz"; curl -fsSL "https://nodejs.org/dist/v$NODE/SHASUMS256.txt" | grep " $N.tar.xz\$" | (cd "$DL" && sha256sum -c - >/dev/null)
tar -xJf "$DL/$N.tar.xz" -C "$O/usr/local" --strip-components=1 --exclude='*/include/*' --exclude='*/share/*' --exclude='*/CHANGELOG.md' --exclude='*/README.md'; mkdir -p "$O/usr/local/share/doc/node"; mv "$O/usr/local/LICENSE" "$O/usr/local/share/doc/node/"
G=$O/usr/local/lib/node_modules; export npm_config_arch=$NA npm_config_platform=linux npm_config_fund=false npm_config_audit=false npm_config_update_notifier=false
npm install -s -g --prefix "$O/usr/local" --ignore-scripts --cpu=$NA --os=linux --libc=glibc "pm2@$PM2"
# the dashboard: its own files, and of the listed libraries only those the server part really loads, in the versions it was tested with
mkdir -p "$G/ezpm2gui"; tar -xzf "$TGZ" -C "$G/ezpm2gui" --strip-components=1; cp "$G/ezpm2gui/package.json" "$O/../package.$A.json"
node -e '
const fs=require("fs"),f=process.argv[1]+"/package.json",p=JSON.parse(fs.readFileSync(f)),v=JSON.parse(process.argv[2]);
fs.writeFileSync(f,JSON.stringify({name:p.name,version:p.version,private:true,dependencies:v},null,1));' "$G/ezpm2gui" '{"axios":"1.9.0","better-sqlite3":"12.9.0","cron-parser":"5.4.0","dotenv":"16.6.1","express":"4.21.2","node-cron":"4.2.1","pm2":"6.0.5","socket.io":"4.8.1","ssh2":"1.16.0","uuid":"11.1.0"}'
(cd "$G/ezpm2gui" && npm install -s --omit=dev --ignore-scripts --no-package-lock --cpu=$NA --os=linux --libc=glibc && cd node_modules/better-sqlite3 && node ../prebuild-install/bin.js --runtime node --target $NODE --arch $NA --platform linux --libc glibc && rm -rf deps src)
mv "$O/../package.$A.json" "$G/ezpm2gui/package.json"; ln -sf ../lib/node_modules/ezpm2gui/bin/ezpm2gui.js "$O/usr/local/bin/ezpm2gui"; find "$G" \( -name '*.md' -o -name '*.map' -o -name '*.ts' -o -name test -o -name tests -o -name docs -o -name example -o -name examples -o -name .github \) -path '*/node_modules/*/node_modules/*' ! -name '*LICENSE*' ! -path '*/dist/*' -prune -exec rm -rf {} + 2>/dev/null || true
# PM2's own log keeper, so no log file can fill the phone
H=$(mktemp -d); PM2_HOME=$H/.pm2 HOME=$H "$(command -v node)" "$G/pm2/bin/pm2" install pm2-logrotate >/dev/null 2>&1 || true; for s in "max_size 10M" "retain 5" "compress true"; do set -- $s; PM2_HOME=$H/.pm2 HOME=$H node "$G/pm2/bin/pm2" set "pm2-logrotate:$1" "$2" >/dev/null 2>&1 || true; done; PM2_HOME=$H/.pm2 HOME=$H node "$G/pm2/bin/pm2" kill >/dev/null 2>&1 || true
mkdir -p "$O/root/.pm2"; cp -r "$H/.pm2/modules" "$H/.pm2/module_conf.json" "$O/root/.pm2/"; rm -rf "$H"
get "https://github.com/cloudflare/cloudflared/releases/download/$CF/cloudflared-linux-$A" "cloudflared-$CF-$A"; install -m 755 "$DL/cloudflared-$CF-$A" "$O/root/cloudflared/cloudflared"
echo "PARTS READY $A: $(du -sm "$O" | cut -f1) MB, $(find "$O" | wc -l) files; dashboard $(node -p "require('$G/ezpm2gui/package.json').version"), $(du -sm "$G/ezpm2gui/node_modules" | cut -f1) MB of libraries"
