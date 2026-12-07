import { DEFAULT_CONSENT, DEFAULT_CONSENT_TEXTS } from './consent-settings';
import { bannerMain, type BannerOptions } from './consent-script';

/** Just enough of a browser to run the banner script: a window that dispatches events, a cookie jar and a document. */
function fakeBrowser(cookie = '') {
  const win = new EventTarget() as EventTarget & Record<string, any>;
  const clicks: Array<(e: any) => void> = [];
  const doc: any = {
    cookie,
    documentElement: { lang: 'en' },
    body: { appendChild: jest.fn() },
    head: { appendChild: jest.fn() },
    createElement: jest.fn(() => ({
      setAttribute() {}, append() {}, addEventListener() {}, focus() {}, style: {},
      attachShadow: () => ({ innerHTML: '', append() {} }),
    })),
    querySelectorAll: () => [],
    addEventListener: (type: string, fn: (e: any) => void) => { if (type === 'click') clicks.push(fn); },
  };
  // A cookie write replaces the jar (the script writes one cookie).
  Object.defineProperty(doc, 'cookie', { get: () => cookie, set: (v: string) => { cookie = v.split(';')[0]; } });
  const events: string[] = [];
  for (const name of ['np:consent-show', 'np:consent-hide', 'np:consent-ready', 'np:consent']) {
    win.addEventListener(name, (e) => events.push(name + ((e as CustomEvent).detail?.choices ? '(choices)' : '')));
  }
  const g = globalThis as any;
  const saved = { window: g.window, document: g.document, location: g.location };
  g.window = win; g.document = doc; g.location = { protocol: 'https:', reload: jest.fn() };
  return {
    win, doc, events,
    click: (attr: string) => clicks.forEach((fn) => fn({ target: { closest: (sel: string) => (sel.includes(attr) ? {} : null) }, preventDefault() {} })),
    restore: () => Object.assign(g, saved),
  };
}

const config = { ...DEFAULT_CONSENT, enabled: true, policyUrl: '/cookie-policy', defaultLocale: 'en', color: '#000', texts: { en: { ...DEFAULT_CONSENT_TEXTS } } };
const headless: BannerOptions = { preview: false, locale: null, ui: false };

describe('cookie banner without its own UI (?ui=none)', () => {
  let browser: ReturnType<typeof fakeBrowser>;
  afterEach(() => browser.restore());

  it('draws nothing and asks the site to show its banner when there is no choice yet', () => {
    browser = fakeBrowser();
    bannerMain(config, headless);
    expect(browser.doc.body.appendChild).not.toHaveBeenCalled();
    expect(browser.events).toEqual(['np:consent-show', 'np:consent-ready']);
    const api = browser.win.NodePressConsent;
    expect(api.ui).toBe(false);
    expect(api.get()).toBeNull();
    expect(api.texts.acceptAll).toBe(DEFAULT_CONSENT_TEXTS.acceptAll);
    expect(api.categories).toEqual(['analytics', 'marketing']);
    expect(api.policyUrl).toBe('/cookie-policy');
  });

  it('keeps the choice the site reports and tells it to hide', () => {
    browser = fakeBrowser();
    bannerMain(config, headless);
    browser.win.NodePressConsent.set({ analytics: true });
    expect(browser.win.NodePressConsent.get()).toEqual({ analytics: true, marketing: false, preferences: false });
    expect(browser.doc.cookie).toContain('np_consent=');
    expect(browser.events.slice(-2)).toEqual(['np:consent', 'np:consent-hide']);
  });

  it('stays quiet for a visitor who already chose, until a Cookie settings link is clicked', () => {
    browser = fakeBrowser();
    bannerMain(config, headless);
    browser.win.NodePressConsent.rejectAll();
    const jar = browser.doc.cookie;

    browser.restore();
    browser = fakeBrowser(jar);
    bannerMain(config, headless);
    expect(browser.events).toEqual(['np:consent-ready']);
    browser.click('data-np-consent-open');
    expect(browser.events).toEqual(['np:consent-ready', 'np:consent-show(choices)']);
  });

  it('still draws the built-in banner by default', () => {
    browser = fakeBrowser();
    bannerMain(config, { preview: false, locale: null });
    expect(browser.doc.body.appendChild).toHaveBeenCalled();
    expect(browser.events).not.toContain('np:consent-show');
    expect(browser.win.NodePressConsent.ui).toBe(true);
  });
});
