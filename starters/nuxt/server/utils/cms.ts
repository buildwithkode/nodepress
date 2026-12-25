import { createClient } from '@kodecms/client';

// Read at runtime on the server (Nuxt loads .env in dev).
export const cmsConfig = {
  url: (process.env.KODECMS_URL ?? process.env.NODEPRESS_URL) || 'http://localhost:3000',
  type: (process.env.KODECMS_TYPE ?? process.env.NODEPRESS_TYPE) || 'blog',
  populate: ((process.env.KODECMS_POPULATE ?? process.env.NODEPRESS_POPULATE) ?? 'author').split(',').map((s) => s.trim()).filter(Boolean),
  apiKey: (process.env.KODECMS_API_KEY ?? process.env.NODEPRESS_API_KEY) || undefined,
};

export const cms = createClient({ url: cmsConfig.url, apiKey: cmsConfig.apiKey });
