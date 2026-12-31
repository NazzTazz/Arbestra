import { defineConfig, devices } from '@playwright/test';

// The clients of the specs only ever talk to the e2e servers below. Without these addresses they fall
// back to the development ones: a checkout without local env files (CI, worktree) would test those.
const clientEnv = {
  VITE_API_PROXY_TARGET: 'http://127.0.0.1:3100',
  VITE_LOBBY_URL: 'http://localhost:5273',
  VITE_WORLD_CLIENT_URL: 'http://localhost:5274',
};

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './test-results/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  globalTeardown: './tests/e2e/global-teardown.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  // On GitHub, a failure is also annotated on the pull request.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: 'http://localhost:5273',
    trace: 'retain-on-failure',
    // The entry of the village covers the scene for five seconds: only village-entry.spec.ts plays it.
    storageState: {
      cookies: [],
      origins: [
        { origin: clientEnv.VITE_WORLD_CLIENT_URL, localStorage: [{ name: 'arbestra:village-entry', value: 'off' }] },
      ],
    },
    // Headless Chromium otherwise renders with SwiftShader: compiling the
    // scene's shaders on the CPU held the first frame back 7 to 20 s.
    ...(process.platform === 'win32' && {
      launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] },
    }),
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: 'corepack pnpm --filter @arbestra/api serve:e2e',
      url: 'http://127.0.0.1:3100/api/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'corepack pnpm --filter @arbestra/play-web dev:e2e --host localhost',
      env: clientEnv,
      url: 'http://localhost:5273',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'corepack pnpm --filter @arbestra/world-web dev:e2e --host localhost',
      env: clientEnv,
      url: 'http://localhost:5274',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
