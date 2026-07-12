'use client'

import { cn } from '@/lib/utils'
import { getAgentTypeInfo } from '@/lib/agents'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { AgentList } from '@/components/chat/agent-list'
import { ConversationList } from '@/components/chat/conversation-list'
import { TYPE_ICON_MAP } from '@/components/chat/constants'
import { Bot, Plus, Loader2, Trash2, Settings } from 'lucide-react'
import type { Agent, Conversation, GroupConversation } from '@/components/chat/types'

export interface ChatDialogsProps {
  isMobile: boolean
  groupMode: boolean
  agents: Agent[]
  conversations: Conversation[]
  groupConversations: GroupConversation[]
  currentAgent: Agent | null
  loadingConvs: boolean
  // Mobile sheets
  mobileAgentOpen: boolean
  mobileConvOpen: boolean
  setMobileAgentOpen: (v: boolean) => void
  setMobileConvOpen: (v: boolean) => void
  // Single chat delete
  deleteConvId: string | null
  setDeleteConvId: (id: string | null) => void
  deleting: boolean
  handleConfirmDelete: () => void
  // Group chat delete
  deleteGroupConvId: string | null
  setDeleteGroupConvId: (id: string | null) => void
  deletingGroup: boolean
  handleConfirmDeleteGroup: () => void
  // Create group
  showCreateGroup: boolean
  setShowCreateGroup: (v: boolean) => void
  createGroupTitle: string
  setCreateGroupTitle: (v: string) => void
  createGroupDesc: string
  setCreateGroupDesc: (v: string) => void
  createGroupAgentIds: Set<string>
  toggleCreateGroupAgent: (id: string) => void
  creatingGroup: boolean
  handleCreateGroup: () => void
  // Manage group
  showManageGroup: boolean
  setShowManageGroup: (v: boolean) => void
  manageGroupTitle: string
  setManageGroupTitle: (v: string) => void
  manageGroupDesc: string
  setManageGroupDesc: (v: string) => void
  manageGroupAgentIds: Set<string>
  toggleManageGroupAgent: (id: string) => void
  updatingGroup: boolean
  handleUpdateGroup: () => void
  managingConvId: string | null
  handleOpenManageGroup: (conv: GroupConversation) => void
  // Navigation
  onSetView: (view: string) => void
  onAgentChange: (agent: Agent) => void
  onSelectGroupConversation: (id: string) => void
  onSelectConversation: (id: string) => void
  onNewConversation: () => Promise<string | undefined>
  onSelectAgent: (agent: Agent) => Promise<void>
  selectedAgentId: string | null
  selectedConversationId: string | null
  selectedGroupConvId: string | null
  loadingGroupConvs: boolean
}

