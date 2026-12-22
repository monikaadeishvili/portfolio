import sharp from '/Users/mono/Desktop/momo design/website/node_modules/sharp/lib/index.js'
import fs from 'node:fs';import {execFileSync} from 'node:child_process'
const W=2280,H=3660
if(!fs.existsSync('src.rgb'))fs.writeFileSync('src.rgb',await sharp('src.png').removeAlpha().raw().toBuffer())
fs.writeFileSync('mask.gray',await sharp('stack.png').extractChannel(0).raw().toBuffer())
const poly=async(f,ps,bl)=>fs.writeFileSync(f,await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#000"/>${ps.map(p=>`<polygon points="${p}" fill="#fff"/>`).join('')}</svg>`)).blur(bl||.5).linear(bl>2?2.5:1,bl>2?-192:0).extractChannel(0).raw().toBuffer())
// smooth closed curve through points (Catmull-Rom)
const curve = (str) => { const p = str.split(' ').map((q) => q.split(',').map(Number)), n = p.length, o = []
  for (let i = 0; i < n; i++) { const [a, b, c, d] = [p[(i + n - 1) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]]
    for (let t = 0; t < 1; t += 0.125) o.push([0, 1].map((k) => (0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)).toFixed(2)).join(',')) }
  return o.join(' ') }
// the panel hanging behind the bent leg: edges read from the photo, cloth (yellower) against rock (mauver)
const PANEL = curve('497,2505 494,2532 484,2566 480,2595 483,2625 479,2652 469,2682 464,2715 462,2750 461,2780 466,2799 476,2814 490,2823 506,2829 521,2832 536,2828 550,2829 562,2838 574,2847 588,2852 601,2860 612,2869 621,2878 628,2885 632,2872 638,2858 640,2844 634,2828 625,2808 617,2790 611,2770 608,2748 606,2724 605,2704 605,2690 613,2681 630,2682 645,2679 650,2662 655,2638 655,2610 648,2584 641,2556 638,2530 600,2505 550,2500')
const LOOP = curve('732,2582 722,2598 719,2620 720,2642 725,2664 735,2688 750,2707 768,2717 790,2722 812,2722 806,2650 775,2595')
// cloth the masks left half-open: behind the knee, and the strip behind the shorts
await poly('solid.gray',['440,2330 640,2230 760,2230 760,2470 690,2450 600,2405 520,2350','1140,1660 1195,1665 1212,1740 1215,1800 1238,1860 1258,1900 1258,1950 1282,1990 1292,2040 1312,2095 1240,2150 1160,2100 1120,1800',PANEL,LOOP],2.5)
// rock around the panel and the loop of threads ("solid" wins where they overlap)
await poly('cut.gray',['430,2520 478,2521 505,2524 500,2700 600,2700 600,2553 650,2556 668,2562 690,2570 709,2579 720,2592 732,2612 740,2640 770,2700 781,2712 781,2732 700,2734 660,2910 430,2910'],2.5)
// the open-weave part of the shawl
await poly('net.gray',['1080,780 1340,540 2130,560 2130,1000 2060,1330 1700,1480 1000,1500 700,1330 960,1180','630,430 1040,430 1040,640 930,625 760,640 742,760 732,960 630,1000','560,1010 700,1000 700,1085 560,1110'])
console.time('m');execFileSync('./matte',[W,H],{stdio:'inherit'});console.timeEnd('m')
await sharp(fs.readFileSync('out.rgba'),{raw:{width:W,height:H,channels:4}}).png({compressionLevel:4}).toFile('full.png')
