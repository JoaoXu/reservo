// The application's normal local server and one simulated inbox per script.
import { chromium } from 'playwright';
import { isAbsolute } from 'node:path';
import { config } from '../src/config.ts';
import { closeDb } from '../src/db.ts';
import { FAMILIES } from '../src/domain/families.ts';
import { withSignupInbox } from './signup-inbox.ts';

const lang = process.env.QA_LANG || 'pt';
export const locale = lang === 'pt' ? 'pt-PT' : 'en-GB';

export async function runFixtures(run) {
  if (!['pt', 'en'].includes(lang) || !isAbsolute(process.env.OUT || ''))
    throw Error('Use QA_LANG=pt or en and an absolute OUT directory');
  if (!process.env.DATABASE_URL || !config.siteFamiliesEnabled || config.ai.enabled ||
      config.media.storage !== 'local' || config.notify.smsProvider !== 'log' ||
      config.notify.whatsappProvider !== 'log')
    throw Error('Use explicit local test DB, families on, AI off and local media and messages');
  const ids = process.argv.slice(2);
  if (!ids.length || ids.some(id => !/^[1-9]\d*$/.test(id))) throw Error('Provide positive fixture numbers');
  process.umask(0o077);
  const oldPort = config.port;
  try {
    await withSignupInbox(async (app, takeCode) => {
      // Published dashboards use the configured port, so match the ephemeral listener.
      config.port = Number(new URL(app).port);
      const browser = await chromium.launch();
      try {
        // A single captured code must never be consumed by another fixture.
        for (const id of ids) await run(Number(id) - 1, browser, app, takeCode);
      } finally {
        await browser.close();
      }
    });
  } finally {
    config.port = oldPort;
    await closeDb();
  }
}

export async function verifyEmail(page, app, slug, takeCode) {
  await page.goto(app + '/criar/inicio?lang=' + lang);
  await page.fill('input[name=email]', slug + '@example.invalid');
  await page.click('.wizard-form button[type=submit]');
  await page.waitForSelector('input[name=code]');
  await page.fill('input[name=code]', takeCode());
  await page.click('.wizard-form button[type=submit]');
  await page.waitForURL(/\/criar\/2$/);
  if (await page.locator('html').getAttribute('lang') !== (lang === 'pt' ? 'pt-PT' : 'en'))
    throw Error('Signup lost its selected language');
}

export async function themeLinks(page) {
  const links = await page.locator('.creator-option').evaluateAll(es => es.map(e => e.href));
  const names = new Set(links.map(url => new URL(url).searchParams.get('familia')));
  if (links.length !== FAMILIES.length || !FAMILIES.every(name => names.has(name)))
    throw Error('Expected exactly one option per design family');
  return links;
}

// Keep verification codes, URL tokens and email contents out of artifacts.
export async function reportFailure(page, slug, dir, error) {
  process.exitCode = 1;
  const path = new URL(page.url()).pathname;
  const step = /^\/criar\/[a-z0-9-]+$/.test(path) ? path : 'outside wizard';
  console.error(slug, step, error.message.split('\n')[0].replace(/https?:\/\/\S+/g, '[URL]').slice(0, 150));
  if (step !== 'outside wizard') {
    await page.screenshot({ path: dir + '/failure.jpg', mask: [page.locator('input[name=code]')] });
  }
}