export function ChatDialogs({
  isMobile,
  groupMode,
  agents,
  conversations,
  groupConversations,
  currentAgent,
  loadingConvs,
  mobileAgentOpen,
  mobileConvOpen,
  setMobileAgentOpen,
  setMobileConvOpen,
  deleteConvId,
  setDeleteConvId,
  deleting,
  handleConfirmDelete,
  deleteGroupConvId,
  setDeleteGroupConvId,
  deletingGroup,
  handleConfirmDeleteGroup,
  showCreateGroup,
  setShowCreateGroup,
  createGroupTitle,
  setCreateGroupTitle,
  createGroupDesc,
  setCreateGroupDesc,
  createGroupAgentIds,
  toggleCreateGroupAgent,
  creatingGroup,
  handleCreateGroup,
  showManageGroup,
  setShowManageGroup,
  manageGroupTitle,
  setManageGroupTitle,
  manageGroupDesc,
  setManageGroupDesc,
  manageGroupAgentIds,
  toggleManageGroupAgent,
  updatingGroup,
  handleUpdateGroup,
  managingConvId,
  handleOpenManageGroup,
  onSetView,
  onAgentChange,
  onSelectGroupConversation,
  onSelectConversation,
  onNewConversation,
  onSelectAgent,
  selectedAgentId,
  selectedConversationId,
  selectedGroupConvId,
  loadingGroupConvs,
}: ChatDialogsProps) {
  const agentChangeCallback = (agent: Agent) => onAgentChange(agent)
  const selectGroupCallback = (id: string) => onSelectGroupConversation(id)

  return (
    <>
      {/* ============ 移动端抽屉：智能体/群聊列表 ============ */}
      <Sheet open={isMobile && mobileAgentOpen} onOpenChange={setMobileAgentOpen}>
        <SheetContent side="left" className="w-[85%] max-w-xs p-0 flex flex-col">
          <AgentList
            agents={agents}
            currentAgentId={currentAgent?.id ?? ''}
            onAgentChange={agentChangeCallback as unknown as (id: string) => void}
            groupMode={groupMode}
            onModeChange={() => {}}
            groupConversations={groupConversations}
            loadingGroupConvs={loadingGroupConvs}
            selectedGroupConvId={selectedGroupConvId}
            onSelectGroupConversation={(id) => {
              selectGroupCallback(id)
              setMobileAgentOpen(false)
            }}
            onDeleteGroupConversation={setDeleteGroupConvId}
            onManageGroup={(conv) => {
              setMobileAgentOpen(false)
              handleOpenManageGroup(conv)
            }}
            onCreateGroup={() => {
              setMobileAgentOpen(false)
              setShowCreateGroup(true)
            }}
            onCreateAgent={() => {
              setMobileAgentOpen(false)
              onSetView('agents')
            }}
          />
        </SheetContent>
      </Sheet>

      {/* ============ 移动端抽屉：会话列表（仅单聊模式） ============ */}
      {!groupMode && (
        <Sheet open={isMobile && mobileConvOpen} onOpenChange={setMobileConvOpen}>
          <SheetContent side="left" className="w-[85%] max-w-xs p-0 flex flex-col">
            <ConversationList
              conversations={conversations}
              selectedId={selectedConversationId}
              onSelect={(id) => {
                onSelectConversation(id)
                setMobileConvOpen(false)
              }}
              onDelete={setDeleteConvId}
              onNew={onNewConversation}
              loading={loadingConvs}
              currentAgent={currentAgent!}
            />
          </SheetContent>
        </Sheet>
      )}

      {/* 删除单智能体会话确认 */}
      <AlertDialog open={!!deleteConvId} onOpenChange={(o) => !o && setDeleteConvId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该会话？</AlertDialogTitle>
            <AlertDialogDescription>
              会话中的全部消息将被永久删除，操作不可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleting ? '删除中…' : '确认删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 删除群聊确认 */}
      <AlertDialog open={!!deleteGroupConvId} onOpenChange={(o) => !o && setDeleteGroupConvId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除该群聊？</AlertDialogTitle>
            <AlertDialogDescription>
              群聊中的全部消息将被永久删除，操作不可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingGroup}>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeleteGroup}
              disabled={deletingGroup}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deletingGroup ? '删除中…' : '确认删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 新建群聊 Dialog */}
      <Dialog open={showCreateGroup} onOpenChange={setShowCreateGroup}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>新建群聊</DialogTitle>
            <DialogDescription>
              选择至少 2 个智能体参与群聊，每个智能体将依次回复你的消息
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="group-title">群聊标题</Label>
              <Input
                id="group-title"
                value={createGroupTitle}
                onChange={(e) => setCreateGroupTitle(e.target.value)}
                placeholder="留空将自动用智能体名拼接"
                maxLength={50}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="group-desc">群聊描述（可选）</Label>
              <Input
                id="group-desc"
                value={createGroupDesc}
                onChange={(e) => setCreateGroupDesc(e.target.value)}
                placeholder="例如：研究分析协作群"
                maxLength={100}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>参与智能体</Label>
                <span className={cn(
                  'text-[10px]',
                  createGroupAgentIds.size >= 2 ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'
                )}>
                  已选 {createGroupAgentIds.size} / 至少 2 个
                </span>
              </div>
              <ScrollArea className="h-64 rounded-lg border border-border">
                <div className="p-2 space-y-1">
                  {agents.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-8">暂无可用智能体</p>
                  ) : (
                    agents.map((a) => {
                      const info = getAgentTypeInfo(a.type)
                      const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                      const checked = createGroupAgentIds.has(a.id)
                      const disabled = a.status !== 'active'
                      return (
                        <label
                          key={a.id}
                          className={cn(
                            'flex items-center gap-2 rounded-md border px-2 py-1.5 cursor-pointer transition-colors',
                            checked ? 'border-violet-500 bg-violet-500/10' : 'border-transparent hover:bg-muted/60',
                            disabled && 'opacity-50 cursor-not-allowed'
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            disabled={disabled}
                            onCheckedChange={() => toggleCreateGroupAgent(a.id)}
                          />
                          <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded bg-gradient-to-br text-white', info.gradient)}>
                            <Icon className="h-3 w-3" />
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium truncate">{a.name}</p>
                            <p className="text-[10px] text-muted-foreground truncate">{a.description || info.description}</p>
                          </div>
                          <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal shrink-0">
                            {info.label}
                          </Badge>
                        </label>
                      )
                    })
                  )}
                </div>
              </ScrollArea>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreateGroup(false)} disabled={creatingGroup}>
              取消
            </Button>
            <Button
              onClick={handleCreateGroup}
              disabled={creatingGroup || createGroupAgentIds.size < 2}
              className="bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white"
            >
              {creatingGroup ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> 创建中…
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5 mr-1" /> 创建群聊
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 管理群聊 Dialog */}
      <Dialog open={showManageGroup} onOpenChange={setShowManageGroup}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>管理群聊</DialogTitle>
            <DialogDescription>
              修改标题、描述，或调整参与成员（至少保留 2 个）
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="manage-title">群聊标题</Label>
              <Input
                id="manage-title"
                value={manageGroupTitle}
                onChange={(e) => setManageGroupTitle(e.target.value)}
                maxLength={50}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manage-desc">群聊描述</Label>
              <Input
                id="manage-desc"
                value={manageGroupDesc}
                onChange={(e) => setManageGroupDesc(e.target.value)}
                maxLength={100}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>参与成员</Label>
                <span className={cn(
                  'text-[10px]',
                  manageGroupAgentIds.size >= 2 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                )}>
                  已选 {manageGroupAgentIds.size} / 至少 2 个
                </span>
              </div>
              <ScrollArea className="h-64 rounded-lg border border-border">
                <div className="p-2 space-y-1">
                  {agents.map((a) => {
                    const info = getAgentTypeInfo(a.type)
                    const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                    const checked = manageGroupAgentIds.has(a.id)
                    const disabled = a.status !== 'active'
                    return (
                      <label
                        key={a.id}
                        className={cn(
                          'flex items-center gap-2 rounded-md border px-2 py-1.5 cursor-pointer transition-colors',
                          checked ? 'border-violet-500 bg-violet-500/10' : 'border-transparent hover:bg-muted/60',
                          disabled && 'opacity-50 cursor-not-allowed'
                        )}
                      >
                        <Checkbox
                          checked={checked}
                          disabled={disabled}
                          onCheckedChange={() => toggleManageGroupAgent(a.id)}
                        />
                        <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded bg-gradient-to-br text-white', info.gradient)}>
                          <Icon className="h-3 w-3" />
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium truncate">{a.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">{a.description || info.description}</p>
                        </div>
                        <Badge variant="outline" className="h-4 text-[10px] px-1.5 font-normal shrink-0">
                          {info.label}
                        </Badge>
                      </label>
                    )
                  })}
                </div>
              </ScrollArea>
            </div>
          </div>
          <DialogFooter className="sm:justify-between">
            <Button
              variant="destructive"
              onClick={() => {
                if (managingConvId) {
                  setShowManageGroup(false)
                  setDeleteGroupConvId(managingConvId)
                }
              }}
              disabled={updatingGroup}
              className="sm:mr-auto"
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" />
              删除群聊
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setShowManageGroup(false)} disabled={updatingGroup}>
                取消
              </Button>
              <Button
                onClick={handleUpdateGroup}
                disabled={updatingGroup || manageGroupAgentIds.size < 2 || !manageGroupTitle.trim()}
                className="bg-gradient-to-br from-violet-500 to-purple-600 hover:from-violet-600 hover:to-purple-700 text-white"
              >
                {updatingGroup ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> 保存中…
                  </>
                ) : (
                  <>
                    <Settings className="h-3.5 w-3.5 mr-1" /> 保存
                  </>
                )}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
