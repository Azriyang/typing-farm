const fs=require('fs'),ts=require('typescript');
function loadTs(f,c){const s=fs.readFileSync(f,'utf8'),j=ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,m={exports:{}};new Function('module','exports','require',j)(m,m.exports,(x)=>x==='./maps'?loadTs('src/maps/index.ts',c):x==='./data'?loadTs('src/maps/data.ts',c):x==='../world'||x==='./world'?c.w.exports:{});return m.exports;}
const c={w:{exports:{}}};const w=loadTs('src/world.ts',c);Object.assign(c.w.exports,w);
const maps=loadTs('src/maps/index.ts',c),data=loadTs('src/maps/data.ts',c);
w.buildScene('town');const size=w.sceneSize('town'),map=maps.parseMap(data.TOWN_MAP);
const design=new Set([',','.','=','_','>','^'].map(x=>x.charCodeAt(0)));
let mine=0,des=0;const extra=[],missing=[];
for(let y=0;y<size.h;y++)for(let x=0;x<size.w;x++){const ch=map.rows[y][x],mw=!w.isBlockedTile(x,y),dw=design.has(ch.charCodeAt(0));if(mw)mine++;if(dw)des++;if(mw&&!dw)extra.push([x,y,ch]);if(!mw&&dw)missing.push([x,y,ch]);}
console.log('town 我的可走:',mine,'设计:',des);
console.log('多:',extra.map(e=>`(${e[0]},${e[1]})'${e[2]}'`).join(' '));
console.log('少:',missing.map(e=>`(${e[0]},${e[1]})'${e[2]}'`).join(' '));
