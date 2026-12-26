import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
const { name } = JSON.parse(await readFile('package.json','utf8'))
await build({
  entryPoints:['src/index.ts'], bundle:true, packages:'external', platform:'node',
  format:'esm', target:'node24', outfile:'lib/index.js', charset:'utf8'
})
await build({
  entryPoints:['src/client.tsx'],bundle:true, external:['react','react/jsx-runtime'],
  format:'cjs',target:'es2022',platform:'browser',jsx:'automatic',charset:'utf8',
  outfile:'lib/client.js',
  banner:{js:`window.__ModuleLoader__.load({id:${JSON.stringify(name)},factory:require=>{var module={exports:{}};var exports=module.exports;`},
  footer:{js:'return module.exports;}});'}
})
