#!/bin/bash
# 打包 DedsiAiCodingDesktop 的 macOS 安装包。
# 安装依赖并执行 Tauri 正式构建，把 dmg 安装包输出到 release 目录。
#
# 用法：
#   ./build-dmg.sh              按本机架构打包
#   ./build-dmg.sh arm64        Apple 芯片
#   ./build-dmg.sh x64          Intel 芯片
#   ./build-dmg.sh universal    通用包（同时包含两种架构）
#
# 签名：设置 APPLE_SIGNING_IDENTITY 或 APPLE_CERTIFICATE 后由 Tauri 正式签名，
# 未设置时使用 ad-hoc 签名。公证沿用 Tauri 的 APPLE_ID / APPLE_API_KEY 等环境变量。

set -euo pipefail

if [ -t 1 ]; then
  CYAN=$'\033[36m'; GREEN=$'\033[32m'; RED=$'\033[31m'; RESET=$'\033[0m'
else
  CYAN=''; GREEN=''; RED=''; RESET=''
fi

fail() {
  echo "${RED}打包失败：$1${RESET}" >&2
  exit 1
}

step() {
  local title=$1
  shift
  echo "${CYAN}==> ${title}${RESET}"
  local code=0
  "$@" || code=$?
  [ "$code" -eq 0 ] || fail "${title} 失败（退出码 ${code}）"
}

target=''
case "${1:-}" in
  '') ;;
  arm64 | aarch64) target='aarch64-apple-darwin' ;;
  x64 | x86_64) target='x86_64-apple-darwin' ;;
  universal) target='universal-apple-darwin' ;;
  -h | --help)
    sed -n '2,12s/^# \{0,1\}//p' "$0"
    exit 0
    ;;
  *) fail "未知架构：$1（可选 arm64、x64、universal）" ;;
esac
[ $# -le 1 ] || fail "参数过多，运行 $0 --help 查看用法"

[ "$(uname -s)" = 'Darwin' ] || fail '此脚本只能在 macOS 上运行'

root=$(cd "$(dirname "$0")" && pwd)
cd "$root"

# 工具不在 PATH 时，回退到默认安装目录。
command -v bun >/dev/null 2>&1 || PATH="${BUN_INSTALL:-$HOME/.bun}/bin:$PATH"
command -v cargo >/dev/null 2>&1 || PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"
export PATH

for tool in bun cargo; do
  command -v "$tool" >/dev/null 2>&1 || fail "未找到 ${tool}，请先安装并加入 PATH"
done
xcode-select -p >/dev/null 2>&1 || fail '未找到 Xcode 命令行工具，请先运行 xcode-select --install'

if [ -n "$target" ] && command -v rustup >/dev/null 2>&1; then
  required=$target
  [ "$target" = 'universal-apple-darwin' ] && required='aarch64-apple-darwin x86_64-apple-darwin'
  installed=$(rustup target list --installed)
  for triple in $required; do
    echo "$installed" | grep -qx "$triple" || fail "缺少 Rust 目标 ${triple}，请先运行 rustup target add ${triple}"
  done
fi

# 从 Cargo 读取产物目录，兼容 CARGO_TARGET_DIR 和 .cargo/config。
metadata=$(cd src-tauri && cargo metadata --format-version 1 --no-deps) || fail '读取 Cargo 配置失败'
target_dir=$(printf '%s' "$metadata" | bun -e 'console.log((await Bun.stdin.json()).target_directory)') || fail '解析 Cargo 配置失败'

# --ci 跳过 Finder 自动化，避免终端缺少自动化权限时打包中断。
build_args=(run tauri build --bundles dmg --ci)
bundle_root="$target_dir/release"
if [ -n "$target" ]; then
  build_args+=(--target "$target")
  bundle_root="$target_dir/$target/release"
elif [ -n "${CARGO_BUILD_TARGET:-}" ]; then
  bundle_root="$target_dir/$CARGO_BUILD_TARGET/release"
fi
dmg_dir="$bundle_root/bundle/dmg"
out_dir="$root/release"

# 没有正式证书时做 ad-hoc 签名，否则 Apple 芯片上的应用包签名不完整。
if [ -z "${APPLE_SIGNING_IDENTITY:-}" ] && [ -z "${APPLE_CERTIFICATE:-}" ]; then
  export APPLE_SIGNING_IDENTITY='-'
fi

step '安装前端依赖' bun install --frozen-lockfile

# 清掉旧安装包，避免把上一次的产物当成本次结果。
if [ -d "$dmg_dir" ]; then
  rm -f "$dmg_dir"/*.dmg
fi
step '构建安装包' bun "${build_args[@]}"

shopt -s nullglob
installers=("$dmg_dir"/*.dmg)
shopt -u nullglob
[ ${#installers[@]} -gt 0 ] || fail "未找到安装包：$dmg_dir"
mkdir -p "$out_dir"

echo
echo "${GREEN}打包完成：${RESET}"
for file in "${installers[@]}"; do
  output="$out_dir/$(basename "$file")"
  cp -f "$file" "$output"
  size=$(awk -v bytes="$(stat -f %z "$output")" 'BEGIN { printf "%.1f", bytes / 1048576 }')
  echo "  $output  ($size MB)"
done
