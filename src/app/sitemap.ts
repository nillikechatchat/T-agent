import type { MetadataRoute } from 'next'
import { getSiteUrl } from '@/lib/site-url'

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getSiteUrl()
  const lastModified = new Date()
  return [
    { url: `${siteUrl}/welcome`, lastModified, changeFrequency: 'weekly', priority: 1 },
    { url: `${siteUrl}/pricing`, lastModified, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${siteUrl}/login`, lastModified, changeFrequency: 'yearly', priority: 0.3 },
  ]
}
