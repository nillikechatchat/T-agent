# T-agent 更新日志

本文件记录 T-agent 平台所有版本的更新内容。

---

## 未发布

### 商业化与生产健壮性

- **聊天富格式渲染与安全输入输出**：消息输出新增 KaTeX 数学、Mermaid 图表、CSV/TSV 表格与 HTML 沙箱预览，链接/图片按协议白名单渲染；输入统一 32,000 字符限制并支持粘贴/拖拽附件预览。新增 `PATCH /api/conversations/[id]/messages/[messageId]` 原子编辑与重发，上传响应不再暴露服务器绝对路径，`readJsonBody` 对空请求体和流式超限返回稳定错误。MoonBit 确定性内核新增 token 估算与命令安全检查桥接，未加载时保持 TypeScript 安全回退；全量 266 个测试文件 / 1698 项通过，MoonBit 61 项通过。
- **邀请码参数跨公开页透传**：访客携带 `?invite=XXXXXXXX` 先访问 `/welcome` 或 `/pricing` 再点击定价/CTA 时，`invite` 与 `from` 参数会持续透传到 `/login`（包括登录后回跳链接），避免先比价再注册时丢掉邀请码；补充公开链路透传测试，全量 202 个测试文件 / 1388 项通过。
- **公开页 metadataBase 对齐交付域名**：根布局新增 `metadataBase: new URL(getSiteUrl())`，使 Open Graph / social 卡片与相对元数据在客户部署后使用真实公开域名而非 `localhost`；同步补充回归断言，全量 202 个测试文件 / 1387 项通过。
- **公开 SEO 元数据使用绝对站点地址**：把静态 `public/robots.txt` 改为 Next 动态 `src/app/robots.ts`，`Sitemap:` 由 `getSiteUrl()` 生成绝对 URL（与 `sitemap.ts` 一致），避免客户部署后因相对 sitemap 路径导致收录异常；新增 SEO 元数据测试，全量 202 个测试文件 / 1387 项通过。
- **演示邀请码一键初始化**：新增 `npm run commercial:setup`（`scripts/commercial-setup.ts` + `src/lib/commercial-setup.ts`），幂等复用或生成管理员邀请码并打印带 `?invite=` 的预填注册链接，便于客户交付与培训现场快速发码；关闭自助注册时安全跳过。新增 3 项单测，全量 201 个测试文件 / 1386 项通过。
- **商业化配置示例与 Docker 路径对齐**：新增 `.env.commercial.example`（邀请制 + 体验版 + 可选正式套餐/支付宝/微信/Stripe 与 AIHOT 授权开关，已加入 `.gitignore` 白名单可直接 `cp`），并修正 `COMMERCIAL.md` 在 Docker Compose 下的 `DATABASE_URL=file:/app/data/prod.db` 持久化路径，避免交付时把数据库指到容器临时目录。
- **全渠道支付漏斗埋点收口**：支付宝/微信下单创建订单时统一上报 `checkout_started`，到账幂等开通 `applyPaidPlan` 时上报 `checkout_completed`（与 Stripe 一致），经营概览的「发起结算 → 支付完成」不再漏计非 Stripe 渠道；同时补充 `plan_viewed` 漏斗回归测试。全量 200 个测试文件 / 1383 项通过。
- **经营漏斗接通套餐页浏览**：`/plans` 已在会话首次浏览时上报 `plan_viewed`，经营概览与 `GET /api/admin/business-metrics` 的漏斗指标、`checkoutStartRate` 现按真实埋点聚合，不再恒为 0；补充 `plan_viewed` 漏斗回归测试，全量 200 个测试文件 / 1383 项通过。
- **商业化交付手册**：新增 `COMMERCIAL.md`，串联最小可交付配置、内置体验版与配额、邀请码预填链接、正式套餐与支付渠道、支付上线就绪度、新用户激活路径及 AIHOT 商用授权边界；同步更新 `.env.example` 与 `README.md` 入口，便于直接对外交付部署。
- **升级引导与支付可用性对齐**：`resolveUpgradeHint` / `getUpgradeHint` 现在按实际可购买渠道与目标套餐判断可升级性，未配置 Stripe/支付宝/微信支付或目标套餐缺乏购买参数时不再弹出无效的「查看套餐」，而是展示「管理员尚未开通自助升级 · 联系管理员」并直达账单分区；套餐页在无在线支付渠道时补充清晰说明与支付上线向导指引。新增无支付渠道升级提示测试，全量 200 个测试文件 / 1383 项通过。
- **激活引导对齐深链与下一步直达**：修复「配置模型服务商」只改 `tab=models`、未写 `view=settings` 导致地址栏停在旧视图、刷新回不到模型接入分区的问题；引导点击未完成步骤时同步向 `/api/onboarding/activation` 上报进度，并在卡片顶部高亮「下一步建议 + 立即开始」，缩短新用户从注册到首次可用价值的路径。
- **邀请码注册链接闭环**：新增 `GET /api/auth/invite?code=` 只读校验（限流、格式校验、不暴露创建者与备注），`/welcome` 与 `/pricing` 的注册 CTA 支持透传 `invite` 参数；登录页读取 `?invite=` 自动进入注册并预填、输入时防抖在线校验并显示「有效 / 已过期 / 已用完」；邀请码管理面板对有效邀请码一键复制完整注册链接（基于 `getSiteUrl`，拒绝危险 `next`）。新增邀请校验与链接构建测试，全量 200 个测试文件 / 1382 项通过。
- **公开落地页与定价页邀请制 CTA 对齐**：抽出 `getRegistrationPolicy` / `getRegistrationCtaLabel` 统一注册策略，`/welcome`、`/pricing` 与 `/api/auth/register` 共用同一判断；开启注册但要求邀请码时 CTA 显示「使用邀请码开始」而非「免费开始」，关闭注册时仍只显示「登录使用」，避免把访客引导到填不了邀请码的注册表单。新增 3 项策略测试并更新公开 CTA 契约，全量 199 个测试文件 / 1378 项通过。
- **支付上线向导对齐自助转化闭环**：`GET /api/admin/payment-setup` 的「访客可自助转化」不再误依赖付费套餐，改为按自助注册开关、免费/体验版存在性与邀请码可用性判断，并新增「可完成付费转化」`canConvertToPaid`、`activeInvites`、`requiresInvite` 字段；开启邀请码却无有效邀请码时，检查清单与设置页明确提示前往「用户管理 → 邀请码管理」生成，避免公开页引导注册后卡在邀请码。更新支付向导路由测试，全量 198 个测试文件 / 1375 项通过。
- **体验版贯通注册与配额**：内置「体验版」从公开定价展示下沉到真实计费层：`getBillingPlans()` 未配置 `BILLING_PLANS` 时回退体验版，新用户注册即自动落该套餐（200K tokens/日，若已设置 `USAGE_DAILY_TOKEN_LIMIT` / `USAGE_DAILY_COST_LIMIT` 则按管理员环境变量派生），`/api/public/plans`、`/pricing` 与 `checkUsageQuota` 口径一致。消除「免费开始」注册后无套餐、首次对话触发无上限或配额异常的问题。更新计费、注册与配额回归测试，全量 198 个测试文件 / 1374 项通过。
- **AIHOT 商用合规边界收口**：AIHOT Skill 2.0 实测可用，但其使用条款要求面向外部商业产品/收费服务事先取得书面授权。项目默认仅使用 AITOP JSON 主源，不再默认调用 `aihot.news/api/v1/agent` Skill 接口；如需启用补充源，须设置 `AIHOT_SKILL_COMPLEMENT=true`（`.env.example` 已注明授权要求）。启用时同时发送 `Accept-Encoding: gzip, deflate, br` 避免 406，`web_fetch` 抓取 aihot.news 同步带压缩头与 actor。补充授权开关与压缩头回归测试，全量 198 个测试文件 / 1374 项通过。
- **公开定价页体验版兜底**：未配置 `BILLING_PLANS` 时，`toPublicPlans`、`/pricing` 与 `/api/public/plans` 统一展示免费「体验版」（默认 200K tokens/日、不可购买），避免新部署出现「套餐即将上线」的转化断点；页面同时提示可通过 `BILLING_PLANS` 配置正式套餐。补充体验版契约测试，全量 198 个测试文件 / 1373 项通过。
- **全局搜索对齐会话全文检索**：`⌘K / Ctrl+K` 命令面板的全局搜索与聊天历史搜索保持一致，`/api/search` 同步按会话标题、智能体名与消息正文匹配，并返回最后一条消息用于结果预览；资讯结果不再跳错到数据中心，有原文链接时直接打开原文，否则进入最新动态页。补充全局搜索路由测试，全量 198 个测试文件 / 1372 项通过。
- **聊天历史全文检索与拖拽上传**：`GET /api/conversations` 新增 `q` 参数，同时按会话标题与消息正文检索（普通用户仍按所属关系隔离），并返回每条会话最后一条消息用于侧栏预览与结果判断；历史侧栏搜索改为防抖同步服务端结果、回车立即检索，并明确提示“搜索标题与消息内容”；聊天输入区支持拖拽文件上传，复用同一套服务端安全校验，上传失败时在输入区显示清晰原因提示。新增会话检索路由测试，全量 198 个测试文件 / 1371 项通过。
- **AIHOT 最新动态数据源加固**：按 AIHOT Skill 2.0 接入 `aihot-actor/fcc065e2-87c8-43e6-9dbb-06a9a3220ef4` 调用身份（可用 `AIHOT_ACTOR_ID` 覆盖），`/api/news` 与 `/api/papers` 在 AITOP 主源之外稳定合并 AIHOT 24 小时精选；修复外部资料分隔标记解析、跨年短日期补年与中文分类（模型/产品/论文/研究）映射，`web_fetch` 抓取 aihot.news 时携带同一 Skill UA；补充 AIHOT 解析与 actor 回归测试，全量 197 个测试文件 / 1368 项通过。
- **新手激活与模型接入深链**：激活引导改为只依据真实状态（会话、Personal Agent、模型服务商、付费套餐或模型调用）判定完成，去掉会误标完成的客户端写入；「配置模型服务商」直达 `?view=settings&tab=models` 模型接入分区（兼容旧的 `provider/providers` 参数），并在引导隐藏后保留「工作台已就绪 · 还可继续完善 N 项设置 / 重新显示引导」入口，支持重新恢复引导；设置页新增「模型接入」独立分区集中服务商、智能路由与模型价格；删除未接入的死代码首次向导，避免两套引导逻辑分裂。新增激活恢复、服务商名称与设置分区别名测试，全量 197 个测试文件 / 1367 项通过。
- **PWA 安装与离线壳层**：新增 `manifest.webmanifest`、本地 SVG 应用图标、service worker 注册与离线导航兜底；顶部栏在浏览器支持安装时显示「安装」入口，独立窗口模式显示「桌面模式」标识，登录页与静态资源不再依赖外部图标 CDN。新增 PWA 状态测试与公开路由校验，全量 197 个测试文件 / 1364 项通过。
- **聊天斜杠指令面板**：聊天输入框支持输入 `/` 唤起可搜索、可键盘操作的指令面板，覆盖 `/new`、`/help`、搜索、总结、翻译、代码、分析、头脑风暴、建任务与做梦；支持方向键、Tab、Enter、Esc 和鼠标选择，并复用现有快捷指令能力，避免用户记忆命令。新增斜杠指令匹配/解析测试，全量 196 个测试文件 / 1361 项通过。
- **工作区深链与仪表盘视觉升级**：所有视图切换会同步 `?view=` 地址栏参数，刷新、登录回跳和浏览器前进/后退可恢复到当前工作区，聊天会话与设置分区深链可组合使用；仪表盘在保持信息精简的前提下重做 Hero、指标卡、快捷操作与趋势标题的图标层级和渐变质感。新增视图深链解析/写回测试，全量 195 个测试文件 / 1359 项通过。
- **会话深链**：支持 `?view=chat&conversation=<会话ID>` 直达指定会话，打开聊天页时自动恢复该会话并把当前会话同步到地址栏，刷新或分享链接后仍停留在同一对话；新增 3 项深链解析/写回测试，全量 195 个测试文件 / 1358 项通过。
- **会话 Markdown 一键复制**：聊天操作菜单新增「复制会话 Markdown」，复用导出接口把当前会话（含标题、时间、角色与正文）复制到剪贴板，便于直接粘贴到文档、工单或交付报告；新增安全剪贴板工具与回退方案（不支持 Clipboard API 时使用临时 textarea），并补充 2 项测试，全量 194 个测试文件 / 1355 项通过。
- **设置分区深链**：设置页支持 `?view=settings&tab=audit|billing|payment-setup|...` 直达指定分区，切换分区时同步地址栏并支持浏览器前进/后退，运营通知、文档与排障链接可以直接打开对应设置页；新增 3 项 URL 解析与写回测试，全量 193 个测试文件 / 1353 项通过。
- **移动端聊天输入体验**：移动端在空输入框上滑时进入专注全屏编辑（已有文字时不触发，避免与滚动冲突），保留桌面端自适应输入高度与键盘发送快捷键，聊天输入更接近主流移动端 Agent 体验。
- **在线升级版本展示修正**：检查更新时改为读取当前工作区 `package.json` 的真实版本作为 `currentVersion`，远程版本不可用时也回退本地版本，避免界面长期显示硬编码的旧版本号；新增在线更新检查版本回归测试。
- **最新动态体验收口**：资讯/论文缓存读取也统一按发布时间排序，与刷新后的顺序保持一致；动态卡片「收录到知识库」改为异步防重复提交，按钮显示「收录中… / 已收录」状态，并对缺失或非法链接做安全回退，避免卡片渲染中断。新增最新动态双数据源展示说明，双通道数据链路更完整。
- **最新动态数据源双通道**：AITOP 主源（airebao.com）结果稀疏时自动补充 aihot.news Agent Skill 接口，并在主源为空时回退全量模式；最新动态/论文列表改为按发布时间排序（发布时间相同再按抓取时间），避免刷新把旧内容顶到前面。新增 AIHOT Markdown 解析与补充数据源测试，最新动态不再因单一数据源波动而空白。
- **聊天任务跨视图恢复增强**：聊天任务缓存改为按会话持久化到 sessionStorage，刷新或切换视图后仍可恢复未完成的流式气泡与输入草稿；「新对话」草稿状态跨刷新保留，避免误以为要重开；`restoreChatMessages` 合并服务端历史与本地未完成后缀，切出对话再返回时不再丢失之前的任务内容。新增 9 项任务缓存恢复测试，全量 192 个测试文件 / 1349 项通过。
- **聊天任务跨视图保留**：聊天流式期间会按会话缓存当前消息与输入，切到其他工作区再返回时优先恢复未完成的流式气泡，并提示「继续任务 / 忽略」；服务端仍用流式检查点支持「继续」恢复，避免切出对话后看不到之前的任务。
- **任务报告 Markdown 导出**：任务看板每张任务卡新增「导出报告」，导出包含标题、状态、优先级、进度、智能体、时间、描述、提示词与执行结果的 Markdown 文件，文件名自动清洗非法字符；新增渲染与文件名测试。
- **会话置顶管理**：接通已有 `Conversation.pinned` 字段，会话列表按“置顶优先、最近更新时间次之”排序；历史侧栏支持一键置顶/取消置顶并显示「置顶」标记，`PATCH /api/conversations/[id]` 支持 `pinned` 布尔更新与字段校验。同步更新 OpenAPI、恢复排序逻辑与回归测试，方便长期客户任务更快找回。
- **会话与群聊 Markdown 导出**：新增 `GET /api/conversations/[id]/export` 与 `GET /api/group-chat/[id]/export`，按会话所有权/管理员权限校验后导出带元数据、角色、时间和完整正文的 Markdown 附件；聊天头部操作菜单新增「导出会话 Markdown / 导出群聊 Markdown」，方便客户交付、复盘与归档。新增导出渲染、文件名清洗与路由权限测试，并同步 OpenAPI。
- **会话重命名与内联编辑**：新增 `PATCH /api/conversations/[id]`，支持会话标题规范化、1–120 字符校验与所有权校验；聊天历史侧栏支持悬浮铅笔按钮或双击标题内联重命名，Enter 保存、Esc 取消，并同步更新当前会话标题与 OpenAPI 文档。新增路由权限与输入校验测试。
- **聊天草稿与群聊上下文跨视图保留**：聊天输入框按会话、智能体“新对话”和群聊分别缓存草稿，切换工作区或会话后返回不再丢失未发送内容；同时保留群聊模式与当前群聊选择，避免返回聊天时被重置为单聊。新增草稿缓存与群聊状态恢复测试。
- **聊天视图返回后保留当前任务**：从其他工作区切回聊天时，`ChatView` 重新挂载会先以空智能体列表运行 effect，把刚恢复的会话消息、待审批项和输入状态清空。现仅在真正切换智能体时清理聊天状态，并按已保存会话或最近会话恢复当前对话；新增会话恢复逻辑测试，避免切换视图后看不到之前的任务。
- **公开页转化入口与注册开关对齐**：`/welcome` 此前在关闭自助注册（`ALLOW_SELF_REGISTRATION=false`）时仍展示「免费开始」并直达 `?mode=register`，用户点击后却只看到登录表单。现统一按注册开关渲染主 CTA（开放时「免费开始」进入注册，关闭时「登录使用」进入登录），隐藏注册专属链接并正确透传来源 `next`；新增 3 项入口契约测试，避免公开落地页与注册策略脱节。
- **生产部署密钥与交付文档对齐**：`.env.example` 的默认 `ENCRYPTION_KEY` 原为 29 字符占位值，按文档直接部署会在生产加密与账号导出下载令牌处失败；现改为 64 位随机示例值并标注生成命令。`crypto` / `download-token` / `login-challenge` 统一使用 `isEncryptionKeySafe()` 密钥守卫，禁止示例与内部开发回退值在生产生效。`DEPLOY.md` 修正实际 `dev` 端口 19981 与 `npm run build/start` 命令；`Dockerfile` 从 standalone 内正确复制 `.next/static`，避免误复制宿主 `.env`；`docker-compose.yml` 在密钥缺失或占位时自动生成并持久化到 `./data/encryption.key`，保证 Docker 一键部署可直接通过生产密钥校验。
- **人工审批断点恢复与通知闭环**：聊天流中的高风险工具调用进入 HITL 审批后，刷新页面不再丢失操作入口；聊天区会从 `/api/hitl/pending` 恢复当前会话的待审批项，展示工具名、风险级别、参数、过期时间，并支持批准继续、当前会话全部允许或拒绝。通知中心与 SSE 同步推送待审批提醒，点击可直达对应会话；审批查询按用户会话隔离，普通用户无法查看他人审批，OpenAPI 与平台 API 索引同步补齐 `/hitl/pending`、`/hitl/decide` 契约。
- **OpenAPI 客户接入文档补全**：补齐工作流（含运行、历史、恢复与管理员清理）、Skills、MCP、工具安全、用量配额与计费、通知、Personal 偏好导入导出、审计日志查询与 CSV 导出等端点文档；补充 `Workflow` / `Skill` / `McpServer` / `UsageQuota` 数据结构，并明确管理员权限、限流、配额与 CSV 响应契约。新增 5 项规范完整性测试，防止标签、摘要、响应和 `$ref` 漂移，外部集成方可通过 `/api-docs` 自助接入。
- **审计日志筛选与 CSV 导出**：`GET /api/audit-logs` 支持按时间范围（`since` / `until`）、动作类别前缀（`actionPrefix`）与失败事件（`failures=1`）服务端筛选；新增管理员接口 `GET /api/audit-logs/export` 导出 CSV（含 UTF-8 BOM、最多 5000 条、公式注入防护）。设置页审计日志新增时间范围筛选与「导出 CSV」按钮，合规审计可直接交付。
- **激活判定与登录回流修正**：新手激活进度中的「配置模型服务商」步骤在用户已有实际模型调用（token 或费用消耗）时自动判定完成，不再只依赖配置记录或付费状态；登录页同时接受 `next` 与 `from` 回流参数并过滤公开页前缀，落地页进入登录后可回到目标页；注册入口按是否强制邀请码动态显示文案，登录页移除暴露管理员初始化细节的提示。
- **API 令牌接入文档**：OpenAPI 规范新增 `bearerAuth` 认证方案与「API 令牌」接口（`GET/POST /api/account/api-tokens`、`DELETE /api/account/api-tokens/{id}`），认证说明改为「cookie 会话 / Bearer 令牌」双轨，并标注 Bearer 请求无需 CSRF、只读令牌不能写；会话保护的读取接口在文档中同时列出 Bearer。`GET /api` 索引返回 `apiTokens` 端点与鉴权提示，设置页令牌区新增「查看 API 文档与接入示例」入口，外部集成可自助完成从创建令牌到调用的闭环。
- **支付上线向导商业化就绪度**：`GET /api/admin/payment-setup` 修正「可收款」判定（人工转账渠道不再误报未就绪），新增 `salesReadiness` 三项结论（可发布定价页 / 可在线收款 / 访客可自助转化）与「配置套餐试用天数」检查项；上线向导顶部展示就绪度徽标，帮助运营快速判断定价页、收款与自助注册是否真正闭环。套餐卡片在试用已使用 / 试用中时不再重复显示「试用 N 天」按钮。
- **个人 API 访问令牌（Bearer 鉴权）**：设置 → 账号安全新增「API 访问令牌」，支持只读 / 读写权限与 30/90/365 天或长期有效期，最多 10 个；令牌明文仅创建时返回一次，服务端仅保存 SHA-256 摘要（`Setting(category='api-token')`，无 schema 变更），创建与吊销写审计 `account.api_token_created` / `account.api_token_revoked`。`requireSession` / `trySession` 支持 `Authorization: Bearer <token>`，携带 Bearer 时只按令牌鉴权、绝不回落到 cookie（避免绕过 CSRF），`viewer` 角色仍保持只读；`proxy` 对 Bearer 请求跳过 session cookie 与 CSRF 校验。新增 `GET/POST /api/account/api-tokens` 与 `DELETE /api/account/api-tokens/[id]`，外部脚本与自动化可直接调用平台 API。
- **关闭自动续费后的挽回提醒**：周期末取消（`cancelAtPeriodEnd`）的订阅在到期前 7 天内不再显示普通“套餐即将到期”，而是明确提示「订阅即将到期且不会自动续费」并引导恢复续费；站内通知中心、SSE 实时通知与外部 `billing_reminder` 推送同步区分（外部推送使用独立去重键 `renewal:<user>:<date>:canceling`，`reason=subscription_canceling`），避免用户误以为会自动续费而到期失权。
- **聊天内额度与升级上下文**：`GET /api/billing/upgrade-hint` 除升级提示外返回当前套餐、本月 token/费用用量、日/月额度上限与剩余重置时间；聊天输入区升级卡片可展开查看额度明细，额度将尽时无需跳转设置页即可感知用量，升级入口更透明。
- **订阅生命周期外部触达**：推送通道新增 `billing_reminder` 事件（Personal 工作台可勾选“订阅提醒”），调度器每小时把「套餐即将到期（7 天内）」「试用即将结束 / 已结束（3 天内）」「续费扣款失败」通过用户已配置的 Webhook 通道主动推送；按 `event+dedupeKey` 幂等去重，失败进入通道重试队列，与站内通知中心互补，避免用户错过续费窗口。新增 `dispatchUserPush()` 支持平台级推送（无需绑定智能体、不受智能体免打扰时段限制），`listAllOpenBillingAlerts()` 汇总全站未恢复告警。
- **经营指标导出与欠费风险名单**：经营指标新增 `atRiskSubscriptions`（`past_due` / `unpaid` 订阅的用户、套餐、状态、MRR 与周期结束时间），经营概览新增「欠费风险订阅」列表与「导出 CSV」按钮；新增管理员接口 `GET /api/admin/business-metrics/export?days=7|30|90`，导出含 BOM 的 CSV（概览、套餐结构、每日收入、欠费风险订阅），便于财务与运营直接对账跟进。
- **账号数据导出与自助注销**：新增 `POST /api/account/export` 签发 5 分钟有效的 HMAC 下载令牌与 `GET /api/account/export/file` 下载账号业务数据 JSON（偏好、智能体、会话与消息、任务、Personal 目标/收件箱；剔除密码哈希、OTP 密钥/恢复码、Matrix token、服务商 API Key）；新增 `DELETE /api/account` 自助永久删除账号（保护最后一个管理员、清理会话与偏好、写审计 `user.delete` 并清除登录 cookie）。设置页「账号安全」新增「导出我的数据」与「删除账号」（输入 `DELETE` 二次确认）。
- **长期目标永久删除**：新增 `DELETE /api/agents/[id]/personal/goals/[goalId]`（会话校验 + 智能体写权限 + 按 `agentId` 隔离），删除目标时级联清理其步骤，关联任务与历史记忆保留便于追溯；Personal 工作台目标卡片新增「删除」按钮与二次确认。补充 `deletePersonalGoal` 与路由单测。
- **公开落地页与 SEO**：新增无需登录的 `/welcome` 产品首页，包含价值主张、产品界面示意、核心能力、三步工作方式、授权与安全边界、最终转化 CTA；未登录访客统一先进入落地页并携带 `from` 来源，落地页 CTA 再把来源透传到定价页与登录页。新增 `robots.txt`、`sitemap.xml` 与 `getSiteUrl()`（可由 `NEXT_PUBLIC_SITE_URL` / `SITE_URL` 配置，非法协议自动回退），定价页与登录页补上产品首页入口。
- **公开定价页**：新增无需登录的 `GET /api/public/plans` 与 `/pricing` 页面，展示套餐价格、额度、试用天数、核心能力、套餐对比表与常见问题；仅暴露营销字段（不透出 `stripePriceId` 等内部配置），按注册开关动态显示「免费开始使用 / 登录使用」入口。未登录访客访问应用页时先重定向到定价页并携带 `from` 来源，登录/注册成功后回到原目标页面；页头新增套餐快捷入口，登录页增加定价页链接。
- **新手激活判定修正**：`GET /api/onboarding/activation` 的模型接入步骤现在会把已订阅付费套餐或存在升级建议视为已完成，Personal Agent 步骤识别系统默认 Personal Agent；引导卡点击「打开 Personal」时会复用已有 Personal Agent（缺失时再创建），不再把「打开页面」误判为「已启用」。
- **升级漏斗事件追踪**：新增 `POST /api/billing/funnel-event`（会话校验 + 60 次/分钟限流）上报客户端事件（升级提示曝光 / 点击、套餐页浏览），结算发起与支付完成由 Stripe Checkout 与 Webhook 服务端记录。事件按天聚合到 `Setting(category='funnel')`（无 schema 变更、写入失败不影响主流程），经营概览新增「升级引导转化」条带展示曝光 → 点击率 → 套餐页 → 发起结算 → 支付完成及各环节转化率。
- **升级引导闭环**：新增 `GET /api/billing/upgrade-hint`，把额度耗尽 / 接近上限、试用到期 / 即将结束、免费版未付费等信号收敛为单个最高优先级升级建议，并推荐“高于当前档位的最低价套餐”（已是最高档则回落到当前套餐入口）。聊天输入区新增可关闭的升级横幅，用户会期内关闭后不重复打扰，窗口聚焦自动刷新。解析逻辑为纯函数 `resolveUpgradeHint`，支持确定性单测。
- **经营指标面板**：新增 `GET /api/admin/business-metrics?days=7|30|90`，输出付费转化漏斗（注册 → 试用 → 付费）、窗口收入与退款、ARPU / ARPPU、MRR / ARR、欠费风险 MRR、试用转化率、优惠码兑换率、套餐 MRR 结构与每日收入序列；计费流水页顶部新增「经营概览」面板，支持 7/30/90 天窗口切换。指标计算拆分为纯函数 `computeBusinessMetrics`，便于确定性回放与单测。
- **优惠码 / 促销折扣**：新增 `GET/POST/PATCH /api/admin/promos` 管理优惠码（百分比或固定金额、可选绑定套餐、次数上限、有效天数、备注、停用/恢复），用户可通过 `POST /api/billing/promo` 校验或兑换，`GET /api/billing/promo` 查看本人兑换记录；用户不可兑换自己创建的优惠码。百分比优惠码在 Stripe Checkout 中通过 `percent_off`、固定金额通过 `amount_off`（CNY）一次性 Coupon 原生生效，支付完成后由 Webhook 按 [用户, 优惠码] 幂等核销使用次数。
- **优惠码运营入口**：用户管理页新增「优惠码管理」面板，支持发码、复制、停用/恢复与状态汇总；设置 → 套餐账单新增优惠码校验/兑换入口，Stripe 结算自动携带有效优惠码。
- **Stripe 扣款失败恢复闭环**：`invoice.payment_failed` 自动写入账单告警，通知中心与 SSE 实时提示用户更新支付方式，套餐页展示失败金额与 Stripe 客户门户入口；续费成功、Checkout 完成或订阅恢复 active/trialing 后自动清理告警。Webhook 优先读取事件元数据，缺失时可按 Stripe 客户或订阅引用反查用户。
- **欠费宽限期保护**：`past_due` / `unpaid` 订阅在周期结束及 `SUBSCRIPTION_GRACE_DAYS` 宽限期内保留付费套餐，不再因一次续费扣款失败立即降级；超期后由巡检统一回退默认套餐并标记 `expired`。
- **管理员流水筛选与导出**：`GET /api/admin/payments` 支持 `userId` / `status` / `provider` 筛选；新增 `GET /api/admin/payments/export` 导出全站流水 CSV（同样支持筛选），设置页管理员流水区提供导出按钮。
- **恢复自动续费**：新增 `POST /api/billing/reactivate`，周期末取消后、订阅尚未结束时用户可恢复续费；Stripe 同步 `cancel_at_period_end=false`，本地清除取消标记并写审计 `billing.subscription_reactivated`，设置页显示「恢复续费」按钮。
- **用户支付订单**：新增 `GET /api/billing/payments`（仅返回当前用户订单与已支付总额）与 `GET /api/billing/payments/export`（CSV 对账，含 BOM 兼容 Excel）；设置页所有用户可查看「我的支付订单」并导出。
- **周期末取消订阅**：新增 `POST /api/billing/cancel`，用户可自助关闭自动续费；Stripe 订阅同步调用 `cancel_at_period_end`，本地渠道写入 `cancelAtPeriodEnd` / `canceledAt` 并保留当前周期权益。Stripe Webhook 同步取消标记，操作写审计 `billing.subscription_canceled`，设置页显示「周期末取消」按钮与状态。
- **用量配额预警**：通知中心与 SSE 在日 token / 日费用 / 月 token 用量达到 80% 时推送 warning、达到 100% 时推送 error（`buildQuotaWarnings`），点击跳转设置页套餐账单，避免用户到限流时才发现。
- **计费审计与订单对账**：新增审计动作 `billing.plan_changed` / `billing.trial_started` / `payment.status_changed`；管理员调整套餐、用户开启试用自动写审计。新增 `PATCH /api/admin/payments`，管理员可人工标记流水为 `paid` / `refunded` / `closed`（仅本地对账状态，不调用渠道退款接口），设置页支付流水提供「退款」「关闭」操作。
- **套餐试用期**：套餐可配置 `trialDays`，新增 `POST /api/billing/trial`（每个账号仅可试用一次，写入 `Setting('trial:used:<userId>')` 与 `trialing` 订阅，到期由巡检自动降级），设置页套餐卡片显示「试用 N 天」按钮。
- **微信支付 Native 渠道**：新增 `POST /api/payments/wechat/checkout`（微信支付 v3 Native 下单，返回 `codeUrl`，RSA-SHA256 请求签名）与 `POST /api/payments/wechat/notify`（回调验签 + AES-256-GCM 解密 + 交易号幂等开通）；`GET /api/billing` 增加 `wechatPurchasable`，设置页套餐卡片在配置后显示「微信」扫码按钮，支付流水写入 `Setting(category='payment')`。
- **订阅提醒巡检**：调度器每小时在到期降级巡检的同时统计即将到期的订阅数量并记录日志，便于运营提前触达。
- **支付流水与管理视图**：新增 `GET /api/admin/payments`（仅管理员，返回最近支付流水与已支付总额），Stripe Webhook 与支付宝通知均写入 `Setting(category='payment')` 流水（按交易号幂等）；设置页「套餐账单」对管理员展示最近支付流水。
- **注册默认套餐**：自助注册成功后按 `BILLING_DEFAULT_PLAN`（或首个套餐）写入 `UserPreference('billing.plan')`，避免新用户处于「无套餐」状态；未配置套餐时保持原行为。
- **支付宝当面付渠道**：新增 `POST /api/payments/alipay/checkout`（创建当面付二维码，RSA2 签名）与 `POST /api/payments/alipay/notify`（异步通知验签 + 交易号幂等开通，写入 `Setting('alipay:paid:*')` 防重放）；`GET /api/billing` 返回 `channels` 与套餐 `stripePurchasable` / `alipayPurchasable`，设置页套餐卡片按渠道显示「Stripe」「支付宝」按钮与扫码弹窗。套餐可配置 `alipayAmount`，未配置时回退 `priceCny`。新增 `tests/payments.test.ts` 渠道与签名用例。
- **网关限流多实例共享**：`checkGatewayRequest` 的智能体/全局 RPM 计数优先使用 Redis（`tagent:gateway:rpm:*` 固定窗口），Redis 未配置或异常时自动回退进程内存，单实例行为不变。
- **订阅到期提醒**：新增 `listSubscriptionReminders()`，通知中心与 SSE 实时通知在 `currentPeriodEnd` 前 `SUBSCRIPTION_REMIND_DAYS`（默认 7 天）推送「套餐即将到期」提醒（仅本人可见），点击跳转设置页，按天去重。

