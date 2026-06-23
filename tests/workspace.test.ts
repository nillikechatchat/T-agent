import { describe, it, expect } from 'vitest'
import { validatePath } from '@/lib/workspace'

describe('workspace 路径校验', () => {
  it('合法相对路径应通过', () => {
    expect(validatePath('file.txt')).toBe(true)
    expect(validatePath('output/result.json')).toBe(true)
    expect(validatePath('memory/note.md')).toBe(true)
    expect(validatePath('skills/deep-research/SKILL.md')).toBe(true)
  })

  it('路径穿越应被拒绝', () => {
    expect(validatePath('../etc/passwd')).toBe(false)
    expect(validatePath('../../root/.ssh/id_rsa')).toBe(false)
    expect(validatePath('foo/../../../bar')).toBe(false)
    expect(validatePath('..')).toBe(false)
    expect(validatePath('a/../..')).toBe(false)
  })

  it('绝对路径应被拒绝', () => {
    expect(validatePath('/etc/passwd')).toBe(false)
    expect(validatePath('/root/.bashrc')).toBe(false)
    expect(validatePath('C:\\Windows\\System32')).toBe(false)
    expect(validatePath('/usr/bin/node')).toBe(false)
  })

  it('空路径应被拒绝', () => {
    expect(validatePath('')).toBe(false)
  })
})

describe('workspace 安全边界', () => {
  it('合法文件名应通过', () => {
    expect(validatePath('a.json')).toBe(true)
    expect(validatePath('data.csv')).toBe(true)
    expect(validatePath('output/2026-06-23/report.md')).toBe(true)
  })

  it('特殊字符路径应被拒绝', () => {
    // Windows 盘符
    expect(validatePath('D:\\secret')).toBe(false)
    // Unix 绝对路径
    expect(validatePath('/secret')).toBe(false)
  })
})
