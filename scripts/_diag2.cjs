const fs=require('fs'),ts=require('typescript');
function loadTs(file,ctx){const src=fs.readFileSync(file,'utf8');const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;const m={exports:{}};const req=(x)=>{if(x==='./maps')return loadTs('src/maps/index.ts',ctx);if(x==='./data')return loadTs('src/maps/data.ts',ctx);if(x==='../world'||x==='./world')return ctx.world.exports;return{};};new Function('module','exports','require',js)(m,m.exports,req);return m.exports;}
const ctx={world:{exports:{}}};const w=loadTs('src/world.ts',ctx);Object.assign(ctx.world.exports,w);
const maps=loadTs('src/maps/index.ts',ctx),data=loadTs('src/maps/data.ts',ctx);
w.buildScene('farm');
const size=w.sceneSize('farm');const map=maps.parseMap(data.FARM_MAP);
const BLOCKED=new Set([2,4,5,6,7,15,11,12,14]);
let byBlocked=0,byFull=0;
const diff=[];
for(let y=0;y<size.h;y++)for(let x=0;x<size.w;x++){
  const t=w.tileAt(x,y);const full=!w.isBlockedTile(x,y);const basic=!BLOCKED.has(t);
  if(basic)byBlocked++;if(full)byFull++;
  if(basic&&!full)diff.push([x,y,map.rows[y][x]]);
}
console.log('仅地形BLOCKED表可走:',byBlocked);
console.log('含旧坐标阻挡(isBlockedTile)可走:',byFull);
console.log('被旧坐标额外阻挡的格数:',diff.length);
console.log('样例:',diff.slice(0,15).map(d=>`(${d[0]},${d[1]})'${d[2]}'`).join(' '));
// 设计口径：, . = _ > + f
let designWalk=0;const counts={};
for(let y=0;y<size.h;y++)for(let x=0;x<size.w;x++){const ch=map.rows[y][x];counts[ch]=(counts[ch]||0)+1;if(',.= _>f+'.includes(ch))designWalk++;}
console.log('设计字符口径(, . = _ > f +)可走:',designWalk);
console.log('去掉+:',designWalk-counts['+'],' 去掉+和f:',designWalk-counts['+']-counts['f']);