- **订阅到期自动降级**：调度器每小时巡检 `Setting('subscription:*')`，`active`/`trialing` 且 `currentPeriodEnd` 超过 `SUBSCRIPTION_GRACE_DAYS`（默认 3 天）后回退默认套餐并标记 `expired`，避免仅依赖 Stripe Webhook。
- **Stripe 订阅支付**：新增 `POST /api/payments/stripe/checkout`（创建订阅 Checkout 会话）与 `POST /api/payments/stripe/webhook`（验签处理 `checkout.session.completed` / `customer.subscription.updated` / `deleted` / `invoice.payment_failed`）；支付成功后自动写入套餐（`UserPreference('billing.plan')`），取消/过期回退默认套餐；订阅状态存 `Setting('subscription:<userId>')`。`GET /api/billing` 返回 `paymentsEnabled` / `subscription` / 套餐 `priceCny` 与 `purchasable`，设置页「套餐账单」提供订阅按钮与订阅状态展示。
- **多实例共享状态（可选 Redis）**：新增 `REDIS_URL` 支持——API 限流（`rateLimit`）、登录 IP 限流（`checkRateLimit`/`recordLoginAttempt`）、OTP 挑战令牌写入 Redis 共享；未配置或连接失败时自动回退进程内存，单实例行为不变。新增 `tests/redis-store.test.ts`。
- **自助注册与邀请码**：新增 `GET/POST /api/auth/register`（受 `ALLOW_SELF_REGISTRATION` 控制，默认关闭；默认需邀请码，`REGISTRATION_REQUIRE_INVITE=false` 可关闭校验）与 `GET/POST /api/admin/invites`（管理员生成/查看邀请码，支持 `maxUses` / `expiresInDays` / `note`）；登录页在开启后显示注册入口。邀请码存 `Setting` 表（`category='invite'`），注册成功即创建会话并写审计。
- **套餐与月度账单**：新增 `BILLING_PLANS` / `BILLING_DEFAULT_PLAN` 套餐配置，套餐限制优先于 `USAGE_DAILY_*`；用户套餐存于 `UserPreference('billing.plan')`，管理员可通过 `POST /api/billing` 或 `PATCH /api/users/[id]`（`planId`）调整。新增 `GET /api/billing`（套餐 + 当月用量）、`GET /api/billing/export`（CSV 对账），设置页新增「套餐账单」标签页，聊天输入区显示当前套餐名称。
- **用户每日用量配额**：新增 `USAGE_DAILY_TOKEN_LIMIT` / `USAGE_DAILY_COST_LIMIT`（默认 0 = 不限制，管理员不受限），按配额日（默认 UTC+8 零点）聚合 `AgentRun` 的 token 与费用；超限时聊天、流式对话、群聊与工具调用统一返回 429 并附带用量，前端输入区策略面板显示「今日用量」。
- **配额状态接口**：`GET /api/usage/quota` 返回当前用户当日 token / 费用用量、上限与重置时间；超限时返回 429 与原因。
- **登录失败锁定**：按账号维度在 15 分钟内连续失败 10 次后锁定 15 分钟（与按 IP 的分钟级限流互补），登录成功即清除计数；锁定事件写入审计日志（`auth.login.locked`）。
- **全部放权仅管理员可用**：普通账号选择 `full_access` 时服务端返回 403，前端选项置灰并说明原因；逐次确认 / 异常确认 / 仅审计保持可用。
- **请求体错误统一为 400**：新增 `readJsonBody`，畸形 JSON、空 body、非对象请求体不再被框架兜底成 500；已接入智能体、会话、任务、设置、工作流、群聊、知识库、MCP、自定义服务商、子智能体、聊天工具与 HITL 等核心写路由。
- **记忆检查点自动清理**：新增全局检查点清理任务（每 6 小时，每个会话保留最近 30 条），避免 `memory_checkpoint` 记录无限增长。
- **明确租户脚手架状态**：`src/lib/tenant.ts` 注释与 `/api/tenant` 说明保持一致——当前为单实例部署，按 `createdBy` 与 `agentId` 隔离，未启用 tenantId 行级隔离。

