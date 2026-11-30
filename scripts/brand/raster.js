const sharp = require('sharp'); const fs = require('fs'); const _p = require('png-to-ico'); const pngToIco = _p.default || _p.imagesToIco || _p;
const O = 'out/'; const R = 'raster/'; fs.mkdirSync(R, { recursive: true });
const svg = (f) => fs.readFileSync(O + f);
const png = (f, size, extra = {}) => sharp(svg(f), { density: 600 }).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 9 }).toBuffer();
(async () => {
  fs.writeFileSync(R + 'favicon-16.png', await png('favicon.svg', 16));
  fs.writeFileSync(R + 'favicon.png', await png('favicon.svg', 32));
  const f48 = await png('favicon.svg', 48);
  fs.writeFileSync(R + 'favicon.ico', await pngToIco([await png('favicon.svg', 16), await png('favicon.svg', 32), f48]));
  fs.writeFileSync(R + 'apple-touch-icon.png', await sharp(await png('helloooo-app-icon.svg', 180)).flatten({ background: '#14061F' }).png().toBuffer());
  fs.writeFileSync(R + 'icon-192.png', await png('helloooo-app-icon.svg', 192));
  fs.writeFileSync(R + 'icon-512.png', await png('helloooo-app-icon.svg', 512));
  fs.writeFileSync(R + 'icon-512-maskable.png', await png('helloooo-icon-maskable.svg', 512));
  fs.writeFileSync(R + 'helloooo-logo.png', await png('helloooo-icon-dark.svg', 512));
  fs.writeFileSync(R + 'AppIcon-512@2x.png', await sharp(await png('helloooo-icon-maskable.svg', 1024)).flatten({ background: '#14061F' }).png().toBuffer());
  // OG 1200x630
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><defs>
    <radialGradient id="a" cx="18%" cy="10%" r="80%"><stop offset="0" stop-color="#3A1170"/><stop offset=".6" stop-color="#160825"/><stop offset="1" stop-color="#0B0614"/></radialGradient>
    <radialGradient id="b" cx="92%" cy="100%" r="60%"><stop offset="0" stop-color="#FF5E5B" stop-opacity=".22"/><stop offset="1" stop-color="#FF5E5B" stop-opacity="0"/></radialGradient></defs>
    <rect width="1200" height="630" fill="url(#a)"/><rect width="1200" height="630" fill="url(#b)"/></svg>`);
  const wm = await sharp(svg('helloooo-wordmark-dark.svg'), { density: 300 }).resize({ width: 860 }).png().toBuffer();
  const wmMeta = await sharp(wm).metadata();
  const tag = await sharp(svg('tagline.svg'), { density: 600 }).resize({ height: 64 }).png().toBuffer();
  const tagMeta = await sharp(tag).metadata();
  const sub = await sharp(svg('tagline-sub.svg'), { density: 600 }).resize({ height: 34 }).png().toBuffer();
  const subMeta = await sharp(sub).metadata();
  const top = 70;
  await sharp(bg).composite([
    { input: wm, left: Math.round((1200 - wmMeta.width) / 2), top },
    { input: tag, left: Math.round((1200 - tagMeta.width) / 2), top: top + wmMeta.height + 30 },
    { input: sub, left: Math.round((1200 - subMeta.width) / 2), top: top + wmMeta.height + 30 + tagMeta.height + 22 },
  ]).png({ compressionLevel: 9 }).toFile(R + 'helloooo-og.png');
  // iOS splash 2732
  const icon = await png('helloooo-icon-dark.svg', 760);
  await sharp({ create: { width: 2732, height: 2732, channels: 4, background: '#0B0614' } }).composite([{ input: icon, left: 986, top: 986 }]).png({ compressionLevel: 9 }).toFile(R + 'splash-2732x2732.png');
  console.log('done');
})();
