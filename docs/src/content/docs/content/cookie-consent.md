---
title: Cookie consent
description: A cookie banner for your website that loads Google Analytics, Google Tag Manager and other scripts only after visitors allow them, with Google Consent Mode v2.
sidebar:
  order: 7.5
---

NodePress gives your website a cookie banner. Visitors choose which kinds of cookies they allow, and Google Analytics, Google Tag Manager and your other tracking scripts load only after they do. You set it up in the admin and add one tag to your site.

## Set it up

1. Open **Settings → Cookie consent** in the admin (module access **Cookie consent**, see [Permissions](/access-control/permissions/#modules)).
2. Enter your Google Analytics measurement ID (`G-…`) and/or Google Tag Manager container ID (`GTM-…`). Leave empty what you don't use.
3. Choose the categories visitors can allow, the banner's position and your cookie policy page.
4. Turn it **On** and save.
5. Put the tag on every page of your website, before other scripts:

```html
<script src="https://api.example.com/api/consent/script.js" defer></script>
```

The admin page shows the tag with your API's address. In Next.js, add it to the root layout (`app/layout.tsx`) with a plain `<script>` tag or `next/script`.

**Remove any Google Analytics or Tag Manager code you added by hand.** The banner loads them now, and a hand-added copy would run before the visitor chooses.

Changes reach visitors within 5 minutes (the script is cached for that long).

## Categories

| Category | For | Loads |
|---|---|---|
| Necessary | What the site needs to work, such as remembering this choice | Always on, can't be refused |
| Analytics | Visit statistics | Google Analytics; Google Tag Manager |
| Marketing | Ads and campaign tracking | Google Tag Manager |
| Preferences | Remembering settings such as language | Your scripts in this category |

Show only the categories your site uses. Tag Manager loads when the visitor allows Analytics or Marketing, so set the tags inside your container to respect consent (Tag Manager's built-in consent checks read what the banner reports).

## Google Consent Mode

With **Google Consent Mode** on (the default), the banner tells Google tags what the visitor allowed. Until the visitor chooses, `analytics_storage`, `ad_storage`, `ad_user_data` and `ad_personalization` are `denied`; after the choice they're updated. Google requires Consent Mode v2 for Google Ads in the EEA.

## Other scripts

Two ways to hold back any other script until its category is allowed:

**In the admin**: under **Other scripts**, add the script's `https://` address and its category.

**In your pages**: change the script's type so the browser doesn't run it, and name its category:

```html
<script type="text/plain" data-np-consent="marketing" data-src="https://connect.facebook.net/en_US/fbevents.js"></script>
<script type="text/plain" data-np-consent="analytics">
  console.log('runs only after Analytics is allowed');
</script>
```

The banner runs them once the visitor allows that category.

## "Cookie settings" link

Visitors must be able to change their mind. Put a link in your footer; any element with `data-np-consent-open` opens the banner with the choices:

```html
<a href="#" data-np-consent-open>Cookie settings</a>
```

When a visitor turns off a category that was already loaded, the page reloads so those scripts stop.

## Wording and languages

The banner picks its language from the page's `<html lang>` attribute. Under **Banner → Wording** there's a tab for each content language. An empty box uses the same text in the default language, and then the built-in English text. The accent colour is your brand colour (**Settings → Brand**).

## Ask everyone again

Each visitor's choice is stored in their browser for 180 days in the `np_consent` cookie, with the settings version it was given for. **Ask everyone again** raises the version, so every visitor sees the banner on their next visit. Do this when you add a new kind of tracking or change your cookie policy.

## In your site's code

The script adds `window.NodePressConsent`:

| Call | Does |
|---|---|
| `get()` | The visitor's choices, e.g. `{ analytics: true, marketing: false, preferences: false }`, or `null` before they choose |
| `open()` | Show the banner with the choices |
| `acceptAll()` / `rejectAll()` | Choose for the visitor |
| `set({ analytics: true })` | Save specific choices |
| `reset()` | Forget the choice and show the banner again |
| `onChange(fn)` | Call `fn(choices)` whenever they change |

The page also gets an `np:consent` event on `window` with the choices in `event.detail`.

```js
window.addEventListener('np:consent', (e) => {
  if (e.detail.analytics) startMyAnalytics();
});
```

## Your own banner design

The built-in banner has its own look, so that no site's styles can break it. To make the banner part of your site's design, load the script with `?ui=none`:

```html
<script src="https://api.example.com/api/consent/script.js?ui=none" defer></script>
```

It then draws nothing, but still does everything else: it keeps the visitor's choice, loads Google Analytics, Tag Manager and your scripts only once they're allowed, sends Google Consent Mode, and opens on `data-np-consent-open` links. Your banner shows the wording and settings from the admin, and reports the visitor's choice:

| Event on `window` | Means |
|---|---|
| `np:consent-show` | Show your banner. `event.detail.choices` is `true` when the visitor asked to change their choices (Cookie settings), so open it with the categories showing |
| `np:consent-hide` | A choice was made: hide it |
| `np:consent-ready` | `window.NodePressConsent` is there. If your banner mounts later, show it when `get()` is `null` |

| `window.NodePressConsent` | |
|---|---|
| `texts` | The wording in the page's language: `title`, `message`, `acceptAll`, `rejectAll`, `customize`, `save`, `policyLink`, and `<category>Label` / `<category>Description` for `necessary`, `analytics`, `marketing`, `preferences` |
| `categories` | The optional categories to offer, e.g. `["analytics", "marketing"]` |
| `policyUrl` | Your cookie policy page, or `null` |
| `acceptAll()`, `rejectAll()`, `set({ analytics: true })` | Save the visitor's choice |
| `ui` | `false` in this mode |

Keep refusing as easy as accepting: show **Reject all** next to **Accept all**, the same size. When the banner is turned off in the admin, `enabled` is `false` and no event fires. The admin's **Preview banner** always shows the built-in banner.

## Preview

**Preview banner** opens a blank page with your saved banner. The preview never sets a cookie or loads a script, so you can click through it as often as you like.

## API

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/consent/script.js?locale=` | Public | The banner script |
| GET | `/api/consent/config` | Public | The banner settings and wording for every content language |
| GET | `/api/consent/settings` | Cookie consent view | The settings, with the tag's address |
| PUT | `/api/consent/settings` | Cookie consent edit | Change the settings |
| POST | `/api/consent/renew` | Cookie consent edit | Ask everyone again |

Changes are written to the [audit log](/access-control/audit-log/). A [site export](/content/site-export/) carries the settings; the new site keeps its own version.