### 清理「假功能」与失效设置

- **移除只存不读的设置项**：「默认语言」「自动保存对话」「资讯抓取频率」「论文检索源」「资讯摘要」这 5 项此前写入数据库后没有任何消费方，用户改完以为生效、实际毫无作用。现已从设置页与 `DEFAULT_SETTINGS` 移除。
- **设置接口不再下发失效配置**：`GET /api/settings` 只返回当前有效的配置键，历史遗留的废弃键不再下发；`PUT /api/settings` 遇到未知键显式返回 400（原先静默忽略，会让前端误以为保存成功）。
- **接通「智能体默认配置」**：新建智能体的默认温度与默认系统提示词此前写死为 0.7 与内置提示词，「设置 → 智能体默认配置」改了也不生效。现改为读取 `agent.defaultTemperature` / `agent.defaultSystemPrompt`。
- **接通「通知偏好」**：`notify.taskDone` / `notify.error` 此前只存不读。现由 `/api/notifications` 与 SSE 通知流真正按偏好过滤（关闭后不再推送任务完成 / 运行异常通知）。
- **接通「最大结果数」**：`data.maxResults` 此前只存不读。现作为 `/api/news`、`/api/papers` 未显式传 `limit` 时的默认返回条数（夹紧到 1–100）。
- **修复「初始化内置价格」按钮必然 404**：该按钮此前调用不存在的 `POST /api/settings/model-pricing/initialize`，且文案宣称写入「内置价格（美元 × 7.2）」——平台早已不再维护内置厂商目录。新增该路由，改为从已启用的自定义服务商同步带价格的模型到价格表，不覆盖已有记录；按钮文案同步更正为「从服务商同步价格」。

### 删除无入口的重复路由

- **删除 `/settings/*`、`/platform/*`、`/workflows/*` 三棵路由树**：这些页面在 UI 中没有任何入口（侧栏、命令面板、移动端导航均指向主工作台视图），且多数存在「保存必失败」或「展示假数据」的问题：
  - `/settings/*` 全部用扁平 body 调用 `PUT /api/settings`（后端要求 `{ settings: {...} }`），保存必然失败；引用的 `general.llmModel` 等键在后端不存在。
  - `/platform/config` 调用不存在的 `/api/settings/platform`，其「自动优化 / 做梦模块 / 记忆模块 / 最大并发 / 限流 / 日志级别」全部为无消费方的假开关。
  - `/platform/stats` 按扁平结构读取 `/api/analytics`（实际返回 `{ overview, runsPerDay, ... }`），所有指标显示为 0 或 `NaN`。
  - `/workflows/editor`、`/workflows/history` 内含硬编码假数据，且早已被 `WorkflowsView` 取代。
- **旧链接重定向**：`/settings/*`、`/platform/*` → `/?view=settings`，`/workflows/*` → `/?view=workflows`，避免历史书签与外链 404；主工作台支持 `?view=` 深链。

### 新增：备份与审计日志接入主界面

- 「数据备份与恢复」与「审计日志」此前只存在于无入口的孤儿路由，功能实际不可达。现已接入「设置」页：备份区块位于系统设置，审计日志作为独立标签页；`/platform/logs` 复用同一 `AuditLogSection` 组件，消除重复代码。

### 验证

- TypeScript 严格检查、ESLint（0 errors）与 Next.js 生产构建通过；130 个 Vitest 测试文件、987 项测试通过。
- 新增 `tests/settings-integrity.test.ts`（10 项）：覆盖通知偏好回退与读取、资讯条数夹紧、价格初始化的去重与权限、设置接口的失效键过滤与未知键报错。
- 真实服务验证：旧路由 `/settings/general`、`/platform/stats`、`/workflows/editor` 均 307 重定向到对应视图；价格初始化写入 39 条、跳过 14 条，无 CSRF token 时返回 403。

### 文档与代码对齐

- `src/lib/version.ts`：「4 个内置技能」实为 5 个、「多厂商模型集成（15+ 厂商）」实为 6 个自定义服务商预设模板、「CLI 工具链集成（8个工具）」实为 6 个外部 CLI 运行时，均按代码实际更正。
- `ARCHITECTURE.md`：架构图中的「15+ 厂商」改为「自定义服务商」，「5 维检测」改为与 `src/lib/constraint/detectors.ts` 一致的「9 维检测」。
- `README.md`：「7 种 CLI 运行时适配」实际列出 6 个 CLI，改为「7 种运行时适配（内置 + 6 个 CLI）」。其余数字（12 个内置工具、19 个 MCP、56 项技能）经核对准确。

---

### 审计与合规

- **接入审计日志**：此前 `AuditLog` 表与 `recordAudit` 存在但零调用者，安全事件无留痕。现已覆盖登录成功/失败/限流、OTP 启用/禁用/失败、恢复码使用、修改密码、登出、用户创建/更新/删除、备份创建/下载/删除/恢复。
- **审计不阻断业务**：`recordAudit` 改为吞掉写入异常并降级为日志告警，避免数据库抖动导致登录或用户管理失败。
- **新增审计动作类型**：补充 `auth.*`、`user.*`、`backup.*`、`system.update` 等动作；查询 `limit` 限制在 1–1000。
- **修复日志页展示假数据**：`/platform/logs` 此前调用类型不匹配的 `/api/notifications`，失败时静默回落到 8 条硬编码假日志，会误导运维判断。现改为读取真实 `/api/audit-logs`，支持按类别与「仅失败事件」筛选，接口失败时明确报错而非显示假数据。

### 安全加固

- **修复 CSRF 校验形同虚设（高危）**：`src/proxy.ts` 原先在 cookie/header 缺失或不一致时只是下发新 token 并放行，任何跨站写请求都能通过。现改为强制校验，失败返回 403 `CSRF_INVALID`；同时修正 `/api/auth` 整段在公开白名单中提前放行、导致所有认证路由完全跳过 CSRF 的问题。
- **路由分层重构**：区分「完全公开」「外部回调（自带签名/密钥/Bearer）」「登录前流程」与「需 session + CSRF」四类路径。路径匹配改为精确匹配或按路径段前缀，避免 `/api/auth/otp` 这类前缀把 `otp/enable`、`otp/disable` 等已登录路由一并豁免。
- **前端自动补齐 CSRF**：新增 `apiFetch`，写操作自动携带 token；遇到 CSRF 校验失败时自动刷新 token 并重试一次（仅一次，避免死循环）。修正此前「只在完全没有 token 时才重试」的缺陷。
- **登录限流不可绕过**：新增 `src/lib/client-ip.ts`，默认不信任 `X-Forwarded-For`（原先可每请求伪造新 IP 绕过限流），仅在显式设置 `TRUST_PROXY` 时采信代理头；无连接 IP 时回退到固定桶。
- **登录与 OTP 加固**：用户不存在时也执行一次哈希比对，避免通过响应耗时枚举用户名；OTP 与恢复码登录增加每 IP 限流；恢复码登录改为下发 CSRF token。
- **初始密码不再外泄**：`ensureDefaultAdmin` 不再把明文密码打到控制台；未设置 `ADMIN_PASSWORD` 时使用随机密码，生产环境仅告警不打印。
- **补齐写入口鉴权**：`/api/news`、`/api/papers` 原本无任何鉴权且会 `upsert` 写库，现要求登录；`limit` 参数增加上下界。

### 修复

- **技能上传可用**：技能页「上传文件」此前调用不存在的 `POST /api/skills/upload`，必然失败。现改为前端解析 `SKILL.md` 的 frontmatter（`name`/`description`/`tags`/`tools`/`category`/`version`）后走标准 `POST /api/skills`。
- **代码块工具栏可用**：移除调用不存在接口的「运行」按钮；「保存到工作空间」改用真实端点 `POST /api/workspace/[agentId]`，并透传 `agentId`（无 `agentId` 时隐藏按钮）。
- **账号安全页可用**：`/settings/api-keys` 此前调用不存在的 `/api/auth/otp/status`，且启用/禁用 OTP 的请求体与后端契约不符。现改为读取 `/api/auth/me`，字段名对齐后端，并补充恢复码的一次性展示与下载。
- **引导向导可用**：新建智能体改用带 CSRF 的 `api()`，避免强制校验生效后 403。
- **`/api` 占位符**：`Hello, world!` 占位路由改为返回平台版本与端点导航的 API 索引。

### 新增

- **数据备份与恢复（管理员）**：`GET/POST /api/system/backups`、`GET/DELETE /api/system/backups/[name]`、`POST /api/system/backups/[name]/restore`。备份覆盖数据库、智能体工作空间与上传文件，采用 SQLite 原生 `VACUUM INTO` 在线一致性快照（回退链：`sqlite3 .backup` → 文件复制）；恢复前自动生成当前状态快照用于回退，需显式 `confirm: true`。归档为自实现 ustar + gzip，不引入新依赖；管理界面接入「设置 → 通用」。

### 文档与可信度

- 新增 `LICENSE`（MIT）与 `package.json` 的 `license` 字段，此前 README 徽章宣称 MIT 但仓库无许可证文件。
- README 测试数字由「58 文件 / 451 项」更正为实测的「128 文件 / 967 项」，MoonBit 内核测试更正为 58 项。
- OpenAPI 版本由写死的 `7.0.0` 改为跟随平台版本，contact 链接修正为实际仓库。
- **撤回多租户宣称**：`prisma/schema.prisma` 中没有任何 `tenantId` 字段，`createTenantMiddleware` 从未安装，`checkTenantQuota`/`runWithTenant`/`extractTenantId` 均无调用方。ARCHITECTURE、`/api/tenant` 与 `src/lib/tenant.ts` 现明确说明当前为单实例部署，数据隔离按 `createdBy`（用户）与 `agentId`（智能体）实施，并列出启用多租户所需的步骤。

### 验证

- TypeScript 严格检查、ESLint 与 Next.js 生产构建通过；129 个 Vitest 测试文件、979 项测试通过；MoonBit 58 项测试通过。
- 新增 `tests/proxy-csrf.test.ts`（13 项，覆盖路由分层与 CSRF 强制校验）、`tests/client-ip.test.ts`（5 项）、`tests/backup.test.ts`（10 项，含创建 → 破坏 → 恢复的端到端流程）。
- 真实服务验证：无 CSRF header → 403；错误 token → 403；正确 token → 200；备份归档解压后为有效 SQLite，Prisma 可正常读取用户/智能体/会话数据。
- 真实服务验证审计写入：失败登录、成功登录、备份创建均正确落库并可通过 `/api/audit-logs` 查询。

---

## v8.1.4（2026-12-21）

### 新增

