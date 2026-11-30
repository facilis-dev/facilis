#!/bin/sh
# Install Chrome for Testing for the IDE browser gates, without root (scripts/dev/puppeteer.mjs).
#
# Puppeteer downloads the browser itself, pinned by the puppeteer version, into
# $FACILIS_TOOLING_DIR/browser/puppeteer. What it cannot provide is the shared-library
# closure and the fonts: the sandbox image has no browser libs, no system fonts and no
# writable $HOME, and we cannot apt-get install as an unprivileged user. Debian/Ubuntu still
# lets us *download* the packages and unpack them into a private sysroot, so the browser and
# its libraries stay self-contained under FACILIS_TOOLING_DIR.
#
# Usage: scripts/dev/fetch-browser.sh
# Env:   FACILIS_TOOLING_DIR (default /tmp/facilis-dev)
#        FACILIS_CHROME / FACILIS_BROWSER_SYSROOT — bypass this script entirely with an
#        existing chrome binary (then sysroot may stay empty).
# Notes: Debian trixie checked; the dependency closure is ~200 MB of packages.
set -eu

TC=${FACILIS_TOOLING_DIR:-/tmp/facilis-dev}
ROOT="$TC/browser"
SYS="$ROOT/sysroot"
APT="$ROOT/apt"
REPO_ROOT=$(cd "$(dirname "$0")/../.." && pwd)
export APT_CONFIG="$ROOT/apt.conf"
export PUPPETEER_CACHE_DIR="$ROOT/puppeteer"

log() { printf '[browser] %s\n' "$*" >&2; }
mkdir -p "$APT/lists/partial" "$APT/cache/archives/partial" "$SYS" "$PUPPETEER_CACHE_DIR" "$ROOT/home"

cat > "$APT_CONFIG" <<EOF
Dir::State "$APT";
Dir::State::lists "$APT/lists";
Dir::State::status "/var/lib/dpkg/status";
Dir::Cache "$APT/cache";
Dir::Cache::archives "$APT/cache/archives";
Dir::Etc::sourcelist "/dev/null";
Dir::Etc::sourceparts "/etc/apt/sources.list.d";
DPkg::Lock::Timeout "5";
EOF

log "downloading package lists"
apt-get update -o Debug::NoLocking=true >&2

# The chromium package is downloaded for its dependency closure only — distro packaging is the
# authoritative list of the shared libraries a browser needs here — and is not unpacked:
# the browser itself comes from Puppeteer below. unzip is Puppeteer's extractor on hosts that
# do not ship the command (it prefers it over the optional yauzl module).
UNZIP_PKG=""
if ! command -v unzip >/dev/null 2>&1; then UNZIP_PKG="unzip"; fi
log "downloading the browser's shared-library closure + fonts"
apt-get -o Debug::NoLocking=true -o APT::Get::Download-Only=true install -y \
  --no-install-recommends chromium fonts-dejavu-core fontconfig fontconfig-config $UNZIP_PKG >&2

log "unpacking into $SYS"
cd "$APT/cache/archives"
for deb in *.deb; do
  case "$deb" in
    chromium_* | chromium-common_*) continue ;;
  esac
  dpkg-deb -x "$deb" "$SYS"
done
cd - >/dev/null

# Point fontconfig at the private sysroot instead of the absent /usr/share/fonts.
cat > "$ROOT/fonts.conf" <<EOF
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>$SYS/usr/share/fonts</dir>
  <cachedir>$ROOT/fonts-cache</cachedir>
  <include ignore_missing="yes">$SYS/etc/fonts/conf.d</include>
</fontconfig>
EOF
mkdir -p "$ROOT/fonts-cache"

if [ ! -x "$REPO_ROOT/node_modules/.bin/puppeteer" ]; then
  log "puppeteer is not installed: run pnpm install first"
  exit 1
fi

log "downloading Chrome for Testing (puppeteer)"
# A host without unzip extracts through the binary unpacked above.
( cd "$REPO_ROOT" && PATH="$SYS/usr/bin:$PATH" pnpm exec puppeteer browsers install chrome >&2 )

CHROME_BIN=$(cd "$REPO_ROOT" && node -e 'import("puppeteer").then(async (m) => process.stdout.write(await m.default.executablePath()))')
export LD_LIBRARY_PATH="$SYS/usr/lib/x86_64-linux-gnu:$SYS/usr/lib/x86_64-linux-gnu/pulseaudio:$SYS/lib/x86_64-linux-gnu:$SYS/usr/lib"
export FONTCONFIG_FILE="$ROOT/fonts.conf"
export HOME="$ROOT/home"
log "chrome for testing: $CHROME_BIN"
log "chrome version: $("$CHROME_BIN" --version 2>&1 | tail -1)"
