const fs = require('fs');
const files = {
  farm: 'farm-40x30.txt', town: 'town-40x30.txt', forest: 'forest-24x18.txt',
  pasture: 'pasture-24x18.txt', windmill: 'windmill-25x15.txt'
};
let out = '/* 自动生成：由 scripts/gen-map-data.cjs 从 src/maps/*.txt 生成，勿手改。 */\n\n';
for (const [key, file] of Object.entries(files)) {
  const raw = fs.readFileSync('src/maps/' + file, 'utf8').replace(/\r\n/g, '\n');
  out += `export const ${key.toUpperCase()}_MAP = ${JSON.stringify(raw)};\n`;
}
fs.writeFileSync('src/maps/data.ts', out);
console.log('生成 src/maps/data.ts:', Object.keys(files).join(', '));
