#!/bin/bash
# Everything that goes over the cable, from official downloads only: phone/pack/all.sh [arm64|amd64] [zstd-level], run in the top folder.
# Leaves build-out/out-ARCH. arm64 is for phones, amd64 for the stand-in phone of the tests. Needs docker, node, python3, zstd, curl.
set -euo pipefail
A=${1:-arm64}; L=${2:-19}; here=$(cd "$(dirname "$0")" && pwd); export PX_PACK=${PX_PACK:-$PWD/build-out}; D=$PX_PACK/dl; mkdir -p "$D"
case $A in arm64) T=aarch64 V=arm64-v8a;; amd64) T=x86_64 V=x86_64;; *) echo "arm64 or amd64"; exit 2;; esac
get() { [ -s "$D/$2" ] || curl -fsSL --retry 4 -o "$D/$2" "$1"; echo "$3  $D/$2" | sha256sum -c - >/dev/null; }
G=https://github.com/termux; case $A in arm64) S=72fdb596045116bf5ba1b5bdf5b26fddb9acc0bd074ad9f2da9eb0ae85e83a4e;; amd64) S=3550e61f4d9eb49b712fd1bd9519dc37085a4d8eb597c57a340f0a64859b7144;; esac
get $G/termux-app/releases/download/v0.118.3/termux-app_v0.118.3+github-debug_$V.apk termux-$V.apk $S
get $G/termux-boot/releases/download/v0.8.1/termux-boot-app_v0.8.1+github.debug.apk termux-boot.apk 97e6d336f05b59f7cb25e8efa7173e0a6e665f3022b75c6d55a69b6399ecacc8
get $G/termux-api/releases/download/v0.53.0/termux-api-app_v0.53.0+github.debug.apk termux-api.apk ecf916ff80ae751e65c092f51c055cce4de417ebeea8e449cd0f294afdbde39a
curl -fsSL --retry 4 -o "$D/Packages-$T" "https://packages-cf.termux.dev/apt/termux-main/dists/stable/main/binary-$T/Packages"
python3 "$here/termux_debs.py" $T "$D/termux-$V.apk" "$D/Packages-$T" "$PX_PACK/debs-$T" proot-distro openssh zstd procps termux-api
"$here/parts.sh" $A "$here/../files/dashboard.tgz" "$PX_PACK/stage"
docker build --network host --platform linux/$A --build-context parts="$PX_PACK/stage" -t pokraxx-server:$A "$here"
python3 "$here/payload.py" $A "$PX_PACK/out-$A" "$L"
