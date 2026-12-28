# Mr. Handy — Linux / Docker Image (Headless Companion Bridge + X11 Desktop GUI)
# Supports:
#   - Headless Companion Bridge mode (default when DISPLAY is unset): runs Electron in Xvfb
#     on port 17892 for Android pairing, memory sync, LM Studio / API routing, and optional tunnel.
#   - Linux Desktop GUI mode: mount host X11 + PulseAudio/PipeWire sockets with DISPLAY set.

FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    MR_HANDY_DOCKER=1 \
    MR_HANDY_DATA_DIR=/data \
    MR_HANDY_MODE=auto \
    MR_HANDY_TUNNEL=0 \
    ELECTRON_DISABLE_SECURITY_WARNINGS=1

# Install Electron Linux runtime dependencies, Xvfb (headless mode), and optional Linux media/window tools
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    dbus-x11 \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libexpat1 \
    libgbm1 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libx11-6 \
    libx11-xcb1 \
    libxcb1 \
    libxcomposite1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    libxshmfence1 \
    libxss1 \
    libxtst6 \
    playerctl \
    pulseaudio-utils \
    wmctrl \
    xdg-utils \
    xdotool \
    xvfb \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json tsconfig.main.json ./
RUN npm ci

COPY electron ./electron
COPY renderer ./renderer
COPY build ./build
COPY mcp-lmstudio ./mcp-lmstudio
COPY mcp-android ./mcp-android
COPY docker/entrypoint.sh /usr/local/bin/mr-handy-entrypoint.sh

RUN npm run build \
  && sed -i 's/\r$//' /usr/local/bin/mr-handy-entrypoint.sh \
  && chmod +x /usr/local/bin/mr-handy-entrypoint.sh \
  && mkdir -p /data \
  && useradd -m -u 10001 mrhandy \
  && chown -R mrhandy:mrhandy /app /data

USER mrhandy

VOLUME ["/data"]
EXPOSE 17892

ENTRYPOINT ["/usr/local/bin/mr-handy-entrypoint.sh"]
