import { create } from 'zustand'

export type ViewKey =
  | 'dashboard'
  | 'agents'
  | 'chat'
  | 'tasks'
  | 'workflows'
  | 'skills'      // 合并原 templates（技能市场 + 模板）
  | 'knowledge'   // 知识库（文档管理 + 智能体调用）
  | 'workspace'   // 工作空间（文件预览编辑）
  | 'memory'      // 记忆与做梦管理
  | 'analytics'   // 用量分析与成本统计（原 feed 已拆出为独立菜单）
  | 'feed'        // 最新动态（AI 资讯与论文追踪，从 analytics 拆出）
  | 'settings'    // 合并原 platform（系统设置 + 平台配置）
  | 'users'       // 用户管理（账号与权限管理）

interface AppState {
  view: ViewKey
  setView: (v: ViewKey) => void
  selectedAgentId: string | null
  setSelectedAgentId: (id: string | null) => void
  selectedConversationId: string | null
  setSelectedConversationId: (id: string | null) => void
  // Agent detail side panel
  detailAgentId: string | null
  setDetailAgentId: (id: string | null) => void
  sidebarCollapsed: boolean
  toggleSidebar: () => void
  mobileSidebarOpen: boolean
  setMobileSidebarOpen: (b: boolean) => void
  commandOpen: boolean
  setCommandOpen: (b: boolean) => void
}

export const useAppStore = create<AppState>((set) => ({
  view: 'dashboard',
  setView: (view) => set({ view, mobileSidebarOpen: false }),
  selectedAgentId: null,
  setSelectedAgentId: (id) => set({ selectedAgentId: id }),
  selectedConversationId: null,
  setSelectedConversationId: (id) => set({ selectedConversationId: id }),
  detailAgentId: null,
  setDetailAgentId: (id) => set({ detailAgentId: id }),
  sidebarCollapsed: false,
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  mobileSidebarOpen: false,
  setMobileSidebarOpen: (b) => set({ mobileSidebarOpen: b }),
  commandOpen: false,
  setCommandOpen: (b) => set({ commandOpen: b }),
}))
