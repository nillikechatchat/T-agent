import { describe, expect, it } from 'vitest'
import robots from '@/app/robots'
import sitemap from '@/app/sitemap'

describe('public SEO metadata', () => {
  it('emits an absolute sitemap URL derived from site url', () => {
    const previous = process.env.NEXT_PUBLIC_SITE_URL
    process.env.NEXT_PUBLIC_SITE_URL = 'https://agent.example.com'
    try {
      expect(robots()).toMatchObject({ sitemap: 'https://agent.example.com/sitemap.xml' })
      expect(sitemap().map((entry) => entry.url)).toEqual([
        'https://agent.example.com/welcome',
        'https://agent.example.com/pricing',
        'https://agent.example.com/login',
      ])
    } finally {
      if (previous === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
      else process.env.NEXT_PUBLIC_SITE_URL = previous
    }
  })
})
