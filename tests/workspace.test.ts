import { describe, it, expect } from 'vitest'
import { getWorkspacePath, validatePath } from '@/lib/workspace'
import path from 'path'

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
    expect(validatePath('   ')).toBe(false)
  })

  it('纯空白字符应被拒绝', () => {
    expect(validatePath('   ')).toBe(false)
    expect(validatePath('\t')).toBe(false)
  })
})

describe('workspace 安全边界', () => {
  it('合法文件名应通过', () => {
    expect(validatePath('a.json')).toBe(true)
    expect(validatePath('data.csv')).toBe(true)
    expect(validatePath('output/2026-06-23/report.md')).toBe(true)
  })

  it('特殊字符路径应被拒绝', () => {
    expect(validatePath('D:\\secret')).toBe(false)
    expect(validatePath('/secret')).toBe(false)
  })

  it('. 开头合法文件目录应通过', () => {
    expect(validatePath('.hidden')).toBe(true)
    expect(validatePath('.config/settings.json')).toBe(true)
  })

  it('深度嵌套合法路径应通过', () => {
    expect(validatePath('a/b/c/d/e/f/g/file.txt')).toBe(true)
  })

  it('当前目录 . 应通过', () => {
    expect(validatePath('.')).toBe(true)
  })

  it('父目录 .. 应被拒', () => {
    expect(validatePath('..')).toBe(false)
  })
})

describe('路径穿越变体', () => {
  it('编码后的路径穿越应被拒绝', () => {
    expect(validatePath('..%2F..%2Fetc%2Fpasswd')).toBe(false)
  })

  it('Windows 风格的路径穿越应被拒绝', () => {
    expect(validatePath('..\\Windows\\System32')).toBe(false)
    expect(validatePath('..\\..\\secret')).toBe(false)
  })

  it('规范化后仍是路径穿越的应被拒绝', () => {
    expect(validatePath('foo/../..')).toBe(false)
    expect(validatePath('./../..')).toBe(false)
  })

  it('含 .. 前缀的文件名应被拒绝', () => {
    expect(validatePath('..hidden')).toBe(false)
    expect(validatePath('..config')).toBe(false)
  })
})

describe('workspace 根目录边界', () => {
  it('只接受安全的智能体目录标识', () => {
    expect(getWorkspacePath('agent-1')).toBe(path.resolve(process.cwd(), 'workspaces', 'agent-1'))
    expect(() => getWorkspacePath('../outside')).toThrow('非法的智能体工作区标识')
    expect(() => getWorkspacePath('/tmp/outside')).toThrow('非法的智能体工作区标识')
    expect(() => getWorkspacePath('a'.repeat(129))).toThrow('非法的智能体工作区标识')
  })
})
