import { create } from 'zustand'

export type ViewKey =
  | 'dashboard'
  | 'agents'
  | 'chat'
  | 'feed'
  | 'tasks'
  | 'usage'
  | 'templates'
  | 'workflows'
  | 'compare'
  | 'memory'
  | 'skills'
  | 'platform'
  | 'settings'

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