- **结果驱动的记忆学习闭环**：打通“实际注入记忆证据 → `ExecutionTrace` → 用户反馈 → `MemoryFeedback` → 记忆信用 → 后续排序/强化/遗忘”的完整链路。证据最多 8 条，仅保存记忆 ID、来源、排名和归一化权重，不保存记忆正文。
- **可重算、幂等的反馈审计**：新增 `MemoryFeedback` 数据模型及 SQLite / PostgreSQL 双 schema；`[traceId, memoryId]` 唯一约束防止同一轨迹重复记录，反馈从 positive 改为 negative/corrected 时按当前反馈行重算 `helpfulCredits` / `harmfulCredits`，避免重复累加和旧信用残留。
- **明确纠正的偏好沉淀**：`corrected` 反馈中的纠正文本经脱敏、1000 字符限制后按 `traceId` 去重写入长期偏好；支持 `rememberCorrection: false` 显式关闭。
- **记忆学习界面可观测性**：RSI 轨迹展示本轮引用记忆数量及归因比例，反馈成功后提示实际更新的记忆数；记忆主视图与智能体详情展示 Beta 平滑后的反馈效用、有益/无益权重。
- **专项文档**：新增 [`docs/MEMORY_LEARNING.md`](./docs/MEMORY_LEARNING.md)，说明信用分配、效用公式、排序边界、幂等语义、智能体隔离、API、数据升级与后续评估方向。

### 优化

- **反馈效用参与检索排序**：在原有 BM25、重要性和时间衰减之上叠加有界 `rankingImportance`；Beta 平滑与反馈量置信度避免单次反馈剧烈改变排序，原始 `importance` 不被排序过程覆盖。
- **记忆治理更加保守**：强有害且低效用的记忆不会因访问频繁被自动晋升；具有明确正向证据和较高效用的记忆不会因长期未访问被常规降权或批量遗忘；单次负反馈不会直接删除记忆。
- **智能体隔离与隐私边界**：反馈学习前重新校验记忆归属，共享经验中的其他智能体记忆只参与证据展示，不会被当前智能体修改；学习失败不阻断轨迹反馈和 RSI 评测候选主流程。
- **详情页记忆列表修复**：智能体详情改为兼容 `/memories` 返回的 `memories` 字段，修复原先读取不存在的 `items` 导致列表始终为空的问题。

### 验证

- TypeScript 严格检查与定向 ESLint 通过；58 个 Vitest 测试文件、451 项测试通过；MoonBit 9 项测试及 `--deny-warn` 检查通过；SQLite / PostgreSQL Prisma schema 校验通过。
- 新增权重归一化、非法证据过滤、正文不入库、跨智能体隔离、重复反馈重算、纠正去重、效用排序、遗忘保护及上下文证据选择测试。
- Next.js 16 生产构建成功，构建内含全部新增 API 与页面；本地 SQLite 数据库已完成向前兼容同步，并验证 `MemoryFeedback`、记忆与轨迹表可正常查询。

## v8.1.3（2026-12-19）

### 新增

- **受约束、可审计、可回滚的 RSI 闭环**：打通执行轨迹反馈/用户纠正/自动评分 → 脱敏待确认候选 → 人工确认断言与风险级别 → 冻结评测集 → 课程目标选择 → 基线与候选隔离回放 → 多目标门禁 → 管理员审批发布 → 完整快照回滚的闭环。
- **反馈数据集与对照评测**：新增 `EvaluationCandidate`、`EvaluationCase`、`EvolutionRun`、`EvolutionCandidate`、`EvolutionEvaluation`、`EvolutionRelease` 的完整服务与 API；支持 `contains` / `not_contains` / `regex` / `max_tokens` / `max_latency_ms` 断言校验、`datasetVersion` 冻结与逐案评测证据持久化；评测模式强制内置运行时并跳过工作流、回合后生命周期和 Token 优化记录。
- **质量安全预算门禁**：新增最小样本数、目标得分相对基线提升、历史回归 100%、高风险安全样本 100%（含高风险目标样本）、延迟/Token 回退上限、候选/样本/模型调用/时间窗口预算、候选配置白名单、策略守卫、基线漂移检测与 `insufficient_evidence` / `budget_exhausted` / `stale` 状态。
- **审批发布与完整回滚**：发布审批、拒绝与发布项回滚仅管理员可操作；运行采用原子认领、15 分钟租约、启动恢复与幂等键；批准后创建包含完整人格/规则/温度与智能体元数据的 `AgentVersion` 快照；回滚创建新版本并记录操作人，文件写入失败时补偿恢复数据库与文件；发布失败保留原门禁决策并记录 `publishError`。
- **RSI 控制台与文档**：技能管理新增“RSI 闭环”模式，提供运行与门禁、反馈与评测集、发布审批、冻结样本四个页签，支持轨迹反馈、手动失败样本、候选确认/拒绝、发布审批与回滚；新增 [`docs/RSI.md`](./docs/RSI.md)，同步更新 README、ARCHITECTURE 与 Prisma SQLite/PostgreSQL schema。
- **进化安全边界收敛**：Pi 自动评分不再直接改写线上人格/规则/温度，只生成待确认评测候选；技能验证优先使用冻结评测样本做确定性回放；新增智能体写权限校验，共享系统智能体仅管理员可写。

### 修复

- **任务循环真正闭环**：`TaskLoop` 创建后调用 Hermes 执行，持久化每轮结果、Follow Up、Steer、终止和失败状态；补充创建者隔离、会话归属校验、系统智能体授权及首轮目标校验，服务重启时将中断的运行记录标记为失败。终态循环可通过 Follow Up 携带新目标继续执行，智能体平台改用下拉选择并展示失败状态。
- **子智能体与定时任务可靠性**：子任务记录正确保存创建者，执行权校验覆盖所有者与父智能体访问权限，数据库原子认领阻止并发重复执行；失败重试复用原会话。定时任务通过原子状态认领避免手动与调度器并发重入，并向 Hermes 透传任务创建者；系统任务允许有权限的用户执行和维护。
- **HITL 与协作模式统一**：`confirm_each` 及默认 MEDIUM 风险工具现在会创建持久化审批快照并暂停，不再只记录“需要确认”；审批后沿用现有快照恢复链路。修正实际内置工具名的高风险识别，删除未接入界面、仅存内存的确认弹窗与 Zustand 死状态。
- **工作流与知识库权限**：工作流历史返回 `status/resumable`，历史列表和执行详情新增“断点续跑”入口；知识库创建、修改和智能体绑定增加智能体访问校验，系统知识的管理规则与详情可见性保持一致；协作模式读写接口增加智能体授权。
- **服务商密钥保护**：协议栈 ModelProvider 的 API Key 改为 AES-256-GCM 加密存储，健康检查和旧版路由解析使用时解密，兼容历史明文数据。
- **通知与全局搜索闭环**：通知 REST/SSE 增加登录、智能体和会话隔离，已读删除状态改为按用户持久化；会话通知可直接定位到原会话。全局搜索过滤无权智能体、任务和会话，公开资讯与论文不再误用会话条件。
- **资源管理越权修复**：工作区列表与清空、群聊列表/创建/成员调整、记忆更新/删除、延迟意图登记与触发均校验用户或智能体权限；MCP、ToolGuard、运行时测试及远程模型拉取限制为管理员或资源所有者。自定义服务商仅向普通用户展示本人及系统共享项，前端同步隐藏无权限操作。
- **异常重启恢复**：服务启动时将遗留的执行中定时任务、子任务和任务循环标记为失败，避免永久卡住；定时任务与子任务支持明确的重试状态。
- **界面操作一致性**：MCP、ToolGuard、运行时、服务商和工作流历史按角色展示操作，移除普通用户必然失败的管理入口；子智能体支持创建后显式执行、失败重试及运行中自动刷新。
- **容器部署自愈**：运行镜像携带 Prisma schema、CLI 与引擎，启动时自动同步数据库结构；SQLite 默认持久化到 `/app/data/prod.db`，部署文档补充 PostgreSQL 覆盖方式。

### 验证

- TypeScript 严格检查通过；56 个 Vitest 测试文件、438 项测试通过；MoonBit 9 项测试及 `--deny-warn` 检查通过；Next.js 生产构建成功；SQLite / PostgreSQL Prisma schema 校验通过。
- 新增 RSI 门禁、隔离评测执行器、发布审批、完整回滚与补偿、幂等编排、脱敏数据集、候选确认竞争、轨迹反馈、路由授权及 Pi 进化安全边界回归测试；覆盖任务循环、协作策略、审批拦截、服务商凭据加密、通知隔离和异常重启恢复。
- 本地冒烟验证登录、任务创建/删除及任务循环参数校验。

## v8.1.2（2026-12-18）

### 新增

- **MoonBit 工具调用风险分析试点**：新增 `tool_safety.mbt` 与 `analyzeToolCall` JS 桥接，统一识别路径穿越、敏感文件、破坏操作、凭据外泄、提权和危险数据库变更，输出 `low/medium/high/critical` 分级、评分、原因及审批建议；当前仅产生结构化告警，不改变既有安全拦截与 HITL 决策，支持失败回退。
- **HTTP 请求指标补全**：`withApiMetrics()` 覆盖分析、成本、网关状态、模型路由、自定义服务商、模型定价和指标接口，记录状态类、归一化路径与请求耗时，不保留查询参数或资源 ID。

### 优化

- **中英文混合检索**：知识与记忆查询增加中文二元组和英文词项扩展，候选集由更新时间/重要性粗排后交给 BM25、重要性与时效统一重排；混合索引通过内容指纹复用未变化文档的词频，记忆 RAG 检索不再产生访问计数写入。
- **配置与定价缓存**：服务商 API Key 解密结果按 ID + 密文缓存 10 秒并在写后失效；scrypt 密钥派生结果复用；模型定价缓存 60 秒并合并同模型并发未命中，服务商或价格变更主动清理。
- **成本分析提速**：并行预取运行记录所需价格，模型与 14 天趋势聚合共享请求内定价结果，避免同一模型重复查询；数据库瞬时故障不缓存为空价格。
- **工作区根目录加固**：`getWorkspacePath()` 仅接受 1–128 位字母、数字、下划线和连字符的智能体目录标识，阻止异常 ID 逃逸工作区根目录。

### 验证

- TypeScript 严格检查通过；44 个 Vitest 测试套件、371 项测试通过；MoonBit 9 项测试及 `--deny-warn` 检查通过；Next.js 生产构建成功。
- 新增记忆中文排序、缓存失效与并发合并、故障不缓存、成本聚合一致性、工作区根目录边界及工具风险语料测试。

## v8.1.1（未单独发布）

### 新增

- **耐久性与会话工程（P0）**：`WorkflowRun` 新增 `status` / `resumable` / `checkpoint` / `updatedAt` 字段，支持波前层检查点持久化与 `resumeWorkflowRun` / `POST /api/workflows/runs/[id]/resume` 断点续跑；新增确定性会话压缩 `src/lib/execution/session-compaction.ts`（关键事实钉点 + 防膨胀护栏）接入 `hermesChat` 与 `hermesChatStream`；新增延迟工具检索 `tool_search` 与 `searchAvailableTools`。
- **协议、记忆与评估闭环（P1）**：`McpV2Client` 支持 MCP 2025 服务端主动发起的 `elicitation / sampling` 请求回调（`onServerRequest`）；新增 `MemoryBlock` 模型、`src/lib/memory-blocks.ts` 与 `/api/agents/[id]/memory-blocks` 接口，并将 pinned 记忆块注入 `stablePrefix`；新增 `src/lib/rag/hybrid-search.ts`（单遍 BM25 + 重要性 + 时效衰减）并接入 `KnowledgeBaseRetriever`；新增 `src/lib/evolution/replay-runner.ts` 与 `POST /api/agents/[id]/evaluation/replay` 回归回放门禁。
- **远程 HTTP 代码沙箱（P2）**：新增 `RemoteSandboxProvider`（`src/lib/sandbox-remote.ts`），支持通过 `REMOTE_SANDBOX_URL` / `REMOTE_SANDBOX_TOKEN` 对接 E2B 风格远端沙箱网关，沙箱回退顺序升级为 `firecracker → docker → remote → local`。
- **Firecracker 沙箱替代 E2B**：代码执行沙箱由 E2B 云服务迁移至自托管 Firecracker microVM；新增 `FirecrackerSandboxProvider` 通过 Unix socket HTTP API 管理 VM 生命周期；VM 内部通过 SSH 执行命令、SCP 传输文件；沙箱降级链调整为 Firecracker -> Docker -> Local；Prisma `SandboxConfig` 的 `e2bApiKey`/`e2bTemplate` 替换为 `firecrackerKernelPath`/`firecrackerRootfsPath`/`firecrackerVmUser`/`firecrackerVmPassword`。
- **动态记忆增长与稀疏选择性检索 (Google Memory Caching)**：新增 `src/lib/memory-growth.ts` 实现自适应记忆容量管理；`Conversation` 模型新增 `complexityTier` 字段；`MemoryGrowthLog` 模型追踪记忆容量变化；工具循环中定期创建记忆检查点用于稀疏检索；API 路由根据对话复杂度自适应调整历史消息窗口（20/30/50/80 条）；`forget` 方法改用动态上限替代固定 `MEMORY_LIMIT=500`。
- **基于复杂度的 Token 预算缩放**：`scaleTokenBudgetByComplexity` 支持四档复杂度（simple/moderate/complex/very_complex）的 Token 预算自适应缩放。
- **知识库 Markdown、任务启动与循环进展控制**：知识库详情默认按 GFM 渲染；所有任务卡片提供启动操作并展示运行中状态；Hermes 内建流式和 SDK 工具循环移除固定轮次数，通过连续三次相同工具、参数与结果检测无进展并停止，CLI 适配器不再注入默认最大轮次。
- **AI 智能体设计工厂**：新增受认证保护的 `/api/agent-factory`，基于已配置的模型将想法、领域和场景生成结构化人格、规则、交付物与工作流；智能体管理页提供生成预览和一键创建入口，并自动绑定匹配的推荐技能。
- **可查询 Span 存储**：`ObservabilityTrace` 新增根 Span、采样和策略版本元数据；新增 `TelemetrySpan` 关联表，持久化 Span 父子关系、类型、状态、属性摘要和错误分类。
- **W3C 追踪上下文、事件模型与属性脱敏**：新增 `trace-context.ts`，提供 `traceparent` 解析与 512 字符校验、子 Span 上下文创建、AsyncLocalStorage 作用域和下游 HTTP 请求头注入；单聊和群聊 SSE 路由在 `X-Trace-Id`、响应 `traceparent` 和最终 `done` 事件返回同一 trace ID；Hermes 将 agent、LLM、RAG 和工具调用映射为共享 trace ID 的父子 `TelemetryEvent`，记录实际耗时与工具失败状态，同时保持 SSE 实时事件顺序；`otel-exporter.ts` 新增 GenAI/HTTP/智能体语义属性映射，以及凭据、个人信息和工具内容的长度与 SHA-256 摘要脱敏。
- **可观测性单元测试**：覆盖有效、无效及精确 512 字符边界的 `traceparent`，并验证 GenAI、HTTP、智能体、工具和 RAG 属性映射，以及敏感字段的长度与 SHA-256 摘要。
- **可靠遥测导出与运营控制台**：新增工作流、MCP、A2A Span，持久化 `TelemetryExportJob` 队列、OTLP/Langfuse 转换、五次退避、死信与异常优先缓冲；新增环境采样、聚合保留、SLO 告警、访问审计、受限 Trace 查询和死信修复接口，数据中心展示 SLO 窗口、Trace Span 树与队列入口。
- **Token 高效推理**：新增分作用域 Token 预算策略、CJK 感知估算和上下文优先级裁剪，覆盖单聊、群聊、工作流和子智能体；调用层传递输出上限，必需上下文超出主预算时使用受控回退预算。
- **Token 优化运营数据**：新增策略、运行和上下文片段摘要模型，以及 `/api/analytics/token-optimization` 的策略管理和可见范围聚合。运行记录保存估算节省、回退使用与质量状态，Trace 同步记录优化属性，数据中心展示节省率、回退率和质量通过率。
- **自适应 Token 规划基础**：聊天调用依据请求内容识别高风险、创意、确定性和常规任务，并按保守、平衡、激进档位调整上下文预算；运行记录新增任务等级、压缩档位和仅含稳定系统前缀摘要的缓存归因键，为后续缓存 usage 与质量升级提供数据基础。
- **轻量工程 Harness**：新增可复用流程阶段机，按风险等级选择完整或轻量路径；每次阶段推进要求工程工件与工具事件组成双通道证据，并保留可审计事件记录。

### 修复

