#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:-$(node -p "require('$PROJECT_ROOT/frontend/public/product-config.json').version")}" 
DIST_DIR="$PROJECT_ROOT/dist-packages"
BUILD_ROOT="$DIST_DIR/.tuohang-windows-build"
CACHE_ROOT="${GOODJOB_RUNTIME_CACHE:-$PROJECT_ROOT/.runtime-cache}"
PACKAGE_ROOT="$BUILD_ROOT/Tuohang-CRM-Windows-v$VERSION"
APP_ROOT="$PACKAGE_ROOT/app"
RUNTIME_ROOT="$PACKAGE_ROOT/runtime"
NODE_VERSION="v22.23.2"
NODE_ARCHIVE="node-$NODE_VERSION-win-x64.zip"
NODE_SHA256="1177b4137ba5adaa56354ae40f1080c7450e8ae09cecb47da459d1c52ac99f97"
MARIADB_VERSION="11.4.12"
MARIADB_ARCHIVE="mariadb-$MARIADB_VERSION-winx64.zip"
MARIADB_SHA256="4db7f8003d4a64ac8042b771c6d34ed04c7ffae8cf52775275b72f2bd4dd17a9"
OUTPUT_FILE="$DIST_DIR/Tuohang-CRM-v$VERSION-Windows-x64-Licensed.zip"
LICENSE_ORIGIN="${TUOHANG_LICENSE_ORIGIN:-}"
LICENSE_PUBLIC_KEY="${TUOHANG_LICENSE_PUBLIC_KEY:-}"

log() { printf '[WINDOWS BUILD] %s\n' "$*"; }
die() { printf '[WINDOWS BUILD] ERROR: %s\n' "$*" >&2; exit 1; }

verify_sha256() {
  local file="$1" expected="$2" actual
  actual="$(sha256sum "$file" | awk '{print $1}')"
  [[ "$actual" == "$expected" ]] || die "SHA256 不匹配：$file"
}

download_once() {
  local url="$1" file="$2" sha="$3" actual=""
  mkdir -p "$(dirname "$file")"
  if [[ -f "$file" ]]; then
    actual="$(sha256sum "$file" | awk '{print $1}')"
    if [[ "$actual" == "$sha" ]]; then return 0; fi
  fi
  rm -f "$file"
  curl --fail --location --retry 3 --connect-timeout 20 --output "$file" "$url"
  verify_sha256 "$file" "$sha"
}

copy_tree() {
  local source="$1" destination="$2"
  if command -v rsync >/dev/null 2>&1; then
    mkdir -p "$destination"
    rsync -a --delete --exclude='.DS_Store' "$source/" "$destination/"
  else
    rm -rf "$destination"
    mkdir -p "$destination"
    cp -a "$source/." "$destination/"
    find "$destination" -name '.DS_Store' -delete
  fi
}

extract_zip() {
  local archive="$1" destination="$2"
  if command -v bsdtar >/dev/null 2>&1; then
    bsdtar -xf "$archive" -C "$destination"
  elif command -v unzip >/dev/null 2>&1; then
    unzip -q "$archive" -d "$destination"
  elif command -v python3 >/dev/null 2>&1; then
    python3 - "$archive" "$destination" <<'PY'
import pathlib
import sys
import zipfile

archive = pathlib.Path(sys.argv[1])
destination = pathlib.Path(sys.argv[2])
with zipfile.ZipFile(archive) as package:
    package.extractall(destination)
PY
  else
    die "构建机缺少 bsdtar 或 Python 3，无法解压 Windows 运行时"
  fi
}

create_zip() {
  local source_parent="$1" output="$2" entry="$3"
  if command -v zip >/dev/null 2>&1; then
    (
      cd "$source_parent"
      zip -q -r -9 "$output" "$entry"
    )
  elif command -v python3 >/dev/null 2>&1; then
    python3 - "$source_parent" "$output" "$entry" <<'PY'
import pathlib
import sys
import zipfile

source_parent = pathlib.Path(sys.argv[1])
output = pathlib.Path(sys.argv[2])
entry = pathlib.Path(sys.argv[3])
source = source_parent / entry
with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as package:
    for file in sorted(source.rglob("*")):
        if file.is_file():
            package.write(file, file.relative_to(source_parent).as_posix())
PY
  else
    die "构建机缺少 zip 或 Python 3，无法创建客户包"
  fi
}

