// ====================================================
// 模型注册表 - 支持的模型清单
// 国产厂商：智谱GLM(原生)、通义千问、月之暗面Kimi、百度文心、讯飞星火、MiniMax、百川、零一万物、腾讯混元、字节豆包、DeepSeek
// 海外厂商：OpenAI、Anthropic、Google、Meta、Mistral
// 除 GLM 外均需配置 API Key（多数厂商兼容 OpenAI 接口格式）
// ====================================================

export type ModelProvider =
  | 'zai'        // 智谱 Z.AI (GLM)
  | 'qwen'       // 阿里通义千问
  | 'moonshot'   // 月之暗面 Kimi
  | 'ernie'      // 百度文心一言
  | 'spark'      // 科大讯飞星火
  | 'minimax'    // MiniMax
  | 'baichuan'   // 百川智能
  | 'yi'         // 零一万物
  | 'hunyuan'    // 腾讯混元
  | 'doubao'     // 字节豆包(火山引擎)
  | 'deepseek'   // DeepSeek
  | 'openai'     // OpenAI
  | 'anthropic'  // Anthropic
  | 'google'     // Google
  | 'meta'       // Meta
  | 'mistral'    // Mistral AI

export interface ModelInfo {
  id: string
  name: string
  provider: ModelProvider
  providerLabel: string
  description: string
  contextWindow: number
  maxOutput: number
  capabilities: string[]
  temperatureRange: [number, number]
  pricing: { input: number; output: number }
  badge?: 'new' | 'hot' | 'fast' | 'reasoning' | 'vision'
  available: boolean
  notes?: string
}

// ====================================================
// 智谱 GLM 系列（z-ai-web-dev-sdk 原生支持，开箱即用）
// ====================================================
const GLM_MODELS: ModelInfo[] = [
  { id: 'glm-4.6', name: 'GLM-4.6', provider: 'zai', providerLabel: '智谱 Z.AI', description: '旗舰模型，卓越的智能体、推理与编码能力', contextWindow: 200000, maxOutput: 16000, capabilities: ['chat','reasoning','coding','tool-use','agentic'], temperatureRange: [0,2], pricing: { input:0.6, output:2.2 }, badge: 'hot', available: true, notes: '默认模型，综合能力最强' },
  { id: 'glm-4.5', name: 'GLM-4.5', provider: 'zai', providerLabel: '智谱 Z.AI', description: '强大推理与编码，优化工具调用', contextWindow: 128000, maxOutput: 8192, capabilities: ['chat','reasoning','coding','tool-use'], temperatureRange: [0,2], pricing: { input:0.5, output:1.8 }, available: true },
  { id: 'glm-4.5-air', name: 'GLM-4.5-Air', provider: 'zai', providerLabel: '智谱 Z.AI', description: '轻量版，速度快成本低', contextWindow: 128000, maxOutput: 8192, capabilities: ['chat','tool-use','fast'], temperatureRange: [0,2], pricing: { input:0.1, output:0.4 }, badge: 'fast', available: true },
  { id: 'glm-4.5v', name: 'GLM-4.5V', provider: 'zai', providerLabel: '智谱 Z.AI', description: '视觉推理模型，支持图像与视频理解', contextWindow: 64000, maxOutput: 8192, capabilities: ['chat','vision','reasoning'], temperatureRange: [0,2], pricing: { input:0.5, output:1.8 }, badge: 'vision', available: true },
  { id: 'glm-4-flash', name: 'GLM-4-Flash', provider: 'zai', providerLabel: '智谱 Z.AI', description: '极速轻量模型，免费使用', contextWindow: 128000, maxOutput: 4096, capabilities: ['chat','fast'], temperatureRange: [0,1], pricing: { input:0, output:0 }, badge: 'fast', available: true, notes: '免费模型' },
  { id: 'glm-4-flashx', name: 'GLM-4-FlashX', provider: 'zai', providerLabel: '智谱 Z.AI', description: 'Flash 升级版，更快推理', contextWindow: 128000, maxOutput: 4096, capabilities: ['chat','fast'], temperatureRange: [0,1], pricing: { input:0, output:0 }, badge: 'fast', available: true },
  { id: 'glm-4-plus', name: 'GLM-4-Plus', provider: 'zai', providerLabel: '智谱 Z.AI', description: '上一代旗舰，均衡能力', contextWindow: 128000, maxOutput: 4096, capabilities: ['chat','reasoning','tool-use'], temperatureRange: [0,2], pricing: { input:0.5, output:1.5 }, available: true },
  { id: 'glm-4-long', name: 'GLM-4-Long', provider: 'zai', providerLabel: '智谱 Z.AI', description: '超长上下文，支持 1M tokens', contextWindow: 1000000, maxOutput: 4096, capabilities: ['chat','long-context'], temperatureRange: [0,2], pricing: { input:0.4, output:1.2 }, available: true },
  { id: 'glm-4-air', name: 'GLM-4-Air', provider: 'zai', providerLabel: '智谱 Z.AI', description: '高性价比，日常对话首选', contextWindow: 128000, maxOutput: 4096, capabilities: ['chat'], temperatureRange: [0,2], pricing: { input:0.05, output:0.2 }, available: true },
  { id: 'glm-4-airx', name: 'GLM-4-AirX', provider: 'zai', providerLabel: '智谱 Z.AI', description: 'Air 极速版，毫秒级响应', contextWindow: 8000, maxOutput: 4096, capabilities: ['chat','fast'], temperatureRange: [0,2], pricing: { input:0.1, output:0.4 }, badge: 'fast', available: true },
]

