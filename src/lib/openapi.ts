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
        ],
        responses: { '200': { description: '会话列表' } },
      },
      post: {
        tags: ['对话'],
        summary: '创建会话',
        security: [{ sessionAuth: [], csrfAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { agentId: { type: 'string' }, title: { type: 'string' } } } } } },
        responses: { '201': { description: '创建成功' } },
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
  },
}
