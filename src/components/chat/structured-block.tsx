'use client'

// 结构化代码块渲染：CSV/TSV 表格、HTML 安全预览。

import { useMemo, useState } from 'react'
import { CodeBlockToolbar } from './code-block-toolbar'
import { stripDangerousHtml } from '@/lib/render-safety'

const MAX_TABLE_ROWS = 200
const MAX_PREVIEW_LENGTH = 60_000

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
  language,
  agentId,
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
        <span className="mr-auto font-mono text-[10px] text-muted-foreground">{language}</span>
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