// ====================================================
// 阿里通义千问 Qwen（DashScope，OpenAI 兼容）
// ====================================================
const QWEN_MODELS: ModelInfo[] = [
  { id: 'qwen-max', name: 'Qwen Max', provider: 'qwen', providerLabel: '阿里通义千问', description: '通义千问旗舰，最强能力，适合复杂任务', contextWindow: 32768, maxOutput: 8192, capabilities: ['chat','reasoning','coding','tool-use'], temperatureRange: [0,2], pricing: { input:2.8, output:8.4 }, badge: 'hot', available: false, notes: '需配置 DashScope API Key' },
  { id: 'qwen-plus', name: 'Qwen Plus', provider: 'qwen', providerLabel: '阿里通义千问', description: '均衡能力与速度，适合多数场景', contextWindow: 131072, maxOutput: 8192, capabilities: ['chat','reasoning','tool-use'], temperatureRange: [0,2], pricing: { input:0.8, output:2 }, available: false, notes: '需配置 DashScope API Key' },
  { id: 'qwen-turbo', name: 'Qwen Turbo', provider: 'qwen', providerLabel: '阿里通义千问', description: '极速响应，高性价比', contextWindow: 1000000, maxOutput: 8192, capabilities: ['chat','fast'], temperatureRange: [0,2], pricing: { input:0.3, output:0.6 }, badge: 'fast', available: false, notes: '需配置 DashScope API Key' },
  { id: 'qwen-long', name: 'Qwen Long', provider: 'qwen', providerLabel: '阿里通义千问', description: '超长上下文，支持 1M tokens', contextWindow: 10000000, maxOutput: 8192, capabilities: ['chat','long-context'], temperatureRange: [0,2], pricing: { input:0.5, output:2 }, available: false, notes: '需配置 DashScope API Key' },
  { id: 'qwen2.5-72b-instruct', name: 'Qwen2.5-72B', provider: 'qwen', providerLabel: '阿里通义千问', description: '开源 72B 指令模型，编码与数学强', contextWindow: 131072, maxOutput: 8192, capabilities: ['chat','reasoning','coding'], temperatureRange: [0,2], pricing: { input:0.5, output:1.5 }, available: false, notes: '需配置 DashScope API Key' },
]

// ====================================================
// 月之暗面 Moonshot / Kimi（OpenAI 兼容）
// ====================================================
const MOONSHOT_MODELS: ModelInfo[] = [
  { id: 'kimi-latest', name: 'Kimi 最新版', provider: 'moonshot', providerLabel: '月之暗面 Kimi', description: 'Kimi 最新模型，长文本理解能力突出', contextWindow: 131072, maxOutput: 8192, capabilities: ['chat','reasoning','long-context'], temperatureRange: [0,1], pricing: { input:1.2, output:1.2 }, badge: 'hot', available: false, notes: '需配置 Moonshot API Key' },
  { id: 'moonshot-v1-128k', name: 'Moonshot v1 128K', provider: 'moonshot', providerLabel: '月之暗面 Kimi', description: '128K 长上下文，适合长文档分析', contextWindow: 131072, maxOutput: 8192, capabilities: ['chat','long-context'], temperatureRange: [0,1], pricing: { input:1.7, output:1.7 }, available: false, notes: '需配置 Moonshot API Key' },
  { id: 'moonshot-v1-32k', name: 'Moonshot v1 32K', provider: 'moonshot', providerLabel: '月之暗面 Kimi', description: '32K 上下文，均衡选择', contextWindow: 32768, maxOutput: 8192, capabilities: ['chat'], temperatureRange: [0,1], pricing: { input:0.8, output:0.8 }, available: false, notes: '需配置 Moonshot API Key' },
  { id: 'moonshot-v1-8k', name: 'Moonshot v1 8K', provider: 'moonshot', providerLabel: '月之暗面 Kimi', description: '8K 上下文，轻量快速', contextWindow: 8192, maxOutput: 8192, capabilities: ['chat','fast'], temperatureRange: [0,1], pricing: { input:0.2, output:0.2 }, badge: 'fast', available: false, notes: '需配置 Moonshot API Key' },
]

