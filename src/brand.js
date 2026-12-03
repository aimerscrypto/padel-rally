/**
 * Single-file branding configuration.
 * Clients can re-skin the entire game (colors, team names, court turf, and logo)
 * by editing this object.
 */
export const BRAND = {
  name: 'YOUR LOGO',
  tagline: 'PADEL CLUB',
  teamPlayerName: 'YOUR TEAM',
  teamOpponentName: 'RIVALS',
  primaryColor: '#0B5ED7',
  secondaryColor: '#FF6B2B',
  accentColor: '#FFE14D',
  courtColor: '#1E6BB8',
  courtOutColor: '#154C86',
  steelColor: '#1E293B',
  /**
   * Optional path or data-URL to a transparent PNG/SVG logo.
   * When null, a crisp procedural vector badge with BRAND.name is rendered.
   */
  logoPath: null
};

/**
 * Push BRAND colors into CSS custom properties on :root.
 */
export function applyBrandCssVars() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  root.setProperty('--brand-primary', BRAND.primaryColor);
  root.setProperty('--brand-secondary', BRAND.secondaryColor);
  root.setProperty('--brand-accent', BRAND.accentColor);
  root.setProperty('--brand-court', BRAND.courtColor);
  root.setProperty('--brand-court-out', BRAND.courtOutColor);
  root.setProperty('--brand-steel', BRAND.steelColor);
}

/**
 * Create a crisp procedural canvas decal for back glass, net band, or title badge.
 * @param {number} width
 * @param {number} height
 * @param {'glass'|'net'|'badge'} variant
 * @returns {HTMLCanvasElement}
 */
export function createBrandLogoCanvas(width = 512, height = 192, variant = 'glass') {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);

  if (variant === 'net') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = BRAND.primaryColor;
    ctx.fillRect(0, 0, width * 0.04, height);
    ctx.fillRect(width * 0.96, 0, width * 0.04, height);

    ctx.fillStyle = BRAND.steelColor;
    ctx.font = `900 ${Math.round(height * 0.48)}px system-ui, -apple-system, Segoe UI, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = `${BRAND.name}  •  ${BRAND.tagline}`;
    ctx.fillText(text, width * 0.5, height * 0.53);
    return canvas;
  }

  // Frosted glass or UI badge
  const pad = Math.round(height * 0.1);
  const rx = Math.round(height * 0.18);
  const w = width - pad * 2;
  const h = height - pad * 2;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad, pad, w, h, rx);
  if (variant === 'glass') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fill();
    ctx.lineWidth = Math.max(3, height * 0.025);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.stroke();
  } else {
    ctx.fillStyle = BRAND.primaryColor;
    ctx.fill();
    ctx.lineWidth = Math.max(3, height * 0.025);
    ctx.strokeStyle = BRAND.accentColor;
    ctx.stroke();
  }

  // Stylized padel ball emblem on left (clipped to circle with outward curved seams)
  const iconR = h * 0.27;
  const iconCx = pad + h * 0.45;
  const iconCy = height * 0.5;
  ctx.save();
  ctx.beginPath();
  ctx.arc(iconCx, iconCy, iconR, 0, Math.PI * 2);
  ctx.fillStyle = BRAND.accentColor;
  ctx.fill();
  ctx.clip();

  ctx.strokeStyle = variant === 'glass' ? 'rgba(255,255,255,0.9)' : '#FFFFFF';
  ctx.lineWidth = Math.max(2.5, iconR * 0.15);
  ctx.beginPath();
  ctx.arc(iconCx - iconR * 0.92, iconCy, iconR * 0.72, -1.1, 1.1);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(iconCx + iconR * 0.92, iconCy, iconR * 0.72, Math.PI - 1.1, Math.PI + 1.1);
  ctx.stroke();
  ctx.restore();

  // Brand title & subtitle
  const textX = iconCx + iconR + h * 0.2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 ${Math.round(h * 0.36)}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText(BRAND.name, textX, height * 0.42);

  ctx.fillStyle = variant === 'glass' ? 'rgba(255, 255, 255, 0.82)' : BRAND.accentColor;
  ctx.font = `700 ${Math.round(h * 0.18)}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText(BRAND.tagline, textX, height * 0.69);
  ctx.restore();

  return canvas;
}

/**
 * Optionally load an external logo image if BRAND.logoPath is configured.
 * Resolves to null gracefully if unset or failed.
 * @returns {Promise<HTMLImageElement|null>}
 */
export function loadExternalBrandLogo() {
  if (!BRAND.logoPath || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = BRAND.logoPath;
  });
}
