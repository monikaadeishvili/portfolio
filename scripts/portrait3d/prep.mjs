import sharp from '/Users/mono/Desktop/momo design/website/node_modules/sharp/lib/index.js'
// sRGB working copy: the part of the photo around the figure ("src space" = original minus 1000,1940)
const P = '/Users/mono/Desktop/momo design/MONIKA NEW IMAGE.jpeg'
await sharp(P, { limitInputPixels: false }).toColourspace('srgb').withIccProfile('srgb').extract({ left: 1000, top: 1940, width: 2280, height: 3660 }).png({ compressionLevel: 3 }).toFile('src.png')
