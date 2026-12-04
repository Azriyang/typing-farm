const fs=require('fs'),ts=require('typescript');
function loadTs(f,c){const s=fs.readFileSync(f,'utf8'),j=ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,m={exports:{}};new Function('module','exports','require',j)(m,m.exports,(x)=>x==='./maps'?loadTs('src/maps/index.ts',c):x==='./data'?loadTs('src/maps/data.ts',c):x==='../world'||x==='./world'?c.w.exports:{});return m.exports;}
const c={w:{exports:{}}};const w=loadTs('src/world.ts',c);Object.assign(c.w.exports,w);
for(const s of ['farm','town','forest']){w.buildScene(s);const{ w:W,h:H}=w.sceneSize(s);let walk=0;for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(!w.isBlockedTile(x,y))walk++;
let seen=new Set(),q=[];let st=null;for(let y=0;y<H&&!st;y++)for(let x=0;x<W;x++)if(!w.isBlockedTile(x,y)){st=[x,y];break;}q.push(st);seen.add(st.join(','));
while(q.length){const[x,y]=q.shift();for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy,k=a+','+b;if(a<0||b<0||a>=W||b>=H||seen.has(k)||w.isBlockedTile(a,b))continue;seen.add(k);q.push([a,b]);}}
console.log(`${s}: ${W}×${H} 可走=${walk} 可达=${seen.size} 孤立=${walk-seen.size}`);}
