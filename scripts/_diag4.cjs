const fs=require('fs'),ts=require('typescript');
function loadTs(f,c){const s=fs.readFileSync(f,'utf8'),j=ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,m={exports:{}};new Function('module','exports','require',j)(m,m.exports,(x)=>x==='./maps'?loadTs('src/maps/index.ts',c):x==='./data'?loadTs('src/maps/data.ts',c):x==='../world'||x==='./world'?c.w.exports:{});return m.exports;}
const c={w:{exports:{}}};const w=loadTs('src/world.ts',c);Object.assign(c.w.exports,w);
const maps=loadTs('src/maps/index.ts',c),data=loadTs('src/maps/data.ts',c);
w.buildScene('farm');const size=w.sceneSize('farm'),map=maps.parseMap(data.FARM_MAP);
const designWalk=new Set([',','.','=','_','>','f'].map(x=>x.charCodeAt(0)));
let mine=0,design=0;const extra=[];const missing=[];
for(let y=0;y<size.h;y++)for(let x=0;x<size.w;x++){
  const ch=map.rows[y][x],myWalk=!w.isBlockedTile(x,y),desWalk=designWalk.has(ch.charCodeAt(0));
  if(myWalk)mine++;if(desWalk)design++;
  if(myWalk&&!desWalk)extra.push([x,y,ch]);
  if(!myWalk&&desWalk)missing.push([x,y,ch]);
}
console.log('我的可走:',mine,' 设计可走:',design);
console.log('我多算的格(不该可走却可走):',extra.length,extra.slice(0,20).map(e=>`(${e[0]},${e[1]})'${e[2]}'`).join(' '));
console.log('我少算的格(设计可走却阻挡):',missing.length,missing.slice(0,20).map(e=>`(${e[0]},${e[1]})'${e[2]}'`).join(' '));
