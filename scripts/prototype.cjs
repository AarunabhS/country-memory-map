// Optional, portable stakeholder copy. The hosted entry point still runs unbundled.
// Reuse the repo's existing esbuild installation (npm ci --prefix multiplayer-server).
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require(require.resolve('esbuild', {paths:[path.resolve('multiplayer-server')]}));
const read = file => fs.readFileSync(file, 'utf8');
const svg = file => 'data:image/svg+xml;base64,' + fs.readFileSync(file).toString('base64');
const flags = Object.fromEntries(fs.readdirSync('flags').filter(name => /^[a-z]{2}\.svg$/.test(name))
  .map(name => [name.slice(0,2), svg('flags/' + name)]));
if (Object.keys(flags).length !== 195) throw new Error('Incomplete flag inventory');
// Keep photo data out of the hosted entry point. Read the reviewed list only.
const photos = Object.fromEntries(fs.readdirSync('public/landmarks')
  .filter(file=>/^\d{2}\.jpg$/.test(file)).sort()
  .map(file=>[file,'data:image/jpeg;base64,' + fs.readFileSync('public/landmarks/' + file).toString('base64')]));
if (Object.keys(photos).length !== 30) throw new Error('Incomplete landmark inventory');
const script = text => '<script>' + text.replace(/<\/script/gi, '<\\/script') + '</script>';
const moduleBundle = esbuild.buildSync({
  entryPoints:['src/app.js'], format:'iife', target:'es2022', bundle:true, write:false,
  minify:true, define:{'import.meta.url':'location.href'}
}).outputFiles[0].text;
const standalone = read('index.html')
  .replaceAll('public/compass.svg', svg('public/compass.svg'))
  .replace(/<link rel="stylesheet" href="([^"?]+)(?:\?[^"]+)?">/g, (_, file) => '<style>' + read(file) + '</style>')
  .replace(/<script (?:type="module" )?src="([^"?]+)(?:\?[^"]+)?"><\/script>/g, (_, file) => {
    if (file === 'src/app.js') return script('window.CMM_LANDMARKS=' + JSON.stringify(photos)) + script(moduleBundle);
    if (file === 'game-ui.js') return script(read('quiz-data.js')) + script(read('quiz-game.js')) + script(read(file));
    if (file === 'flag-component.js') {
      return script('window.CMM_FLAGS=' + JSON.stringify(flags)) +
        script(read(file).replace('return `' + '${options.assetDirectory', 'return window.CMM_FLAGS[code] || `' + '${options.assetDirectory'));
    }
    return script(read(file));
  });
if (/<script [^>]*src=|<link rel="stylesheet"/.test(standalone)) throw new Error('Unbundled asset');
fs.mkdirSync('dist', {recursive:true});
fs.writeFileSync('dist/Country-Memory-Map.html', standalone);
console.log('Created dist/Country-Memory-Map.html with ' + Object.keys(flags).length + ' flags and ' + Object.keys(photos).length + ' landmark photos');
