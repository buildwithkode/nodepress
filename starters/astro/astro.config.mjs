import { defineConfig } from 'astro/config';

// Static output: every page is built from KodeCMS at build time. Rebuild when
// content changes — e.g. a KodeCMS webhook calling your host's deploy hook.
export default defineConfig({
  output: 'static',
});
