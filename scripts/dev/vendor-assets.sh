#!/bin/sh
# Produce the build-time assets the browser kernel fetches from /vendor/:
#   ide/public/vendor/npm-pack.bin      real npm@12.2.1 CLI packed for the VFS
#   ide/public/vendor/pnpm-pack.bin     real pnpm@11.28.9 (rolldown: wasm fallback)
#   ide/public/vendor/sqlite/sqlite3.wasm
#   ide/public/vendor/tsgo-pack.bin     real TypeScript 7 compiler (--compiler only)
#
# Upstream builds these with scripts/vendor-*.mjs into packages/studio/public/vendor
# (gitignored, and that directory belongs to the read-only submodule), so this script
# runs the upstream generators and copies the result into the IDE's public/.
#
# Usage: scripts/dev/vendor-assets.sh [--compiler | --all]
#   --compiler also vendors tsgo, the TypeScript 7 compiler the IDE's typecheck tool
#   spawns (D-230). The deploy uses this; a minimal dev checkout does not need it.
#   --all also vendors yarn, corepack, tsgo, pyodide and ruff (~500 MB; only needed
#   when the Studio must run those tools inside the WebContainer).
# Env: FACILIS_TOOLING_DIR (default /tmp/facilis-dev)
set -eu

REPO_ROOT=$(cd "$(dirname "$0")/../.." && pwd)
VIVARI="$REPO_ROOT/vendor/vivari"
TC=${FACILIS_TOOLING_DIR:-/tmp/facilis-dev}
# The npm a Facilis project installs with (D-032). Keep it in lockstep with the
# generated project's "packageManager" (ide/src/facilis/project-files.ts) and with the
# Node the VM reports: npm 12 requires ^22.22.2 || ^24.15.0 || >=26.0.0, and the
# runtime claims v24.18.0.
NPM_VERSION=12.2.1
# pnpm stays only as the tool rolldown reaches for inside the VM's wasm fallback
# (D-032). Pin the version the vendored packer itself pins (vendor/vivari/scripts/
# vendor-pnpm.mjs): it packs the tree it finds under VV_VENDOR_PNPM_DIR under its own
# stamp, so a scratch tree left by another version would ship the wrong CLI. pnpm 11
# only runs on the fork pin this branch moves to (its node:sqlite store index and
# tls.connect egress); pnpm 12 ships native binaries the VM cannot run.
PNPM_VERSION=11.28.9
SRC="$VIVARI/packages/studio/public/vendor"
DST="$REPO_ROOT/ide/public/vendor"

log() { printf '[vendor-assets] %s\n' "$*" >&2; }

WANT_COMPILER=0
WANT_ALL=0
for arg in "$@"; do
  case "$arg" in
    --compiler) WANT_COMPILER=1 ;;
    --all) WANT_COMPILER=1; WANT_ALL=1 ;;
    *) log "unknown option: $arg (use --compiler or --all)"; exit 2 ;;
  esac
done

mkdir -p "$TC/npm-vendor/node_modules" "$DST"

# The vendored scratch trees are reused across runs, so each check below compares the
# VERSION rather than just the presence of a tree: a bump that found a stale copy here
# would otherwise pack the old CLI under the new version's header, and no gate notices.
tree_version() {
  node -p "require('$1/package.json').version" 2>/dev/null || true
}

# 1. npm CLI: upstream's generator shells out to a host `npm`, which minimal images
#    do not have. Its tarball already contains the bundled dependency tree the packer
#    walks, so extract that instead.
if [ "$(tree_version "$TC/npm-vendor/node_modules/npm")" != "$NPM_VERSION" ]; then
  log "fetching npm@$NPM_VERSION tarball"
  rm -rf "$TC/npm-vendor/node_modules/npm"
  curl -fsSL --retry 3 --max-time 120 -o "$TC/npm-vendor/npm.tgz" \
    "https://registry.npmjs.org/npm/-/npm-$NPM_VERSION.tgz"
  mkdir -p "$TC/npm-vendor/node_modules/npm"
  tar xzf "$TC/npm-vendor/npm.tgz" -C "$TC/npm-vendor/node_modules/npm" --strip-components=1
fi

