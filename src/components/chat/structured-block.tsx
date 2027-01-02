'use client'

// 结构化代码块渲染：CSV/TSV 表格、HTML 安全预览。

import { useMemo, useState } from 'react'
import { CodeBlockToolbar } from './code-block-toolbar'
import { stripDangerousHtml } from '@/lib/render-safety'

const MAX_TABLE_ROWS = 200
const MAX_PREVIEW_LENGTH = 60_000
const MAX_JSON_PREVIEW_LENGTH = 80_000
const MAX_JSON_DEPTH = 8
const MAX_JSON_ITEMS = 300
const MAX_DIFF_LINES = 400

export interface JsonPreviewNode {
  kind: 'object' | 'array' | 'primitive'
  entries?: Array<{ key: string; value: JsonPreviewNode }>
  items?: JsonPreviewNode[]
  primitive?: string
  truncated?: boolean
}

/** 解析 JSON 为有界的可视化树；超深/超量/超长时只保留摘要，不阻塞主线程。 */
export function parseBoundedJson(
  text: string,
  maxDepth = MAX_JSON_DEPTH,
  maxItems = MAX_JSON_ITEMS,
): JsonPreviewNode | null {
  if (text.length > MAX_JSON_PREVIEW_LENGTH) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }

  const build = (value: unknown, depth: number): JsonPreviewNode => {
    if (value === null) return { kind: 'primitive', primitive: 'null' }
    if (typeof value !== 'object') {
      const rendered = typeof value === 'string' ? JSON.stringify(value) : String(value)
      return {
        kind: 'primitive',
        primitive: rendered.length > 200 ? `${rendered.slice(0, 200)}…` : rendered,
      }
    }
    if (depth >= maxDepth) return { kind: 'primitive', primitive: '…', truncated: true }
    if (Array.isArray(value)) {
      const items = value.slice(0, maxItems).map((item) => build(item, depth + 1))
      return { kind: 'array', items, truncated: value.length > maxItems }
    }
    const entries = Object.entries(value as Record<string, unknown>)
      .slice(0, maxItems)
      .map(([key, item]) => ({ key, value: build(item, depth + 1) }))
    return { kind: 'object', entries, truncated: entries.length < Object.keys(value).length }
  }
  return build(parsed, 0)
}

export interface DiffLine {
  type: 'add' | 'remove' | 'context' | 'hunk'
  text: string
}

/** 将 unified diff 转为有界行列表，保留 + / - / @@ 语义。 */
export function parseBoundedDiff(text: string): DiffLine[] | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (lines.length < 2) return null
  const hasMarker = lines.some((line) =>
    line.startsWith('+') && !line.startsWith('+++') ||
    line.startsWith('-') && !line.startsWith('---') ||
    line.startsWith('@@'),
  )
  if (!hasMarker) return null
  return lines.slice(0, MAX_DIFF_LINES).map((line) => {
    if (line.startsWith('+++') || line.startsWith('---')) return { type: 'hunk', text: line }
    if (line.startsWith('@@')) return { type: 'hunk', text: line }
    if (line.startsWith('+')) return { type: 'add', text: line.slice(1) }
    if (line.startsWith('-')) return { type: 'remove', text: line.slice(1) }
    return { type: 'context', text: line.startsWith(' ') ? line.slice(1) : line }
  })
}

function JsonTreeNode({ node, label }: { node: JsonPreviewNode; label?: string }) {
  if (node.kind === 'primitive') {
    return (
      <div className="flex gap-1.5 py-0.5 font-mono text-[11px]">
        {label !== undefined && <span className="text-sky-700 dark:text-sky-300">"{label}":</span>}
        <span className={node.truncated ? 'text-muted-foreground italic' : 'text-emerald-700 dark:text-emerald-300'}>
          {node.primitive}
        </span>
      </div>
    )
  }
  const isArray = node.kind === 'array'
  const children = isArray
    ? (node.items ?? []).map((item, index) => ({ key: String(index), value: item }))
    : (node.entries ?? [])
  return (
    <div className="pl-3 border-l border-border/60">
      {label !== undefined && (
        <div className="font-mono text-[11px] text-sky-700 dark:text-sky-300">"{label}":</div>
      )}
      <div className="text-[10px] text-muted-foreground">
        {isArray ? `数组 · ${children.length} 项` : `对象 · ${children.length} 键`}
        {node.truncated && '（已截断）'}
      </div>
      {children.map(({ key, value }) => (
        <JsonTreeNode key={key} node={value} label={isArray ? undefined : key} />
      ))}
    </div>
  )
}

/** 轻量 CSV 解析：支持引号包裹、转义双引号与引号内换行。 */
export function parseCsv(text: string, delimiter = ','): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  const input = text.replace(/\r\n?/g, '\n')
  for (let index = 0; index < input.length; index++) {
    const char = input[index]
    if (inQuotes) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"'
          index++
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
      continue
    }
    if (char === '"') {
      inQuotes = true
    } else if (char === delimiter) {
      row.push(field)
      field = ''
    } else if (char === '\n') {
      row.push(field)
      if (row.some((cell) => cell.length > 0)) rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }
  row.push(field)
  if (row.some((cell) => cell.length > 0)) rows.push(row)
  return rows
}

