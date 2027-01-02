import { describe, expect, it } from 'vitest'
import { isSafeImageSrc, isSafeLinkHref, stripDangerousHtml } from '@/lib/render-safety'
import { toCopyableText, hasRichBlocks } from '@/lib/chat-copy-text'
import { parseCsv, parseBoundedDiff, parseBoundedJson } from '@/components/chat/structured-block'

describe('render safety', () => {
  it('allows safe link protocols only', () => {
    expect(isSafeLinkHref('https://example.com/a')).toBe(true)
    expect(isSafeLinkHref('http://example.com')).toBe(true)
    expect(isSafeLinkHref('mailto:hi@example.com')).toBe(true)
    expect(isSafeLinkHref('#section')).toBe(true)
    expect(isSafeLinkHref('/settings')).toBe(true)
    expect(isSafeLinkHref('/workspace/output/report.md?tab=files')).toBe(true)
    expect(isSafeLinkHref('//evil.example/phish')).toBe(false)
    expect(isSafeLinkHref('/\\evil.example')).toBe(false)
    expect(isSafeLinkHref('/api/admin/users')).toBe(false)
    expect(isSafeLinkHref('/chat/..%2fapi')).toBe(false)
    expect(isSafeLinkHref('javascript:alert(1)')).toBe(false)
    expect(isSafeLinkHref('data:text/html,<script>')).toBe(false)
    expect(isSafeLinkHref('')).toBe(false)
    expect(isSafeLinkHref(undefined)).toBe(false)
  })

  it('blocks dangerous image sources', () => {
    expect(isSafeImageSrc('https://cdn.example.com/a.png')).toBe(true)
    expect(isSafeImageSrc('data:image/png;base64,iVBORw0KGgo=')).toBe(true)
    expect(isSafeImageSrc('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false)
    expect(isSafeImageSrc('javascript:alert(1)')).toBe(false)
    expect(isSafeImageSrc('file:///etc/passwd')).toBe(false)
  })

  it('strips script tags, event handlers and javascript urls', () => {
    const dirty = '<div onclick="alert(1)">hi</div><script>evil()</script><a href="javascript:x">x</a>'
    const clean = stripDangerousHtml(dirty)
    expect(clean).not.toContain('<script')
    expect(clean).not.toContain('onclick')
    expect(clean).not.toContain('javascript:')
    expect(clean).toContain('hi')
  })
})

describe('copyable text', () => {
  it('removes internal render fences but keeps content', () => {
    const content = '看这里\n\n```mermaid\ngraph TD\nA-->B\n```\n\n```chart\n{"type":"bar","data":[]}\n```'
    const text = toCopyableText(content)
    expect(text).toContain('graph TD')
    expect(text).not.toContain('```mermaid')
    expect(text).not.toContain('```chart')
    expect(hasRichBlocks(content)).toBe(true)
  })

  it('truncates very long content', () => {
    const text = toCopyableText('x'.repeat(200), 100)
    expect(text.length).toBeLessThanOrEqual(103)
  })
})

describe('csv table parsing', () => {
  it('parses quoted fields with commas and newlines', () => {
    const rows = parseCsv('name,note\n"a,b","line1\nline2"\nc,d')
    expect(rows).toEqual([
      ['name', 'note'],
      ['a,b', 'line1\nline2'],
      ['c', 'd'],
    ])
  })

  it('supports tsv delimiter and escaped quotes', () => {
    expect(parseCsv('a\tb\n"x""y"\tz', '\t')).toEqual([
      ['a', 'b'],
      ['x"y', 'z'],
    ])
  })
})

describe('structured message previews', () => {
  it('builds bounded json trees with truncation markers', () => {
    const node = parseBoundedJson('{"a":[1,2],"nested":{"x":true}}')
    expect(node?.kind).toBe('object')
    expect(node?.entries?.map((entry) => entry.key)).toEqual(['a', 'nested'])
    expect(parseBoundedJson('{bad json')).toBeNull()
    expect(parseBoundedJson('{"a":1}', 0)).toEqual({ kind: 'primitive', primitive: '…', truncated: true })
  })

  it('parses unified diff lines with markers', () => {
    const lines = parseBoundedDiff('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n same')
    expect(lines?.map((line) => line.type)).toEqual(['hunk', 'hunk', 'hunk', 'remove', 'add', 'context'])
    expect(lines?.[3].text).toBe('old')
    expect(parseBoundedDiff('plain text')).toBeNull()
  })
})