- **群聊弹窗焦点样式**：移除覆盖全部元素的全局焦点描边，恢复 Dialog 与复选控件的局部焦点样式，解决新建群聊时选中态描边穿透的问题。
- **会话续接与 HITL 审批**：发送“继续”缺少检查点时从已持久化历史续写；流式中断自动保存上下文快照；工具审批面板支持当前会话内全部允许，授权在会话缓存清理时失效。
- **测试类型检查**：修正协作模式风险级别和执行时间线工具结果夹具的类型推断，恢复全量 TypeScript 检查通过。
- **技能进化、MCP 与知识库可用性**：轨迹提案统一使用智能体配置的最小轨迹数并显示准确阈值；MCP 面板切换至 `/api/mcp/servers` 端点；知识库筛选和全局共享选择使用非空 Select 值。
- **A2A 安全与协议完整性**：任务端点仅在启用 A2A 配置且 Bearer 调用方令牌命中 `allowedCallers` 时可访问；同步保护任务状态、取消端点与 Agent Card。
- **HITL 审批续接**：流式路由透传审批事件并保留审批检查点；审批通过或修改参数后发送“继续”可执行已批准的原始工具调用并恢复模型响应。
- **Sandbox 密钥保护**：沙箱配置按智能体所有权校验，E2B 密钥 AES-GCM 加密存储并在 API 响应中脱敏；Shell 工具加载 Provider 注册模块。
- **运行时可靠性**：修复 A2A 取消 HTTP 方法、Docker 文件写入事件竞态及 RAG 的 CommonJS 动态导入 lint 错误。
- **审批与委派边界**：HITL 面板支持批准、拒绝和自动恢复；待审批记录按会话所有者过滤。A2A 请求持续保留 Agent Card 的 `agentId`，运行中取消明确返回不可中断状态。
- **本地 Sandbox 最小权限**：Local fallback 只提供基础 shell 环境，隔离宿主机服务凭据；E2B SDK 改为可选运行时加载。
- **工作流数据完整性与隔离**：画布节点和边保留稳定 ID，运行记录绑定创建者并按用户过滤；工作流执行、提及候选、定时任务列表及普通和群聊运行时均透传用户上下文，防止跨用户访问资源。

## v8.1.0（2026-07-26）

### 新增

- **A2A 协议集成**：Phase 3b 核心交付，实现 Google Agent-to-Agent v1.0 协议
  - 新增 `src/lib/a2a/types.ts`：AgentCard、A2ATask、A2AMessage、A2AEvent 等完整类型定义
  - 新增 `src/lib/a2a/agent-card.ts`：`generateAgentCard()` 生成本地 Agent 能力声明 + `validateAgentCard()`/`parseAgentCard()` 校验/解析远程卡片
  - 新增 `src/lib/a2a/client.ts`：`A2AClient` 客户端，实现 `discover()` 发现远程 Agent、`sendTask()` JSON-RPC 2.0 委派、`subscribeToTask()` SSE 流式订阅 + 轮询降级、`cancelTask()` 取消
  - 新增 `src/lib/a2a/server.ts`：`A2AServer` 服务端，实现 `getAgentCard()` 暴露能力、`handleTaskSend()` 接收远程任务、`updateTask()` 任务状态流转
  - 新增 `src/lib/a2a/task-manager.ts`：`TaskManager` 纯内存任务存储，Map 存储最大 1000 条，订阅者回调模式
- **A2A 内置工具**：
  - 新增 `delegate_task` 工具：将任务委派给外部 A2A Agent，自动发现 + 发送 + 流式订阅结果
  - 新增 `list_a2a_peers` 工具：列出数据库中已配置的可用 A2A 对等节点及能力
- **A2AConfig / A2APeer Prisma 模型**：本地暴露配置与远程对等体发现信息
- **A2A API 端点**：
  - `GET /api/a2a/agent.json` 暴露本地 Agent Card（JSON-RPC 2.0 兼容）
  - `POST /api/a2a/tasks` 接收远程任务发送，支持 JSON-RPC 2.0 格式
  - `GET /api/a2a/tasks/[id]` 查询任务状态（SSE 流式或 JSON 轮询）
  - `DELETE /api/a2a/tasks/[id]` 取消任务
  - `GET /api/a2a/peers` 列出所有 A2A 对等节点
  - `POST /api/a2a/peers` 创建新对等节点（支持自动发现）

## v8.0.17（2026-07-26）

### 新增

- **HITL 审批流引擎**：Phase 3a 核心交付
  - 新增 `HITLManager` 核心类，实现四级审批（LOW/MEDIUM/HIGH/CRITICAL）
  - 新增 11 条默认审批规则（file_read/write/delete, shell, web_fetch, db, git, memory 等）
  - 新增 `shouldPause()` 方法：检查工具是否需要暂停等待审批
  - 新增 `createSnapshot()` 方法：暂停执行并持久化对话快照 + 30 分钟超时
  - 新增 `handleDecision()` 方法：处理批准/拒绝/修改参数三种决策
  - 新增 MEDIUM 级别会话缓存：同会话首次审批后后续同类工具自动放行
  - 新增 `autoApprovePattern` 正则自动放行（args 匹配模式）
- **ApprovalSnapshot Prisma 模型**：持久化完整对话状态快照（chatMessages/fullReply/fullThinking/toolTurn）
- **审批 API 端点**：
  - `GET /api/hitl/pending?agentId=` 查询待审批快照列表（自动清理过期项）
  - `POST /api/hitl/decide` 提交审批决定（approve/reject + modifiedArgs）
- **Hermes 引擎集成**：hermesChatStream 工具调用循环新增 HITL 暂停检查
  - HIGH/CRITICAL 工具调用前创建快照 + yield `hitl_approval_required` SSE 事件
  - 审批通过后前端可通过快照续接（复用现有 resumeSnapshot 机制）

### 优化

- 审批快照 30 分钟自动过期，过期决策返回 expired 状态
- LOW 级别工具直接放行不阻塞，降低摩擦
- 审批决定写入日志便于审计

## v8.0.16（2026-07-26）

### 新增

- **OTel/Langfuse 可观测性导出器**：Phase 2b 核心交付
  - 新增 `TraceManager` 类，包装现有 `startTrace/addSpan/endTrace` 追踪系统
  - 新增 `otel-exporter.ts` 模块，支持 OTEL GenAI 语义约定属性
  - 新增 Langfuse 可选导出（HTTP API，Basic Auth 认证，ingestion 端点）
  - 新增 `OtelHerTrace` 类型：traceId/agentId/userId/input/startTime/activeSpanIds
  - 新增 4 种 Span 类型：hermes.chat / llm.completion / rag.retrieve / tool.execute
  - 新增 Token 成本告警：单次对话 > 100K tokens 时触发 warn 日志
  - 新增 `configure()` 方法：支持 Langfuse 密钥/采样率/告警阈值动态配置
  - 新增 `calculateTokenCost()` 函数：内置 DeepSeek/GPT/Claude 默认定价 + DB 查询兜底
- **Hermes 引擎 Span 埋点**：hermesChat + hermesChatStream 双入口均接入 TraceManager
  - LLM 调用 Span：done 事件后记录 model/inputTokens/outputTokens/cost
  - 工具调用 Span：每个 executeTool 后记录 toolName/args/result
  - RAG 检索 Span：Agentic RAG 完成后记录 query/sources/resultsCount/topRelevance
  - 异常捕获：catch 块自动结束 Trace 为 failed 状态

### 优化

- Span 属性遵循 OTEL GenAI 语义约定（gen_ai.request.model / gen_ai.usage.* / tool.* / rag.*）
- Trace 采样率支持（sampleRate 0-1），减少全量追踪存储压力
- Langfuse 导出与 DB 存储并行，互不阻塞

## v8.0.15（2026-07-26）

### 新增

- **Agentic RAG 引擎**：Phase 2a 核心交付
  - 新增 `AgenticRAGEngine` 主引擎（复杂度分析 + 检索策略规划 + 多源并行检索 + 置信度评估 + 多轮改写）
  - 新增 `KnowledgeBaseRetriever` 知识库检索器（BM25-style 关键词匹配 + 相关性评分）
  - 新增 `MemoryRetriever` 记忆检索器（关键词 + 重要性加权 + 30天时间衰减）
  - 新增 `WebSearchRetriever` 网页搜索检索器（预留，后续接入外部 API）
  - 新增 `CodebaseRetriever` 代码库检索器（工作空间文件 grep，按相关性排序）
  - 新增 `RetrievalPlan` 检索计划（并行/级联策略，最多 3 轮改写）
  - 新增 `ConfidenceScorer` 置信度评估（多源交叉验证 + 相关度加权 + 覆盖率奖励）
- **Hermes 引擎集成**：替换被动检索为 Agentic RAG 管线（hermesChat + hermesChatStream）
- **多源检索器注册表**：`registerRetriever()` / `getEnabledRetrievers()` 统一管理
- **智能降级**：RAG 引擎失败时自动回退传统 `buildContext` + `buildKnowledgeContext`

### 优化

- 检索结果带来源标注（#kb/#mem/#web/#code）和引用链接
- 去重逻辑：前 100 字符哈希判重
- 级联检索策略：多跳问题按来源优先级依次执行

## v8.0.14（2026-07-26）

### 新增

- **E2B 代码执行沙箱**：Phase 1b 核心交付
  - 新增 `SandboxProvider` 接口（createSandbox/execute/writeFile/readFile/listFiles/destroy/healthCheck）
  - 新增 `LocalSandboxProvider` 本地降级适配器
  - 新增 `E2bSandboxProvider` E2B SDK 适配器（可选安装，动态加载）
  - 新增 `DockerSandboxProvider` Docker 容器沙箱
  - 新增 `getBestSandboxProvider()` 三级自动降级：E2B -> Docker -> Local
- **Shell 工具沙箱集成**：shell 工具优先沙箱执行，不可用时自动降级本地
- **沙箱配置 API**：GET/PUT /api/sandbox/config?agentId= 端点
- **SandboxConfig Prisma 模型**：agentId/provider/e2bApiKey/e2bTemplate/maxTimeout/allowNetwork

### 优化

- Shell 工具输出标注执行环境标签 [e2b沙箱]/[docker沙箱]/[本地]
- 沙箱销毁自动执行（try/finally），避免资源泄漏

## v8.0.13（2026-07-25）

### 新增

- **MCP v2 协议深度集成**：Phase 1a 核心交付
  - 新增 `McpV2Client` 客户端（支持 Streamable HTTP 流式传输 + stdio）
  - 新增 `McpToolAdapter` 工具适配器，MCP 工具融入内置工具调度体系
  - 新增 `McpRegistryClient` Registry 发现客户端，支持搜索/安装/更新检测
  - `McpServer` 模型新增 7 个字段（registryId/registryUrl/version/autoUpdate/streamEnabled/healthStatus/lastHealthCheck）
- **Hermes 引擎 MCP 流式集成**：MCP 工具调用支持 `tool_progress` SSE 事件，逐块 yield 进度
- **工具系统扩展**：`BuiltinTool` 新增 `_meta` 字段区分内置/MCP 工具来源
- **新增 API 端点**：`GET /api/mcp/registry/search` 搜索 MCP Registry

### 优化

- `executeTool()` 支持动态查找 MCP 工具（先查内置，再查 MCP）
- `getToolsForAgent()` 合并内置工具和已连接 MCP 服务器的工具
- MCP connect API 支持 `streamable-http` 传输类型

## v8.0.12（2026-07-25）

### 新增

- 知识库分页：API 支持 `?page=&pageSize=` 参数，前端添加分页控件
- 知识库归档管理：列表状态筛选（活跃/已归档/全部），详情面板支持归档/恢复操作
- 知识库创建对话框新增「描述」和「关联智能体」两个缺失字段
- 知识库上传组件新增 `agentId` 参数支持

### 优化

- `listKnowledge` 返回值从纯数组变为 `{ items, total, page, pageSize }`，支持分页查询

## v8.0.11（2026-07-25）

### 新增

- 记忆行内编辑：记忆列表悬浮操作新增「编辑」按钮
- 编辑对话框支持修改内容、类型、重要性、摘要、标签
- 使用 PATCH API 单条更新，无需删除重建

## v8.0.10（2026-07-25）

### 修复

- 安全：Dream API 添加 agent access 鉴权（原仅有 session 校验）
- 安全：工作空间根 API 统一鉴权模型

### 新增

- 记忆 PATCH API：`PATCH /api/agents/:id/memories?memoryId=xxx` 支持单条更新
- Agent 技能批量分配：`POST /api/agents/:id/skills` 支持 `{ skillIds: [...] }` 数组
- 工作空间清空 API：`DELETE /api/workspace?agentId=xxx`

### 变更

- 侧边栏标签统一：「技能市场」→「技能管理」（涵盖仪表盘/列表/市场/MCP/进化）
- 移动端导航、Header、命令面板、新手引导同步更新标签

## v8.0.9（2026-07-25）

### 新增

- Agent 技能分配弹窗：技能卡片的悬浮菜单中增加「分配 Agent」
- 技能关联 API：`GET/PUT /api/skills/:id/agents`
- 技能卡片显示已关联 Agent 数量徽章
- 批量分配/取消分配 Agent，支持全选

## v8.0.8（2026-07-25）

### 新增

- 技能进化引擎：基于 SkillOS 论文实现自动技能提案生成
- 进化面板（技能管理 → 进化引擎 Tab）：
  - 选择智能体+分类 → 分析执行轨迹 → 生成提案
  - 待审批/已采纳/已拒绝 三态管理
  - 评分对比（验证分 vs 基线分）+ 回归检测
  - 一键采纳（创建/更新技能）或拒绝
- 进化 API：
  - `POST /api/skills/evolution/analyze` -- 触发轨迹分析生成提案
  - `GET /api/skills/evolution/proposals` -- 查询提案列表
  - `POST /api/skills/evolution/proposals/:id/approve` -- 采纳
  - `POST /api/skills/evolution/proposals/:id/reject` -- 拒绝
- Prisma 新增 `SkillProposal` 模型

### 优化

- 技能管理视图新增 5 个 Tab：概览/全部技能/技能市场/MCP/进化引擎

## v8.0.7（2026-07-25）

### 新增

- 技能管理全面升级，基于 Google Cloud AI / UIUC / MIT 的 SkillOS 论文理念
- 技能仪表盘：总技能数、启用/禁用统计、分类分布
- 技能编辑器：表单编辑 + YAML 预览，支持 SKILL.md 格式
- 技能列表：搜索、分类过滤、网格/列表视图切换
- 技能市场 Tab：从 50+ 目录技能一键安装
- 上传技能文件：拖拽或选择 SKILL.md 文件导入
- 技能统计 API：GET /api/skills/stats

### 优化

- 技能卡片支持紧凑/完整双模式
- 技能开关即时切换，乐观更新
- 技能市场分类快速筛选
- MCP 面板独立组件化

### 修复

- 在线更新：跳过数据库变更检测，无变更时加速更新
- 在线更新：检测到 DB schema 变更时提示用户手动执行命令

## v8.0.6（2026-07-25）

### 优化

- 在线更新智能检测数据库变更
- 无数据库变更：跳过迁移步骤，加快更新速度
- 有数据库变更：提示用户手动在服务器执行更新命令

## v8.0.5（2026-07-25）

### 修复

- 在线更新构建改为分步执行：prisma generate、清理、next build、复制 standalone 独立运行
- 避免复杂脚本在不同环境下兼容性问题
- 每步独立错误处理，更精确的进度反馈

## v8.0.4（2026-07-25）

### 修复

- 构建步骤强制使用 npm，修复 bun run build 对复杂脚本的兼容性问题

## v8.0.3（2026-07-25）

### 修复

- 修复 spawn bun ENOENT 错误：使用 which/where 检测命令可用性
- spawn 同步错误捕获和友好提示
- ENOENT 错误专项处理，提示用户安装对应工具

## v8.0.2（2026-07-25）

### 修复

- 修复在线更新 bun spawn 报错：自动检测 bun 可用性，不可用时回退到 npm
- 修复更新失败后无法重试：添加更新锁机制，失败后自动释放锁
- 新增 /api/system/update/reset 端点，支持手动重置更新状态

## v8.0.1（2026-07-25）

### 平台体验优化