// ====================================================
// 百度文心 ERNIE（千帆 v2，OpenAI 兼容）
// ====================================================
const ERNIE_MODELS: ModelInfo[] = [
  { id: 'ernie-4.0-8k-latest', name: 'ERNIE 4.0', provider: 'ernie', providerLabel: '百度文心', description: '文心一言旗舰，综合能力强', contextWindow: 8192, maxOutput: 4096, capabilities: ['chat','reasoning','tool-use'], temperatureRange: [0,1], pricing: { input:2.8, output:8.4 }, badge: 'hot', available: false, notes: '需配置千帆 API Key' },
  { id: 'ernie-3.5-8k', name: 'ERNIE 3.5', provider: 'ernie', providerLabel: '百度文心', description: '上一代旗舰，性价比高', contextWindow: 8192, maxOutput: 4096, capabilities: ['chat','reasoning'], temperatureRange: [0,1], pricing: { input:0.8, output:2 }, available: false, notes: '需配置千帆 API Key' },
  { id: 'ernie-speed-8k', name: 'ERNIE Speed', provider: 'ernie', providerLabel: '百度文心', description: '极速版，免费使用', contextWindow: 8192, maxOutput: 4096, capabilities: ['chat','fast'], temperatureRange: [0,1], pricing: { input:0, output:0 }, badge: 'fast', available: false, notes: '需配置千帆 API Key' },
  { id: 'ernie-lite-8k', name: 'ERNIE Lite', provider: 'ernie', providerLabel: '百度文心', description: '轻量版，免费使用', contextWindow: 8192, maxOutput: 4096, capabilities: ['chat'], temperatureRange: [0,1], pricing: { input:0, output:0 }, available: false, notes: '需配置千帆 API Key' },
]

// ====================================================
// 科大讯飞星火 Spark（OpenAI 兼容）
// ====================================================
const SPARK_MODELS: ModelInfo[] = [
  { id: '4.0Ultra', name: '星火 4.0 Ultra', provider: 'spark', providerLabel: '科大讯飞星火', description: '星火旗舰，最强能力', contextWindow: 8192, maxOutput: 4096, capabilities: ['chat','reasoning','tool-use'], temperatureRange: [0,1], pricing: { input:3, output:3 }, badge: 'hot', available: false, notes: '需配置讯飞 API Key' },
  { id: 'generalv3.5', name: '星火 3.5', provider: 'spark', providerLabel: '科大讯飞星火', description: '3.5 版本，均衡选择', contextWindow: 8192, maxOutput: 4096, capabilities: ['chat','reasoning'], temperatureRange: [0,1], pricing: { input:1, output:1 }, available: false, notes: '需配置讯飞 API Key' },
  { id: 'generalv3', name: '星火 3.0', provider: 'spark', providerLabel: '科大讯飞星火', description: '3.0 版本，性价比高', contextWindow: 8192, maxOutput: 4096, capabilities: ['chat'], temperatureRange: [0,1], pricing: { input:0.5, output:0.5 }, available: false, notes: '需配置讯飞 API Key' },
  { id: 'lite', name: '星火 Lite', provider: 'spark', providerLabel: '科大讯飞星火', description: '轻量版，免费使用', contextWindow: 8192, maxOutput: 4096, capabilities: ['chat','fast'], temperatureRange: [0,1], pricing: { input:0, output:0 }, badge: 'fast', available: false, notes: '需配置讯飞 API Key' },
]

