# 拓航手动天数授权（开发版）

收款在系统外完成。只有签发方管理员可以增加天数、暂停/恢复或换绑。朋友只登录自己的 Codex，不提供其 OpenAI 密码给签发方。

## 当前实现与交付边界

- 独立授权服务、管理 API 与维护命令行已经实现；图形授权管理页尚未实现，不要把服务首页当成已完成的后台。
- 开通 1–3650 天；未到期从原截止时间顺延，已到期从服务器当前时间起算。每天为连续 24 小时，统一保存 UTC。
- 先人工确认到账，再提交天数。没有自动支付、支付回调、默认免费试用或自动续费。
- 授权记录有独立的“朋友或公司名称”和“授权备注”：备注最多 1000 字，可在开通时填写、事后修改或清空，续期/暂停/换绑不覆盖。备注修改留有审计记录，不改变开通日期、到期时间和设备绑定，仅供管理员查看，不下发到朋友的激活回执或执行凭证。旧授权记录默认空备注。
- 每条拓航授权默认包含 1 个老板管理账号、1 个业务员席位和 1 条内部业务产品线。老板账号可亲自做业务，但不占业务员席位；销售经理和业务员账号都占业务员席位。第 2 个业务员或第 2 条产品线起，必须由管理员分别调高 `salesSeatLimit` 或 `productLineLimit`。两类额度范围均为 1–100，变更要求当前 revision、原因和幂等操作编号，并写入前后值审计；旧授权缺字段时均按 1 处理。
- 默认只授权当前安装电脑上的 1 套公司发送通道（浏览器中当前登录的 Gmail 与 WhatsApp Web）。CRM 席位不会创建额外邮箱或 WhatsApp 登录；需要每位业务员使用独立发送身份时，应为其配置独立电脑或隔离浏览器配置，并另行开通发送工作站。
- 一次性激活码，Ed25519 签名，设备密钥＋Windows MachineGuid/Linux machine-id 摘要绑定。换绑使旧电脑立即失去服务端授权；恢复暂停不会增加天数；延期不会自动解除暂停。
- 每次功能检查都在线请求签名许可；不提供离线宽限期，不缓存成功许可。凭证绑定随机 nonce、操作和设备，客户端用单调时钟检查请求耗时，系统日期回拨不会增加服务器的授权时间。
- 现有自用/开发环境保持原样。**朋友发行包必须封装为强制授权版本**，没有授权文件也不能回退为免费运行。
- 管理接口不能安装在朋友电脑上；私钥、管理员密码、授权数据库不能进入朋友安装包。许可证校验只上传设备摘要、授权 ID、随机数、操作类型及签名，不上传名单、邮件正文或 Codex 凭据。这不代表 AI 业务本身不向其模型服务发送数据。

**不是完整商业发布：** 尚未部署公网 HTTPS 服务、完成管理页面、产出并验收朋友的 Windows 安装包。正常未修改的受控客户端会被闸门限制，但全部业务实现仍在本机，具备修改代码能力的电脑管理员有可能移除闸门。此版本没有把关键业务编排迁移到云端，不能宣称“绝对防破解”或限制对方独立使用 Codex/复制的 skill。若必须具备强服务端商业边界，应再将不可替代的业务功能保留于签发方服务端。

## 先部署授权服务器

需要 Node.js 22+，以及你控制的持续在线服务器。服务器程序只监听 127.0.0.1，公网访问必须通过 HTTPS 反向代理；设置防火墙、管理员访问限制、备份和主机账号权限后才能启用。不要为了部署临时关闭 TLS 校验。

1. `node license-server/init.mjs <新的绝对数据目录>`：生成签发密钥和管理员密码，不打印密码。目录必须不存在，防止误覆盖旧签发身份。
2. Windows 请设置目录 ACL，仅服务账号和管理员能读取；Unix 权限使用 0700/0600。签发私钥应离线备份，公钥才可提供给客户端。
3. 配置 `TUOHANG_AUTHORITY_DATA` 为该目录，`TUOHANG_AUTHORITY_ORIGIN` 为你的 HTTPS origin（无末尾斜杠），`PORT` 默认 4196。若统一授权管理站与授权服务不同源，再把管理站的完整 HTTPS origin 写入 `TUOHANG_ADMIN_ORIGINS`；多个来源用英文逗号分隔。服务只为精确白名单来源返回 CORS，不允许通配符。
4. `node license-server/server.mjs`。管理员密码默认从数据目录 `admin-secret.txt` 读取；可用 `TUOHANG_AUTHORITY_ADMIN_SECRET` 覆盖，但不能放入聊天或客户端。
5. 同时备份 `licenses.json`、私钥和管理员密码到受控位置。数据库采用单进程独占锁、原子替换及 fsync；此版不支持多实例。异常断电留下 `authority.lock` 时，必须先确认原进程已退出并备份数据库，再人工删除锁，不能自动抢锁。

本机开发只允许 `http://127.0.0.1:<端口>`，不能把 HTTP 测试地址交给朋友。服务启动不自动开放公网端口或购买资源。

## 手动开通、续期和暂停

维护命令行从受保护文件读取管理员密码，以短时会话访问管理 API；管理员凭据不进入命令参数或审计记录。