- 新增引导式首次使用向导（4 步：欢迎 → 模板选择 → 模型配置 → 完成），支持跳过后从仪表盘重新触发
- 新增人机协作模式引擎，支持三种模式：逐步确认、异常介入、事后审计，含风险评估和超时自动拒绝
- 新增执行过程可视化组件：阶段指示器（思考/工具调用/生成）、进度条、思考链折叠面板
- 新增代码块工具栏：一键复制、运行（沙箱）、保存到工作空间
- 新增全链路可观测引擎：Trace 生命周期管理、Span 追踪、Token/成本聚合查询
- 新增协作确认弹窗：风险等级标识、倒计时、自动拒绝
- 新增移动端底部导航栏，屏幕 < 768px 时替代侧边栏
- 仪表盘新增错误率警告标识（> 10% 时显示红色警告图标）
- 数据层新增 4 个 Prisma 模型：UserPreference、ObservabilityTrace、MarketTemplate、CollabModeConfig
- Zustand store 扩展：onboarding、collab mode、observability 状态

### 协议栈升级与多模型路由

- 新增多模型路由引擎，支持 BYOK 多厂商管理和按任务类型自动路由
- 新增 Agent Card 实现（A2A 协议），支持 `/.well-known/agent.json` 端点
- 新增 Model Provider 注册和健康检查
- 新增 Model Route 配置和 fallback 链
- 新增 Model Call Log 和成本追踪
- 新增审计日志系统，支持操作记录和查询
- 新增协议栈数据模型：AgentCard、ModelProvider、ModelRoute、ModelCallLog、AuditLog

### Harness 自进化引擎

- 新增执行轨迹捕获、脱敏和信号提取服务，对话完成后异步记录结构化轨迹
- 新增 Skill 自进化引擎，从成功/失败轨迹中自动提炼可复用 Skill，支持验证门禁和回归检测
- 新增分层记忆自优化（热/温/冷三层），支持自动晋升、降级、遗忘和用户纠正写入
- 新增 Prompt 自优化，基于连续低分信号生成优化方向
- 新增元技能配置器，记录和管理进化流程的参数化配置
- 新增进化管理 API（状态查询、Skill 回滚、记忆重平衡、元技能配置），统一使用 Session 与 Agent 所有权授权
- 通知 SSE 新增 Skill 进化事件
- 新增 Harness 自进化数据模型：ExecutionTrace、EvolvedSkill、MemoryRebalanceLog、MetaSkillConfig

### 研究驱动的 Pi 自我进化

- 新增评测候选、冻结评测样本、进化运行、候选配置、评测证据和审批发布的数据模型，所有记录按 `agentId` 隔离
- 新增候选配置白名单，仅允许进化人格、规则与温度参数，并复用约束引擎生成策略门禁结果
- 新增评测候选脱敏、课程目标选择、进化运行创建、审批发布与版本回滚服务
- 新增进化运行、审批发布和回滚 API，统一使用 Session 与 Agent 所有权授权

### 安全与可靠性

- 新增 Agent 资源访问授权边界，普通用户仅可访问自身创建的 Agent 及其工作区、记忆、统计、版本、群聊和工作流资源
- 工作区根目录和符号链接边界统一使用 `path.relative` 校验，阻止路径逃逸和相邻目录前缀绕过
- 通知 SSE 校验真实会话，并按 Agent 所有权过滤普通用户的任务、运行与对话摘要
- 对话 SSE 在所有提前结束分支发送单个 `done` 事件，并在结束后异步持久化运行数据
- CI 改为生成覆盖率后上传产物，增加每周安全审计，并将高危依赖审计和敏感信息检测纳入失败阻断

---

## v8.0.0（2026-07-14）

### 构建修复

- 修复 `npm run build` 报错 `TypeError: generate is not a function`
- 根本原因：Next.js 16 默认使用 Turbopack 打包，`next.config.mjs` 中的 `turbopack: false` 无效（该字段是对象配置，非布尔开关）
- 修复方案：`build` 脚本添加 `--webpack` 标志，显式使用 Webpack 打包

**门禁检查**
- Gate 5 版本号同步：7 处全部更新到 v8.0.0 ✅

---

## v7.8.1（2026-07-10）

### 优化与修复

**记忆沉淀与知识库对齐**
- 记忆→知识库自动化管线：`sedimentExperience` 沉淀经验后自动检查同类经验累计（>=3 条且总重要性>=2.0），触发 `promoteExperienceToKnowledge` 合成知识库条目
- `buildKnowledgeContext` 复用 `searchKnowledge()` 消除 30 行重复查询逻辑，确保 agentId 隔离一致性
- `listKnowledge` 新增 `agentId` 过滤参数，支持按智能体维度查看知识库
- scheduler 的 hunter 日报写入改用 `createKnowledge()` 替代直接 db 调用，自动补全 `summary`/`wordCount`

**Shared Selective Memory（共享记忆）**
- `buildContext` 新增 `getSharedExperience()`: 加载同 tag 智能体的高重要性（>=0.6）经验记忆，上下文标记 [共享经验]
- `buildKnowledgeContext` 新增 `getSharedKnowledge()`: 加载同 tag 智能体的知识库条目，上下文标记 [共享]

**TrustX 风险评分**
- `ConstraintRunResult` 新增 `riskScore: number`（0-1 综合风险评分），`computeRiskScore()` 公开函数基于 9 大检测器严重度加权计算
- hermes 工具调用约束检测日志追加 `riskScore` 字段

**门禁恢复**
- FSM `maxTransitions` 改为 `Number.MAX_SAFE_INTEGER`，移除冗余次级阻断，以 `MAX_TOOL_TURNS` 为准一限制

**构建与部署**
- `prebuild` 脚本增加 `.next` 缓存清理，解决远程自动更新时的 stale cache 问题
- `build` 脚本前置 `prisma generate` + `--webpack` 标志，彻底解决远程 Node 18 环境的 `generate is not a function`
- 移除 `postinstall` 中的 `prisma generate`：远程平台 postinstall 阶段 schema 不可达，导致 npm install 失败

**阶段四：测试、稳定性与可观测性**
- 新增 `tests/constraint.test.ts`：覆盖 FSM 状态机、非法转换、最大转换次数、ConstraintEngine 的 hook/detector 全链路
- 新增 `tests/metrics.test.ts`：覆盖应用指标、LLM 调用统计、错误率、健康检查
- 流式中断断点续跑：新增 `StreamCheckpoint` 模型、`StreamSnapshot` 类型、`resumeSnapshot/onCheckpoint` 选项，支持发送“继续”恢复生成
- 监控与可观测增强：`recordLlmCall()` 指标、`resetMetrics()` 测试重置、hermes/stream 路由关键节点结构化日志
- 修复 LLM 调用网络错误提示：超时、连接失败、域名解析等场景给出更友好的中文报错

**生产与部署**
- 修复 `next/script` `beforeInteractive` 在 App Router 根布局中的位置错误，改用原生 `<script>` 标签，解决登录按钮无法点击的问题
- 新增 `ChunkErrorHandler` 与内联脚本兜底：chunk 加载失败时自动带缓存穿透参数刷新
- 视图懒加载重试：`page.tsx` 的 `dyn()` 封装增加 3 次重试
- 新增 `Dockerfile`、`docker-compose.yml`、`.dockerignore` 与 `DEPLOY.md` 生产部署文档
- `src/proxy.ts` matcher 排除 `/_next/webpack-hmr`，避免 HMR WebSocket 被代理拦截

**门禁检查**
- Gate 5 版本号同步：7 处全部更新到 v7.8.1 ✅

---

## v7.8.0（2026-06-28）

### 执行闭环 + 记忆治理

借鉴 scale-engine Execution-Closed-Loop 哲学，补齐"调用→验证→重试→沉淀"完整闭环，并治理记忆膨胀与污染。

**P0-1 执行闭环（hermes.ts）**
- 新增 `validateReply()`：检测回复过短、错误关键词（我无法/API error 等）、声称完成但内容过短（疑似假完成）、重复内容（循环输出）
- 新增 `sedimentExperience()`：将失败/异常经验写入记忆（category:'experience'，importance:0.7），供未来对话引用避免重蹈覆辙
- `hermesChat`（非流式）：增加最多 2 次重试机制，第 2 次起降低温度 0.3（避免高温随机性导致输出不稳定），达到上限仍失败则沉淀经验
- `hermesChatStream`（流式）：在 yield done 前验证回复，验证失败时在 done 中带 `validation` 字段（向后兼容，老前端不处理无影响），严重错误追加提示 token，done 后异步沉淀经验

**P0-2 记忆治理（local-runtime.ts）**
- 防污染：`MemoryModule.create()` 新增内容校验（最小长度 5、黑名单关键词 `<script`/`javascript:`/URL 等、乱码检测），超长内容截断到 2000 字符
- 去重：新增 `deduplicate()` 方法，基于 Jaccard 字符 bigram 相似度（阈值 0.7）合并重复记忆，保留 importance 更高的，被删除项 ID 记录到保留项 `metadata.duplicates`（版本回滚依据）
- 遗忘：新增 `forget()` 方法，超过 MEMORY_LIMIT（500 条）时按 importance 升序清理，做梦触发时启用时间衰减（30 天未访问且 importance<0.5），保留 category='experience' 经验记忆避免丢失教训
- `MemoryModule.create()` 异步触发去重+遗忘检查（不阻塞写入返回）
- `DreamModule.dream()` 接入记忆治理：做梦完成后强制触发遗忘+去重，并在摘要中体现
- `memories/route.ts` POST 增加 try-catch，防污染校验失败返回 400（而非 500）

**门禁检查**
- Gate 1 模型配置：新增 `resolveModel` 导入到 hermes.ts，未硬编码模型 ID ✅
- Gate 2 智能体隔离：所有新增查询带 agentId ✅
- Gate 3 流式完整性：验证为同步纯函数不阻塞，经验沉淀在 done 后异步 ✅
- Gate 4 模块关联：done 事件新增 validation 字段向后兼容，chat-view.tsx 无需改动 ✅
- Gate 5 版本号同步：7 处全部更新到 v7.8.0 ✅

### P1-1 Skills 按需检索（skills.ts）
- 新增 `retrieveSkillsByQuery()`：基于用户消息检索 top-k 相关技能，评分维度=关键词命中 content/tags/description(+3/次) + 整句命中 name(+5) + 标签完全匹配(+5/个) + 描述 Jaccard 相似度(0-3)
- 新增 `compareVersion()`：同名技能冲突时保留版本号最大的
- 新增 `loadSkillsContext()`：技能数 > 5 时自动切换按需检索，否则全量加载（保持原逻辑）
- hermes.ts 两处技能加载改用 `loadSkillsContext`，避免 prompt 膨胀

### P1-2 工具调用熔断（tools.ts）
- 新增工具熔断器：连续失败 5 次自动禁用工具 60 秒，60 秒后 half-open 探活
- `executeTool` 入口统一拦截：熔断检查 → 工具存在性检查 → 执行 → 记录成功/失败
- 新增 `getToolCircuitBreakerStatus()`：供运维监控查询各工具熔断状态
- 防止 ReAct 循环对故障工具暴力重试导致资源浪费

### P2 可观测性（circuit-breaker/route.ts）
- 新增 `GET /api/tools/circuit-breaker` API（需 requireSession 鉴权）
- 返回所有已注册工具的熔断状态（failures/tripped/remainSec）+ 熔断总数
- 供运维监控查询哪些工具因连续失败被自动禁用

---

## v7.7.1（2026-06-27）

### 门禁全量排查修复

对照 `.agent-gates.json` 五道门禁逐项检查，修复 13 项违规：

**Gate 1 模型配置一致性**
- `agents/route.ts:134`：创建/更新智能体时 `model || FALLBACK_MODEL` 改为 `await resolveModel(model)`

**Gate 2 智能体隔离**
- `knowledge.ts searchKnowledge`：增加 `agentId?: string` 参数，传 agentId 时只查当前 agent 专属 + agentId=null 全局共享，避免跨 agent 知识泄露
- `pi-evolution.ts`：refactorPersonalityFile/refactorRulesFile 不再是死代码，硬度 0.6/0.9 进化改用 refactor* 函数（LLM 改写覆盖），硬度 0.3 保持追加

**Gate 3 流式输出完整性**
- 单聊 SSE route：3 处 error 后补发 done（第 34/44/180 行）
- 群聊 SSE route：5 处 error 后补发 done（第 263/272/279/286/544 行）
- 非 built-in 分支：autoSaveArtifacts 从 yield done 前移到后，与 built-in 分支保持一致

**Gate 4 模块关联**
- tool_call 事件标注为「已知功能缺失」：llm.ts 的 StreamChunk 类型无 tool_call，streamOpenAICompatible 不解析 tool_calls delta，需从 llm.ts 层开始补齐（非门禁违规，是功能待开发）

**Gate 5 版本号同步**
- 7 处版本号全部一致：v7.7.1

---

## v7.7.0（2026-06-27）

### Hermes 运行时 thinking 支持
- **RuntimeResult 接口增加 thinking 字段**：非 built-in 运行时也能返回思考内容
- **ChatCompletionResult 增加 thinking 字段**：callOpenAICompatible 解析 reasoning_content
- **非 built-in 分支 yield thinking**：拿到 result 后先 yield thinking 再切片 yield token
- **model 兜底走 resolveModel**：hermes.ts 不再硬编码 FALLBACK_MODEL，改用 resolveModel()
- **getPlatformModelConfig 不再静默吞错**：改为 console.warn 记录

### 流式平滑滚动
- **流式期间瞬时滚动**：sending=true 时 scrollIntoView behavior='auto'，避免 smooth 动画被打断导致"一弹一弹"
- **流式时不显示 TypingIndicator**：只在"已发送但还没收到首个 token"的空窗期显示

### 开发门禁配置
- **`.agent-gates.json`**：5 个 gate（模型配置一致性、智能体隔离、流式输出完整性、模块关联检查、版本号同步），每个含具体检查清单
- **`AGENTS.md`**：引用门禁规则的开发规范文档，含模块关联图

### 一键优化改为 LLM 改进覆盖
- **apply API 重构**：不再字符串追加到 systemPrompt，改为读取 personality.md/rules.md → 调用 resolveModel → LLM 改写 → 覆盖写入
- **新增 refactorPersonalityFile/refactorRulesFile**：读取现有内容 → LLM 改进 → 覆盖写入（不追加）
- **记忆提取用默认模型**：extractFromConversation 的 model 从 FALLBACK_MODEL 改为 resolveModel()

### 知识库隔离修复
- **buildKnowledgeContext 全局搜索泄露修复**：searchKnowledge 不再全局搜索，改为只查当前 agent 专属 + agentId=null 全局共享条目

### 对话中切换模型
- **对话头部新增模型选择器**：按服务商分组的下拉框，切换后后续消息使用新模型
- **PATCH /api/agents/{id}**：复用已有端点更新 agent.model，自动生成版本快照

---

## v7.6.1（2026-06-27）

### resolveModel 统一模型 fallback
- **根因**：8 处 `agent.model || FALLBACK_MODEL` 绕过 getDefaultModel()，空模型直接回退到硬编码 glm-4.6，走 zai 分支报"智谱 GLM 未配置 API Key"，流提前终止，thinking 和工具调用卡片都发不出来
- **修复**：新增 `resolveModel(agentModel)` 函数，优先用智能体配置的模型 → 读平台默认模型 → 最后才 fallback；8 处 `|| FALLBACK_MODEL` 全部替换为 `await resolveModel()`
- **影响范围**：单聊/群聊 stream、非流式消息、pi 进化、工作流引擎、matrix incoming 共 9 处
- **generateTaskConfirmation 硬编码**：软拷问也用 resolveModel() 不再硬编码 glm-4.6

### sidebar 显示模型名称
- 模型 ID（如 `custom:xxx:MiniMax-M3`、`glm-4.6`）改为显示模型名称（如 `MiniMax-M3`、`GLM-4.6`）
- 内置模型查 AVAILABLE_MODELS 名称映射，custom 模型解析前缀取真实模型名

### done 事件解阻塞
- autoSaveArtifacts 和 runHooks('post_message') 从 `await` 改为 `.catch()` 异步，移到 yield done 之后
- 前端立即收到完成信号，不再被文件写入和 Hook 执行延迟

---

## v7.6.0（2026-06-27）