// ====================================================
// MiniMax（OpenAI 兼容）
// ====================================================
const MINIMAX_MODELS: ModelInfo[] = [
  { id: 'MiniMax-M3', name: 'MiniMax M3', provider: 'minimax', providerLabel: 'MiniMax', description: 'MiniMax M3 旗舰模型，百万上下文', contextWindow: 1000000, maxOutput: 16384, capabilities: ['chat','reasoning','coding','tool-use','long-context'], temperatureRange: [0,1], pricing: { input:1, output:1 }, badge: 'hot', available: true, notes: '需配置 MiniMax API Key' },
  { id: 'MiniMax-Text-01', name: 'MiniMax-Text-01', provider: 'minimax', providerLabel: 'MiniMax', description: '旗舰模型，超长上下文 1M', contextWindow: 1000000, maxOutput: 8192, capabilities: ['chat','reasoning','long-context'], temperatureRange: [0,1], pricing: { input:1, output:1 }, available: true, notes: '需配置 MiniMax API Key' },
  { id: 'abab6.5s-chat', name: 'ABAB 6.5s', provider: 'minimax', providerLabel: 'MiniMax', description: '高效版，速度快', contextWindow: 245760, maxOutput: 8192, capabilities: ['chat','fast'], temperatureRange: [0,1], pricing: { input:0.35, output:0.35 }, badge: 'fast', available: true, notes: '需配置 MiniMax API Key' },
  { id: 'abab6.5-chat', name: 'ABAB 6.5', provider: 'minimax', providerLabel: 'MiniMax', description: '6.5 版本，均衡选择', contextWindow: 245760, maxOutput: 8192, capabilities: ['chat','reasoning'], temperatureRange: [0,1], pricing: { input:1.5, output:1.5 }, available: true, notes: '需配置 MiniMax API Key' },
]

