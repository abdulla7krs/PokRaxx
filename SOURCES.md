# Sources and licences

PokRaxx itself is under the [GNU AGPL, version 3 or later](LICENSE), and its complete source code is this repository. The setup also carries the parts below. They are unchanged, and each keeps its own licence. PokRaxx is not connected with any of these projects.

| Part | Version | Licence | Source |
|---|---|---|---|
| Dashboard, based on EZ PM2 GUI | 1.16.1 | AGPL-3.0-or-later | [original](https://github.com/thechandanbhagat/ezpm2gui), changed in [`dashboard`](dashboard) |
| Termux | 0.118.3 | GPL-3.0 | [termux-app v0.118.3](https://github.com/termux/termux-app/tree/v0.118.3) |
| Termux:Boot | 0.8.1 | GPL-3.0 | [termux-boot v0.8.1](https://github.com/termux/termux-boot/tree/v0.8.1) |
| Termux:API | 0.53.0 | GPL-3.0 | [termux-api v0.53.0](https://github.com/termux/termux-api/tree/v0.53.0) |
| Termux's packages | [list](licences/termux-packages.md) | each its own | [termux-packages](https://github.com/termux/termux-packages) |
| The Linux system, 213 packages | [list](licences/linux-packages.md) | each its own | Launchpad, linked in the list |
| Node.js | 24.24.0 | MIT and others | [node v24.24.0](https://github.com/nodejs/node/tree/v24.24.0) |
| PM2, pm2-logrotate | 7.1.4 | AGPL-3.0, MIT | [pm2 v7.1.4](https://github.com/Unitech/pm2/tree/v7.1.4), [pm2-logrotate](https://github.com/keymetrics/pm2-logrotate) |
| cloudflared | 2026.12.2 | Apache-2.0 | [cloudflared 2026.12.2](https://github.com/cloudflare/cloudflared/tree/2026.12.2) |
| Android Debug Bridge | see `source.properties` beside it | Apache-2.0 | [platform-tools](https://developer.android.com/tools/releases/platform-tools) |
| Electron, Chromium | 45.8.2 | MIT and others | [electron v45.8.2](https://github.com/electron/electron/tree/v45.8.2) |
| React, three.js, qrcode, SimpleWebAuthn | see the `package-lock.json` files | MIT | npmjs.com |
| dav1d (in the setup) | 1.5.1 | BSD-2-Clause | [dav1d 1.5.1](https://code.videolan.org/videolan/dav1d/-/tree/1.5.1) |
| Zstandard (in the setup) | 1.5.7 | BSD-3-Clause | [zstd v1.5.7](https://github.com/facebook/zstd/tree/v1.5.7) |
| Alexandria, IBM Plex Sans Arabic, JetBrains Mono | | OFL-1.1 | [Alexandria](https://github.com/Gue3bara/Alexandria), [Plex](https://github.com/IBM/plex), [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) |

If one of these addresses stops working, open an issue and you will get the source of that part from here, free of charge.

ngrok is not part of PokRaxx. If you choose it, the phone downloads it from ngrok, under ngrok's own terms.

The Linux system is put together from packages of Ubuntu 26.04. It is not an official Ubuntu, and Canonical has nothing to do with it. Ubuntu is a trademark of Canonical. Cloudflare, ngrok, Android, Windows and the names of phone makers are trademarks of their owners.
