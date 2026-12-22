import sharp from '/Users/mono/Desktop/momo design/website/node_modules/sharp/lib/index.js'
import {spawn} from 'node:child_process'
import fs from 'node:fs'
const W=2280,H=3660
const vm=await sharp('fg0.png').extractChannel(0).raw().toBuffer()
const tiles=[]
for(const [s,st] of [[820,410],[1200,600]]) for(let y=0;;y+=st){const yy=Math.min(y,H-s);for(let x=0;;x+=st){const xx=Math.min(x,W-s)
  let c=0;for(let j=0;j<s;j+=8)for(let i=0;i<s;i+=8)c+=vm[(yy+j)*W+xx+i]>128;c/=(s/8)**2
  if(c>.06&&c<.8)tiles.push([xx,yy,s,s]);if(xx===W-s)break}if(yy===H-s)break}
console.log('tiles',tiles.length)
const N=4,run=k=>new Promise(r=>{const t=tiles.filter((_,i)=>i%N===k);const p=spawn('./tiles',['src.png',`t${k}_`,'fg',...t.flat().map(String)]);p.on('close',()=>r(t.map((q,i)=>[`t${k}_${i}.png`,q])))})
console.time('v');const all=(await Promise.all([0,1,2,3].map(run))).flat();console.timeEnd('v')
// robust mean: a tile only votes away from its own border, and only if it agrees with the coarse mask overall
const sum=new Float32Array(W*H),wt=new Float32Array(W*H);let used=0
for(const [f,[x,y,s]] of all){if(!fs.existsSync(f))continue
  const m=await sharp(f).extractChannel(0).raw().toBuffer()
  let I=0,U=0;for(let j=0;j<s;j+=4)for(let i=0;i<s;i+=4){const a=m[j*s+i]>128,b=vm[(y+j)*W+x+i]>128;I+=a&&b;U+=a||b}
  const iou=I/U;if(iou<.86){console.log('skip',f,x,y,s,iou.toFixed(2));continue}used++
  for(let j=0;j<s;j++)for(let i=0;i<s;i++){const e=Math.min(x+i===0?99:i,y+j===0?99:j,s-1-i,s-1-j);const w=Math.min(1,Math.max(0,(e-20)/120))*(820/s)**2;if(w<=0)continue;const q=(y+j)*W+x+i;sum[q]+=w*m[j*s+i];wt[q]+=w}}
const out=Buffer.alloc(W*H);for(let i=0;i<W*H;i++)out[i]=wt[i]>.02?Math.round(sum[i]/wt[i]):vm[i]
await sharp(out,{raw:{width:W,height:H,channels:1}}).png().toFile('stack.png')
console.log('used',used)
