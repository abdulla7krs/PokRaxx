# Building PokRaxx yourself

You do not need any of this to use it: the [finished setup](https://github.com/abdulla7krs/PokRaxx/releases/latest) is one file. Everything is built on Linux, also the Windows program.

    sudo apt install docker.io nodejs npm python3 python3-pil zstd curl unzip gcc-mingw-w64-x86-64 meson ninja-build nasm

Node.js has to be version 24. To build the system for phones on an ordinary computer, let docker run arm64 once: `docker run --privileged --rm tonistiigi/binfmt --install arm64`

**1. The dashboard** (only if you changed it)

    cd dashboard && npm ci && npm --prefix src/client ci && npm run build && npm pack && mv ezpm2gui-*.tgz ../phone/files/dashboard.tgz && cd ..

**2. What goes onto the phone**

    phone/pack/all.sh arm64
    cp -r build-out/out-arm64 desktop/resources/payload

It downloads Termux, its packages, Node.js, PM2 and cloudflared from their own projects, checks their fingerprints and puts them together. Packages move on, so the lists in [`licences`](licences) will differ a little from yours.

**3. adb for Windows**

Take `adb.exe`, `AdbWinApi.dll`, `AdbWinUsbApi.dll`, `NOTICE.txt` and `source.properties` from Google's [platform-tools](https://developer.android.com/tools/releases/platform-tools) and put them into `desktop/resources/adb-win`.

**4. The Windows program and its setup**

Make the two libraries of the setup as [its own page](desktop/setup/README.md#building-it-linux) says, then:

    cd desktop && npm ci && npm run win

This leaves `desktop/release/PokRaxx-Setup.exe`.

**The download page**

    cd site && npm install && npm run build

## Trying things without a phone

`npm run ui` in `desktop` shows the program in a browser at `http://127.0.0.1:5179/?hold=1`. `desktop/test/newphone.sh` starts a stand-in phone in docker, and `desktop/test/drive.py` walks the real program through the whole journey with it.