```text
node license-server/admin.mjs <服务origin> <密码文件> list
node license-server/admin.mjs <服务origin> <密码文件> new-request-id
node license-server/admin.mjs <服务origin> <密码文件> create <朋友名称> <天数> <已确认到账的操作原因> <操作编号UUID> [授权备注] [产品线额度] [业务员席位]
node license-server/admin.mjs <服务origin> <密码文件> notes <授权ID> <revision> <授权备注> <操作编号UUID>
node license-server/admin.mjs <服务origin> <密码文件> product-lines <授权ID> <revision> <额度> <原因> <操作编号UUID>
node license-server/admin.mjs <服务origin> <密码文件> sales-seats <授权ID> <revision> <额度> <原因> <操作编号UUID>
node license-server/admin.mjs <服务origin> <密码文件> extend <授权ID> <revision> <天数> <备注> <操作编号UUID>
node license-server/admin.mjs <服务origin> <密码文件> suspend <授权ID> <revision> 0 <原因> <操作编号UUID>
node license-server/admin.mjs <服务origin> <密码文件> resume <授权ID> <revision> 0 <原因> <操作编号UUID>
node license-server/admin.mjs <服务origin> <密码文件> rebind <授权ID> <revision> 0 <原因> <操作编号UUID>
node license-server/admin.mjs <服务origin> <密码文件> audit
```

操作编号在同一次请求重试时必须相同，参数也保持相同；revision 从最新列表获取。开通与换绑只显示一次新激活码，审计和幂等记录不会保存明文。若回执丢失，先查列表/审计，不能再次增加天数；由管理员换绑重新签发激活码。换绑不重置到期时间。

管理接口：创建授权可附加 `notes`、`productLineLimit` 和 `salesSeatLimit`（两类额度省略时均为 1）；`POST /api/licenses/:id/notes` 管理备注；`POST /api/licenses/:id/product-lines` 调整业务产品线额度；`POST /api/licenses/:id/sales-seats` 调整业务员席位额度；`GET /api/licenses` 返回名称、开通日期、备注、两类额度和到期日期。额度变更均接收当前 `revision`、`reason`、`requestId`。操作原因 `reason` 只解释某次操作，不能代替长期保存的授权备注。

待管理页面实现时，开通表单把“备注（选填）”放在“开通日期”旁；授权列表也同时显示“授权给谁／开通日期／备注／到期日期”，支持查看完整备注和单独编辑。备注示例（虚构）：`张先生，青岛某机械公司，朋友介绍，办公室电脑`。界面必须将备注作为纯文本显示，不执行其中的 HTML。这里记录的是已确认的界面要求，并非管理页面已经上线。

## 客户端激活与运行

1. 构建干净的分发 staging，不得复制当前 `app` 运行目录、数据库、上传文件、浏览器会话、`.codex`、产品 YAML 或获客状态。
2. 执行 `node scripts/seal-licensed-package.mjs <dist-packages内的staging目录> <HTTPS origin> <签发公钥文件>`。脚本固定签发服务、公钥和强制授权模式，并更新应用完整性清单；必须先构建包含所有授权闸门的版本。
3. SDK 提供 `dist/license-client-cli.js activate <配置绝对路径> <服务origin> <公钥文件>`，从标准输入接收激活码。独立配置文件必须受本机用户 ACL 保护，不能传送到其他电脑或放入安装包。
4. CRM、Runner、集成 worker、通信进程必须共同配置 `TUOHANG_LICENSE_CONFIG` 指向该配置文件。自用开发测试可额外设 `TUOHANG_EDITION=licensed`；正式包依赖编译时强制标记而非可删除的环境变量。
5. 朋友以其自己的账号完成 Codex 和通信账号授权。激活失败但已写出设备配置时保留文件排查，不自动覆盖身份；必要时管理员换绑后重新激活。

本次没有修改你当前启动器的运行环境，没有将自用版切为收费模式。朋友安装向导、配置自动传递和版本更新防降级仍需在安装包阶段完成并验收。不能直接将本工作区整体发给朋友。

## 到期行为及限制

- API 写操作阻断；登录、读取、指定数据导出和任务取消/结果回写仍可用。现有数据不删除。
- 搜客 worker、调度、模型调用、本地 Runner 创建及领取任务、集成执行、SMTP 和 WhatsApp 出站入口均增加检查。
- Runner 每 8 秒心跳可接收授权撤销取消信号；授权核验超时最多 8 秒，已发出的消息不能撤回。因此运行中任务停止存在检测延迟，不能声称精确到期瞬间终止所有外部动作。
- 非该软件管控的 Codex 桌面自动化、浏览器、邮箱客户端不会被这一授权机制禁用。
- 暂停或断网不清空业务队列；恢复后应检查已有自动任务和触达限制，不能主动集中补发历史消息。
- 停用、到期、服务不可达必须实测；不得把授权 check 接口通过等同于所有入口已经端到端验收。
- 保留原项目 LICENSE、NOTICE 与第三方许可；此模块不改写第三方授权条款。

## 测试

```text
npm run build --workspace @goodjob/integration-connector-sdk
node --test license-server/test.mjs
node node_modules/tsx/dist/cli.mjs backend/src/license-gate-test.ts
node scripts/seal-licensed-package-test.mjs
```

测试使用内存/临时授权库、虚构设备和本机临时端口，不发送真实邮件/WhatsApp，不启动 Codex 业务，不修改生产客户数据。
