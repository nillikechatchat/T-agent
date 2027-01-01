import type { MetadataRoute } from 'next'
import { getSiteUrl } from '@/lib/site-url'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/welcome', '/pricing', '/login'],
      disallow: ['/api/', '/settings', '/users', '/billing'],
    },
    sitemap: `${getSiteUrl()}/sitemap.xml`,
  }
}
