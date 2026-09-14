import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const archive = path.resolve(process.argv[2] || "");
if (!archive || !statSync(archive).isFile()) throw new Error("请提供 Windows 便携包 ZIP");
const temporary = mkdtempSync(path.join(tmpdir(), "goodjob-windows-package-test-"));

function filesUnder(root) {
  const output = [];
  const visit = (directory) => {
    for (const name of readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, name.name);
      if (name.isDirectory()) visit(full);
      else output.push(full);
    }
  };
  visit(root);
  return output;
}

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

try {
  if (process.platform === "win32") {
    execFileSync("powershell.exe", [
      "-NoLogo", "-NoProfile", "-NonInteractive", "-Command",
      "Expand-Archive -LiteralPath $env:TUOHANG_TEST_ARCHIVE -DestinationPath $env:TUOHANG_TEST_DESTINATION -Force"
    ], {
      env: {
        ...process.env,
        TUOHANG_TEST_ARCHIVE: archive,
        TUOHANG_TEST_DESTINATION: temporary
      }
    });
  } else {
    try {
      execFileSync("unzip", ["-q", archive, "-d", temporary]);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      execFileSync("python3", ["-m", "zipfile", "-e", archive, temporary]);
    }
  }
  const roots = readdirSync(temporary, { withFileTypes: true }).filter((item) => item.isDirectory());
  if (roots.length !== 1) throw new Error("ZIP 必须只有一个顶层目录");
  const root = path.join(temporary, roots[0].name);
  const app = path.join(root, "app");
  const required = [
    "INSTALL-TUOHANG.cmd", "ACTIVATE-TUOHANG.cmd", "PAIR-CODEX-RUNNER.cmd", "RUNNER-DOCTOR.cmd",
    "START-TUOHANG.cmd", "STOP-TUOHANG.cmd", "DIAGNOSE-TUOHANG.cmd", "UPDATE-TUOHANG.cmd",
    "runtime/node/node.exe", "runtime/mariadb/bin/mariadbd.exe", "runtime/mariadb/bin/mariadb.exe",
    "runtime/mariadb/bin/mariadb-dump.exe", "runtime/update-public-key.pem", "runtime/customer-distribution.json",
    "runtime/license-authority-public-key.pem", "assets/tuohang-ship.png", "assets/tuohang-ship.ico",
    "runtime/Tuohang.Runtime.psm1", "runtime/Start-Tuohang.ps1", "runtime/Stop-Tuohang.ps1",
    "runtime/Diagnose-Tuohang.ps1", "runtime/Update-Tuohang.ps1", "runtime/Start-Tuohang-Runner.ps1",
    "app/backend/dist/server.js", "app/backend/dist/migrate-mysql.js", "app/frontend/dist/index.html",
    "app/communication/dist/index.html", "app/communication/dist-server/server/index.js",
    "app/integration-worker/dist/main.js", "app/runner/dist/cli.js", "app/runner/dist/runner.js", "app/EDITION.json",
    "app/LICENSE", "app/NOTICE", "app/THIRD_PARTY_NOTICES.md"
  ];
  for (const item of required) statSync(path.join(root, item));
  for (const oldEntry of ["START-GOODJOB.cmd", "STOP-GOODJOB.cmd", "DIAGNOSE-GOODJOB.cmd", "UPDATE-GOODJOB.cmd"]) {
    if (existsSync(path.join(root, oldEntry))) throw new Error(`客户包仍暴露旧产品入口：${oldEntry}`);
  }
  const oldNamedFiles = filesUnder(path.join(root, "runtime")).filter((file) => /goodjob/iu.test(path.basename(file)));
  if (oldNamedFiles.length) throw new Error(`客户包仍暴露旧产品文件名：${path.relative(root, oldNamedFiles[0])}`);
  for (const item of [
    "app/node_modules/@electric-sql/pglite",
    "app/node_modules/pg",
    "app/communication/dist-server/server/scripts/migrate-postgres-to-mysql.js"
  ]) {
    if (existsSync(path.join(root, item))) throw new Error(`Windows MySQL 包含非必要数据库组件：${item}`);
  }
  for (const binary of ["runtime/node/node.exe", "runtime/mariadb/bin/mariadbd.exe"]) {
    if (readFileSync(path.join(root, binary)).subarray(0, 2).toString("ascii") !== "MZ") throw new Error(`${binary} 不是 Windows PE 文件`);
  }

  const manifestFile = path.join(app, "PACKAGE-MANIFEST.sha256");
  const expected = new Map(readFileSync(manifestFile, "utf8").trim().split(/\r?\n/u).map((line) => {
    const match = /^([a-f0-9]{64})  (.+)$/u.exec(line);
    if (!match) throw new Error("PACKAGE-MANIFEST.sha256 格式错误");
    return [match[2], match[1]];
  }));
  const actualFiles = filesUnder(app).filter((file) => path.resolve(file) !== path.resolve(manifestFile));
  if (actualFiles.length !== expected.size) throw new Error("应用文件数量与完整性清单不一致");
  for (const file of actualFiles) {
    const relative = path.relative(app, file).split(path.sep).join("/");
    const expectedHash = expected.get(relative);
    if (!expectedHash) throw new Error(`完整性清单未登记文件：${relative}`);
    if (sha256(file) !== expectedHash) throw new Error(`文件校验失败：${relative}`);
  }

  const forbidden = actualFiles.filter((file) => {
    const relative = path.relative(app, file).split(path.sep).join("/");
    return /(^|\/)(\.git|\.svn)(\/|$)|^(?:backend|frontend|communication)\/src\/|\.env(?:\.|$)|\.(?:sql|log|map|d\.ts|test\.js|spec\.js)$|(?:^|\/)[^/]+-test\.js$/iu.test(relative);
  });
  if (forbidden.length) throw new Error(`包内含禁止文件：${forbidden.slice(0, 5).join(", ")}`);
  const nativeModules = actualFiles.filter((file) => file.endsWith(".node"));
  if (nativeModules.some((file) => !file.includes("win32-x64"))) throw new Error("包含非 Windows x64 原生模块");

  const scripts = filesUnder(path.join(root, "runtime")).filter((file) => /\.(?:ps1|psm1)$/u.test(file)).map((file) => readFileSync(file, "utf8")).join("\n");
  for (const unsafe of ["taskkill /f /im node.exe", "admin123456", "goodjob_local", "GoodJobCRMDefaultSecretKey"]) {
    if (scripts.includes(unsafe)) throw new Error(`启动器仍包含危险降级值：${unsafe}`);
  }
  for (const marker of ["Assert-TuohangLicensedApp", "TUOHANG_LICENSE_CONFIG", "Resolve-TuohangCodexBinary", "customer-distribution.json"]) {
    if (!scripts.includes(marker)) throw new Error(`Windows 运行时缺少商业版/Runner 保护：${marker}`);
  }
  if (!scripts.includes('Join-Path $target "START-TUOHANG.cmd"')) {
    throw new Error("安装器未配置激活成功后直接启动拓航 CRM");
  }
  const setupDefinition = readFileSync(path.join(projectRoot, "scripts/windows/Tuohang-CRM.nsi"), "utf8");
  if (!setupDefinition.includes('InstallDir "$LOCALAPPDATA\\Programs\\TuohangCRM"')) {
    throw new Error("标准安装程序没有配置当前用户安装目录");
  }
  if (!setupDefinition.includes('CreateShortCut "$DESKTOP\\拓航 CRM.lnk"')) {
    throw new Error("标准安装程序没有配置桌面快捷方式");
  }
  if (setupDefinition.includes("MUI_PAGE_DIRECTORY")) {
    throw new Error("标准安装程序不能允许把应用安装进任意目录后递归卸载");
  }
  if (!setupDefinition.includes('IfFileExists "$INSTDIR\\LICENSED-EDITION.json"')) {
    throw new Error("标准安装程序卸载前没有校验拓航安装标记");
  }
  if (!setupDefinition.includes('MUI_FINISHPAGE_RUN_TEXT "输入激活码并启动拓航 CRM"')) {
    throw new Error("标准安装程序没有配置安装后激活并启动");
  }
  const edition = JSON.parse(readFileSync(path.join(app, "EDITION.json"), "utf8"));
  const policy = JSON.parse(readFileSync(path.join(root, "runtime/customer-distribution.json"), "utf8"));
  for (const value of [edition, policy]) {
    if (value.productId !== "tuohang" || value.edition !== "licensed" || value.requiresLicense !== true
      || value.ownerAccountLimit !== 1 || value.defaultSalesSeatLimit !== 1
      || value.defaultProductLineLimit !== 1 || value.defaultChannelBundleLimit !== 1) {
      throw new Error("商业版发行策略无效");
    }
  }
  if (edition.authorityKeyFingerprint !== policy.authorityKeyFingerprint || edition.authorityOrigin !== policy.authorityOrigin) {
    throw new Error("应用与运行时的授权签发方不一致");
  }
  const readme = readFileSync(path.join(root, "README-FIRST.txt"), "utf8");
  if (!readme.includes("拓航 CRM") || !readme.includes("1 个老板管理账号、1 个业务员席位和 1 条产品线")
    || !readme.includes("1 个 Gmail 和 1 个 WhatsApp Web") || !readme.includes("激活并启动流程")
    || /GoodJob CRM|学习娱乐管理/u.test(readme)) throw new Error("客户说明未完成拓航品牌隔离、套餐口径或一步式激活启动说明");
  const leaked = filesUnder(root).filter((file) => {
    const relative = path.relative(root, file).split(path.sep).join("/");
    const runtimeData = /^(?:data|app\/data|app\/backend\/data|app\/communication\/data|runtime\/data)(?:\/|$)/iu.test(relative);
    const sessionOrSecret = /(?:^|\/)(?:\.codex[^/]*|\.wwebjs_auth[^/]*|backups|uploads|browser-profile)(?:\/|$)|(?:^|\/)(?:secrets\.env|runtime\.env|tuohang-license\.json|runner\.json|licenses\.json|authority-private\.pem)$/iu.test(relative);
    return runtimeData || sessionOrSecret;
  });
  if (leaked.length) throw new Error(`客户包泄漏运行数据或密钥：${leaked[0]}`);
  console.log(JSON.stringify({ ok: true, archive, files: actualFiles.length, nativeModules: nativeModules.length, bytes: statSync(archive).size }, null, 2));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
