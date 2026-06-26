'use client'

// ====================================================
// 公共 Monaco 编辑器组件
// 供 workspace-view / knowledge-view 等复用
// - 自动跟随系统主题（vs-dark / light）
// - 支持只读、自定义高度、语法高亮
// ====================================================

import Editor from '@monaco-editor/react'
import { useTheme } from 'next-themes'

interface MonacoEditorProps {
  value: string
  onChange?: (v: string) => void
  language?: string
  readOnly?: boolean
  height?: string | number
}

export function MonacoEditor({
  value,
  onChange,
  language = 'plaintext',
  readOnly = false,
  height = '100%',
}: MonacoEditorProps) {
  const { theme } = useTheme()
  const isDark = theme === 'dark'

  return (
    <Editor
      height={height}
      language={language}
      value={value}
      theme={isDark ? 'vs-dark' : 'light'}
      onChange={(v) => onChange?.(v || '')}
      loading={
        <div className="flex h-full items-center justify-center bg-muted/20">
          <div className="flex flex-col items-center gap-2 text-muted-foreground">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <span className="text-sm">编辑器加载中...</span>
          </div>
        </div>
      }
      options={{
        minimap: { enabled: false },
        fontSize: 14,
        lineNumbers: 'on',
        scrollBeyondLastLine: false,
        wordWrap: 'on',
        tabSize: 2,
        automaticLayout: true,
        readOnly,
        fontFamily: 'JetBrains Mono, Fira Code, Consolas, monospace',
      }}
    />
  )
}

// 根据文件名获取 Monaco 语言标识
export function getMonacoLanguage(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase()
  const map: Record<string, string> = {
    'md': 'markdown', 'markdown': 'markdown',
    'ts': 'typescript', 'tsx': 'typescript',
    'js': 'javascript', 'jsx': 'javascript',
    'json': 'json', 'py': 'python', 'go': 'go',
    'rs': 'rust', 'sh': 'shell', 'bash': 'shell',
    'yml': 'yaml', 'yaml': 'yaml',
    'css': 'css', 'html': 'html', 'sql': 'sql',
  }
  return map[ext || ''] || 'plaintext'
}
