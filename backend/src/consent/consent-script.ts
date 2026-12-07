import type { PublicConsentConfig } from './consent-settings';

export interface BannerOptions {
  /** Always show the banner; never write the cookie or load anything (the admin's preview). */
  preview: boolean;
  /** Language to use; otherwise the page's <html lang>, then the default language. */
  locale: string | null;
  /**
   * Draw the built-in banner. Off (`script.js?ui=none`) for a site that draws its own: the
   * script still keeps the choice, loads what's allowed and sends Consent Mode, and tells the
   * site when to show or hide its banner (`np:consent-show` / `np:consent-hide`).
   */
  ui?: boolean;
}

/**
 * The cookie banner, as it runs in the visitor's browser. It's sent as source
 * (`bannerMain.toString()`), so it must stay self-contained: no imports, no outer
 * variables, no async/await helpers. Everything a page needs is in `C`.
 *
 * - The answer is kept in the first-party cookie `np_consent` for 180 days, with
 *   the settings' version: after "Ask everyone again" an older answer is ignored.
 * - Google Analytics, Tag Manager and the listed scripts load only after their
 *   category is allowed. With Consent Mode on, Google gets "denied" by default
 *   and an update when the visitor chooses.
 * - `<script type="text/plain" data-np-consent="analytics">` (inline or with
 *   `data-src`) runs once that category is allowed.
 * - Any element with `data-np-consent-open` reopens the choices (a footer link).
 * - `window.NodePressConsent`: get(), open(), acceptAll(), rejectAll(), set(),
 *   reset(), onChange(); every change also fires `np:consent` on window.
 * - With `ui: false` nothing is drawn: `np:consent-show` (detail `{ choices }`: true
 *   when the visitor asked to change them) and `np:consent-hide` tell the site's own
 *   banner when to appear, and `NodePressConsent.texts`, `categories` and `policyUrl`
 *   give it the wording and settings. `np:consent-ready` fires once the API is there.
 */
export function bannerMain(C: PublicConsentConfig, opts: BannerOptions): void {
  const w = window as any;
  const d = document;
  const COOKIE = 'np_consent';
  const CATS = ['analytics', 'marketing', 'preferences'];
  type Choice = Record<string, boolean>;
  const listeners: Array<(c: Choice | null) => void> = [];

  // ── Disabled: a stub API, nothing shown or loaded. ──
  if (!C.enabled && !opts.preview) {
    w.NodePressConsent = { version: C.version, enabled: false, get: () => null, open() {}, acceptAll() {}, rejectAll() {}, set() {}, reset() {}, onChange() {} };
    return;
  }

  // ── Stored answer ──
  const read = (): Choice | null => {
    const m = d.cookie.match(/(?:^|;\s*)np_consent=([^;]*)/);
    if (!m) return null;
    try {
      const v = JSON.parse(decodeURIComponent(m[1]));
      if (!v || v.v !== C.version || typeof v.c !== 'object') return null;
      const c: Choice = {};
      for (const k of CATS) c[k] = C.categories.indexOf(k as any) >= 0 && v.c[k] === true;
      return c;
    } catch {
      return null;
    }
  };
  const write = (c: Choice) => {
    if (opts.preview) return;
    const value = encodeURIComponent(JSON.stringify({ v: C.version, c, t: Date.now() }));
    d.cookie = `${COOKIE}=${value}; path=/; max-age=15552000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  };
  const clear = () => { d.cookie = `${COOKIE}=; path=/; max-age=0; SameSite=Lax`; };

  // ── Google Consent Mode ──
  w.dataLayer = w.dataLayer || [];
  function gtag(..._args: unknown[]) {
    // gtag.js expects the Arguments object itself.
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer.push(arguments);
  }
  if (!w.gtag) w.gtag = gtag;
  const signals = (c: Choice) => {
    const g = (on: boolean) => (on ? 'granted' : 'denied');
    return {
      analytics_storage: g(!!c.analytics),
      ad_storage: g(!!c.marketing),
      ad_user_data: g(!!c.marketing),
      ad_personalization: g(!!c.marketing),
      functionality_storage: g(!!c.preferences),
      personalization_storage: g(!!c.preferences),
      security_storage: 'granted',
    };
  };
  if (C.googleConsentMode && !opts.preview) gtag('consent', 'default', { ...signals({}), wait_for_update: 500 });

  // ── Loading what's allowed ──
  const loaded = new Set<string>();
  const addScript = (src: string, key: string) => {
    if (loaded.has(key)) return;
    loaded.add(key);
    const s = d.createElement('script');
    s.async = true;
    s.src = src;
    d.head.appendChild(s);
  };
  const usedBy: Record<string, string[]> = {};
  const use = (key: string, cats: string[]) => { usedBy[key] = cats; };
  const apply = (c: Choice) => {
    if (opts.preview) return;
    if (C.googleConsentMode) gtag('consent', 'update', signals(c));
    if (C.googleAnalyticsId && c.analytics) {
      use('ga', ['analytics']);
      if (!loaded.has('ga')) {
        gtag('js', new Date());
        gtag('config', C.googleAnalyticsId);
      }
      addScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(C.googleAnalyticsId)}`, 'ga');
    }
    if (C.googleTagManagerId && (c.analytics || c.marketing)) {
      use('gtm', ['analytics', 'marketing']);
      if (!loaded.has('gtm')) w.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      addScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(C.googleTagManagerId)}`, 'gtm');
    }
    C.scripts.forEach((s, i) => {
      if (!c[s.category]) return;
      use(`s${i}`, [s.category]);
      addScript(s.src, `s${i}`);
    });
    // Blocked scripts written into the page by the site.
    d.querySelectorAll('script[type="text/plain"][data-np-consent]').forEach((old: any) => {
      if (!c[old.getAttribute('data-np-consent')]) return;
      const s = d.createElement('script');
      for (const a of Array.from(old.attributes) as Attr[]) {
        if (a.name !== 'type' && a.name !== 'data-np-consent' && a.name !== 'data-src') s.setAttribute(a.name, a.value);
      }
      if (old.getAttribute('data-src')) s.src = old.getAttribute('data-src');
      else s.text = old.text;
      old.parentNode.replaceChild(s, old);
    });
  };

  let current: Choice | null = read();
  const changed = (c: Choice) => {
    const before = current;
    current = c;
    write(c);
    // A script that already ran can't be unloaded: reload when something loaded is now refused.
    const revoked = Object.keys(usedBy).some((k) => loaded.has(k) && !usedBy[k].some((cat) => c[cat]));
    if (revoked && !opts.preview) { location.reload(); return; }
    apply(c);
    if (JSON.stringify(before) !== JSON.stringify(c)) {
      listeners.forEach((fn) => { try { fn({ ...c }); } catch { /* a listener's own problem */ } });
      w.dispatchEvent(new CustomEvent('np:consent', { detail: { ...c } }));
    }
  };

  // ── Wording ──
  const lang = (opts.locale || d.documentElement.lang || '').trim();
  const T = C.texts[lang] || C.texts[lang.split('-')[0]] || C.texts[C.defaultLocale] || C.texts[Object.keys(C.texts)[0]];

  // ── The banner (in a shadow root, so the site's CSS can't reach it) ──
  let host: HTMLElement | null = null;
  let root: ShadowRoot | null = null;
  const el = (tag: string, attrs: Record<string, string> = {}, ...kids: Array<Node | string>) => {
    const n = d.createElement(tag);
    for (const k of Object.keys(attrs)) n.setAttribute(k, attrs[k]);
    for (const k of kids) n.append(k);
    return n;
  };
  const css = `
