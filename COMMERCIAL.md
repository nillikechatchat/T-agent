# T-agent 商业化部署与开通手册

本手册面向要把 T-agent 交付给外部客户或对外运营的部署方，覆盖公开落地页、体验版配额、邀请制注册、激活引导、升级提示与支付上线检查。

## 1. 最小可交付配置（不开在线支付）

可直接复制 `cp .env.commercial.example .env` 再按注释填写；在 `.env` 中至少配置：

```bash
# Docker Compose 使用 /app/data 持久化；本地 npm run dev 可用 file:./db/custom.db
DATABASE_URL=file:/app/data/prod.db
ADMIN_PASSWORD=<强密码>
ENCRYPTION_KEY=<至少 32 位随机字符串>
NEXT_PUBLIC_SITE_URL=https://your-domain.com
ALLOW_SELF_REGISTRATION=true
REGISTRATION_REQUIRE_INVITE=true
```

此时系统会自动启用内置「体验版」：

- 无需配置 `BILLING_PLANS`，`/welcome`、`/pricing` 与 `/api/public/plans` 均展示免费体验版。
- 新用户注册后自动落体验版套餐，默认每日 `200000` tokens；若已设置 `USAGE_DAILY_TOKEN_LIMIT` / `USAGE_DAILY_COST_LIMIT`，体验版按管理员环境变量派生。
- 公开页在邀请制下显示「使用邀请码开始」，关闭自助注册时显示「登录使用」，免邀请码时才显示「免费开始使用」。
- 未配置支付渠道时，聊天内的升级提示会显示「联系管理员」而不是把用户引到无法购买的套餐页；套餐页也会提示当前仅支持管理员手动开通。

## 2. 邀请制发码与分享

1. 管理员进入「用户管理 → 邀请码管理」，设置可用次数、有效天数与备注，点击「生成邀请码」。
2. 对有效邀请码点击「复制链接」，得到预填邀请码的注册链接：
   `https://your-domain.com/login?mode=register&invite=XXXXXXXX`
3. 访客打开链接后自动进入注册表单并预填邀请码；输入框会防抖校验码是否有效、过期或已用完，无需注册失败后才发现。
4. 也可通过 `GET /api/auth/invite?code=XXXXXXXX` 做只读校验（限流，不暴露创建者与备注）。
5. 若希望开放注册而不限制邀请码，设置 `REGISTRATION_REQUIRE_INVITE=false`。

**一键初始化演示邀请码**：完成首次登录（确保管理员已创建）后运行：

```bash
npm run commercial:setup
```

脚本会先确保初始管理员已创建，再幂等复用已有有效邀请码，并打印预填注册链接，适合交付演示或客户培训现场快速发码。

## 3. 开通正式套餐与在线收款

配置 `BILLING_PLANS`（JSON 数组），例如：

```bash
BILLING_PLANS=[{"id":"free","name":"体验版","dailyTokenLimit":200000,"dailyCostLimit":0,"monthlyTokenLimit":0,"priceCny":0},{"id":"pro","name":"专业版","dailyTokenLimit":0,"dailyCostLimit":20,"monthlyTokenLimit":50000000,"priceCny":99,"alipayAmount":99,"trialDays":7,"stripePriceId":"price_xxx","alipayPurchasable":true,"wechatPurchasable":true}]
```

再按要启用的渠道配置环境变量（详见 `.env.example`）：

- Stripe：`STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET`，回调 `/api/payments/stripe/webhook`
- 支付宝当面付：`ALIPAY_APP_ID`、`ALIPAY_PRIVATE_KEY`、`ALIPAY_PUBLIC_KEY`、`ALIPAY_NOTIFY_URL`
- 微信支付 Native：`WECHAT_PAY_*` 商户证书/密钥与 `WECHAT_PAY_NOTIFY_URL`
- 公网地址：`APP_URL` / `NEXT_PUBLIC_SITE_URL` 需指向实际域名

管理员可在「设置 → 支付上线向导」查看四项就绪度：

- `canPublishPricing`：是否配置了可售卖的付费套餐
- `canCollectOnline`：是否启用至少一个在线支付渠道
- `canConvertVisitors`：访客能否完成注册体验（含邀请码可用性检查）
- `canConvertToPaid`：访客能否从注册一路走到付费转化

## 4. 新用户激活与转化闭环

- 首页 `/welcome` → 定价页 `/pricing` → 注册/登录 `/login` → 自动落体验版套餐 → 仪表盘「快速激活你的工作台」。
- 激活引导三步：完成首次对话、启用 Personal Agent、配置模型服务商；点击未完成步骤会同步上报进度，并标出「下一步建议」。
- 「配置模型服务商」直达 `?view=settings&tab=models`，刷新或分享链接可回到对应分区。
- 聊天输入区展示升级提示与当前套餐用量；临近/达到额度、试用结束、免费版用户会收到对应提示，升级漏斗事件可在经营概览查看。

## 5. 数据源合规提示

- AI 资讯主源为 AITOP（airebao.com）JSON 接口。
- `aihot.news` 2.0 开放 JSON API（`/api/v1/items`）与 Agent Skill 补充源已接入作为 AITOP 不可用或结果稀疏时的兜底补源，默认全部关闭，商业部署不会在未经授权时请求 `aihot.news`。
- AIHOT 的 Agent Skill 补充源与开放 JSON API 面向外部商业产品/收费服务使用前，必须先取得 AIHOT 书面授权（https://aihot.news/terms ，agent@virxact.com），再设置以下变量（仅内部/个人非商业场景可只开启 `AIHOT_SKILL_COMPLEMENT=true`）：

```bash
AIHOT_COMMERCIAL_LICENSE=true
AIHOT_SKILL_COMPLEMENT=true
AIHOT_ACTOR_ID=<你的 actor id>
```

启用后请求会携带 `Accept-Encoding: gzip, deflate, br` 以避免 406；开放 API 使用 `aihot-api/2.0.0`，Skill 接口使用 `aihot-skill/2.0.0`。
