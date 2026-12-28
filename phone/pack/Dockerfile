# The server's Ubuntu, made from official parts only and holding nothing of anybody: no keys, no passwords, no projects.
#   docker build --network host --platform linux/arm64 -t pokraxx-server:arm64 --build-context parts=DIR .
FROM ubuntu:26.04 AS tools
ARG http_proxy
# no manuals and translations: fewer small files, so it unpacks faster on a phone. The licences stay.
RUN printf 'path-exclude=/usr/share/man/*\npath-exclude=/usr/share/info/*\npath-exclude=/usr/share/locale/*\npath-exclude=/usr/share/doc/*\npath-include=/usr/share/doc/*/copyright\n' > /etc/dpkg/dpkg.cfg.d/01-small \
 && printf 'APT::Install-Recommends "false";\nAPT::Sandbox::User "root";\nAcquire::Languages "none";\n' > /etc/apt/apt.conf.d/99-pokraxx
RUN export DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 && apt-get update -q && apt-get -y -q dist-upgrade \
 && apt-get install -y -q ca-certificates curl wget git openssh-client python3 python3-venv python3-pip build-essential pkg-config procps psmisc nano less unzip zip xz-utils zstd file tzdata sqlite3 bash-completion \
 && apt-get -y -q autoremove --purge && apt-get clean && rm -rf /var/lib/apt/lists/* /var/cache/* /var/log/*.log /var/log/apt /usr/share/man/* /usr/share/info/* && mkdir -p /var/cache/apt/archives/partial /var/lib/apt/lists/partial && : > /etc/machine-id

FROM tools
ARG TARGETARCH
COPY --from=parts ${TARGETARCH}/ /
RUN chmod 700 /root /root/.ezpm2gui /root/cloudflared && chmod 755 /root/cloudflared/cloudflared && node --version && npm --version && pm2 --version 2>/dev/null | tail -n 1 && /root/cloudflared/cloudflared --version && python3 --version \
 && cd /usr/local/lib/node_modules/ezpm2gui && node -e "const D=require('better-sqlite3');const d=new D(':memory:');console.log('sqlite',d.prepare('select sqlite_version() v').get().v)" && pm2 kill >/dev/null 2>&1; rm -rf /root/.npm /tmp/* /root/.pm2/*.sock /root/.pm2/*.pid /root/.pm2/pm2.log /root/.pm2/logs/* /root/.pm2/touch
