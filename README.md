<div align="center">

<a href="https://abdulla7krs.github.io/PokRaxx/en/"><img src="docs/assets/journey-en.webp" width="860" alt="An old phone is plugged in and becomes a server"></a>

# PokRaxx

**Turn your old phone into a server.**<br>
Your bots and sites run on it day and night, and you control them from anywhere.

### [Download for Windows](https://github.com/abdulla7krs/PokRaxx/releases/latest/download/PokRaxx-Setup.exe)

One file, ready to open. Free and open source.

[See it live](https://abdulla7krs.github.io/PokRaxx/en/)&nbsp;&nbsp;&nbsp;&nbsp;[العربية](README.ar.md)&nbsp;&nbsp;&nbsp;&nbsp;[All versions](https://github.com/abdulla7krs/PokRaxx/releases)

</div>

## How it works

1. **Plug it in.** The app recognises your phone and shows you on screen where to tap. No root, and nothing on the phone is wiped.
2. **Let it work.** It sends a complete Linux system over the cable, with Node.js, Python, PM2 and a dashboard. You type no commands.
3. **Open your server.** Upload a project as one zip file. Add an address of your own and open the dashboard with your fingerprint from anywhere.

<img src="docs/assets/dashboard.webp" alt="The dashboard, with four example projects running">

## What you get

| | |
|---|---|
| **Projects** | Node.js, Python and static sites. Libraries are installed for you, and a project that stops is started again. |
| **Live view** | Logs, memory and processor for each project, and the temperature and battery of the phone. |
| **Self repair** | Regular checks, and a restart of only what needs it. |
| **An address** | Through your own domain on Cloudflare, or a free ngrok address. No port is opened on your router. |
| **A locked door** | A fingerprint you added yourself first, then a password. At the end of the setup the app tries to get in like a stranger and tells you what it found. |
| **A clean way out** | The app deletes the server from the phone, and the tunnel and address from your account. |

## What you need

- Windows 10 or 11, 64-bit
- A **spare** Android phone: Android 8 or newer, 64-bit processor, 6 GB of free space. A server works all the time and the phone stays on its charger, so do not use your main phone, and never one with a swollen battery.
- A USB cable that carries data

An old phone is plenty for small projects. It does not replace a big server for thousands of visitors.

## Good to know

- **Windows will warn you.** The setup has no code signing certificate yet, so Windows calls the publisher unknown. Download it only from this repository, and compare its SHA-256 with the one in the [release notes](https://github.com/abdulla7krs/PokRaxx/releases/latest): `Get-FileHash PokRaxx-Setup.exe`
- **The dashboard is in Arabic only for now.** The setup app speaks English and Arabic. Help with an English dashboard is very welcome.
- **After the phone restarts,** unlock it once so that the server can start.
- **No server is impossible to break into.** Use a strong password and protect your accounts.

## The code

| Folder | What is in it |
|---|---|
| [`desktop`](desktop) | The Windows app: Electron, React, three.js, and its own setup program in C |
| [`phone`](phone) | What happens on the phone: the installer, and how the Linux system is put together |
| [`dashboard`](dashboard) | The dashboard and its server, a changed version of EZ PM2 GUI |
| [`site`](site) | The download page, which is built into `docs` |

[Building it yourself](BUILDING.md)&nbsp;&nbsp;&nbsp;&nbsp;[Helping out](CONTRIBUTING.md)&nbsp;&nbsp;&nbsp;&nbsp;[Reporting a security problem](SECURITY.md)&nbsp;&nbsp;&nbsp;&nbsp;[Sources and licences](SOURCES.md)

## Thanks and rights

© 2027 [Abdullah Al-Kharusi](https://abdullahkrs.com), licensed under [AGPL-3.0-or-later](LICENSE), with no warranty.

The dashboard is based on [EZ PM2 GUI](https://github.com/thechandanbhagat/ezpm2gui) by Chandan Bhagat. PokRaxx works thanks to [Termux](https://termux.dev), [PM2](https://pm2.keymetrics.io), [Node.js](https://nodejs.org), [cloudflared](https://github.com/cloudflare/cloudflared) and packages from Ubuntu. It is not connected with any of them, nor with Cloudflare, ngrok, Google or Microsoft, and the system it installs is not an official Ubuntu.

If PokRaxx gave your old phone a second life, a star helps other people find it.
