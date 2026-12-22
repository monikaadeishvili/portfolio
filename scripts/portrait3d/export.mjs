import sharp from '/Users/mono/Desktop/momo design/website/node_modules/sharp/lib/index.js'
// same framing as before, so the depth map still lines up
const FULL = '/Users/mono/Desktop/momo design/monika-cutout-full.png'
const PUB = '/Users/mono/Desktop/momo design/website/public'
await sharp('full.png').extract({ left: 122, top: 94, width: 2021, height: 3455 }).png({ compressionLevel: 9 }).toFile(FULL)
await sharp(FULL).resize(1404, 2400, { kernel: 'lanczos3' }).webp({ quality: 84, alphaQuality: 95, effort: 6, smartSubsample: true }).toFile(`${PUB}/monika-new.webp`)
