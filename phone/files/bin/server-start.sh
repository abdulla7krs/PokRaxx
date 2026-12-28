#!/data/data/com.termux/files/usr/bin/bash
# PokRaxx: starts what is not running yet. Called when Termux opens and after a restart of the phone. It waits for no network.
termux-wake-lock 2>/dev/null
pgrep -x sshd >/dev/null || "$PREFIX/bin/sshd" -E "$HOME/sshd.log"
pgrep -f "^pokraxx-watchdog" >/dev/null || (setsid nohup bash -c 'exec -a pokraxx-watchdog bash "$HOME/bin/watchdog.sh"' >/dev/null 2>&1 < /dev/null &)
pgrep -f "PM2 v[0-9]" >/dev/null || (setsid nohup proot-distro login ubuntu -- bash -lc '{ [ -s /root/.pm2/dump.pm2 ] && pm2 resurrect; pm2 jlist | grep -q "\"name\":\"dashboard\"" || { pm2 start /root/.ezpm2gui/ecosystem.config.js && pm2 save; }; } >/dev/null 2>&1; sleep infinity' >/dev/null 2>&1 < /dev/null &)
exit 0
