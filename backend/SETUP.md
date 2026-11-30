# 独立账号与 Cloudflare 加密同步

前端继续使用原 GitHub Pages 来源，避免跨来源搬迁 IndexedDB。后端独立 Worker `insurance-hub-sync`，数据在 D1 `insurance-hub-private`，与示例房间数据库分开。旧 Supabase 原型未接入、未使用。

## 首次使用

电脑解锁已有资料库 → 账号与加密同步 → 勾选创建账号 → 设置用户名、登录密码、输入私人邀请码 → 将本机资料连接到此账号。等待“已同步”。

手机打开同一网页 → 已有账号 → 输入同一用户名和登录密码 → 连接账号 → 输入电脑资料库解密密码。首次连接或发生冲突时确认合并；本机不同内容会保留，不静默覆盖。

登录密码和资料库解密密码用途不同，请不要复用。当前都没有重置或找回。退出登录会锁定本机资料；账号绑定防止把本机数据自动上传到其他账号。手机和电脑都保留自己的加密本机副本。

## 安全设计

- 资料库：PBKDF2-SHA256 600000 次 + 随机盐，AES-256-GCM；密钥仅在解锁设备内存中。云端仅接受 format/salt/iv/密文，不接受保单明文字段。
- 账号：浏览器以独立随机盐做 PBKDF2-SHA256 600000 次，256 位结果作为密码等价凭据通过 HTTPS 发送。服务器仅存以 Worker secret 为 pepper 的 HMAC-SHA256 验证值。登录凭据不是资料库密钥，禁止复用两个密码。不要记录请求体。
- 会话：随机 256 位 bearer token，数据库只存 SHA256 摘要，30 天过期，退出在线撤销。本机 localStorage 保存 token，用于 Safari 跨来源 API，不依赖第三方 cookie。凭据被盗者可下载密文，但仍需要解密密码；解锁设备遭恶意脚本控制仍有泄露风险。
- CORS 只允许指定前端来源；鉴权始终要求 token，不把 CORS 当权限控制。每个分片按账号鉴权。
- 登录 IP/账号尝试限流；注册需要私人邀请码，并限制 10 个账号；同步限流 1800 请求/15 分钟/账号。
- 使用随机不可变快照 ID，分片不可覆盖；完整性统计通过后，用版本比较原子提交。AES-GCM 在客户端检测整体篡改。
- 保留当前和前一个已提交快照。旧的未完成上传 24 小时后可清理；同一密文重试复用已有分片。当前资料永不按时间自动过期。
- Worker observability 关闭；平台仍会处理访问 IP 和服务元数据。代码未经独立安全审计，不能承诺绝对防窃取。

## 容量与费用边界

- 仍使用免费资源，不自动升级付费。免费额度不是无限使用或永久免费承诺。
- 每份加密快照上限 91,000,000 个 base64 字符，128 KiB 一片；支持现有本机 65 MiB 明文上限。
- D1 所有快照预留容量合计限 350 MB，每账号最多 4 份（含保留和待上传），预留数据库开销空间。超限会暂停云端写入并保留本机资料。
- 每次保存仍上传整库；大 PDF 会增加等待和流量。云端保留上一版本是容错，不代替用户的离线加密备份。
- Cloudflare 官方限制：[D1](https://developers.cloudflare.com/d1/platform/limits/) / [Workers](https://developers.cloudflare.com/workers/platform/limits/)。超过免费日额度时服务可能暂时不可用，本机仍可使用。

## 部署（所有者）

在 `backend/cloudflare` 配置 wrangler，创建 D1 并应用 migrations。设置 Worker secrets：`AUTH_PEPPER`（32 字节以上随机值）和 `REGISTRATION_CODE`（随机私人邀请码）；不要写入前端、Git 或日志。pepper 丢失或更换会使已有账号无法登录，需作为服务密钥安全保管。邀请码可更换，不影响已注册账号。

设置 `ALLOWED_ORIGINS` 为实际前端的精确 origin；前端 `sync-config.js` 填 Worker HTTPS 地址，CSP 同步限定该域名。生产配置不可加入任意来源。API 响应全部 no-store，Service Worker 不缓存跨来源 API。

使用已有 Cloudflare 登录配置运行 `wrangler d1 migrations apply DB --remote`、`wrangler secret bulk <私密配置文件>`、`wrangler deploy --strict`。本目录和公开仓库不得包含凭据。未授权时不要打开付费产品或绑定付款方式。

## 验证边界

本地真实 workerd/D1 + DOM 验证覆盖账号、密文分片、隔离、断网、刷新、合同检索；同步引擎测试覆盖冲突与锁定。用户确认测试入口在电脑/iPhone可同步。正式版需用户使用自己的账号进行真机验证；不把示例验收等同于全部正式功能验收。

自动化测试可复现：在 `backend/cloudflare` 运行 `npm ci`、`npm test`，使用本地 workerd/D1 与虚构合同，不连接生产数据库。测试包含完整页面脚本，不替代 iPhone 真机验收。