# 2. Pack it with upstream's generator (also patches Arborist's #loadPeerSet, which the
#    kernel needs; building the pack any other way is not equivalent).
# The packer reads VV_VENDOR_DIR (not VENDOR_DIR): pointing it at the scratch tree is
# what keeps this offline, from the tarball fetched above.
#
# The packer stamps ITS OWN npm pin (10.9.2) into the pack header while packing the
# $NPM_VERSION tree above, so its "already present" check (header == 10.9.2) would
# preserve a pack built for an old pin forever and readPackVersion() would name a CLI
# the asset does not contain. Decide on the IDE's pin instead: drop a pack whose header
# disagrees (or cannot be read), let the packer rebuild it from the scratch tree, then
# restamp the header. No --force: that would make the packer install upstream's 10.9.2
# and break D-032.
PACK_VERSION=$(node "$REPO_ROOT/scripts/dev/pack-version.mjs" read "$SRC/npm-pack.bin")
if [ "$PACK_VERSION" != "$NPM_VERSION" ]; then
  log "npm pack is \"$PACK_VERSION\", rebuilding for npm@$NPM_VERSION"
  rm -f "$SRC/npm-pack.bin"
  VV_VENDOR_DIR="$TC/npm-vendor" node "$VIVARI/scripts/vendor-npm.mjs"
  node "$REPO_ROOT/scripts/dev/pack-version.mjs" stamp "$SRC/npm-pack.bin" "$NPM_VERSION"
fi

# 3. pnpm CLI, same tarball trick and load-bearing for Vite 8: rolldown's in-VM
#    fallback runs `pnpm i @rolldown/binding-wasm32-wasi` when a project's dev server
#    starts, so without this asset every Vite template dies with "Cannot find native
#    binding".
if [ "$(tree_version "$TC/pnpm-vendor/node_modules/pnpm")" != "$PNPM_VERSION" ]; then
  log "fetching pnpm@$PNPM_VERSION tarball"
  rm -rf "$TC/pnpm-vendor/node_modules/pnpm"
  mkdir -p "$TC/pnpm-vendor"
  curl -fsSL --retry 3 --max-time 120 -o "$TC/pnpm-vendor/pnpm.tgz" \
    "https://registry.npmjs.org/pnpm/-/pnpm-$PNPM_VERSION.tgz"
  mkdir -p "$TC/pnpm-vendor/node_modules/pnpm"
  tar xzf "$TC/pnpm-vendor/pnpm.tgz" -C "$TC/pnpm-vendor/node_modules/pnpm" --strip-components=1
fi
VV_VENDOR_PNPM_DIR="$TC/pnpm-vendor" node "$VIVARI/scripts/vendor-pnpm.mjs"

# 4. sqlite3.wasm is copied from the runtime's vendored artifact by upstream's script.
node "$VIVARI/scripts/vendor-sqlite.mjs"

# 5. tsgo, the compiler the IDE's typecheck tool spawns (D-230). The kernel fetches it
#    lazily on the first tsc spawn, so only a build that advertises the tool needs it: the
#    deploy (`pnpm ide:assets --compiler`) vendors it, a minimal dev checkout does not. The
#    generator shells out to a host npm, which is why it stays out of the default path.
if [ "$WANT_COMPILER" = 1 ]; then
  log "vendoring tsgo (large download, needs host npm)"
  node "$VIVARI/scripts/vendor-tsgo.mjs"
fi

if [ "$WANT_ALL" = 1 ]; then
  # The remaining generators still shell out to a host npm/npx; keep them opt-in so this
  # script stays runnable with nothing but curl + tar + node.
  for tool in yarn corepack pyodide ruff; do
    log "vendoring $tool (large download, needs host npm)"
    node "$VIVARI/scripts/vendor-$tool.mjs"
  done
fi

# 6. Publish into the IDE. Only the assets this app serves are copied; the upstream
#    checkout under vendor/vivari stays pristine (its public/vendor is gitignored). tsgo is
#    copied whenever it is on disk: --compiler and --all both produce it, and a previous
#    run may have left it there.
mkdir -p "$DST/sqlite"
cp "$SRC/npm-pack.bin" "$DST/npm-pack.bin"
cp "$SRC/pnpm-pack.bin" "$DST/pnpm-pack.bin"
cp "$SRC/sqlite/sqlite3.wasm" "$DST/sqlite/sqlite3.wasm"
if [ -f "$SRC/tsgo-pack.bin" ]; then
  cp "$SRC/tsgo-pack.bin" "$DST/tsgo-pack.bin"
fi

log "done:"
ls -l "$DST" >&2