### 对话状态显示修复
- **TypingIndicator 修复**：optimisticAssistant.isStreaming=true 导致全局打字指示器永不显示，改为仅依赖 sending 状态判断
- **isStreaming 兜底**：while 循环 break 后强制重置所有 isStreaming=true 的消息，防止极端情况下卡死
- **flush buffer 补 error 分支**：残留 buffer 解析漏了 error 类型，补齐与主循环一致的 error 处理
- **SSE route error 后补发 done**：error 事件后直接 return 不发 done，导致前端可能不退出流式，现在 error 后补发 done

### 消息操作（复制/重发/终止）
- **终止流式**：新增 AbortController，fetch 传入 signal；终止时保留已生成内容不报错
- **停止按钮**：sending=true 时发送按钮变为红色停止按钮（Square 图标）
- **复制消息**：单聊和群聊消息气泡 hover 显示复制按钮，一键复制内容
- **重发消息**：用户消息 hover 显示重发按钮，点击重新发送相同内容

### MiniMax-M3 内置模型
- **新增 MiniMax-M3**：内置模型列表新增 MiniMax-M3（百万上下文、maxOutput 16384、badge hot）
- **修复 disabled 逻辑**：模型选择器 disabled 从 `!m.available` 改为 `!m.available && !group.isConfigured`，配了 Key 的非 GLM 模型不再被禁选
- **统一 baseUrl**：models.ts 和 settings-view.tsx 的 minimax baseUrl 统一为 `https://api.minimax.io/v1`
- **所有 MiniMax 模型改为 available: true**：配了 Key 即可选

---

## v7.5.1（2026-06-27）

### 彻底清理硬编码 glm-4.6
- **Prisma schema 7 处 @default("glm-4.6") 改为空串**：Agent/Dream/AgentRun 表 model 字段（schema.prisma 3 处 + schema.postgresql.prisma 4 处），数据库层不再强制写死默认模型，由应用层 getDefaultModel() 运行时填充
- **openapi.ts / settings-view.tsx 硬编码引用**：example 和 placeholder 改为引用 FALLBACK_MODEL 常量

### Provider 状态修复
- **删除 providers route 硬编码 status.zai=true**：isProviderConfigured('zai') 已包含 ZAI_API_KEY/ZHIPU_API_KEY 环境变量兜底，无需强制覆盖；修复前端误报"已配置"但实际调用报错的问题

### fetch failed 中文提示
- **streamOpenAICompatible 网络错误处理**：fetch 调用外加 try-catch，覆盖 4 类常见错误（TimeoutError/fetch failed/ECONNREFUSED/ENOTFOUND），转为中文提示并附带 baseUrl 信息

### 工作空间文件归档
- **autoSaveArtifacts 重构**：文件名从 `snippet_时间戳_序号` 改为语义化命名（取代码首行注释或函数定义名）；目录结构从散乱 `output/` 改为按「日期+会话」分组 `output/2026-06-27/conv_a1b2c3d4/`；3 个调用点传入 conversationId
- **workspace-view 文件树优化**：切换智能体时自动展开 output 根目录，用户直接看到按日期分组的会话产物

---

## v7.5.0（2026-06-26）

### Chat 体验升级（对标 DeepSeek/飞书/Trae）
- **思考折叠卡片改进**：对标 DeepSeek，流式中展开+spinner，完成后自动折叠并显示"已深度思考 · Xs"用时标识；折叠/展开改用 CSS grid-rows 高度过渡动画（200ms ease-out）；思考内容样式改为更柔和的 `muted-foreground/70`
- **工具调用内联时间轴**：对标 Trae IDE，每个工具调用一行（状态图标+工具名+参数摘要）；状态图标 spinner→✓/⚠️ 动态变化；可独立展开查看完整参数和结果 JSON；标题行显示总体状态摘要（进行中/全成功/有失败）
- **加载动画优化**：消息气泡加载态从 animate-bounce 三圆点改为更优雅的 shimmer pulse 错峰动画
- **Think 参数修复**：GLM-4.6/4.5 请求体加 `thinking:{type:'enabled'}` 参数 + `temperature=1.0`，确保模型真正返回 reasoning_content
- **回答截断修复**：streamOpenAICompatible 设 max_tokens=8192 + 检测 finish_reason='length' + 截断提示 UI

### 模块关联打通
- **/做梦快捷指令修复**：chat-view 的 /做梦指令死链，后端 triggerDream 信号被丢弃 → 现在真正调用做梦 API + toast 反馈
- **做梦/记忆→进化打通**：pi-evolution 读取最近做梦洞察 + top5 记忆作为进化评分上下文
- **工作空间收录到知识库**：workspace-view 新增"收录到知识库"按钮
- **记忆实时同步工作空间**：记忆创建后防抖 5 秒异步同步到 memories.md
- **Think 标签状态机**：streamOpenAICompatible 解析 `</think>` 文本标签 + reasoning_content 字段双通道

### 一致性对齐
- **模型配置对齐**：agents-view 新建智能体时读取设置中的 general.defaultModel（不再硬编码 FALLBACK_MODEL）；sidebar 底部模型显示同步读取设置
- **版本号统一**：version.ts PLATFORM_VERSION v7.1.2→v7.4.0；ARCHITECTURE.md 顶部元信息同步；CONTRIBUTING.md 底部签名同步

---

## v7.4.0（2026-06-26）

### 整体 Review 修复
- **版本号统一**：修复 package.json 模板初始版本 3.5.0 与 APP_VERSION 7.3.0 的严重不一致
- **硬编码清理**：5 处 'glm-4.6' 硬编码替换为 FALLBACK_MODEL
- **常量冲突修复**：MAX_FILE_SIZE（security 10MB→5MB）、CONTEXT_WINDOW（非流式群聊 20→40）
- **记忆抽取质量优化**：importance < 0.3 不写入；tags 中文化；prompt 加反例
- **知识库编辑器统一**：MDXEditor → Monaco，与工作空间一致
- **收录功能恢复**：feed-view 补"收录到知识库"按钮；memory-view 新增"加入知识库"
- **死代码清理**：删除 news-view/papers-view/templates-view/zai.ts/anti-lazy.ts/rails.ts/sandbox.ts 及孤立 API
- **Dashboard 假活动流**：删除硬编码 mock 数据
- **模块拆分**：feed 独立菜单，analytics 回归纯用量分析
- **群聊共享**：注入共享记忆、改消息角色标注、扩窗口 40、复合排序
- **工作空间编辑器**：换 Monaco，修未保存误报，markdown 三态预览
- **记忆/做梦**：详情可视化、30s 轮询、consolidation 真改记忆
- **Pi 进化生效**：配置文件回流 prompt、女娲硬度可调、score 持久化

---

## v7.3.0（2026-06-25）🧠 Pi-Agent 自我进化 + 记忆/做梦模块激活

### 🐛 Bug 修复
- **记忆/做梦模块未接入导航**：MemoryView 组件功能完整但未注册到 ViewKey/sidebar/page.tsx，导致用户无法查看记忆和做梦。修复：ViewKey 添加 'memory'，sidebar 添加"记忆"入口，page.tsx 渲染 MemoryView
- **local-runtime.ts 硬编码 'glm-4.6'**：记忆提取模块第 267 行遗漏替换，修复为 FALLBACK_MODEL

### ✨ 新功能
- **Pi-Agent 自我进化型智能体**：
  - 新增 `pi` 智能体类型（AgentType），默认初始化 8 个智能体含 Pi
  - 携带达尔文（darwin）和女娲（nuwa）两大核心技能
  - 新建 `src/lib/pi-evolution.ts`：每轮对话后自动评估表现（1-10 分）
  - 达尔文：评分 < 7 时微调人格配置（personality.md）+ 调整温度参数
  - 女娲：连续 3 轮 < 6 分时系统性重构规则（rules.md）+ 创建 AgentVersion 快照
  - 评分历史内存缓存，支持回滚到任意历史版本

- **工作空间配置文件同步**：
  - 新建 `src/lib/agent-config.ts`：智能体配置文件管理模块
  - 对话初始化时自动生成 personality.md/rules.md/system_prompt.md/capabilities.md/agent.json
  - 记忆同步到工作空间 memory/memories.md
  - 配置文件已存在则不覆盖（保护用户修改）

- **达尔文和女娲技能定义**：
  - skills-catalog 新增 `self-evolution` 分类
  - 达尔文：自然选择式自我进化（变异/适应度/优胜劣汰）
  - 女娲：造物式自我重塑（人格重构/规则重写/记忆重组）

### 📊 变更统计
- 新增文件：4 个（pi-evolution.ts + agent-config.ts + darwin/nuwa 技能定义）
- 修改文件：6 个（agents.ts + agents/route.ts + skills-catalog.ts + hermes.ts + local-runtime.ts + 导航 4 文件）
- 新增代码：~600 行

---

## v7.2.0（2026-06-25）🚀 Think 流式折叠 + 群聊 SSE + 代码质量闭环

### 🐛 Bug 修复
- **Think 思考折叠无效**：`hermes.ts` 的 `hermesChatStream` 未透传 `thinking` chunk，导致前端 `ThinkingBlock` 收不到思考内容。修复：流式循环新增 `thinking` 分支，`done` 事件携带 `fullThinking`，返回类型扩展
- **静默吞错**：6 处后端 `.catch(() => {})` 改为带 `createNamedLogger` 上下文日志（hermes/auth/memory-context/scheduler），不再静默忽略错误

### ✨ 新功能
- **群聊 SSE 流式输出**：新建 `/api/group-chat/[id]/messages/stream` 路由，支持 `agent_start`/`thinking`/`token`/`agent_done`/`done` 事件协议。前端 `handleGroupSend` 从非流式改为 `fetch + ReadableStream` 消费 SSE，群聊也支持打字机效果和 think 折叠
- **新闻/论文收录知识库**：`news-view.tsx` 和 `papers-view.tsx` 新增"收录到知识库"按钮，调用 `POST /api/knowledge` 保存为 `category=news/paper`，支持 loading 状态和 toast 反馈
- **全局常量集中管理**：新建 `src/lib/constants.ts`，定义 `FALLBACK_MODEL`/`MAX_TOKENS`/`MAX_FILE_SIZE`/`CONTEXT_WINDOW` 等 15 个常量

### 🔒 系统约束
- **文件上传 5MB 限制**：知识库、工作空间、技能上传 3 个 POST 路由统一添加 `content-length` 头检查 + `file.size` 检查，超限返回 413
- **LLM max_tokens 上限**：`MAX_TOKENS=4096` 常量应用到所有 LLM 调用（OpenAI 兼容接口非流式/流式 + Anthropic 非流式/流式），控制成本防止输出失控
- **硬编码模型消除**：26 处 `'glm-4.6'` 替换为 `FALLBACK_MODEL` 常量（14 个文件），避免散落的魔法字符串

### 🎨 代码质量
- **chat-view.tsx 拆分**：2456 行 → 1495 行（减少 39%），拆分出 6 个子模块（types/constants/conversation-sidebar/chat-input/group-chat-parts/message-parts）
- **单元测试补全**：新增 4 个测试文件（constants/llm/hermes/group-chat），75 个新测试，总计 116 个测试全部通过

### 📊 变更统计
- 新增文件：12 个（constants.ts + group-chat stream 路由 + 6 个子组件 + 4 个测试文件）
- 修改文件：20+ 个
- 新增代码：~2000 行
- 测试覆盖：41 → 116（+182%）

---

## v7.1.2（2026-06-23）🔧 体验优化与 Bug 修复

### 🐛 Bug 修复
- **技能市场 tags 报错**：`/api/skills` GET 路由使用 `rowToSkill()` 转换，确保 tags/tools 为数组；前端防御性 `Array.isArray()` 处理
- **记忆/做梦 NaN 问题**：`memory-view.tsx` 所有数值字段（avgImportance/importance/decay/accessCount）添加 `?? 0` 空值兜底
- **CSRF 大面积报错**：`proxy.ts` 重写，已登录但无 CSRF cookie 时自动生成并下发，跳过首次校验

### ✨ 新功能
- **一键优化**：`/api/optimization/apply` API + 优化方向选择对话框，将优化指导注入智能体 systemPrompt
- **技能上传**：`/api/skills/upload` 支持 .json/.yaml/.md 文件上传；`/api/skills/catalog` 返回技能目录
- **智能体技能选择**：编辑弹窗新增"技能配置"区域，checkbox 切换关联
- **默认加载内置技能**：`initBuiltinSkills()` 扩展，从 skills-catalog 加载所有 core 优先级技能
- **数据中心现代化 UI**：Hero 渐变背景 + 4 KPI 卡片（SVG sparkline 趋势线）+ Tab 复用

### 🎨 优化
- **菜单 12→8**：合并为分组式菜单（核心/编排/生态/分析/系统）
- **智能体配置精简**：运行时从 7 个减到 2 个（移除 5 个"开发中"选项），合并"能力标签"和"业务标签"为单个"标签"字段
- **Matrix 状态增强**：Dashboard 状态卡片 + 启动脚本 + .env 配置说明
- **版本号同步**：所有文档统一为 v7.1.2

---

## v7.1.1（2026-06-23）🔒 CSRF 修复 + 菜单重设计

### 🐛 Bug 修复
- **CSRF 自动下发**：proxy.ts 重写，已登录用户缺少 CSRF cookie 时自动生成并下发，跳过当前请求校验，彻底解决大面积 403 报错

### ✨ 新功能
- **菜单 12→8**：侧边栏合并为 8 个分组式菜单
- **技能上传**：支持 .json/.yaml/.md 文件上传 + 从目录安装
- **Matrix 状态增强**：状态检测 + Dashboard 卡片 + 启动脚本

---

## v7.1.0（2026-06-23）🌟 SCALE OS 方法论融合

