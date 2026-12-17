import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync } from 'node:fs';
import { checkSvg } from './tools/sanitize-svg.ts';

// Official logo files are imported as `...svg?logo`: checked at build time (any script, event
// handler or external reference stops the build; the file is never altered) and turned into a
// data: URI for an <img>, so the logo is never parsed as HTML and never enters the 3D scene.
function officialLogo(): Plugin {
  return {
    name: 'pending-official-logo',
    enforce: 'pre',
    load(id) {
      if (!id.endsWith('.svg?logo')) return null;
      const file = id.slice(0, -'?logo'.length);
      const raw = readFileSync(file, 'utf8');
      const clean = checkSvg(raw, file);
      const uri = `data:image/svg+xml;base64,${Buffer.from(clean, 'utf8').toString('base64')}`;
      return `export default ${JSON.stringify(uri)};`;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [officialLogo(), viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: () => true,
    cssCodeSplit: false,
    modulePreload: false,
    reportCompressedSize: false,
  },
});
