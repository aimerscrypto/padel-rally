# Embedding Guide — Padel Rally 3D

`dist/` is a 100% self-contained static bundle (**557 KB total**, ~150 KB gzipped) with zero external network calls, zero third-party CDNs, and safe `localStorage` access (`try/catch` wrapped for sandboxed iframes).

---

## 1. Responsive `<iframe>` Embed Snippet

Paste this into any landing page, WordPress/Webflow custom HTML block, or CMS page:

```html
<div style="position:relative;width:100%;max-width:960px;margin:0 auto;aspect-ratio:16/9;min-height:420px;border-radius:16px;overflow:hidden;box-shadow:0 16px 40px rgba(15,23,42,0.22);background:#0f172a;">
  <iframe
    src="https://aimerscrypto.github.io/padel-rally/"
    title="Padel Rally 3D Mini-Game"
    loading="lazy"
    allow="autoplay; fullscreen"
    allowfullscreen
    style="position:absolute;inset:0;width:100%;height:100%;border:0;"
  ></iframe>
</div>
```

### Mobile Portrait Option
If your site uses a taller mobile card layout, adjust the container height with a simple media query:

```html
<style>
  .padel-embed-wrap {
    position: relative;
    width: 100%;
    max-width: 960px;
    margin: 0 auto;
    aspect-ratio: 16 / 9;
    border-radius: 16px;
    overflow: hidden;
    background: #0f172a;
  }
  @media (max-width: 640px) {
    .padel-embed-wrap {
      aspect-ratio: 9 / 14;
      min-height: 480px;
    }
  }
</style>
<div class="padel-embed-wrap">
  <iframe
    src="https://YOUR-DOMAIN.com/padel-rally/"
    title="Padel Rally 3D Mini-Game"
    loading="lazy"
    allow="autoplay; fullscreen"
    allowfullscreen
    style="position:absolute;inset:0;width:100%;height:100%;border:0;"
  ></iframe>
</div>
```

---

## 2. Self-Hosting on Your Own Website

1. Copy the entire contents of the `dist/` folder (including `index.html`, `assets/`, and `.nojekyll`) to any static web path — for example `/padel-rally/` on S3, Cloudflare Pages, Netlify, Vercel, Nginx, or WordPress `wp-content/uploads/padel-rally/`.
2. Because `vite.config.js` sets `base: './'`, all assets resolve relatively — no root-domain configuration is required.
3. Point the `<iframe src="...">` URL above to your hosted folder URL.

---

## 3. Re-Branding in Under 2 Minutes

All visual branding lives in **one file**: [`src/brand.js`](src/brand.js).

```js
export const BRAND = {
  name: 'YOUR BRAND',
  tagline: 'PADEL CLUB',
  teamPlayerName: 'HOME',
  teamOpponentName: 'VISITORS',
  primaryColor: '#0B5ED7',
  secondaryColor: '#FF6B2B',
  accentColor: '#FFE14D',
  courtColor: '#1E6BB8',
  courtOutColor: '#154C86',
  steelColor: '#1E293B',
  logoPath: './logo.png' // optional transparent PNG/SVG logo for back glass, net tape & title card
};
```

After updating `src/brand.js`, run `npm run build` to regenerate the `dist/` folder.
