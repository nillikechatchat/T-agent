# 联网检索架构

## 分层设计

参考 OpenHands、AutoGen 等开源 Agent 项目的做法，联网能力拆成三层：

1. **搜索层**：`web_search` 负责发现候选链接，不直接返回长正文。
2. **抓取层**：`web_fetch` 负责读取页面正文，继续受 SSRF 防护与重定向校验约束。
3. **引用层**：RAG 与聊天消息保留 URL、标题和来源，避免模型凭空引用。

## 搜索供应商

`src/lib/web-search.ts` 按以下顺序自动选择首个可用供应商：

1. Tavily：`TAVILY_API_KEY`
2. Brave Search：`BRAVE_API_KEY`
3. Serper：`SERPER_API_KEY`
4. DuckDuckGo HTML：无需密钥，作为兜底

也可以通过 `WEB_SEARCH_PROVIDER` 指定供应商。配置任一 API Key 后，
`WebSearchRetriever` 会自动启用，供 Agentic RAG 使用。

## 安全边界

- 搜索只返回 `http/https` 链接，并自动去重。
- 页面抓取仍使用 `isSSRFSafe`，阻止内网、云元数据地址和危险重定向。
- 搜索 API 的失败会按供应商顺序回退，不会把错误文本伪装成搜索结果。

## 扩展方式

新增供应商时，在 `web-search.ts` 中实现一个返回 `WebSearchResult[]`
的函数，并加入 provider 列表即可。工具层与 RAG 层无需改动。
