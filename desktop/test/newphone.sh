#!/bin/bash
# a phone fresh out of the box, for the app's test: Android's commands as far as the app uses them, and Termux not installed yet. newphone.sh [refuse]
B=px-termux; docker rm -f $B >/dev/null 2>&1; docker run --init -u 0 -d --name $B --privileged --network host termux/termux-docker:x86_64 sleep infinity >/dev/null; sleep 3; rm -rf /tmp/pxfake; mkdir -p /tmp/pxfake
# its system is a folder of its own, as on a phone, not a part of Termux
[ -d /tmp/pxsystem/bin ] || { rm -rf /tmp/pxsystem; docker cp -q $B:/data/data/com.termux/files/usr/opt/aosp /tmp/pxsystem; }; docker exec -u 0 $B /system/bin/rm /system; docker cp -q -a /tmp/pxsystem $B:/system
w() { cat > /tmp/pxfake/$1; chmod 755 /tmp/pxfake/$1; }
w getprop <<'X'
#!/system/bin/sh
case "$1" in ro.product.manufacturer) echo Xiaomi;; ro.product.brand) echo Redmi;; ro.product.marketname) echo "Redmi Note 13";; ro.product.model) echo 23129RAA4G;; ro.build.version.release) echo 15;; ro.build.version.sdk) echo 35;; ro.product.cpu.abi) echo x86_64;; esac
X
w pm <<'X'
#!/system/bin/sh
[ "$1" = path ] && { [ -f /fake/state/$2 ] && echo "package:/data/app/$2/base.apk"; exit 0; }
[ "$1" = install ] && { [ -s "$3" ] || { echo "Failure [no file]"; exit 1; }; [ -f /fake/state/refuse ] && { echo "Failure [INSTALL_FAILED_USER_RESTRICTED: Install canceled by user]"; exit 1; }; sleep 2; p=${3##*/}; : > /fake/state/${p%.apk}; echo Success; exit 0; }
exit 0
X
w dumpsys <<'X'
#!/system/bin/sh
case "$1" in battery) echo "  AC powered: false"; echo "  USB powered: true"; echo "  level: 84";; package) [ -f /fake/state/$2 ] && echo "    flags=[ DEBUGGABLE HAS_CODE ALLOW_CLEAR_USER_DATA ]";; deviceidle) echo "Added: $3";; esac; exit 0
X
w am <<'X'
#!/system/bin/sh
echo "$*" >> /fake/state/am.log
case "$*" in "force-stop com.termux") for p in /proc/[0-9]*; do u=$(/system/bin/grep '^Uid:' $p/status 2>/dev/null); c=$(/system/bin/tr '\0' ' ' < $p/cmdline 2>/dev/null); q=$(/system/bin/grep '^PPid:' $p/status 2>/dev/null); case "$q/$c" in PPid:?1/sleep*) continue;; esac; case "$u" in Uid:?1000*) /system/bin/kill -9 ${p#/proc/} 2>/dev/null;; esac; done;;
*com.termux/.app.TermuxActivity*) if [ ! -d /data/data/com.termux/files/usr/bin ] && [ -d /data/data/com.termux/files/usr.boxed ]; then (sleep 4; mv /data/data/com.termux/files/usr.boxed /data/data/com.termux/files/usr) & fi; if [ -x /data/data/com.termux/files/home/bin/server-start.sh ] && grep -q '^[^#]*server-start.sh' /data/data/com.termux/files/home/.bashrc && [ ! -e /data/data/com.termux/files/home/.pokraxx/installing ]; then /fake/open-termux >/dev/null 2>&1; fi;; esac; echo "Starting: Intent"; exit 0
X
w open-termux <<'X'
#!/system/bin/sh
F=/data/data/com.termux/files; exec run-as com.termux files/usr/bin/env -i HOME=$F/home PREFIX=$F/usr PATH=$F/usr/bin:/system/bin TMPDIR=$F/usr/tmp LANG=en_US.UTF-8 TERM=xterm files/usr/bin/bash -c '. ~/.bashrc'
X
w run-as <<'X'
#!/system/bin/sh
shift; [ -f /fake/state/com.termux ] || { echo "run-as: unknown package: com.termux" >&2; exit 1; }; cd /data/data/com.termux; exec /fake/asuser "$@"
X
for c in settings cmd device_config svc input content; do printf '#!/system/bin/sh\nexit 0\n' | w $c; done; printf '#!/system/bin/sh\necho "Physical size: 1080x2400"\n' | w wm; printf '#!/system/bin/sh\necho "2: wlan0    inet %s/24 brd x scope global wlan0"\n' "$(hostname -I | awk '{print $1}')" | w ip
cat > /tmp/asuser.c <<'X'
#include <unistd.h>
#include <grp.h>
#include <stdio.h>
int main(int c,char**v){ gid_t g=1000; if(setgroups(1,&g)||setgid(1000)||setuid(1000)){perror("asuser");return 1;} execv(v[1],v+1); execvp(v[1],v+1); perror(v[1]); return 127; }
X
[ -x /tmp/asuser ] || gcc -static -O1 -o /tmp/asuser /tmp/asuser.c 2>/dev/null; cp /tmp/asuser /tmp/pxfake/asuser; mkdir -p /tmp/pxfake/state; [ "$1" = refuse ] && : > /tmp/pxfake/state/refuse; docker cp -q /tmp/pxfake $B:/fake; docker exec -u 0 $B /system/bin/sh -c 'export PATH=/system/bin; chmod -R a+rX /system; mkdir -p /data/local/tmp; chmod 755 /data/local; chmod 777 /data/local/tmp; chmod -R 777 /fake; rm -f /data/data/com.termux/files/usr/etc/profile.d/01-termux-bootstrap-second-stage-fallback.sh; mv /data/data/com.termux/files/usr /data/data/com.termux/files/usr.boxed'; echo "a new phone"