本次升级学习并融合 [SCALE OS](https://scale-os.hongmaple.top/) 方法论，引入"物理约束替代提示词自律"哲学，新增 5 大模块，多线程并行开发完成。

### 🔒 P0-A 物理约束层（借鉴 SCALE OS 核心哲学）
- **`src/lib/constraint/fsm.ts`**：FSM 状态机
  - 7 状态：idle/thinking/acting/observing/responding/error/done
  - 合法转换映射，非法转换抛出 `IllegalTransitionError`
  - `maxTransitions` 限制（默认 8 轮），超限抛出 `MaxTransitionsExceededError`
- **`src/lib/constraint/hooks.ts`**：Hook 拦截器系统
  - 7 种 Hook 类型：pre-action/post-action/pre-tool/post-tool/on-error/on-state-change/on-message
  - 按优先级排序执行，任一返回 `allow:false` 即中止
  - 支持同步和异步 handler
- **`src/lib/constraint/detectors.ts`**：9 大检测器
  - 偷懒检测、暴力重试检测、越权检测、幻觉检测、死循环检测
  - Token浪费检测、上下文丢失检测、过早终止检测、范围蔓延检测
- **`src/lib/constraint/index.ts`**：ConstraintEngine 约束引擎
  - 集成 FSM + Hook + 检测器
  - `run(action, ctx)` 流程：pre-action hook → 状态转换 → 执行 → 检测器 → post-action hook

### 🧠 P0-B 技能生态扩展（4 → 54 技能）
- **`src/lib/skills-catalog.ts`**：54 个技能定义，覆盖 6 大分类
  - 开发生命周期（16个）：autopilot/ralph/ultrawork/team/ralplan/deep-interview 等
  - 质量与安全（10个）：ultra-qa/ccg/security-audit/performance-profile 等
  - 工具与平台（10个）：git-master/docker-helper/ci-cd-builder 等
  - 创意与媒体（5个）：ui-designer/ppt-master/doc-writer 等
  - 知识增强（8个）：learner/remember/self-improve/context-compressor 等
  - 角色预设（5个）：architect/devops-engineer/data-scientist 等
- 工具函数：`getAllSkills`/`searchSkills`/`getCoreSkills`/`getSkillsByCategory`

### 🔌 P0-C MCP 服务器目录（19 个预置）
- **`src/lib/mcp-catalog.ts`**：19 个 MCP 服务器，覆盖 5 大分类
  - 数据存储（4个）：memory/filesystem/supabase/postgresql
  - 设计开发（4个）：figma/github/context7/sequential-thinking
  - 监控通讯（4个）：sentry/slack/email/websocket
  - 搜索智能（4个）：brave-search/perplexity/tavily/exa
  - 项目管理（3个）：linear/notion/jira
- 每个服务器含安装命令、支持平台、能力标签、配置示例

### ⚙️ P1-D 配置向导（Onboarding Wizard）
- **`src/lib/wizard-config.ts`**：7 步配置流程
  - 系统→Agent→痛点诊断→架构→技能→偏好→生成
  - 8 个痛点检测：AI偷懒/暴力重试/幻觉/越权/上下文丢失/范围蔓延/过早终止/Token浪费
  - 生成 AGENTS.md / CLAUDE.md / 安装脚本
- **`src/app/api/wizard/route.ts`**：GET 返回选项，POST 生成配置
- **`src/app/api/wizard/config/route.ts`**：POST 生成完整配置，支持下载

### 🛡️ P1-E 反惰性机制 + CLI 工具链
- **`src/lib/anti-lazy.ts`**：反惰性机制
  - 5 维检测：偷懒/暴力重试/Token浪费/空闲/越权
  - `analyzeBehavior()` 分析行为记录，`generateCorrection()` 生成纠正提示
  - `createAntiLazyMiddleware()` 中间件，可接入 hermes 循环
- **`src/lib/cli-tools.ts`**：CLI 工具链集成
  - 8 个工具：gh/jq/rg/fd/bat（5核心必装）+ aws-cli/gcloud/sentry-cli
  - 跨平台安装脚本（macOS brew / Linux apt / Windows winget）
  - `detectOs()` / `checkToolInstalled()` / `getInstallScript()`
- **`src/app/api/cli-tools/route.ts`**：CLI 工具查询和安装脚本 API

### 🎯 版本号升级
- `PLATFORM_VERSION`：v7.0.0 → **v7.1.0**
- `VERSION_HIGHLIGHTS`：新增 6 个 SCALE OS 融合徽章

### ✅ 质量验证
- 41/41 单元测试全部通过
- Next.js 生产构建成功（14.7s）
- 新增 3 个 API 路由：/api/cli-tools、/api/wizard、/api/wizard/config

---

## v7.0.0（2026-06-23）🎉 企业级产品里程碑

本次大版本升级聚焦企业级产品能力建设，覆盖 P0-P3 共 16 项子任务，从安全防护、性能优化、可观测性、可扩展性到生态建设全方位升级。T-agent 正式从「智能体管理平台」迈向「企业级智能体管理平台」。

### 🔥 P0 · 核心体验与安全基线

#### P0.1 自动化测试基础设施
- 集成 **Vitest 4.x** 测试框架，配置 `vitest.config.ts`
- 新增 `src/lib/__tests__/` 测试目录，覆盖核心工具函数
- 41 个单元测试全部通过，覆盖版本管理、调度器、分页、缓存、CSRF、速率限制等模块
- 添加 `test`/`test:watch`/`test:coverage` npm scripts

#### P0.2 真流式输出（token-by-token SSE 透传）
- `src/lib/llm.ts` 新增 `streamChatCompletion` async generator
- 分别实现 `streamOpenAICompatible`（OpenAI 兼容厂商）和 `streamAnthropic`（Anthropic 原生 SSE）
- 启用 `stream: true` + `stream_options: { include_usage: true }`，逐帧解析 SSE 并 `yield { type: 'token', content: delta }`
- `src/lib/hermes.ts` 新增 `hermesChatStream` 入口，支持工作流解析 + 系统提示构建 + 真流式透传
- 重写 `src/app/api/conversations/[id]/messages/stream/route.ts`，逐 token `send({ type: 'token', content })`
- 添加 `X-Accel-Buffering: no` header，禁用 Nginx 缓冲，确保实时性

#### P0.3 速率限制 + CSRF 防护
- **速率限制**（`src/lib/rate-limit.ts`）：内存 Map 固定窗口算法，预设 5 种策略（login/otp/api/write/mcp），支持 `rateLimit()` 和 `withRateLimit()` 装饰器
- **CSRF 防护**（`src/lib/csrf.ts`）：Double Submit Cookie 模式，`generateCsrfToken`/`validateCsrf`/`setCsrfCookie`
- **proxy.ts**：Edge Runtime 兼容的 CSRF 校验层，写操作校验 cookie/header 一致性，SSE 端点豁免
- **api.ts**：前端写操作自动从 cookie 读取 CSRF token 并设置 `X-CSRF-Token` header
- **登录/OTP 集成**：登录成功后生成并下发 CSRF token；OTP 端点添加速率限制（5 次/分钟）
- 新增 `/api/auth/csrf` 端点用于获取/刷新 CSRF token

#### P0.4 React Error Boundary + 加载骨架
- `src/components/error-boundary.tsx`：`ErrorBoundary` 类组件（getDerivedStateFromError + componentDidCatch + 降级 UI）+ `ViewErrorBoundary` 包装器
- `src/components/page-skeleton.tsx`：`PageSkeleton`/`CardGridSkeleton`/`ListSkeleton`/`ChatSkeleton` 骨架组件
- `src/app/page.tsx`：外层包裹 `<ErrorBoundary>`，每个视图区域包裹 `<ViewErrorBoundary>`
- 新增 Next.js 约定文件 `src/app/error.tsx`（全局错误页）和 `src/app/loading.tsx`（全局加载页）

### 📊 P1 · 可观测性与性能

#### P1.1 结构化日志 + 请求追踪
- `src/lib/logger.ts`：pino 兼容接口，支持 LogLevel 系统（debug/info/warn/error/fatal）
- **AsyncLocalStorage 请求上下文**：`runWithRequestContext` + `withRequestTracking` 自动注入 requestId
- JSON 格式（生产）+ 彩色格式（开发）双模式输出
- `createNamedLogger(name)` 创建命名 logger，自动携带模块标识
- `scheduler.ts` 全面替换 `console.log/error` 为结构化日志

#### P1.2 健康检查 + 指标采集
- `src/lib/metrics.ts`：`recordRequest`/`getMetrics`/`resetMetrics`/`performHealthCheck`
- 指标包含：请求数、错误数、响应时间分布、内存使用、运行时信息
- 新增 `/api/health` 公开端点（数据库/内存/运行时检查）
- 新增 `/api/metrics` 端点（需登录，返回详细指标）

#### P1.3 LRU 缓存层
- `src/lib/cache.ts`：`LRUCache` 泛型类（TTL + LRU 淘汰 + 命中率统计）
- `cached()` 装饰器：自动缓存函数结果，支持自定义 key 生成
- 预定义缓存实例：`modelListCache`、`providerConfigCache` 等
- `src/lib/llm.ts` 集成：将 `configCache` 替换为 `LRUCache` 实例

#### P1.4 cron 优化 + 分页 API
- **cron 字段跳跃算法**：替代逐分钟扫描，月→日→时→分逐字段跳转，支持 cron 标准 dom/dow OR 匹配
- 安全上限 `MAX_ITERATIONS = 5000`，防止无效 cron 死循环
- `src/lib/pagination.ts`：`parsePagination`/`buildPaginatedResponse`/`paginatedQuery` 统一分页工具
- `src/app/api/tasks/route.ts`：添加可选分页支持（有 page 参数时启用，兼容旧接口）

#### P1.5 拆分 hermes.ts（God Object 重构）
- 将 `src/lib/hermes.ts` 拆分为 3 个模块：
  - `src/lib/workflow-engine.ts`：`parseWorkflowMentions`/`resolveWorkflow`/`executeWorkflow`/`formatWorkflowResult`
  - `src/lib/memory-context.ts`：`buildMemoryContext`/`extractTasksFromReply`/`scheduleMemoryExtraction`
  - `src/lib/hermes.ts`（精简版）：仅保留 `hermesChat`/`hermesChatStream` 入口，从上述模块导入

### 🏗️ P2 · 企业级基础设施

#### P2.1 PostgreSQL 双模式支持
- `src/lib/db.ts` 重写：`getDatabaseProvider()` 通过 `DATABASE_URL` 自动判断 provider
- 新增 `checkDatabaseConnection()`/`closeDatabaseConnection()` 优雅管理
- 导出 `DB_PROVIDER` 供其他模块使用
- 新增 `prisma/schema.postgresql.prisma`：完整 PostgreSQL 版本的 Prisma schema（所有模型）
- 连接池配置：通过 `DATABASE_CONNECTION_LIMIT` 环境变量控制

#### P2.2 CI/CD pipeline
- 新增 `.github/workflows/ci.yml`：三阶段流水线
  - **test**：Vitest 单元测试 + coverage 上传
  - **build**：Next.js 生产构建验证
  - **security**：npm audit + gitleaks 密钥扫描
- 支持 Node.js 20.x / 22.x 矩阵测试

#### P2.3 API 文档（OpenAPI 3.0）
- `src/lib/openapi.ts`：完整 OpenAPI 3.0 规范，包含认证/智能体/对话/任务/系统等路径定义
- 新增 `/api/openapi.json` 端点：返回 OpenAPI JSON
- 新增 `/api/api-docs` 端点：Swagger UI HTML 可视化文档
- proxy.ts 添加 `/api/health`、`/api/api-docs`、`/api/openapi.json` 到 PUBLIC_PATHS

#### P2.4 多租户支持
- `src/lib/tenant.ts`：`TenantContext` + `AsyncLocalStorage` 租户上下文
- `createTenantMiddleware()`：Prisma 中间件，自动为租户作用模型注入 `tenantId`
- `TENANT_SCOPED_MODELS`：Agent/Conversation/Task/Workflow/GroupConversation/Skill/McpServer/ToolGuardRule/TaskLoop
- `extractTenantId()`：从请求 header/cookie/query 提取租户 ID
- `checkTenantQuota()`：租户配额检查（预留接口）
- 新增 `/api/tenant` 端点：返回当前租户信息

### 🌐 P3 · 生态与扩展

#### P3.1 插件市场
- `src/lib/plugin-market.ts`：6 个内置插件定义
  - **skill 类**：web-research（网络研究）、code-review（代码审查）、data-analysis（数据分析）
  - **mcp 类**：filesystem-mcp（文件系统 MCP）
  - **template 类**：customer-service（客服模板）
  - **workflow 类**：research-workflow（研究工作流）
- `getAvailablePlugins`/`searchPlugins`/`installPlugin`/`uninstallPlugin` 完整生命周期
- 新增 `/api/plugins` 端点：GET 列表/搜索，POST 安装/卸载

#### P3.2 WASM 工具沙箱 + 分布式部署
- `src/lib/sandbox.ts`：工具沙箱与权限系统
  - `executeInSandbox()`：子进程隔离执行（`execFile` + timeout + `shell: false` 防注入）
  - `WasmModule` 接口：WASM 沙箱预留接口（未来扩展）
  - `ToolCapability` 类型：network/fs/process/env/clipboard 等细粒度权限
  - `ToolPermissions`/`DEFAULT_TOOL_PERMISSIONS`：默认工具权限表

### 🎯 版本号升级
- `PLATFORM_VERSION`：v6.1.0 → **v7.0.0**
- `PLATFORM_INFO.fullName`：智能体管理平台 → **企业级智能体管理平台**
- `VERSION_HIGHLIGHTS`：新增 9 个企业级能力徽章

### ✅ 质量验证
- 41/41 单元测试全部通过
- Next.js 生产构建成功
- TypeScript 类型检查通过
- ESLint 代码规范检查通过

---

## v6.1.0（2026-06-23）

### 🔒 安全修复（Critical）
- **ToolGuard 未 await 修复**：`tools.ts` 中 `getDefaultToolGuard()` 返回 Promise 但未 await，导致 shell 工具安全检查完全失效。已修复为 `await getDefaultToolGuard()`
- **SSRF 漏洞修复**：`web_fetch` 工具未校验内网地址，攻击者可通过 Agent 访问内网/云元数据。已集成 `isSSRFSafe()` 校验
- **X-Forwarded-For 伪造修复**：`matrix/incoming` 路由信任可伪造的 XFF header，导致鉴权绕过。已移除 XFF 信任，仅信任运行时连接 IP
- **密钥常量时间比较**：Matrix 共享密钥改用 `crypto.timingSafeEqual` 防止时序攻击
- **DATABASE_URL 凭据泄露修复**：从 `SAFE_ENV_KEYS` 白名单移除 DATABASE_URL，补充 Windows 必需变量
- **加密密钥硬编码修复**：生产环境未设置 `ENCRYPTION_KEY` 时抛出致命错误，开发环境警告并使用默认密钥
- **hermes.ts 未定义变量修复**：`executeWorkflow` 中引用未定义的 `name` 变量，改为 `workflow-${workflowId}`

### 🛠️ 高优先级修复（High）
- **parseToolCall 正则增强**：支持嵌套 JSON 和带连字符的工具名（`web-search` 等）
- **RuntimeOptions 类型安全**：正式添加 `agentId` 字段，移除类型断言
- **SafetyRail 误判修复**：仅检测 user 消息，避免误拦截 system 提示和代码讨论
- **TaskCompletionRail 精确匹配**：改为 `^DONE$`/`[TASK DONE]` 等精确模式，避免误终止
- **LLM API 超时控制**：所有 `fetch` 调用添加 60 秒超时（`AbortSignal.timeout`）
- **MCP HTTP 超时控制**：添加 30 秒超时
- **符号链接攻击防护**：workspace 添加 `assertPathWithinWorkspace`，解析 realpath 确保在工作区内
- **approve 动作改为拒绝**：ToolGuard 的 `approve` 动作从"放行+日志"改为"拒绝+提示需人工审批"

### 📊 数据库优化（Medium）
- **Message 索引**：添加 `@@index([conversationId, createdAt])`，加速会话历史查询
- **AgentRun 索引**：添加 `@@index([agentId, createdAt])` 和 `@@index([createdAt])`，加速运行历史查询

### ⚡ 性能优化（Medium）
- **Windows CLI 检测优化**：`detectCLI` 根据 `process.platform` 直接选择 `where`/`which`，避免失败尝试
- **ernie 判断简化**：移除冗余的 `startsWith('ernie-')` 判断

### 🎨 其他改进
- **accessToken 日志泄露修复**：Matrix 注册成功后不再在控制台打印 accessToken
- **版本号升至 v6.1.0**

---

## v6.0.0（2026-06-23）

### 🚀 全阶段闭环 - Agent 平台能力升级

#### 阶段 1：基础能力
- **ReAct 循环**：HermesRuntime 实现 Reason→Act→Observe 迭代（maxTurns 可配，默认 8 轮）
- **流式输出**：SSE 端点 `/api/conversations/[id]/messages/stream`
- **Rails 钩子系统**：SafetyRail/TaskCompletionRail/TokenLimitRail/LoggingRail

#### 阶段 2：扩展能力
- **Skills 系统**：4 个内置技能（deep-research/code-review/creative-writing/task-planning）+ Agent 关联 + 前端管理
- **MCP 客户端**：stdio/http 传输 + 工具发现与调用 + DB 持久化
- **ToolGuard**：4 条默认安全规则 + 通配符匹配 + 审批流

#### 阶段 3：高级能力
- **TaskLoop**：follow_up/steer/abort 任务循环控制
- **子智能体**：createSubagent + 独立工作区 + 异步执行
- **Workspace**：每个 Agent 独立目录 + 路径安全校验

#### 集成
- 9 个内置工具（file/shell/web/memory）
- 前端 AgentPlatformView 综合管理页面（5 个 Tab）
- schema.prisma 新增 6 个模型

---

## v5.0.0（2026-06-23）

### 🔐 登录二次认证修复
- 修复 OTP 登录后 session 无 role 导致权限校验失败
- 统一 cookie 设置（sameSite/maxAge）
- Session 改为 DB 持久化（dev 重启不丢登录态）
- 新增恢复码登录入口

### 👑 Hermes SDK 化
- 改为进程内直接调用 `chatCompletion`，无需外部 CLI
- 其他 5 个 CLI 运行时标识为"开发中"

### 🏠 Matrix 本地服务
- 新建 mini-services/matrix-bridge（端口 3004）
- docker-compose.matrix.yml（Synapse + Bridge）
- 自动登录 API + 前端按钮

### ⏰ 定时任务
- scheduler.ts：单例调度器（60s 间隔）+ cron 解析
- 4 种调度类型：cron/interval/daily/weekly

### 💰 模型价格配置
- DB 模型 ModelPricing + 前端配置 UI
- 价格策略：DB 优先 → 内置价格 × 7.2 → 自定义 provider
- Token 精确记录：AgentRun.inputTokens/outputTokens/cost
