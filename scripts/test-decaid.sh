#!/usr/bin/env bash
set -euo pipefail

archive=decaid-linux-x64-v0.9.5.tar.gz
sha256=10a8b5a2c3291ffc8fdc8b19e3bcb6f24cc1787da7d55fbbc2db53e7f3d73e74
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fLsS --retry 2 --max-time 120 "https://github.com/decentespresso/decaid/releases/download/v0.9.5/$archive" -o "$work/$archive"
echo "$sha256  $work/$archive" | sha256sum -c -
tar -xzf "$work/$archive" -C "$work"

VITE_BRIDGE_URL=http://127.0.0.1:8080 pnpm build
mkdir -p output
proof=$(mktemp -d "$PWD/output/decaid.XXXXXXXX")
echo "Decaid evidence: $proof"
browsers=${PLAYWRIGHT_BROWSERS_PATH:-"$HOME/.cache/ms-playwright"}

# Decaid listens on all interfaces. Give it only loopback and a private /dev.
unshare --user --map-root-user --net bash -ec 'ifconfig lo up; exec "$@"' bash \
  bwrap --unshare-pid --die-with-parent --clearenv \
    --ro-bind /usr /usr --ro-bind /etc /etc --symlink usr/bin /bin \
    --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
    --dev /dev --proc /proc --tmpfs /tmp --tmpfs /run \
    --ro-bind "$(command -v node)" /tools/node \
    --ro-bind "$(command -v Xvfb)" /tools/Xvfb \
    --ro-bind "$(command -v xvfb-run)" /tools/xvfb-run \
    --ro-bind "$browsers" /browsers --ro-bind "$work/bundle" /decaid \
    --ro-bind "$PWD/node_modules" /app/node_modules --ro-bind "$PWD/dist" /app/dist \
    --ro-bind "$PWD/tests/decaid" /app/tests/decaid --ro-bind "$PWD/src" /app/src \
    --ro-bind "$PWD/tsconfig.json" /app/tsconfig.json --ro-bind "$PWD/package.json" /app/package.json \
    --bind "$proof" /app/proof --chdir /app \
    --setenv PATH /tools:/usr/bin:/bin --setenv HOME /tmp --setenv PLAYWRIGHT_BROWSERS_PATH /browsers \
    timeout 90 bash -ec '
      xvfb-run -l -s "-screen 0 1280x800x24 -nolisten unix -nolisten local -listen tcp" \
        env DISPLAY=127.0.0.1:99 LIBGL_ALWAYS_SOFTWARE=1 LD_LIBRARY_PATH=/decaid/lib \
        /decaid/decaid --serial --no-account --bypass-onboarding --skin-path=/app/dist >proof/decaid.log 2>&1 &
      curl -fsL --retry 40 --retry-delay 1 --retry-connrefused --max-time 3 http://127.0.0.1:3000/ -o /dev/null
      grep -F "version: 0.9.5, platform: linux" proof/decaid.log
      grep -F "build: 6b7d11b9," proof/decaid.log
      node --import tsx tests/decaid/smoke.ts
    ' 2>&1 | tee "$proof/smoke.log"
