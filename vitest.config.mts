import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // uji nyata terhadap model hanya lewat `npm run eval:ai` (memakai kuota API)
    exclude: [...configDefaults.exclude, '**/*.live.test.ts'],
  },
});
