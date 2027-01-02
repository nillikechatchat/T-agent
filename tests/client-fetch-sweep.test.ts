import { describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import path from 'node:path'

// 只扫描浏览器端组件目录；src/lib 含大量服务端代码（fetch 直连上游服务）。
const SCAN_DIRS = ['src/components']

async function collectTsFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectTsFiles(full)))
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.')) {
      files.push(full)
    }
  }
  return files
}

describe('client fetch discipline', () => {
  it('keeps component and client lib network calls on apiFetch', async () => {
    const offenders: string[] = []
    for (const dir of SCAN_DIRS) {
      for (const file of await collectTsFiles(path.join(process.cwd(), dir))) {
        const relative = path.relative(process.cwd(), file)
        const source = await fs.readFile(file, 'utf8')
        const usesApiFetch = source.includes('apiFetch(')
        const usesRawFetch = /\bfetch\s*\(/.test(source)
        if (usesRawFetch && !usesApiFetch) {
          offenders.push(relative)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
