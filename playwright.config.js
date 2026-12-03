// @ts-check
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'tests', testMatch: /.*\.spec\.js/, timeout: 60000, retries: 0,
  use: { baseURL: 'http://127.0.0.1:8842' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testMatch: /pages\.spec\.js/ },
    { name: 'mobile', use: { ...devices['iPhone 13'] }, testMatch: /pages\.spec\.js/ },
    /* Real conversions need H.264 and AAC, which Playwright's own Chromium lacks: installed Google Chrome runs them (and the markdown editor's file and clipboard tests). */
    { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome', acceptDownloads: true }, testMatch: /(converter|markdown-editor|send-files)\.spec\.js/ },
    /* Send files across engines: the phone side is often Safari. Playwright's WebKit gathers no STUN candidate, so two of
       its pages on one machine connect only through the relay: it runs with SEND_FILES_RELAY=1 (see send-files.spec.js). */
    { name: 'firefox', use: { ...devices['Desktop Firefox'], acceptDownloads: true }, testMatch: /send-files\.spec\.js/ },
    ...(process.env.SEND_FILES_RELAY ? [{ name: 'webkit', use: { ...devices['Desktop Safari'], acceptDownloads: true }, testMatch: /send-files\.spec\.js/ }] : [])
  ],
  webServer: { command: 'npx wrangler dev --port 8842', url: 'http://127.0.0.1:8842/free-tools/health', reuseExistingServer: true, timeout: 60000 }
});
