'use client'

import { ShellLayout } from '@/components/app/shell-layout'

export default function WorkflowsPage() {
  return (
    <ShellLayout>
      <div className="flex items-center justify-center h-full">
        <p className="text-sm text-muted-foreground">请从左侧导航选择编辑器或执行历史</p>
      </div>
    </ShellLayout>
  )
}
