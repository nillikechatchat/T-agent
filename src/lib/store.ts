import { create } from 'zustand'
import type { ChatAuthorizationMode } from '@/lib/chat-execution-policy'
import {
  buildViewDeepLink,
  readConversationDeepLink,
  readDeepLinkView,
} from '@/lib/workspace-deep-links'

export type ViewKey =
  | 'dashboard'
  | 'agents'
  | 'chat'
  | 'tasks'
  | 'personal'    // Personal Agent 工作台（简报、长期目标与主动推进）
  | 'workflows'
  | 'skills'      // 合并原 templates（技能市场 + 模板）
  | 'knowledge'   // 知识库（文档管理 + 智能体调用）
  | 'workspace'   // 工作空间（文件预览编辑）
  | 'memory'      // 记忆与做梦管理
  | 'analytics'   // 用量分析与成本统计（原 feed 已拆出为独立菜单）
  | 'feed'        // 最新动态（AI 资讯与论文追踪，从 analytics 拆出）
  | 'settings'    // 合并原 platform（系统设置 + 平台配置）
  | 'users'       // 用户管理（账号与权限管理）
  | 'billing'     // 管理员计费流水
  | 'plans'       // 用户侧套餐与用量（试用 / 升级入口）

export type CollabMode = ChatAuthorizationMode

const VIEW_KEYS: ViewKey[] = [
  'dashboard',
  'agents',
  'chat',
  'tasks',
  'personal',
  'workflows',
  'skills',
  'knowledge',
  'workspace',
  'memory',
  'analytics',
  'feed',
  'settings',
  'users',
  'billing',
  'plans',
]

/** 支持 ?view=settings 这类深链（旧路由重定向后落到正确视图） */
function resolveViewFromSearch(search: string): ViewKey {
  try {
    const requested = readDeepLinkView(search)
    if (isViewKey(requested)) return requested
  } catch {
    // 解析失败时回退默认视图
  }
  return 'dashboard'
}

function resolveInitialView(): ViewKey {
  if (typeof window === 'undefined') return 'dashboard'
  return resolveViewFromSearch(window.location.search)
}

const LAST_CONVERSATION_KEY = 'tagent:chat:last-conversation-id'

function readLastConversationId(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(LAST_CONVERSATION_KEY) || null
  } catch {
    return null
  }
}

export function rememberConversationId(id: string | null): void {
  if (typeof window === 'undefined') return
  try {
    if (id) window.localStorage.setItem(LAST_CONVERSATION_KEY, id)
    else window.localStorage.removeItem(LAST_CONVERSATION_KEY)
  } catch {
    // 忽略本地存储不可用
  }
}

function resolveInitialConversationId(): string | null {
  if (typeof window === 'undefined') return null
  return readConversationDeepLink(window.location.search) ?? readLastConversationId()
}

export function isViewKey(value: string | null): value is ViewKey {
  return value !== null && (VIEW_KEYS as string[]).includes(value)
}

interface AppState {
  view: ViewKey
  setView: (v: ViewKey) => void
  selectedAgentId: string | null
  setSelectedAgentId: (id: string | null) => void
  selectedConversationId: string | null
  setSelectedConversationId: (id: string | null) => void
  // Personal Agent / 其他视图跳转聊天时携带的一次性提示词
  pendingChatPrompt: string | null
  setPendingChatPrompt: (prompt: string | null) => void
  // Agent detail side panel
  detailAgentId: string | null
  setDetailAgentId: (id: string | null) => void
  sidebarCollapsed: boolean
  toggleSidebar: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
  mobileSidebarOpen: boolean
  setMobileSidebarOpen: (b: boolean) => void
  commandOpen: boolean
  setCommandOpen: (b: boolean) => void
  // Onboarding
  onboardingCompleted: boolean
  setOnboardingCompleted: (v: boolean) => void
  onboardingStep: number
  setOnboardingStep: (s: number) => void
  activationGuideDismissed: boolean
  setActivationGuideDismissed: (v: boolean) => void
  // Collab mode
  collabMode: CollabMode
  setCollabMode: (m: CollabMode) => void
  // Observability
  activeTraceId: string | null
  setActiveTraceId: (id: string | null) => void
}

export const useAppStore = create<AppState>((set) => ({
  view: resolveInitialView(),
  setView: (view) => {
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href)
        url.search = buildViewDeepLink(url.search, view)
        window.history.pushState({ view }, '', url.toString())
      } catch {
        // 地址栏不可写时仍完成视图切换
      }
    }
    set({ view, mobileSidebarOpen: false })
  },
  selectedAgentId: null,
  setSelectedAgentId: (id) => set({ selectedAgentId: id }),
  selectedConversationId: resolveInitialConversationId(),
  setSelectedConversationId: (id) => set({ selectedConversationId: id }),
  pendingChatPrompt: null,
  setPendingChatPrompt: (prompt) => set({ pendingChatPrompt: prompt }),
  detailAgentId: null,
  setDetailAgentId: (id) => set({ detailAgentId: id }),
  sidebarCollapsed: false,
  toggleSidebar: () =>
    set((s) => {
      const collapsed = !s.sidebarCollapsed
      if (typeof window !== 'undefined') localStorage.setItem('sidebar-collapsed', String(collapsed))
      return { sidebarCollapsed: collapsed }
    }),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  mobileSidebarOpen: false,
  setMobileSidebarOpen: (b) => set({ mobileSidebarOpen: b }),
  commandOpen: false,
  setCommandOpen: (b) => set({ commandOpen: b }),
  // Onboarding
  onboardingCompleted: typeof window !== 'undefined' ? localStorage.getItem('onboarding-completed') === 'true' : true,
  setOnboardingCompleted: (v) => {
    if (typeof window !== 'undefined') localStorage.setItem('onboarding-completed', String(v))
    set({ onboardingCompleted: v })
  },
  onboardingStep: 0,
  setOnboardingStep: (s) => set({ onboardingStep: s }),
  activationGuideDismissed:
    typeof window !== 'undefined' && localStorage.getItem('activation-guide-dismissed') === 'true',
  setActivationGuideDismissed: (v) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('activation-guide-dismissed', String(v))
    }
    set({ activationGuideDismissed: v })
  },
  // Collab mode
  collabMode: 'on_exception',
  setCollabMode: (m) => set({ collabMode: m }),
  // Observability
  activeTraceId: null,
  setActiveTraceId: (id) => set({ activeTraceId: id }),
}))

function syncViewFromLocation() {
  if (typeof window === 'undefined') return
  const conversationId = readConversationDeepLink(window.location.search)
  const current = useAppStore.getState().selectedConversationId
  useAppStore.setState({
    view: resolveViewFromSearch(window.location.search),
    mobileSidebarOpen: false,
    selectedConversationId: conversationId ?? current ?? readLastConversationId(),
  })
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', syncViewFromLocation)
}