:host{all:initial}
*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{position:fixed;z-index:2147483646;inset:auto 0 0 0;display:flex;justify-content:center;padding:16px;pointer-events:none}
.wrap.bottom-left{justify-content:flex-start}
.wrap.center{inset:0;align-items:center;background:rgba(0,0,0,.45);pointer-events:auto}
.box{pointer-events:auto;width:100%;max-width:960px;background:#fff;color:#1f2328;border:1px solid #d8dee4;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.18);padding:18px 20px;font-size:14px;line-height:1.5}
.bottom-left .box,.center .box{max-width:440px}
h2{margin:0 0 6px;font-size:16px;font-weight:600}
p{margin:0}
a{color:var(--accent);text-decoration:underline}
.cats{margin:14px 0 0;display:grid;gap:10px;max-height:45vh;overflow:auto}
.cat{display:flex;gap:12px;align-items:flex-start;padding:10px 12px;border:1px solid #d8dee4;border-radius:8px}
.cat b{display:block;font-weight:600}
.cat span{display:block;color:#59636e;font-size:13px}
.cat input{margin-top:3px;width:18px;height:18px;accent-color:var(--accent);flex:none}
.actions{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:14px}
button{font:inherit;font-weight:600;cursor:pointer;border-radius:8px;padding:9px 16px;border:1px solid var(--accent);background:var(--accent);color:#fff}
button.ghost{background:transparent;color:inherit;border-color:#d8dee4}
button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media (max-width:560px){.actions button{flex:1 1 100%}}
@media (prefers-color-scheme:dark){
.box{background:#161b22;color:#e6edf3;border-color:#30363d}
.cat{border-color:#30363d}.cat span{color:#9198a1}
button.ghost{border-color:#30363d}
}`;

  const drawn = opts.ui !== false;
  const emit = (name: string, detail?: unknown) => w.dispatchEvent(new CustomEvent(name, { detail }));
  const hide = () => {
    if (!drawn) { emit('np:consent-hide'); return; }
    if (host) host.style.display = 'none';
  };
  const show = (withChoices: boolean) => {
    if (!drawn) { emit('np:consent-show', { choices: withChoices }); return; }
    const mount = () => {
      if (!host) {
        host = el('div', { 'data-np-consent-banner': '' });
        root = host.attachShadow({ mode: 'open' });
        d.body.appendChild(host);
      }
      host.style.display = '';
      root!.innerHTML = '';
      const style = el('style');
      style.textContent = css;
      const wrap = el('div', { class: `wrap ${C.position}`, style: `--accent:${C.color}` });
      const box = el('div', { class: 'box', role: 'dialog', 'aria-modal': C.position === 'center' ? 'true' : 'false', 'aria-labelledby': 'np-t', 'aria-describedby': 'np-m' });
      const msg = el('p', { id: 'np-m' }, T.message);
      if (C.policyUrl) msg.append(' ', el('a', { href: C.policyUrl, target: '_blank', rel: 'noopener' }, T.policyLink));
      box.append(el('h2', { id: 'np-t' }, T.title), msg);

      const chosen = current ?? {};
      const boxes: Record<string, HTMLInputElement> = {};
      const cats = el('div', { class: 'cats' });
      const row = (key: string, on: boolean, locked: boolean) => {
        const input = el('input', { type: 'checkbox', id: `np-${key}` }) as HTMLInputElement;
        input.checked = on;
        input.disabled = locked;
        boxes[key] = input;
        cats.append(el('label', { class: 'cat', for: `np-${key}` }, input,
          el('div', {}, el('b', {}, (T as any)[`${key}Label`]), el('span', {}, (T as any)[`${key}Description`]))));
      };
      row('necessary', true, true);
      for (const k of C.categories) row(k, !!chosen[k], false);
      if (!withChoices) cats.style.display = 'none';
      box.append(cats);

      const all = (on: boolean) => { const c: Choice = {}; for (const k of CATS) c[k] = on && C.categories.indexOf(k as any) >= 0; return c; };
      const done = (c: Choice) => {
        changed(c);
        hide();
        if (opts.preview) setTimeout(() => show(false), 900);
      };
      const btn = (label: string, cls: string, onClick: () => void) => {
        const b = el('button', { type: 'button', class: cls }, label);
        b.addEventListener('click', onClick);
        return b;
      };
      const reject = btn(T.rejectAll, '', () => done(all(false)));
      const accept = btn(T.acceptAll, '', () => done(all(true)));
      let open = withChoices;
      const middle = btn(open ? T.save : T.customize, 'ghost', () => {
        if (!open) {
          open = true;
          cats.style.display = '';
          middle.textContent = T.save;
          return;
        }
        const c: Choice = {};
        for (const k of CATS) c[k] = !!boxes[k]?.checked;
        done(c);
      });
      // Refusing is as easy as accepting: same size and style, side by side.
      box.append(el('div', { class: 'actions' }, middle, reject, accept));
      wrap.append(box);
      root!.append(style, wrap);
      if (C.position === 'center' || withChoices) (withChoices ? (boxes[C.categories[0]] ?? accept) : accept).focus();
    };
    if (d.body) mount();
    else d.addEventListener('DOMContentLoaded', mount);
  };

  // ── Start ──
  if (current) apply(current);

  d.addEventListener('click', (e) => {
    const t = e.target as Element | null;
    if (t && t.closest && t.closest('[data-np-consent-open]')) {
      e.preventDefault();
      show(true);
    }
  });

  w.NodePressConsent = {
    version: C.version,
    enabled: true,
    get: () => (current ? { ...current } : null),
    open: () => show(true),
    acceptAll: () => { const c: Choice = {}; for (const k of CATS) c[k] = C.categories.indexOf(k as any) >= 0; changed(c); hide(); },
    rejectAll: () => { changed({ analytics: false, marketing: false, preferences: false }); hide(); },
    set: (c: Choice) => {
      const next: Choice = {};
      for (const k of CATS) next[k] = C.categories.indexOf(k as any) >= 0 && !!(c && c[k]);
      changed(next);
      hide();
    },
    reset: () => { clear(); current = null; show(false); },
    onChange: (fn: (c: Choice | null) => void) => { listeners.push(fn); },
    /** For a banner of the site's own: whether the built-in one is drawn, and what to show. */
    ui: drawn,
    texts: { ...T },
    categories: C.categories.slice(),
    policyUrl: C.policyUrl,
  };
  // A banner of the site's own may be listening already; it can also check get() === null.
  if (!current || opts.preview) show(false);
  emit('np:consent-ready');
}

/** The script a website includes: the banner code called with this site's settings. */
export function consentScript(config: PublicConsentConfig, opts: BannerOptions): string {
  // `<` escaped so a value can never close the <script> or start a comment if the source is inlined.
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `/* NodePress cookie consent */\n(${bannerMain.toString()})(${json(config)}, ${json(opts)});\n`;
}
