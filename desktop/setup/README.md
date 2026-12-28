# The setup of PokRaxx for Windows

One file that installs PokRaxx, brings it up to date, and takes it away again. It needs no administrator password, installs for one person only, and starts nothing when the computer starts.

| Where | What |
| --- | --- |
| `src/setup.c` | the window: its pages, buttons, keyboard, and what happens on a click |
| `src/draw.h` | the picture: the film of the phone, the words, the ring of light. All of it is mixed in memory, no graphics card needed |
| `src/work.h` | the work: unpack, swap, tell Windows, and take everything away again |
| `text/words.json` | every word, Arabic and English. `text/words.py made/words.bin` draws them with the typefaces of the program |
| `film/` | films the phone of the program itself (`film/take.py`), `film/pack.sh` packs the film as AV1 |
| `made/` | the finished film and words |
| `build.py` | puts it all into one file |

## How it installs

1. It unpacks into a new folder beside the old one and checks its SHA-256. If a byte is wrong, or it is cancelled, the old version stays as it was.
2. Only then the new folder takes the place of the old one.
3. It writes its entry under `HKEY_CURRENT_USER`, the Start menu entry and, if wanted, the icon on the desktop.

It refuses a folder that holds somebody else's files. Files that a person has put into the folder of the program himself are kept, also when the program is removed.

## Without a window

    PokRaxx-Setup.exe /S                    installs or updates
    PokRaxx-Setup.exe /S /D=D:\Tools        … into D:\Tools\PokRaxx
    PokRaxx-Setup.exe /S /NODESK            … without the icon on the desktop
    "Uninstall PokRaxx.exe" /S              removes it, the settings stay
    "Uninstall PokRaxx.exe" /S /WIPE        … the settings and the log go too

Exit code: 0 done, 1 not enough space, 2 the folder cannot be written or belongs to something else, 3 the file is damaged, 5 some files were still in use.

## Building it (Linux)

    apt install gcc-mingw-w64-x86-64 meson ninja-build nasm zstd        # and python3 with Pillow
    mkdir -p setup/lib && cd setup/lib
    git clone --depth 1 -b 1.5.1 https://code.videolan.org/videolan/dav1d.git dav1d-1.5.1
    git clone --depth 1 -b v1.5.7 https://github.com/facebook/zstd.git zstd-1.5.7
    (cd dav1d-1.5.1 && meson setup build --cross-file ../../mingw.meson --buildtype release -Ddefault_library=static -Denable_tools=false -Denable_tests=false -Dbitdepths=16 && ninja -C build)
    (cd zstd-1.5.7/build/single_file_libs && ./create_single_file_decoder.sh)
    x86_64-w64-mingw32-gcc -O2 -Izstd-1.5.7/lib -c zstd-1.5.7/build/single_file_libs/zstddeclib.c -o zstddec.o
    cd ../.. && npm run win

`npm run win` leaves `release/PokRaxx-Setup.exe`. To see the setup's own pictures while it runs: `/SHOTS=folder`.