// ====================================================
// 百川智能 Baichuan（OpenAI 兼容）
// ====================================================
const BAICHUAN_MODELS: ModelInfo[] = [
  { id: 'Baichuan4-Turbo', name: 'Baichuan4 Turbo', provider: 'baichuan', providerLabel: '百川智能', description: '百川旗舰 Turbo 版，极速响应', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat','reasoning','coding'], temperatureRange: [0,1], pricing: { input:1, output:1 }, badge: 'hot', available: false, notes: '需配置百川 API Key' },
  { id: 'Baichuan4-Air', name: 'Baichuan4 Air', provider: 'baichuan', providerLabel: '百川智能', description: '轻量版，高性价比', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat'], temperatureRange: [0,1], pricing: { input:0.2, output:0.2 }, badge: 'fast', available: false, notes: '需配置百川 API Key' },
  { id: 'Baichuan3-Turbo', name: 'Baichuan3 Turbo', provider: 'baichuan', providerLabel: '百川智能', description: '3 代 Turbo 版', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat'], temperatureRange: [0,1], pricing: { input:0.5, output:0.5 }, available: false, notes: '需配置百川 API Key' },
]

// ====================================================
// 零一万物 Yi / 01.AI（OpenAI 兼容）
// ====================================================
const YI_MODELS: ModelInfo[] = [
  { id: 'yi-large', name: 'Yi Large', provider: 'yi', providerLabel: '零一万物', description: '旗舰模型，综合能力强', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat','reasoning','coding'], temperatureRange: [0,1], pricing: { input:2.8, output:2.8 }, badge: 'hot', available: false, notes: '需配置零一万物 API Key' },
  { id: 'yi-large-turbo', name: 'Yi Large Turbo', provider: 'yi', providerLabel: '零一万物', description: '旗舰 Turbo 版，速度更快', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat','fast'], temperatureRange: [0,1], pricing: { input:1.4, output:1.4 }, badge: 'fast', available: false, notes: '需配置零一万物 API Key' },
  { id: 'yi-medium', name: 'Yi Medium', provider: 'yi', providerLabel: '零一万物', description: '均衡选择，性价比高', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat'], temperatureRange: [0,1], pricing: { input:0.5, output:0.5 }, available: false, notes: '需配置零一万物 API Key' },
  { id: 'yi-spark', name: 'Yi Spark', provider: 'yi', providerLabel: '零一万物', description: '轻量版，免费使用', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat','fast'], temperatureRange: [0,1], pricing: { input:0, output:0 }, badge: 'fast', available: false, notes: '需配置零一万物 API Key' },
]

// ====================================================
// 腾讯混元 Hunyuan（OpenAI 兼容）
// ====================================================
const HUNYUAN_MODELS: ModelInfo[] = [
  { id: 'hunyuan-pro', name: '混元 Pro', provider: 'hunyuan', providerLabel: '腾讯混元', description: '旗舰模型，最强能力', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat','reasoning','tool-use'], temperatureRange: [0,1], pricing: { input:1.4, output:1.4 }, badge: 'hot', available: false, notes: '需配置腾讯云 API Key' },
  { id: 'hunyuan-standard', name: '混元 Standard', provider: 'hunyuan', providerLabel: '腾讯混元', description: '标准版，均衡选择', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat'], temperatureRange: [0,1], pricing: { input:0.5, output:0.5 }, available: false, notes: '需配置腾讯云 API Key' },
  { id: 'hunyuan-standard-256K', name: '混元 Standard 256K', provider: 'hunyuan', providerLabel: '腾讯混元', description: '256K 长上下文', contextWindow: 262144, maxOutput: 4096, capabilities: ['chat','long-context'], temperatureRange: [0,1], pricing: { input:0.5, output:0.5 }, available: false, notes: '需配置腾讯云 API Key' },
  { id: 'hunyuan-lite', name: '混元 Lite', provider: 'hunyuan', providerLabel: '腾讯混元', description: '轻量版，免费使用', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat','fast'], temperatureRange: [0,1], pricing: { input:0, output:0 }, badge: 'fast', available: false, notes: '需配置腾讯云 API Key' },
]

// ====================================================
// 字节豆包 Doubao / 火山引擎（OpenAI 兼容）
// ====================================================
const DOUBAO_MODELS: ModelInfo[] = [
  { id: 'doubao-1.5-pro-32k', name: 'Doubao 1.5 Pro', provider: 'doubao', providerLabel: '字节豆包', description: '豆包 1.5 旗舰，综合能力强', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat','reasoning','coding'], temperatureRange: [0,1], pricing: { input:0.8, output:2 }, badge: 'hot', available: false, notes: '需配置火山引擎 API Key' },
  { id: 'doubao-pro-32k', name: 'Doubao Pro 32K', provider: 'doubao', providerLabel: '字节豆包', description: 'Pro 32K 上下文', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat','reasoning'], temperatureRange: [0,1], pricing: { input:0.5, output:1.5 }, available: false, notes: '需配置火山引擎 API Key' },
  { id: 'doubao-pro-4k', name: 'Doubao Pro 4K', provider: 'doubao', providerLabel: '字节豆包', description: 'Pro 4K，短文本高效', contextWindow: 4096, maxOutput: 4096, capabilities: ['chat','fast'], temperatureRange: [0,1], pricing: { input:0.1, output:0.3 }, badge: 'fast', available: false, notes: '需配置火山引擎 API Key' },
  { id: 'doubao-lite-32k', name: 'Doubao Lite 32K', provider: 'doubao', providerLabel: '字节豆包', description: 'Lite 轻量版，极低成本', contextWindow: 32768, maxOutput: 4096, capabilities: ['chat'], temperatureRange: [0,1], pricing: { input:0.05, output:0.1 }, badge: 'fast', available: false, notes: '需配置火山引擎 API Key' },
]

// ====================================================
// DeepSeek（OpenAI 兼容）
// ====================================================
const DEEPSEEK_MODELS: ModelInfo[] = [
  { id: 'deepseek-chat', name: 'DeepSeek V3', provider: 'deepseek', providerLabel: 'DeepSeek', description: '开源旗舰，编码与数学能力强，价格极低', contextWindow: 64000, maxOutput: 8192, capabilities: ['chat','reasoning','coding'], temperatureRange: [0,2], pricing: { input:0.14, output:0.28 }, badge: 'hot', available: false, notes: '需配置 DeepSeek API Key' },
  { id: 'deepseek-reasoner', name: 'DeepSeek R1', provider: 'deepseek', providerLabel: 'DeepSeek', description: '深度推理模型，对标 o1，开源', contextWindow: 64000, maxOutput: 8192, capabilities: ['chat','reasoning'], temperatureRange: [0,2], pricing: { input:0.55, output:2.19 }, badge: 'reasoning', available: false, notes: '需配置 DeepSeek API Key' },
]

// ====================================================
// 海外厂商（OpenAI / Anthropic / Google / Meta / Mistral）
// ====================================================
const OVERSEAS_MODELS: ModelInfo[] = [
  { id: 'gpt-4o', name: 'GPT-4o', provider: 'openai', providerLabel: 'OpenAI', description: '多模态旗舰，文本/图像/音频统一', contextWindow: 128000, maxOutput: 16384, capabilities: ['chat','vision','reasoning','tool-use'], temperatureRange: [0,2], pricing: { input:2.5, output:10 }, badge: 'hot', available: false, notes: '需配置 OpenAI API Key' },
  { id: 'gpt-4o-mini', name: 'GPT-4o mini', provider: 'openai', providerLabel: 'OpenAI', description: '轻量高效，性价比高', contextWindow: 128000, maxOutput: 16384, capabilities: ['chat','vision','fast'], temperatureRange: [0,2], pricing: { input:0.15, output:0.6 }, badge: 'fast', available: false, notes: '需配置 OpenAI API Key' },
  { id: 'o1', name: 'o1', provider: 'openai', providerLabel: 'OpenAI', description: '深度推理，擅长数学/科学/编程', contextWindow: 200000, maxOutput: 100000, capabilities: ['chat','reasoning','coding'], temperatureRange: [1,1], pricing: { input:15, output:60 }, badge: 'reasoning', available: false, notes: '需配置 OpenAI API Key' },
  { id: 'claude-3-5-sonnet', name: 'Claude 3.5 Sonnet', provider: 'anthropic', providerLabel: 'Anthropic', description: '卓越编码与推理，长文档分析强', contextWindow: 200000, maxOutput: 8192, capabilities: ['chat','reasoning','coding','vision'], temperatureRange: [0,1], pricing: { input:3, output:15 }, badge: 'hot', available: false, notes: '需配置 Anthropic API Key' },
  { id: 'claude-3-5-haiku', name: 'Claude 3.5 Haiku', provider: 'anthropic', providerLabel: 'Anthropic', description: '快速响应，高性价比', contextWindow: 200000, maxOutput: 8192, capabilities: ['chat','fast'], temperatureRange: [0,1], pricing: { input:0.8, output:4 }, badge: 'fast', available: false, notes: '需配置 Anthropic API Key' },
  { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', provider: 'google', providerLabel: 'Google', description: '原生多模态，超长上下文，速度快', contextWindow: 1000000, maxOutput: 8192, capabilities: ['chat','vision','fast','long-context'], temperatureRange: [0,2], pricing: { input:0.1, output:0.4 }, badge: 'new', available: false, notes: '需配置 Google API Key' },
  { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', provider: 'google', providerLabel: 'Google', description: '最强推理，2M 超长上下文', contextWindow: 2000000, maxOutput: 8192, capabilities: ['chat','reasoning','vision','long-context'], temperatureRange: [0,2], pricing: { input:1.25, output:5 }, available: false, notes: '需配置 Google API Key' },
  { id: 'llama-3.3-70b', name: 'Llama 3.3 70B', provider: 'meta', providerLabel: 'Meta', description: '开源大模型，可本地部署', contextWindow: 128000, maxOutput: 4096, capabilities: ['chat','reasoning'], temperatureRange: [0,2], pricing: { input:0.59, output:0.79 }, available: false, notes: '需配置推理服务端点' },
  { id: 'mistral-large', name: 'Mistral Large', provider: 'mistral', providerLabel: 'Mistral AI', description: '欧洲旗舰，多语言能力强', contextWindow: 128000, maxOutput: 8192, capabilities: ['chat','reasoning','coding'], temperatureRange: [0,1], pricing: { input:2, output:6 }, available: false, notes: '需配置 Mistral API Key' },
]

export const ALL_MODELS: ModelInfo[] = [
  ...GLM_MODELS,
  ...QWEN_MODELS,
  ...MOONSHOT_MODELS,
  ...ERNIE_MODELS,
  ...SPARK_MODELS,
  ...MINIMAX_MODELS,
  ...BAICHUAN_MODELS,
  ...YI_MODELS,
  ...HUNYUAN_MODELS,
  ...DOUBAO_MODELS,
  ...DEEPSEEK_MODELS,
  ...OVERSEAS_MODELS,
]

export const AVAILABLE_MODELS = ALL_MODELS.filter((m) => m.available)

export const PROVIDERS: Array<{
  key: ModelProvider
  label: string
  available: boolean
  isDomestic: boolean
  docsUrl: string
  docsLabel: string
  defaultBaseUrl: string
  envVar?: string
}> = [
  // 国产厂商
  { key: 'zai', label: '智谱 Z.AI', available: true, isDomestic: true, docsUrl: 'https://open.bigmodel.cn/userapi', docsLabel: 'open.bigmodel.cn', defaultBaseUrl: 'https://api.z.ai/v1' },
  { key: 'qwen', label: '阿里通义千问', available: false, isDomestic: true, docsUrl: 'https://dashscope.console.aliyun.com/apiKey', docsLabel: 'dashscope.console.aliyun.com', defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', envVar: 'DASHSCOPE_API_KEY' },
  { key: 'moonshot', label: '月之暗面 Kimi', available: false, isDomestic: true, docsUrl: 'https://platform.moonshot.cn/console/api-keys', docsLabel: 'platform.moonshot.cn', defaultBaseUrl: 'https://api.moonshot.cn/v1', envVar: 'MOONSHOT_API_KEY' },
  { key: 'ernie', label: '百度文心', available: false, isDomestic: true, docsUrl: 'https://console.bce.baidu.com/qianfan/ais/console/applicationConsole/application', docsLabel: 'console.bce.baidu.com', defaultBaseUrl: 'https://qianfan.baidubce.com/v2', envVar: 'QIANFAN_API_KEY' },
  { key: 'spark', label: '科大讯飞星火', available: false, isDomestic: true, docsUrl: 'https://console.xfyun.cn/services/bm4', docsLabel: 'console.xfyun.cn', defaultBaseUrl: 'https://spark-api-open.xf-yun.com/v1', envVar: 'SPARK_API_KEY' },
  { key: 'minimax', label: 'MiniMax', available: false, isDomestic: true, docsUrl: 'https://platform.minimaxi.com/user-center/basic-information/interface-key', docsLabel: 'platform.minimaxi.com', defaultBaseUrl: 'https://api.minimax.io/v1', envVar: 'MINIMAX_API_KEY' },
  { key: 'baichuan', label: '百川智能', available: false, isDomestic: true, docsUrl: 'https://platform.baichuan-ai.com/console/apikey', docsLabel: 'platform.baichuan-ai.com', defaultBaseUrl: 'https://api.baichuan-ai.com/v1', envVar: 'BAICHUAN_API_KEY' },
  { key: 'yi', label: '零一万物', available: false, isDomestic: true, docsUrl: 'https://platform.lingyiwanwu.com/apikeys', docsLabel: 'platform.lingyiwanwu.com', defaultBaseUrl: 'https://api.lingyiwanwu.com/v1', envVar: 'YI_API_KEY' },
  { key: 'hunyuan', label: '腾讯混元', available: false, isDomestic: true, docsUrl: 'https://console.cloud.tencent.com/hunyuan/api-key', docsLabel: 'console.cloud.tencent.com', defaultBaseUrl: 'https://api.hunyuan.cloud.tencent.com/v1', envVar: 'HUNYUAN_API_KEY' },
  { key: 'doubao', label: '字节豆包', available: false, isDomestic: true, docsUrl: 'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey', docsLabel: 'console.volcengine.com', defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3', envVar: 'ARK_API_KEY' },
  { key: 'deepseek', label: 'DeepSeek', available: false, isDomestic: true, docsUrl: 'https://platform.deepseek.com/api_keys', docsLabel: 'platform.deepseek.com', defaultBaseUrl: 'https://api.deepseek.com', envVar: 'DEEPSEEK_API_KEY' },
  // 海外厂商
  { key: 'openai', label: 'OpenAI', available: false, isDomestic: false, docsUrl: 'https://platform.openai.com/api-keys', docsLabel: 'platform.openai.com', defaultBaseUrl: 'https://api.openai.com/v1', envVar: 'OPENAI_API_KEY' },
  { key: 'anthropic', label: 'Anthropic', available: false, isDomestic: false, docsUrl: 'https://console.anthropic.com/settings/keys', docsLabel: 'console.anthropic.com', defaultBaseUrl: 'https://api.anthropic.com', envVar: 'ANTHROPIC_API_KEY' },
  { key: 'google', label: 'Google', available: false, isDomestic: false, docsUrl: 'https://aistudio.google.com/apikey', docsLabel: 'aistudio.google.com', defaultBaseUrl: 'https://generativelanguage.googleapis.com', envVar: 'GOOGLE_API_KEY' },
  { key: 'mistral', label: 'Mistral AI', available: false, isDomestic: false, docsUrl: 'https://console.mistral.ai/api-keys', docsLabel: 'console.mistral.ai', defaultBaseUrl: 'https://api.mistral.ai/v1', envVar: 'MISTRAL_API_KEY' },
]

export function getModelInfo(modelId: string): ModelInfo | undefined {
  return ALL_MODELS.find((m) => m.id === modelId)
}

export function getModelsByProvider(provider: ModelProvider): ModelInfo[] {
  return ALL_MODELS.filter((m) => m.provider === provider)
}

export const BADGE_STYLES: Record<string, { label: string; className: string }> = {
  new: { label: 'NEW', className: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
  hot: { label: '热门', className: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
  fast: { label: '极速', className: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400' },
  reasoning: { label: '推理', className: 'bg-violet-500/15 text-violet-600 dark:text-violet-400' },
  vision: { label: '视觉', className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
}

export function formatPricing(p: { input: number; output: number }): string {
  if (p.input === 0 && p.output === 0) return '免费'
  return `¥${p.input}/¥${p.output} per M`
}

// ====================================================
// 价格查询工具函数（DB 优先 + 硬编码回退）
// 统一单位：元（CNY）/ 百万 token
// models.ts 中的硬编码价格为美元，回退时 × 7.2 转换为元
// ModelPricing 表直接存元
// ====================================================

// 美元 → 元汇率（简化固定汇率）
const USD_TO_CNY = 7.2

// 统一价格结构（单位：元 / 百万 token）
export interface ModelPricingInfo {
  input: number
  output: number
  currency: string
  source: 'db' | 'builtin' // 价格来源：DB 自定义 / 内置硬编码
}

// 查询单个模型价格：先查 DB ModelPricing 表，没有则回退到 ALL_MODELS 硬编码价格（× 7.2 转元）
export async function getModelPricing(modelKey: string): Promise<ModelPricingInfo | null> {
  try {
    const { db } = await import('@/lib/db')
    const record = await db.modelPricing.findUnique({ where: { modelKey } })
    if (record && record.enabled) {
      return {
        input: record.inputPrice,
        output: record.outputPrice,
        currency: record.currency || 'CNY',
        source: 'db',
      }
    }
  } catch {
    // DB 查询失败（如未迁移），静默回退到硬编码
  }

  // 回退到硬编码价格（美元 × 7.2 转元）
  const info = getModelInfo(modelKey)
  if (info) {
    return {
      input: Math.round(info.pricing.input * USD_TO_CNY * 1000) / 1000,
      output: Math.round(info.pricing.output * USD_TO_CNY * 1000) / 1000,
      currency: 'CNY',
      source: 'builtin',
    }
  }

  // 自定义模型：尝试从 CustomProvider 的 models JSON 中提取价格
  try {
    const { db } = await import('@/lib/db')
    const { parseCustomModel } = await import('@/lib/llm')
    const parsed = parseCustomModel(modelKey)
    if (parsed) {
      const cp = await db.customProvider.findUnique({ where: { id: parsed.providerId } })
      if (cp) {
        const models = JSON.parse(cp.models || '[]') as Array<{
          id: string; name: string; inputPrice?: number; outputPrice?: number
        }>
        const model = models.find((m) => m.id === parsed.modelId)
        if (model && (model.inputPrice !== undefined || model.outputPrice !== undefined)) {
          return {
            input: model.inputPrice ?? 0,
            output: model.outputPrice ?? 0,
            currency: 'CNY',
            source: 'db',
          }
        }
      }
    }
  } catch {
    // 静默失败
  }

  return null
}

// 获取所有模型价格（DB 优先 + 硬编码回退），返回 Map<modelKey, { input, output }>
export async function getAllModelPricings(): Promise<Map<string, { input: number; output: number }>> {
  const result = new Map<string, { input: number; output: number }>()

  // 1. 先填充所有硬编码模型价格（美元 × 7.2 转元）
  for (const m of ALL_MODELS) {
    result.set(m.id, {
      input: Math.round(m.pricing.input * USD_TO_CNY * 1000) / 1000,
      output: Math.round(m.pricing.output * USD_TO_CNY * 1000) / 1000,
    })
  }

  // 2. 用 DB 中的自定义价格覆盖（DB 优先）
  try {
    const { db } = await import('@/lib/db')
    const records = await db.modelPricing.findMany({ where: { enabled: true } })
    for (const r of records) {
      result.set(r.modelKey, { input: r.inputPrice, output: r.outputPrice })
    }

    // 3. 自定义服务商模型价格
    const providers = await db.customProvider.findMany({ where: { enabled: true } })
    for (const cp of providers) {
      const models = JSON.parse(cp.models || '[]') as Array<{
        id: string; name: string; inputPrice?: number; outputPrice?: number
      }>
      for (const m of models) {
        if (m.inputPrice !== undefined || m.outputPrice !== undefined) {
          const modelKey = `custom:${cp.id}:${m.id}`
          result.set(modelKey, {
            input: m.inputPrice ?? 0,
            output: m.outputPrice ?? 0,
          })
        }
      }
    }
  } catch {
    // DB 查询失败，仅返回硬编码价格
  }

  return result
}

// 计算单次运行成本（元）
// inputTokens / outputTokens 单位：个；inputPrice / outputPrice 单位：元/百万 token
export function calculateCost(
  inputTokens: number,
  outputTokens: number,
  inputPrice: number,
  outputPrice: number
): number {
  return (inputTokens / 1_000_000) * inputPrice + (outputTokens / 1_000_000) * outputPrice
}

export function formatContextWindow(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1)}M`
  if (n >= 1000) return `${Math.round(n / 1000)}K`
  return String(n)
}
