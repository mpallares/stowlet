import type { MetadataRoute } from 'next';
import { PRIVACY_LAST_UPDATED, SITE_URL, TERMS_LAST_UPDATED } from '@/config';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/`, changeFrequency: 'monthly', priority: 1 },
    { url: `${SITE_URL}/support`, changeFrequency: 'monthly', priority: 0.6 },
    {
      url: `${SITE_URL}/privacy`,
      lastModified: new Date(PRIVACY_LAST_UPDATED),
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${SITE_URL}/terms`,
      lastModified: new Date(TERMS_LAST_UPDATED),
      changeFrequency: 'yearly',
      priority: 0.3,
    },
  ];
}
