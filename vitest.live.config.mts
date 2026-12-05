import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * Konfigurasi uji NYATA terhadap model (npm run eval:ai). Membaca .env dan .env.local
 * tanpa mencetak isinya. Memakai kuota API, jadi dipisah dari `npm test`.
 */
function readEnvFile(name: string): Record<string, string> {
  const file = resolve(process.cwd(), name);
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
  }
  return out;
}

function fileEnv(): Record<string, string> {
  const merged = { ...readEnvFile('.env'), ...readEnvFile('.env.local') };
  for (const k of Object.keys(merged)) {
    const shell = process.env[k];
    if (shell !== undefined && shell !== '') merged[k] = shell;
  }
  return merged;
}

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.live.test.ts'],
    // Urutan seperti Next.js: environment shell menang, lalu .env.local, lalu .env
    env: fileEnv(),
    testTimeout: 90_000,
    hookTimeout: 30_000,
    // satu per satu supaya tidak menabrak batas RPM free tier
    fileParallelism: false,
    sequence: { concurrent: false },
  },
});
