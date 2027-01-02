// ====================================================
// OpenAPI 3.0 规范
// T-agent API 文档（Swagger UI 可视化）
// 访问 /api-docs 查看
// ====================================================

import { FALLBACK_MODEL } from '@/lib/constants'
import { PLATFORM_VERSION } from '@/lib/version'

export const openapiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'T-agent API',
    description: 'T-agent 智能体管理平台 API 文档\n\n## 认证\n两种方式（二选一）：\n1. 浏览器会话：登录后自动携带 session cookie（t-agent-session）。\n2. 个人 API Token：在「设置 → 账号安全 → API 访问令牌」创建，请求头携带 `Authorization: Bearer tagt_...`。支持只读 / 读写权限与有效期；明文仅创建时返回一次。携带 Bearer 时只按令牌鉴权，不回落 cookie，也不需要 CSRF；`viewer` 角色保持只读。\n\n除登录前流程（/api/auth/login、/api/auth/otp、/api/auth/status）、健康检查、公开定价与外部回调外，所有 API 都需要上述任一凭据。\n\n## CSRF 防护\n仅使用 cookie 会话时，写操作（POST/PUT/PATCH/DELETE）必须在 header 中携带 X-CSRF-Token，且与 cookie t-agent-csrf 一致；缺失或不匹配返回 403（code=CSRF_INVALID）。Bearer 请求无需 CSRF。\n\n## 速率限制\n- 登录：每 IP 15 分钟 5 次\n- OTP：每用户每分钟 5 次\n- API Token 创建：每用户每分钟 10 次\n- 高危接口：每 IP 每分钟 60 次',
    version: PLATFORM_VERSION,
    contact: {
      name: 'T-agent',
      url: 'https://atomgit.com/hongjianjian/T-agent',
    },
  },
  servers: [
    {
      url: '/api',
      description: '当前服务器',
    },
  ],
  tags: [
    { name: '认证', description: '用户登录/登出/OTP' },
    { name: 'API 令牌', description: '个人 API 访问令牌的创建、列表与吊销' },
    { name: '智能体', description: 'Agent CRUD 和管理' },
    { name: '对话', description: '会话和消息管理' },
    { name: '任务', description: '任务管理和定时调度' },
    { name: '工作流', description: '工作流编排和执行' },
    { name: 'Skills', description: '技能系统管理' },
    { name: 'MCP', description: 'MCP 服务器管理' },
    { name: '工具安全', description: 'ToolGuard 规则管理' },
    { name: '审批', description: '高风险工具调用的人工审批与断点恢复' },
    { name: '用量与计费', description: '配额查询、账单与升级提示' },
    { name: '通知', description: '站内通知与已读状态' },
    { name: 'Personal', description: 'Personal Agent 偏好导入导出' },
    { name: '审计', description: '管理员审计日志查询与导出' },
    { name: '系统', description: '健康检查/指标/设置' },
  ],
  components: {
    securitySchemes: {
      sessionAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 't-agent-session',
        description: 'Session cookie（登录后自动设置）',
      },
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'tagt_...',
        description: '个人 API 访问令牌（设置 → 账号安全 → API 访问令牌）；只读令牌不能执行写操作',
      },
      csrfAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-CSRF-Token',
        description: 'CSRF token（写操作必需，值与 t-agent-csrf cookie 一致）',
      },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: { type: 'string', description: '错误信息' },
          code: { type: 'string', description: '错误代码' },
        },
      },
      Agent: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          type: { type: 'string', enum: ['assistant', 'researcher', 'coder', 'analyst', 'creative', 'coordinator', 'supervisor', 'personal'] },
          model: { type: 'string', example: FALLBACK_MODEL },
          temperature: { type: 'number', example: 0.7 },
          status: { type: 'string', enum: ['active', 'paused', 'training'] },
          runtime: { type: 'string', enum: ['built-in', 'hermes', 'openclaw', 'kimi-code', 'minimax-code', 'mimo-code', 'atom-code'] },
          capabilities: { type: 'string' },
          tags: { type: 'string' },
          successRate: { type: 'number' },
          totalRuns: { type: 'integer' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Conversation: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          agentId: { type: 'string' },
          title: { type: 'string' },
          pinned: { type: 'boolean' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Message: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          conversationId: { type: 'string' },
          role: { type: 'string', enum: ['user', 'assistant', 'system'] },
          content: { type: 'string' },
          tokens: { type: 'integer' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Task: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          agentId: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
          status: { type: 'string', enum: ['pending', 'in_progress', 'completed', 'failed'] },
          priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
          progress: { type: 'integer' },
          scheduleType: { type: 'string', enum: ['none', 'cron', 'interval', 'daily', 'weekly'] },
          cronExpression: { type: 'string' },
          intervalMinutes: { type: 'integer' },
          scheduleEnabled: { type: 'boolean' },
          nextRunAt: { type: 'string', format: 'date-time', nullable: true },
          runCount: { type: 'integer' },
        },
      },
      HealthCheck: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['healthy', 'degraded', 'unhealthy'] },
          checks: {
            type: 'object',
            properties: {
              database: { type: 'object' },
              memory: { type: 'object' },
              uptime: { type: 'object' },
            },
          },
          version: { type: 'string' },
          timestamp: { type: 'string', format: 'date-time' },
        },
      },
      PaginatedResponse: {
        type: 'object',
        properties: {
          data: { type: 'array', items: {} },
          pagination: {
            type: 'object',
            properties: {
              page: { type: 'integer' },
              pageSize: { type: 'integer' },
              total: { type: 'integer' },
              totalPages: { type: 'integer' },
              hasNext: { type: 'boolean' },
              hasPrev: { type: 'boolean' },
            },
          },
        },
      },
      Workflow: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          nodeCount: { type: 'integer' },
          edgeCount: { type: 'integer' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Skill: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          category: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          tools: { type: 'array', items: { type: 'string' } },
          enabled: { type: 'boolean' },
          isBuiltin: { type: 'boolean' },
        },
      },
      McpServer: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          transport: { type: 'string', enum: ['stdio', 'sse', 'http'] },
          enabled: { type: 'boolean' },
          autoConnect: { type: 'boolean' },
        },
      },
      UsageQuota: {
        type: 'object',
        properties: {
          enabled: { type: 'boolean' },
          unlimited: { type: 'boolean' },
          tokensUsed: { type: 'integer' },
          tokensLimit: { type: 'integer' },
          costUsed: { type: 'number' },
          costLimit: { type: 'number' },
          monthlyTokensUsed: { type: 'integer' },
          monthlyTokenLimit: { type: 'integer' },
          resetAt: { type: 'string', format: 'date-time' },
          planId: { type: 'string', nullable: true },
          planName: { type: 'string', nullable: true },
        },
      },
      PendingApproval: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          agentId: { type: 'string' },
          conversationId: { type: 'string' },
          agentName: { type: 'string' },
          pendingToolCall: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              args: { type: 'object' },
              callId: { type: 'string' },
            },
          },
          approvalLevel: { type: 'string', enum: ['medium', 'high', 'critical'] },
          status: { type: 'string' },
          toolTurn: { type: 'integer' },
          createdAt: { type: 'string', format: 'date-time' },
          expiresAt: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
  paths: {
    // ====================================================
    // 认证
    // ====================================================
    '/auth/login': {
      post: {
        tags: ['认证'],
        summary: '用户登录',
        description: '用户名密码登录，成功后设置 session cookie 和 CSRF cookie',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['username', 'password'],
                properties: {
                  username: { type: 'string' },
                  password: { type: 'string', format: 'password' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: '登录成功',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean' },
                    user: { type: 'object' },
                    csrfToken: { type: 'string' },
                  },
                },
              },
            },
          },
          '401': { description: '用户名或密码错误' },
          '429': { description: '登录尝试过多' },
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['认证'],
        summary: '用户登出',
        security: [{ sessionAuth: [], csrfAuth: [] }],
        responses: { '200': { description: '登出成功' } },
      },
    },
    '/auth/me': {
      get: {
        tags: ['认证'],
        summary: '获取当前用户信息',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: {
          '200': { description: '用户信息' },
          '401': { description: '未登录' },
        },
      },
    },
    '/auth/csrf': {
      get: {
        tags: ['认证'],
        summary: '获取/刷新 CSRF token',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: {
          '200': {
            description: 'CSRF token',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { token: { type: 'string' } },
                },
              },
            },
          },
        },
      },
    },
    // ====================================================
    // 智能体
    // ====================================================
    '/agents': {
      get: {
        tags: ['智能体'],
        summary: '获取智能体列表',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: {
          '200': {
            description: '智能体列表',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    agents: { type: 'array', items: { $ref: '#/components/schemas/Agent' } },
                  },
                },
              },
            },
          },
        },
      },
      post: {
        tags: ['智能体'],
        summary: '创建智能体',
        security: [{ sessionAuth: [], csrfAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/Agent' },
            },
          },
        },
        responses: {
          '201': { description: '创建成功' },
          '400': { description: '参数错误' },
        },
      },
    },
    '/agents/{id}': {
      get: {
        tags: ['智能体'],
        summary: '获取智能体详情',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: '智能体详情' },
          '404': { description: '不存在' },
        },
      },
      put: {
        tags: ['智能体'],
        summary: '更新智能体',
        security: [{ sessionAuth: [], csrfAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Agent' } } } },
        responses: { '200': { description: '更新成功' } },
      },
      delete: {
        tags: ['智能体'],
        summary: '删除智能体',
        security: [{ sessionAuth: [], csrfAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: { '200': { description: '删除成功' } },
      },
    },
    // ====================================================
    // 对话
    // ====================================================
    '/conversations': {
      get: {
        tags: ['对话'],
        summary: '获取会话列表',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'agentId', in: 'query', schema: { type: 'string' } },
          {
            name: 'q',
            in: 'query',
            description: '按会话标题与消息正文检索（普通用户仅命中自己的会话）',
            schema: { type: 'string', maxLength: 100 },
          },
        ],
        responses: {
          '200': {
            description: '会话列表；带 q 时按标题与消息正文匹配，并返回每条会话最后一条消息用于预览',
          },
        },
      },
      post: {
        tags: ['对话'],
        summary: '创建会话',
        security: [{ sessionAuth: [], csrfAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { agentId: { type: 'string' }, title: { type: 'string' } } } } } },
        responses: { '201': { description: '创建成功' } },
      },
    },
    '/conversations/{id}': {
      patch: {
        tags: ['对话'],
        summary: '更新会话（重命名/置顶）',
        security: [{ sessionAuth: [], bearerAuth: [], csrfAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['title'],
                properties: {
                  title: { type: 'string', maxLength: 120 },
                  pinned: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: '更新成功' },
          '400': { description: '字段为空、非法或没有可更新字段' },
          '403': { description: '无权操作该会话' },
          '404': { description: '会话不存在' },
        },
      },
    },
    '/conversations/{id}/export': {
      get: {
        tags: ['对话'],
        summary: '导出会话 Markdown',
        description: '导出当前用户有权访问的单智能体会话，返回 text/markdown 附件。',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Markdown 会话文件',
            content: { 'text/markdown': { schema: { type: 'string' } } },
          },
          '403': { description: '无权访问该会话' },
          '404': { description: '会话不存在' },
        },
      },
    },
    '/group-chat/{id}/export': {
      get: {
        tags: ['对话'],
        summary: '导出群聊 Markdown',
        description: '导出当前用户有权访问的多智能体群聊，返回 text/markdown 附件。',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Markdown 群聊文件',
            content: { 'text/markdown': { schema: { type: 'string' } } },
          },
          '403': { description: '无权访问该群聊' },
          '404': { description: '群聊不存在' },
        },
      },
    },
    '/conversations/{id}/messages/stream': {
      post: {
        tags: ['对话'],
        summary: '发送消息（SSE 流式）',
        description: '发送用户消息，通过 SSE 流式返回 LLM 回复。Content-Type: text/event-stream',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['content'],
                properties: { content: { type: 'string' } },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'SSE 流式响应',
            content: {
              'text/event-stream': {
                schema: { type: 'string' },
              },
            },
          },
          '429': { description: '速率限制' },
        },
      },
    },
    // ====================================================
    // 任务
    // ====================================================
    '/tasks': {
      get: {
        tags: ['任务'],
        summary: '获取任务列表',
        description: '支持分页：添加 page/pageSize 参数启用分页',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'agentId', in: 'query', schema: { type: 'string' } },
          { name: 'status', in: 'query', schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer' }, description: '页码（从 1 开始）' },
          { name: 'pageSize', in: 'query', schema: { type: 'integer' }, description: '每页条数（默认 20，最大 100）' },
        ],
        responses: {
          '200': {
            description: '任务列表（分页时返回 PaginatedResponse）',
          },
        },
      },
      post: {
        tags: ['任务'],
        summary: '创建任务',
        security: [{ sessionAuth: [], csrfAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Task' } } } },
        responses: { '201': { description: '创建成功' } },
      },
    },
    // ====================================================
    // 系统
    // ====================================================
    '/health': {
      get: {
        tags: ['系统'],
        summary: '健康检查',
        description: '公开端点，用于负载均衡器/K8s 探针',
        responses: {
          '200': {
            description: '健康',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/HealthCheck' } } },
          },
          '503': { description: '不健康' },
        },
      },
    },
    '/metrics': {
      get: {
        tags: ['系统'],
        summary: '应用指标',
        description: '请求计数、响应时间、错误率、内存使用等',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: { '200': { description: '指标数据' } },
      },
    },
    '/settings': {
      get: {
        tags: ['系统'],
        summary: '获取设置',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: { '200': { description: '设置列表' } },
      },
      put: {
        tags: ['系统'],
        summary: '更新设置',
        security: [{ sessionAuth: [], csrfAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
        responses: { '200': { description: '更新成功' } },
      },
    },
    // ====================================================
    // 个人 API 访问令牌
    // ====================================================
    '/account/api-tokens': {
      get: {
        tags: ['API 令牌'],
        summary: '列出我的 API Token',
        description: '仅返回前缀、权限、最近使用与到期时间，不返回任何摘要或明文。',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: { '200': { description: '令牌列表' } },
      },
      post: {
        tags: ['API 令牌'],
        summary: '创建 API Token',
        description: '明文仅在响应中返回一次，服务端只保存 SHA-256 摘要；单用户最多 10 个。',
        security: [{ sessionAuth: [], csrfAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: '令牌名称', example: '同步脚本' },
                  scopes: {
                    type: 'array',
                    items: { type: 'string', enum: ['read', 'write'] },
                    description: '只读或读写（默认 read + write）',
                  },
                  expiresInDays: {
                    type: 'integer',
                    nullable: true,
                    minimum: 1,
                    maximum: 365,
                    description: '有效期天数；null 表示长期有效',
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: '创建成功，返回一次性明文 token 与 tokenView' },
          '400': { description: '参数不合法或超过数量上限' },
          '429': { description: '创建过于频繁' },
        },
      },
    },
    '/account/api-tokens/{id}': {
      delete: {
        tags: ['API 令牌'],
        summary: '吊销 API Token',
        description: '仅限当前用户自己的令牌；吊销后立即失效。',
        security: [{ sessionAuth: [], csrfAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: '吊销成功' }, '404': { description: '令牌不存在' } },
      },
    },
    // ====================================================
    // 工作流
    // ====================================================
    '/workflows': {
      get: {
        tags: ['工作流'],
        summary: '获取工作流列表',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: {
          '200': {
            description: '工作流列表',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { workflows: { type: 'array', items: { $ref: '#/components/schemas/Workflow' } } },
                },
              },
            },
          },
        },
      },
      post: {
        tags: ['工作流'],
        summary: '创建工作流',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' },
                  nodes: { type: 'array', items: { type: 'object' } },
                  edges: { type: 'array', items: { type: 'object' } },
                },
              },
            },
          },
        },
        responses: { '201': { description: '创建成功' }, '400': { description: '参数错误' }, '403': { description: '包含不可访问的智能体' } },
      },
    },
    '/workflows/{id}': {
      get: {
        tags: ['工作流'],
        summary: '获取工作流详情',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: '工作流详情' }, '404': { description: '不存在' } },
      },
      patch: {
        tags: ['工作流'],
        summary: '更新工作流',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
        responses: { '200': { description: '更新成功' }, '404': { description: '不存在' } },
      },
      delete: {
        tags: ['工作流'],
        summary: '删除工作流',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: '删除成功' }, '404': { description: '不存在' } },
      },
    },
    '/workflows/run': {
      post: {
        tags: ['工作流'],
        summary: '执行工作流',
        description: '按拓扑顺序链式调用节点智能体，受用量配额与每分钟 10 次限流保护。',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['nodes'],
                properties: {
                  workflowId: { type: 'string', description: '已保存的工作流 ID；执行临时工作流时可省略' },
                  workflowName: { type: 'string', description: '执行记录显示名称，默认“未命名工作流”' },
                  nodes: {
                    type: 'array',
                    minItems: 1,
                    items: {
                      type: 'object',
                      required: ['id', 'agentId'],
                      properties: {
                        id: { type: 'string' },
                        agentId: { type: 'string' },
                        agentName: { type: 'string' },
                        agentType: { type: 'string' },
                        config: {
                          type: 'object',
                          properties: {
                            temperature: { type: 'number' },
                            maxTokens: { type: 'integer' },
                          },
                        },
                      },
                    },
                  },
                  edges: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['from', 'to'],
                      properties: {
                        from: { type: 'string', description: '上游节点 ID' },
                        to: { type: 'string', description: '下游节点 ID' },
                      },
                    },
                  },
                  input: { type: 'string', description: '起始节点输入' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: '执行结果' },
          '400': { description: '工作流没有节点或请求体无效' },
          '403': { description: '无权执行该工作流' },
          '404': { description: '工作流引用了不可访问的智能体' },
          '429': { description: '限流或用量配额超限（code=USAGE_QUOTA_EXCEEDED）' },
        },
      },
    },
    '/workflows/runs': {
      get: {
        tags: ['工作流'],
        summary: '查询工作流执行历史',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'workflowId', in: 'query', schema: { type: 'string' } },
          { name: 'success', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'range', in: 'query', schema: { type: 'string', enum: ['today', '7d', '30d', 'all'] } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } },
        ],
        responses: { '200': { description: '执行历史列表' } },
      },
      delete: {
        tags: ['工作流'],
        summary: '批量删除工作流执行历史（管理员）',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['ids'],
                properties: {
                  ids: { type: 'array', minItems: 1, items: { type: 'string' } },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: '删除成功，返回 deleted 数量' },
          '400': { description: 'ids 不能为空' },
          '403': { description: '需要管理员权限' },
        },
      },
    },
    '/workflows/runs/{id}': {
      get: {
        tags: ['工作流'],
        summary: '获取单次工作流执行详情',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: '执行详情（含已解析的 steps）' },
          '403': { description: '无权查看该执行记录' },
          '404': { description: '执行记录不存在' },
        },
      },
      delete: {
        tags: ['工作流'],
        summary: '删除单次工作流执行记录（管理员）',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: '删除成功' },
          '403': { description: '需要管理员权限' },
        },
      },
    },
    '/workflows/runs/{id}/resume': {
      post: {
        tags: ['工作流'],
        summary: '恢复被中断的工作流执行',
        description: '从最近一次检查点续跑；仅可恢复本人或管理员可访问、且尚未完成的运行。',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: '恢复执行结果' },
          '400': { description: '该运行已完成或不可恢复' },
          '403': { description: '无权恢复该工作流' },
          '404': { description: '执行记录不存在' },
        },
      },
    },
    // ====================================================
    // Skills
    // ====================================================
    '/skills': {
      get: {
        tags: ['Skills'],
        summary: '获取技能列表',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'enabled', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
        ],
        responses: {
          '200': {
            description: '技能列表',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { skills: { type: 'array', items: { $ref: '#/components/schemas/Skill' } } },
                },
              },
            },
          },
        },
      },
      post: {
        tags: ['Skills'],
        summary: '创建技能',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' },
                  prompt: { type: 'string' },
                  category: { type: 'string' },
                  tags: { type: 'array', items: { type: 'string' } },
                  tools: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        },
        responses: { '201': { description: '创建成功' }, '409': { description: '技能名已存在' } },
      },
    },
    '/skills/{id}': {
      get: {
        tags: ['Skills'],
        summary: '获取技能详情',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: '技能详情' }, '404': { description: '不存在' } },
      },
      patch: {
        tags: ['Skills'],
        summary: '更新技能',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
        responses: { '200': { description: '更新成功' }, '404': { description: '不存在' } },
      },
      delete: {
        tags: ['Skills'],
        summary: '删除技能',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: '删除成功' }, '404': { description: '不存在' } },
      },
    },
    // ====================================================
    // MCP
    // ====================================================
    '/mcp/servers': {
      get: {
        tags: ['MCP'],
        summary: '获取 MCP 服务器列表',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: {
          '200': {
            description: 'MCP 服务器列表',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { servers: { type: 'array', items: { $ref: '#/components/schemas/McpServer' } } },
                },
              },
            },
          },
        },
      },
      post: {
        tags: ['MCP'],
        summary: '添加 MCP 服务器',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'transport'],
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' },
                  transport: { type: 'string', enum: ['stdio', 'sse', 'http'] },
                  command: { type: 'string' },
                  args: { type: 'array', items: { type: 'string' } },
                  url: { type: 'string' },
                  env: { type: 'object' },
                  enabled: { type: 'boolean' },
                  autoConnect: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: '创建成功' },
          '400': { description: '参数错误' },
          '403': { description: '需要管理员权限' },
          '409': { description: '服务器名已存在' },
        },
      },
    },
    '/mcp/servers/{id}': {
      patch: {
        tags: ['MCP'],
        summary: '更新 MCP 服务器（管理员）',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' },
                  transport: { type: 'string', enum: ['stdio', 'sse', 'http'] },
                  command: { type: 'string' },
                  args: { type: 'array', items: { type: 'string' } },
                  url: { type: 'string' },
                  env: { type: 'object' },
                  enabled: { type: 'boolean' },
                  autoConnect: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: '更新成功' },
          '403': { description: '需要管理员权限' },
          '404': { description: 'MCP 服务器不存在' },
        },
      },
      delete: {
        tags: ['MCP'],
        summary: '删除 MCP 服务器（管理员）',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: '删除成功' },
          '403': { description: '需要管理员权限' },
          '404': { description: 'MCP 服务器不存在' },
        },
      },
    },
    '/mcp/call': {
      post: {
        tags: ['MCP'],
        summary: '调用 MCP 工具',
        description: '仅限管理员；按用户限流（每分钟 20 次），args 最大 32KB。',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['serverId', 'toolName'],
                properties: {
                  serverId: { type: 'string' },
                  toolName: { type: 'string' },
                  args: { type: 'object' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: '调用结果 { result }' },
          '400': { description: '参数不合法或超出大小限制' },
          '403': { description: '需要管理员权限' },
          '429': { description: '请求过于频繁' },
        },
      },
    },
    // ====================================================
    // 工具安全
    // ====================================================
    '/tool-guard/rules': {
      get: {
        tags: ['工具安全'],
        summary: '获取工具安全规则',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: { '200': { description: '规则列表 { rules }' } },
      },
      post: {
        tags: ['工具安全'],
        summary: '添加工具安全规则（管理员）',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'toolName', 'pattern', 'action'],
                properties: {
                  name: { type: 'string' },
                  toolName: { type: 'string' },
                  pattern: { type: 'string' },
                  action: { type: 'string', enum: ['allow', 'deny', 'approve', 'log'] },
                  reason: { type: 'string' },
                  enabled: { type: 'boolean' },
                  priority: { type: 'integer' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: '创建成功，返回更新后的 rules' },
          '400': { description: '必填字段缺失或 action 不合法' },
          '403': { description: '需要管理员权限' },
        },
      },
    },
    '/tool-guard/rules/{id}': {
      patch: {
        tags: ['工具安全'],
        summary: '更新工具安全规则（管理员）',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' },
                  toolName: { type: 'string' },
                  pattern: { type: 'string' },
                  action: { type: 'string', enum: ['allow', 'deny', 'approve', 'log'] },
                  reason: { type: 'string' },
                  enabled: { type: 'boolean' },
                  priority: { type: 'integer' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: '更新成功' },
          '403': { description: '需要管理员权限' },
          '404': { description: '规则不存在' },
        },
      },
      delete: {
        tags: ['工具安全'],
        summary: '删除工具安全规则（管理员）',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: '删除成功' },
          '403': { description: '需要管理员权限' },
        },
      },
    },
    '/tool-guard/check': {
      post: {
        tags: ['工具安全'],
        summary: '预检工具调用是否被允许',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['toolName'],
                properties: {
                  toolName: { type: 'string' },
                  args: { type: 'object' },
                },
              },
            },
          },
        },
        responses: { '200': { description: '检查结果 { result }' } },
      },
    },
    // ====================================================
    // 人工审批（HITL）
    // ====================================================
    '/hitl/pending': {
      get: {
        tags: ['审批'],
        summary: '查询待审批工具调用',
        description: '普通用户仅能看到自己会话中的审批；刷新页面后可据此恢复处理，支持按会话精确筛选。',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'agentId', in: 'query', schema: { type: 'string' } },
          { name: 'conversationId', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: '待审批快照列表',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    snapshots: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/PendingApproval' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/hitl/decide': {
      post: {
        tags: ['审批'],
        summary: '批准或拒绝工具调用',
        description: '批准后客户端应发送“继续”恢复执行；allowAllForSession 仅对当前会话生效。',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['snapshotId', 'decision'],
                properties: {
                  snapshotId: { type: 'string' },
                  decision: { type: 'string', enum: ['approved', 'rejected'] },
                  modifiedArgs: { type: 'object' },
                  allowAllForSession: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: '审批结果与 resumeRequired 标志' },
          '400': { description: '参数错误' },
          '403': { description: '无权审批该工具调用' },
          '404': { description: '审批快照不存在' },
        },
      },
    },
    // ====================================================
    // 用量与计费
    // ====================================================
    '/usage/quota': {
      get: {
        tags: ['用量与计费'],
        summary: '查询当前用量与配额',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: {
          '200': {
            description: '配额状态',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    quota: { $ref: '#/components/schemas/UsageQuota' },
                    exceeded: { type: 'boolean' },
                  },
                },
              },
            },
          },
          '429': { description: '配额已用尽（code=USAGE_QUOTA_EXCEEDED）' },
        },
      },
    },
    '/billing': {
      get: {
        tags: ['用量与计费'],
        summary: '获取账单摘要、套餐与试用资格',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'month', in: 'query', schema: { type: 'string', pattern: '^\\d{4}-\\d{2}$' }, description: 'YYYY-MM，默认当前月' },
        ],
        responses: { '200': { description: '账单摘要与可选套餐' }, '400': { description: 'month 格式错误' } },
      },
      post: {
        tags: ['用量与计费'],
        summary: '管理员调整用户套餐',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['userId', 'planId'],
                properties: { userId: { type: 'string' }, planId: { type: 'string' } },
              },
            },
          },
        },
        responses: {
          '200': { description: '调整成功' },
          '400': { description: '参数错误或未知套餐' },
          '403': { description: '需要管理员权限' },
          '404': { description: '用户不存在' },
        },
      },
    },
    '/billing/upgrade-hint': {
      get: {
        tags: ['用量与计费'],
        summary: '获取升级提示与实时额度',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: { '200': { description: '升级提示与额度明细' } },
      },
    },
    // ====================================================
    // 通知
    // ====================================================
    '/notifications': {
      get: {
        tags: ['通知'],
        summary: '获取通知中心列表',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: { '200': { description: '聚合通知、告警与配额预警' } },
      },
    },
    '/notifications/dismiss': {
      post: {
        tags: ['通知'],
        summary: '标记通知已忽略',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } } },
        },
        responses: { '200': { description: '已忽略' } },
      },
      delete: {
        tags: ['通知'],
        summary: '恢复已忽略的通知',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'query', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: '已恢复' } },
      },
    },
    // ====================================================
    // Personal
    // ====================================================
    '/personal/preferences': {
      get: {
        tags: ['Personal'],
        summary: '导出 Personal 偏好',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        responses: { '200': { description: 'Personal 偏好 JSON' } },
      },
      put: {
        tags: ['Personal'],
        summary: '导入 Personal 偏好',
        security: [{ sessionAuth: [], csrfAuth: [] }, { bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object' } } },
        },
        responses: { '200': { description: '导入结果' }, '400': { description: '偏好载荷无效' } },
      },
    },
    // ====================================================
    // 审计（管理员）
    // ====================================================
    '/audit-logs': {
      get: {
        tags: ['审计'],
        summary: '查询审计日志（管理员）',
        description: '支持按动作前缀、失败事件与时间范围筛选；最多返回 1000 条。',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'agentId', in: 'query', schema: { type: 'string' } },
          { name: 'userId', in: 'query', schema: { type: 'string' } },
          { name: 'action', in: 'query', schema: { type: 'string' } },
          { name: 'actionPrefix', in: 'query', schema: { type: 'string' }, description: '如 auth. / billing.' },
          { name: 'failures', in: 'query', schema: { type: 'string', enum: ['1'] }, description: '仅返回登录/OTP 失败类事件' },
          { name: 'since', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'until', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 1000 } },
        ],
        responses: { '200': { description: '审计日志 { logs }' }, '403': { description: '需要管理员权限' } },
      },
    },
    '/audit-logs/export': {
      get: {
        tags: ['审计'],
        summary: '导出审计日志 CSV（管理员）',
        description: '筛选参数同 /audit-logs，最多 5000 条，输出带 UTF-8 BOM 的 CSV。',
        security: [{ sessionAuth: [], bearerAuth: [] }],
        parameters: [
          { name: 'agentId', in: 'query', schema: { type: 'string' } },
          { name: 'userId', in: 'query', schema: { type: 'string' } },
          { name: 'action', in: 'query', schema: { type: 'string' } },
          { name: 'actionPrefix', in: 'query', schema: { type: 'string' } },
          { name: 'failures', in: 'query', schema: { type: 'string', enum: ['1'] } },
          { name: 'since', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'until', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 5000 } },
        ],
        responses: {
          '200': {
            description: 'CSV 文件',
            content: { 'text/csv': { schema: { type: 'string' } } },
          },
          '403': { description: '需要管理员权限' },
        },
      },
    },
  },
}
