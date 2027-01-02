import { describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { readJsonBody } from '@/lib/json-body'

function post(body: string) {
  return new NextRequest('http://localhost/api/test', {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('readJsonBody', () => {
  it('正常 JSON 对象解析成功', async () => {
    const result = await readJsonBody<{ name?: string }>(post('{"name":"alice"}'))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.body.name).toBe('alice')
  })

  it('畸形 JSON 返回 400 而非抛出异常', async () => {
    const result = await readJsonBody(post('{invalid json'))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(400)
      expect((await result.response.json()).error).toBe('请求体格式错误')
    }
  })

  it('空 body 返回 400', async () => {
    const result = await readJsonBody(post(''))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(400)
  })

  it('缺少请求体流时返回 400 而不是伪装为空对象', async () => {
    const result = await readJsonBody(
      new NextRequest('http://localhost/api/test', { method: 'POST' })
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(400)
  })

  it('数组不是合法对象请求体', async () => {
    const result = await readJsonBody(post('[1,2,3]'))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(400)
      expect((await result.response.json()).error).toBe('请求体必须是 JSON 对象')
    }
  })

  it('JSON null 不是合法对象请求体', async () => {
    const result = await readJsonBody(post('null'))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(400)
  })

  it('超过 maxBytes 返回 413', async () => {
    const big = JSON.stringify({ blob: 'x'.repeat(2000) })
    const result = await readJsonBody(post(big), 1024)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(413)
      expect((await result.response.json()).error).toContain('请求体过大')
    }
  })

  it('声明了超长 Content-Length 时直接拒绝', async () => {
    const result = await readJsonBody(
      new NextRequest('http://localhost/api/test', {
        method: 'POST',
        body: '{"a":1}',
        headers: { 'Content-Type': 'application/json', 'content-length': '999999999' },
      }),
      1024
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(413)
  })
})
