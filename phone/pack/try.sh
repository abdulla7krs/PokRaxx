#!/bin/bash
# a clean Termux in a container, to install onto again and again: try.sh new | run PART... | sh "commands"
N=px-termux; case "$1" in
new) docker rm -f $N >/dev/null 2>&1; docker run -d --name $N --privileged --network host -v "${2:-$PWD/build-out/out-amd64}:/payload:ro" termux/termux-docker:x86_64 sleep infinity >/dev/null; docker exec -u 0 $N /data/data/com.termux/files/usr/bin/bash -c 'export PATH=/data/data/com.termux/files/usr/bin; mkdir -p /data/local/tmp; ln -sfn /payload /data/local/tmp/pokraxx; chmod 755 /data/local /data/local/tmp'; echo ready;;
run) shift; docker exec -i -u system $N /system/bin/env -i /data/data/com.termux/files/usr/bin/bash /data/local/tmp/pokraxx/setup.sh "$@";;
sh) docker exec -i -u system $N /data/data/com.termux/files/usr/bin/bash -lc "$2";;
esac
