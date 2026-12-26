import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { HtmlTagDescriptor, Plugin } from 'vite';

const VERSIONS = 'virtual:versions';

/** Asked for by the page itself, before the code that reads them has even arrived. */
const EARLY = ['/tiles/phase0.json', '/tiles/extras.json', '/people/people.bin'];

const PICTURE = '/loading/city.webp';

/** Hosts squeeze text on the way out but not these; kit/asset.ts opens them again. */
const SQUEEZE = ['/people/people.bin', '/models/props.bin'];

/**
 * Fonts for browsers that cannot run the city anyway, pictures for link previews and the page.
 */
const SKIP = /\.woff$|\.html$|^\/(sw\.js|card\.jpg|icon-180\.png|textures\/(skins|relief)\.webp)/;

/**
 * Everything the city needs, kept by the browser until it really changes. Data files get a
 * hash of their contents in their address (asset() in kit/asset.ts, from `virtual:versions`),
 * the page starts the large downloads at once, and a service worker (sw.template.js) keeps
 * them all for the next visit. In dev there are no hashes and no service worker.
 */
export function cachePlugin(): Plugin {
  let publicDir = '';
  let build = false;
  let versions: Record<string, string> = {};
  const address = (path: string) => (versions[path] ? `${path}?v=${versions[path]}` : path);
  return {
    name: 'itahari-cache',
    configResolved(config) {
      publicDir = config.publicDir;
      build = config.command === 'build';
    },
    buildStart() {
      versions = {};
      if (!build) return;
      for (const entry of readdirSync(publicDir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = join(entry.parentPath, entry.name);
        const hash = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10);
        versions[`/${relative(publicDir, file).split(sep).join('/')}`] = hash;
      }
    },
    resolveId: (id) => (id === VERSIONS ? `\0${VERSIONS}` : null),
    load: (id) => (id === `\0${VERSIONS}` ? `export default ${JSON.stringify(versions)}` : null),
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        // The first paint and the React splash use one cache entry, even across updates.
        const picture: HtmlTagDescriptor = {
          tag: 'style',
          children: `:root { --city-picture: url("${address(PICTURE)}"); }`,
          injectTo: 'head',
        };
        if (!bundle) return [picture];
        const link = (attrs: HtmlTagDescriptor['attrs']): HtmlTagDescriptor => ({
          tag: 'link',
          attrs,
          injectTo: 'head',
        });
        const world = Object.values(bundle).find((f) => f.type === 'chunk' && f.name === 'World');
        return [
          // Seen first, so asked for first.
          link({ rel: 'preload', as: 'image', fetchpriority: 'high', href: address(PICTURE) }),
          picture,
          ...(world
            ? [link({ rel: 'modulepreload', crossorigin: true, href: `/${world.fileName}` })]
            : []),
          ...EARLY.map((f) =>
            link({ rel: 'preload', as: 'fetch', crossorigin: true, href: address(f) }),
          ),
        ];
      },
    },
    generateBundle(_options, bundle) {
      for (const path of SQUEEZE)
        this.emitFile({
          type: 'asset',
          fileName: path.slice(1),
          source: gzipSync(readFileSync(join(publicDir, path)), { level: 9 }),
        });
      const files = [
        ...Object.keys(bundle).map((f) => `/${f}`),
        ...Object.keys(versions).map(address),
      ];
      const known = files.filter((f) => !SKIP.test(f) && !SQUEEZE.includes(f));
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: readFileSync(join(import.meta.dirname, 'sw.template.js'), 'utf8').replace(
          '= __FILES__;',
          `= ${JSON.stringify([...new Set(known)].sort())};`,
        ),
      });
    },
  };
}