[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([.-][0-9A-Za-z.-]+)?$ ]] || die "版本号格式无效：$VERSION"
[[ "$LICENSE_ORIGIN" =~ ^https://[^/?#]+(:[0-9]+)?(/[A-Za-z0-9._~-]+)*$ ]] || die "正式客户包必须设置 TUOHANG_LICENSE_ORIGIN（不含查询参数和尾斜杠的 HTTPS 授权地址）"
[[ -f "$LICENSE_PUBLIC_KEY" ]] || die "正式客户包必须设置 TUOHANG_LICENSE_PUBLIC_KEY（Ed25519 公钥文件）"
command -v node >/dev/null || die "构建机缺少 Node.js"
command -v npm >/dev/null || die "构建机缺少 npm"
command -v sha256sum >/dev/null || die "构建机缺少 sha256sum"
command -v bsdtar >/dev/null || command -v unzip >/dev/null || command -v python3 >/dev/null || die "构建机缺少 bsdtar、unzip 或 Python 3"
command -v zip >/dev/null || command -v python3 >/dev/null || die "构建机缺少 zip 或 Python 3"

log "1/10 构建拓航 CRM、Communication、Integration Worker 与 Runner"
cd "$PROJECT_ROOT"
if [[ "${TUOHANG_USE_EXISTING_BUILDS:-0}" == "1" ]]; then
  for built in backend/dist/server.js frontend/dist/index.html whatsapp-plugin/dist/index.html whatsapp-plugin/dist-server/server/index.js integration-worker/dist/main.js goodjob-runner/dist/cli.js; do
    [[ -f "$PROJECT_ROOT/$built" ]] || die "复用构建产物失败，缺少 $built"
  done
  log "使用已验证的现有构建产物"
else
  npm run build
fi

log "2/10 创建最小生产依赖树"
if [[ "${TUOHANG_REUSE_PRODUCTION_DEPS:-0}" == "1" ]]; then
  rm -rf "$PACKAGE_ROOT" "$BUILD_ROOT/node-extract" "$BUILD_ROOT/mariadb-extract"
else
  rm -rf "$BUILD_ROOT"
fi
mkdir -p "$APP_ROOT" "$RUNTIME_ROOT" "$DIST_DIR" "$CACHE_ROOT"
STAGING_DEPS="$BUILD_ROOT/production-dependencies"
mkdir -p "$STAGING_DEPS"
node - "$PROJECT_ROOT/backend/package.json" "$PROJECT_ROOT/whatsapp-plugin/package.json" "$PROJECT_ROOT/integration-worker/package.json" "$PROJECT_ROOT/goodjob-runner/package.json" "$STAGING_DEPS/package.json" <<'NODE'
const fs = require("node:fs");
const [backendPath, communicationPath, integrationWorkerPath, runnerPath, targetPath] = process.argv.slice(2);
const backend = JSON.parse(fs.readFileSync(backendPath, "utf8"));
const communication = JSON.parse(fs.readFileSync(communicationPath, "utf8"));
const integrationWorker = JSON.parse(fs.readFileSync(integrationWorkerPath, "utf8"));
const runner = JSON.parse(fs.readFileSync(runnerPath, "utf8"));
const communicationServerDependencies = { ...communication.dependencies };
for (const name of ["@electric-sql/pglite", "@tanstack/react-query", "lucide-react", "pg", "react", "react-dom", "socket.io-client"]) {
  delete communicationServerDependencies[name];
}
const dependencies = { ...backend.dependencies, ...communicationServerDependencies, ...integrationWorker.dependencies, ...runner.dependencies };
delete dependencies["@goodjob/integration-connector-sdk"];
fs.writeFileSync(targetPath, JSON.stringify({
  name: "goodjob-windows-runtime-dependencies",
  version: "1.0.0",
  private: true,
  dependencies
}, null, 2));
NODE
if [[ "${TUOHANG_REUSE_PRODUCTION_DEPS:-0}" == "1" && -d "$STAGING_DEPS/node_modules" ]]; then
  log "复用已校验的 Windows 生产依赖树"
else
  (
    cd "$STAGING_DEPS"
    PUPPETEER_SKIP_DOWNLOAD=true npm install --omit=dev --ignore-scripts --no-audit --no-fund --os=win32 --cpu=x64 --registry="${NPM_CONFIG_REGISTRY:-https://registry.npmmirror.com}"
  )
fi

log "3/10 组装仅运行所需应用文件"
mkdir -p "$APP_ROOT/backend/dist" "$APP_ROOT/frontend/dist" "$APP_ROOT/communication/dist" "$APP_ROOT/communication/dist-server" "$APP_ROOT/integration-worker/dist" "$APP_ROOT/runner/dist"
copy_tree "$PROJECT_ROOT/backend/dist" "$APP_ROOT/backend/dist"
copy_tree "$PROJECT_ROOT/frontend/dist" "$APP_ROOT/frontend/dist"
copy_tree "$PROJECT_ROOT/whatsapp-plugin/dist" "$APP_ROOT/communication/dist"
copy_tree "$PROJECT_ROOT/whatsapp-plugin/dist-server" "$APP_ROOT/communication/dist-server"
copy_tree "$PROJECT_ROOT/integration-worker/dist" "$APP_ROOT/integration-worker/dist"
copy_tree "$PROJECT_ROOT/goodjob-runner/dist" "$APP_ROOT/runner/dist"
copy_tree "$STAGING_DEPS/node_modules" "$APP_ROOT/node_modules"
mkdir -p "$APP_ROOT/node_modules/@goodjob/integration-connector-sdk/dist"
copy_tree "$PROJECT_ROOT/integration-sdk/dist" "$APP_ROOT/node_modules/@goodjob/integration-connector-sdk/dist"
node - "$PROJECT_ROOT/integration-sdk/package.json" "$APP_ROOT/node_modules/@goodjob/integration-connector-sdk/package.json" <<'NODE'
const fs = require("node:fs");
const [source, target] = process.argv.slice(2);
const value = JSON.parse(fs.readFileSync(source, "utf8"));
fs.writeFileSync(target, JSON.stringify({ name: value.name, version: value.version, license: value.license, type: "module", main: "dist/index.js", exports: value.exports }, null, 2));
NODE
find "$APP_ROOT/backend/dist" "$APP_ROOT/communication/dist-server" "$APP_ROOT/integration-worker/dist" "$APP_ROOT/runner/dist" -type f \( -name '*-test.js' -o -name '*.test.js' -o -name '*.spec.js' \) -delete
rm -f "$APP_ROOT/communication/dist-server/server/scripts/migrate-postgres-to-mysql.js"
[[ -d "$PROJECT_ROOT/agent-skills" ]] && copy_tree "$PROJECT_ROOT/agent-skills" "$APP_ROOT/agent-skills"
[[ -d "$PROJECT_ROOT/agent-knowledge" ]] && copy_tree "$PROJECT_ROOT/agent-knowledge" "$APP_ROOT/agent-knowledge"
cp "$PROJECT_ROOT/LICENSE" "$PROJECT_ROOT/NOTICE" "$PROJECT_ROOT/THIRD_PARTY_NOTICES.md" "$APP_ROOT/"
cat > "$APP_ROOT/package.json" <<JSON
{
  "name": "tuohang-crm-windows-app",
  "version": "$VERSION",
  "platform": "win32",
  "architecture": "x64",
  "packageFormatVersion": 2,
  "type": "module",
  "productId": "tuohang",
  "builtAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
JSON

log "4/10 清理 npm 文档、缓存与开发残留"
find "$APP_ROOT/node_modules" -type d \( -name test -o -name tests -o -name __tests__ -o -name docs -o -name examples -o -name coverage -o -name .github \) -prune -exec rm -rf {} +
find "$APP_ROOT/node_modules" -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.md' -o -name '.npmignore' \) -delete
find "$APP_ROOT/node_modules" -type f -name '*.ts' -delete
find "$APP_ROOT/node_modules" -type f \( -name 'test.js' -o -name '*-test.js' -o -name '*.test.js' -o -name '*.spec.js' \) -delete
find "$APP_ROOT/node_modules" -type f \( -name '.travis.yml' -o -name 'appveyor.yml' -o -name 'azure-pipelines.yml' \) -delete
find "$APP_ROOT/node_modules" -type f \( -name '.git*' -o -name '.env*' \) -delete
find "$APP_ROOT/node_modules" -type d -name '.bin' -prune -exec rm -rf {} +
find "$APP_ROOT" -type f \( -name '*.map' -o -name '*.d.ts' \) -delete
find "$APP_ROOT" -name '.DS_Store' -delete
find "$APP_ROOT/node_modules" -type d \( -name 'darwin-*' -o -name 'linux-*' -o -name 'win32-arm64' \) -prune -exec rm -rf {} +
find "$APP_ROOT/node_modules" -depth -type d -empty -delete
if find "$APP_ROOT" -type l -print | grep -q .; then
  find "$APP_ROOT" -type l -print
  die "应用包不能包含符号链接"
fi
if find "$APP_ROOT/node_modules" -type f -name '*.node' ! -path '*win32-x64*' -print | grep -q .; then
  find "$APP_ROOT/node_modules" -type f -name '*.node' ! -path '*win32-x64*' -print
  die "生产依赖树混入非 Windows x64 原生模块"
fi

log "5/10 下载并校验 Node.js Windows x64"
NODE_CACHE="$CACHE_ROOT/$NODE_ARCHIVE"
download_once "https://nodejs.org/dist/$NODE_VERSION/$NODE_ARCHIVE" "$NODE_CACHE" "$NODE_SHA256"
NODE_EXTRACT="$BUILD_ROOT/node-extract"
mkdir -p "$NODE_EXTRACT"
extract_zip "$NODE_CACHE" "$NODE_EXTRACT"
mkdir -p "$RUNTIME_ROOT/node"
cp "$NODE_EXTRACT/node-$NODE_VERSION-win-x64/node.exe" "$RUNTIME_ROOT/node/node.exe"
cp "$NODE_EXTRACT/node-$NODE_VERSION-win-x64/LICENSE" "$RUNTIME_ROOT/node/LICENSE"

log "6/10 下载并校验 MariaDB Windows x64 便携版"
MARIA_CACHE="$CACHE_ROOT/$MARIADB_ARCHIVE"
download_once "https://archive.mariadb.org/mariadb-$MARIADB_VERSION/winx64-packages/$MARIADB_ARCHIVE" "$MARIA_CACHE" "$MARIADB_SHA256"
MARIA_EXTRACT="$BUILD_ROOT/mariadb-extract"
mkdir -p "$MARIA_EXTRACT"
extract_zip "$MARIA_CACHE" "$MARIA_EXTRACT"
copy_tree "$MARIA_EXTRACT/mariadb-$MARIADB_VERSION-winx64" "$RUNTIME_ROOT/mariadb"
rm -rf "$RUNTIME_ROOT/mariadb/data" "$RUNTIME_ROOT/mariadb/include" "$RUNTIME_ROOT/mariadb/lib/plugin/debug" "$RUNTIME_ROOT/mariadb/mysql-test"
find "$RUNTIME_ROOT/mariadb" -type f \( -name '*.pdb' -o -name '*.lib' \) -delete
find "$RUNTIME_ROOT/mariadb/bin" -maxdepth 1 -type f \
  ! -name '*.dll' \
  ! -name 'mariadbd.exe' \
  ! -name 'mariadb.exe' \
  ! -name 'mariadb-admin.exe' \
  ! -name 'mariadb-dump.exe' \
  ! -name 'mariadb-install-db.exe' \
  ! -name 'my_print_defaults.exe' \
  -delete

log "7/10 安装拓航启动、激活、Runner、诊断与更新脚本"
cp "$PROJECT_ROOT/scripts/windows/GoodJob.Runtime.psm1" "$RUNTIME_ROOT/Tuohang.Runtime.psm1"
cp "$PROJECT_ROOT/scripts/windows/Start-GoodJob.ps1" "$RUNTIME_ROOT/Start-Tuohang.ps1"
cp "$PROJECT_ROOT/scripts/windows/Stop-GoodJob.ps1" "$RUNTIME_ROOT/Stop-Tuohang.ps1"
cp "$PROJECT_ROOT/scripts/windows/Diagnose-GoodJob.ps1" "$RUNTIME_ROOT/Diagnose-Tuohang.ps1"
cp "$PROJECT_ROOT/scripts/windows/Update-GoodJob.ps1" "$RUNTIME_ROOT/Update-Tuohang.ps1"
cp "$PROJECT_ROOT/scripts/windows/Start-GoodJob-Runner.ps1" "$RUNTIME_ROOT/Start-Tuohang-Runner.ps1"
mkdir -p "$RUNTIME_ROOT/defaults"
cp "$PROJECT_ROOT/scripts/packaging/leadgen_product_catalog.customer.yaml" "$RUNTIME_ROOT/defaults/product-catalog-template.yaml"
for script in Start-Tuohang-All.ps1 Activate-Tuohang.ps1 Pair-TuohangRunner.ps1 Doctor-TuohangRunner.ps1 Install-Tuohang.ps1 verify-update-manifest.mjs; do
  cp "$PROJECT_ROOT/scripts/windows/$script" "$RUNTIME_ROOT/$script"
done
# 源代码保留兼容命名；客户包内只暴露拓航命名。
find "$RUNTIME_ROOT" -maxdepth 1 -type f \( -name '*.ps1' -o -name '*.psm1' \) -exec sed -i \
  -e 's/GoodJob\.Runtime/Tuohang.Runtime/g' \
  -e 's/Start-GoodJob-Runner/Start-Tuohang-Runner/g' \
  -e 's/Start-GoodJob/Start-Tuohang/g' \
  -e 's/Stop-GoodJob/Stop-Tuohang/g' \
  -e 's/Diagnose-GoodJob/Diagnose-Tuohang/g' \
  -e 's/Update-GoodJob/Update-Tuohang/g' {} +
for entry in INSTALL-TUOHANG ACTIVATE-TUOHANG PAIR-CODEX-RUNNER RUNNER-DOCTOR START-TUOHANG STOP-TUOHANG DIAGNOSE-TUOHANG UPDATE-TUOHANG; do
  cp "$PROJECT_ROOT/scripts/windows/$entry.cmd" "$PACKAGE_ROOT/$entry.cmd"
done
find "$PACKAGE_ROOT" -maxdepth 1 -type f -name '*.cmd' -exec sed -i \
  -e 's/Start-GoodJob-Runner/Start-Tuohang-Runner/g' \
  -e 's/Start-GoodJob/Start-Tuohang/g' \
  -e 's/Stop-GoodJob/Stop-Tuohang/g' \
  -e 's/Diagnose-GoodJob/Diagnose-Tuohang/g' \
  -e 's/Update-GoodJob/Update-Tuohang/g' {} +
PUBLIC_KEY_PATH="${GOODJOB_UPDATE_PUBLIC_KEY:-$PROJECT_ROOT/scripts/windows/update-public-key.pem}"
if [[ -f "$PUBLIC_KEY_PATH" ]]; then
  cp "$PUBLIC_KEY_PATH" "$RUNTIME_ROOT/update-public-key.pem"
else
  cat > "$RUNTIME_ROOT/update-public-key.pem.example" <<'EOF'
正式发布前，请把 Ed25519 公钥 PEM 放到 runtime/update-public-key.pem。
构建时设置 GOODJOB_UPDATE_PUBLIC_KEY=/absolute/path/update-public-key.pem 可自动嵌入。
EOF
fi
mkdir -p "$PACKAGE_ROOT/assets"
cp "$PROJECT_ROOT/frontend/public/brand/tuohang-ship.png" "$PACKAGE_ROOT/assets/tuohang-ship.png"
cp "$PROJECT_ROOT/frontend/public/brand/tuohang-ship.ico" "$PACKAGE_ROOT/assets/tuohang-ship.ico"
cat > "$PACKAGE_ROOT/README-FIRST.txt" <<'EOF'
拓航 CRM Windows x64 商业客户版

1. 完整解压 ZIP，不要直接在压缩包内双击。
2. 双击 INSTALL-TUOHANG.cmd 安装；也可不安装，直接在解压目录运行。
3. 安装完成后会自动进入激活并启动流程；输入激活码且校验成功后，拓航 CRM 会直接启动并打开浏览器。
4. 此后双击桌面的“拓航 CRM”快捷方式即可运行；授权失效时会先提示重新激活。
5. 授权默认包含 1 个老板管理账号、1 个业务员席位和 1 条产品线；老板账号可以亲自做业务且不占业务员席位。
6. 默认发送通道是本机浏览器当前登录的 1 个 Gmail 和 1 个 WhatsApp Web；CRM 席位不会生成额外的邮箱或 WhatsApp 登录。
7. 在 CRM 的 Runner 页面生成配对码，双击 PAIR-CODEX-RUNNER.cmd；程序会自动发现已登录的 Windows Codex Desktop CLI。
8. 自动首条 WhatsApp 需先配对 Runner，再在产品配置中检查完整正文、每轮上限和随机间隔后显式启用；客户回复后不自动继回。
9. Node.js 与 MariaDB 均在包内，不安装系统服务，也不会修改电脑现有 Node/MySQL。
10. 业务数据、上传、日志和备份位于：%LOCALAPPDATA%\TuohangCRM
11. 首次账号位于：%LOCALAPPDATA%\TuohangCRM\config\首次登录账号.txt
12. 故障时运行 DIAGNOSE-TUOHANG.cmd 或 RUNNER-DOCTOR.cmd；更新使用 UPDATE-TUOHANG.cmd。
13. 安装包不包含发行方的客户数据、密钥、浏览器会话、Gmail/WhatsApp 登录或其他产品。

支持：Windows 10 1809+ / Windows 11，x64。
法律与第三方许可声明位于 app\LICENSE、app\NOTICE 和 app\THIRD_PARTY_NOTICES.md。
EOF

log "8/10 生成逐文件完整性清单并做黑名单审计"
(
  cd "$APP_ROOT"
  find . -type f ! -name 'PACKAGE-MANIFEST.sha256' -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sed 's#  \./#  #' > PACKAGE-MANIFEST.sha256
)
if find "$APP_ROOT" \( -path '*/.git*' -o -path '*/.svn*' -o -path "$APP_ROOT/backend/src/*" -o -path "$APP_ROOT/frontend/src/*" -o -path "$APP_ROOT/communication/src/*" -o -name '*.env*' -o -name '*.sql' -o -name '*.log' \) -print | grep -q .; then
  find "$APP_ROOT" \( -path '*/.git*' -o -path '*/.svn*' -o -path "$APP_ROOT/backend/src/*" -o -path "$APP_ROOT/frontend/src/*" -o -path "$APP_ROOT/communication/src/*" -o -name '*.env*' -o -name '*.sql' -o -name '*.log' \) -print
  die "包内出现禁止文件"
fi
if find "$PACKAGE_ROOT" \( \
  -path '*/.codex*' -o -path '*/.wwebjs_auth*' \
  -o -path "$PACKAGE_ROOT/data" -o -path "$PACKAGE_ROOT/data/*" \
  -o -path "$APP_ROOT/data" -o -path "$APP_ROOT/data/*" \
  -o -path "$APP_ROOT/backend/data" -o -path "$APP_ROOT/backend/data/*" \
  -o -path "$APP_ROOT/communication/data" -o -path "$APP_ROOT/communication/data/*" \
  -o -path "$RUNTIME_ROOT/data" -o -path "$RUNTIME_ROOT/data/*" \
  -o -path '*/backups/*' -o -path '*/uploads/*' -o -path '*/browser-profile/*' \
  -o -name 'secrets.env' -o -name 'runtime.env' -o -name 'tuohang-license.json' \
  -o -name 'runner.json' -o -name 'licenses.json' -o -name 'authority-private.pem' \
\) -print | grep -q .; then
  die "客户包不能包含开发者数据、密钥或会话"
fi
node - "$APP_ROOT/frontend/dist/product-config.json" <<'NODE'
const fs = require("node:fs");
const config = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
if (config.productName !== "拓航 CRM") throw new Error("客户包产品配置不是拓航 CRM");
NODE
for required in \
  "$APP_ROOT/backend/dist/server.js" \
  "$APP_ROOT/backend/dist/migrate-mysql.js" \
  "$APP_ROOT/frontend/dist/index.html" \
  "$APP_ROOT/communication/dist/index.html" \
  "$APP_ROOT/communication/dist-server/server/index.js" \
  "$APP_ROOT/integration-worker/dist/main.js" \
  "$APP_ROOT/runner/dist/cli.js" \
  "$RUNTIME_ROOT/node/node.exe" \
  "$RUNTIME_ROOT/mariadb/bin/mariadbd.exe" \
  "$RUNTIME_ROOT/mariadb/bin/mariadb.exe" \
  "$RUNTIME_ROOT/mariadb/bin/mariadb-dump.exe"; do
  [[ -f "$required" ]] || die "包缺少 $required"
done

log "9/10 锁定商业版授权签发方并防止降级"
node "$PROJECT_ROOT/scripts/seal-licensed-package.mjs" "$PACKAGE_ROOT" "$LICENSE_ORIGIN" "$LICENSE_PUBLIC_KEY"
for required in "$APP_ROOT/EDITION.json" "$RUNTIME_ROOT/customer-distribution.json" "$RUNTIME_ROOT/license-authority-public-key.pem" "$PACKAGE_ROOT/assets/tuohang-ship.ico"; do
  [[ -f "$required" ]] || die "商业客户包缺少 $required"
done

log "10/10 创建 Windows ZIP"
rm -f "$OUTPUT_FILE" "$OUTPUT_FILE.sha256"
create_zip "$BUILD_ROOT" "$OUTPUT_FILE" "$(basename "$PACKAGE_ROOT")"
sha256sum "$OUTPUT_FILE" > "$OUTPUT_FILE.sha256"
log "完成：$OUTPUT_FILE"
du -h "$OUTPUT_FILE"
