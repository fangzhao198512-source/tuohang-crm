import { readFileSync } from "node:fs";
import { activateLicense, requireLicense } from "./license-client.js";

// Secrets are read from stdin, never from command-line arguments/process listings.
const [command, configPath, serverUrl, keyPath] = process.argv.slice(2);
if (command === "activate" && configPath && serverUrl && keyPath) {
  try {
    const code = readFileSync(0, "utf8").trim();
    const result = await activateLicense(configPath, serverUrl, readFileSync(keyPath, "utf8"), code);
    console.log(JSON.stringify(result));
  } catch (error) { console.error(error instanceof Error ? error.message : "激活失败"); process.exitCode = 1; }
} else if (command === "check" && configPath) {
  process.env.TUOHANG_LICENSE_CONFIG = configPath;
  try { await requireLicense("status"); console.log("拓航授权有效"); }
  catch (error) { console.error(error instanceof Error ? error.message : "授权无效"); process.exitCode = 1; }
} else {
  console.error("用法：activate <配置绝对路径> <授权服务地址> <公钥文件>（激活码由 stdin 输入）；check <配置绝对路径>");
  process.exitCode = 1;
}