export function CsvTableBlock({
  code,
  language,
  agentId,
}: {
  code: string
  language: string
  agentId?: string | null
}) {
  const rows = useMemo(() => parseCsv(code, language === 'tsv' ? '\t' : ','), [code, language])
  if (rows.length < 2 || rows[0].length < 2) {
    return null
  }
  const [header, ...body] = rows
  const visible = body.slice(0, MAX_TABLE_ROWS)
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border/50">
      <CodeBlockToolbar code={code} language={language} agentId={agentId} />
      <div className="max-h-80 overflow-auto">
        <table className="w-full border-collapse text-[11px]">
          <thead className="sticky top-0 bg-muted/80 backdrop-blur">
            <tr>
              {header.map((cell, index) => (
                <th key={index} className="border-b border-border px-2 py-1 text-left font-semibold">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, rowIndex) => (
              <tr key={rowIndex} className="odd:bg-muted/20">
                {header.map((_, cellIndex) => (
                  <td key={cellIndex} className="border-b border-border/60 px-2 py-1">
                    {row[cellIndex] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {body.length > MAX_TABLE_ROWS && (
        <div className="border-t border-border/50 px-2 py-1 text-[10px] text-muted-foreground">
          仅显示前 {MAX_TABLE_ROWS} 行，共 {body.length} 行
        </div>
      )}
    </div>
  )
}

export function HtmlPreviewBlock({
  code,
}: {
  code: string
  language: string
  agentId?: string | null
}) {
  const [showPreview, setShowPreview] = useState(false)
  const safeHtml = useMemo(
    () => stripDangerousHtml(code).slice(0, MAX_PREVIEW_LENGTH),
    [code]
  )
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border/50">
      <div className="flex items-center gap-1 border-b border-border/50 bg-muted/50 px-2 py-1">
        <span className="mr-auto font-mono text-[10px] text-muted-foreground">html</span>
        <button
          type="button"
          onClick={() => setShowPreview((value) => !value)}
          className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {showPreview ? '查看源码' : '预览'}
        </button>
      </div>
      {showPreview ? (
        <iframe
          title="HTML 预览"
          sandbox=""
          srcDoc={safeHtml}
          className="h-64 w-full bg-white"
        />
      ) : (
        <pre className="max-h-80 overflow-auto p-3 text-[11px] leading-relaxed">
          <code>{code}</code>
        </pre>
      )}
      <div className="border-t border-border/50 px-2 py-1 text-[10px] text-muted-foreground">
        预览在无脚本、无同源权限的沙箱中运行
      </div>
    </div>
  )
}

export function JsonPreviewBlock({
  code,
  language,
  agentId,
}: {
  code: string
  language: string
  agentId?: string | null
}) {
  const [showPreview, setShowPreview] = useState(false)
  const tree = useMemo(() => parseBoundedJson(code), [code])
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border/50">
      <div className="flex items-center gap-1 border-b border-border/50 bg-muted/50 px-2 py-1">
        <span className="mr-auto font-mono text-[10px] text-muted-foreground">{language}</span>
        <button
          type="button"
          onClick={() => setShowPreview((value) => !value)}
          className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {showPreview ? '查看源码' : '结构视图'}
        </button>
        {agentId && <CodeBlockToolbar code={code} language={language} agentId={agentId} />}
      </div>
      {showPreview && tree ? (
        <div className="max-h-80 overflow-auto p-3">
          <JsonTreeNode node={tree} />
        </div>
      ) : (
        <pre className="max-h-80 overflow-auto p-3 text-[11px] leading-relaxed">
          <code>{code}</code>
        </pre>
      )}
    </div>
  )
}

export function DiffPreviewBlock({
  code,
  language,
  agentId,
}: {
  code: string
  language: string
  agentId?: string | null
}) {
  const [showPreview, setShowPreview] = useState(false)
  const lines = useMemo(() => parseBoundedDiff(code), [code])
  if (!lines) return null
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border/50">
      <div className="flex items-center gap-1 border-b border-border/50 bg-muted/50 px-2 py-1">
        <span className="mr-auto font-mono text-[10px] text-muted-foreground">{language}</span>
        <button
          type="button"
          onClick={() => setShowPreview((value) => !value)}
          className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {showPreview ? '查看源码' : '差异视图'}
        </button>
        {agentId && <CodeBlockToolbar code={code} language={language} agentId={agentId} />}
      </div>
      {showPreview ? (
        <div className="max-h-80 overflow-auto font-mono text-[11px] leading-relaxed">
          {lines.map((line, index) => (
            <div
              key={index}
              className={
                line.type === 'add'
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2'
                  : line.type === 'remove'
                    ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 px-2'
                    : line.type === 'hunk'
                      ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300 px-2'
                      : 'px-2 text-muted-foreground'
              }
            >
              {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}{line.text || ' '}
            </div>
          ))}
          {lines.length === MAX_DIFF_LINES && (
            <div className="border-t border-border/50 px-2 py-1 text-[10px] text-muted-foreground">
              仅显示前 {MAX_DIFF_LINES} 行
            </div>
          )}
        </div>
      ) : (
        <pre className="max-h-80 overflow-auto p-3 text-[11px] leading-relaxed">
          <code>{code}</code>
        </pre>
      )}
    </div>
  )
}
