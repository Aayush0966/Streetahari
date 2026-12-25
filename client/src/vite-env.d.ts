/// <reference types="vite/client" />

/** Hashes of the files in public/ by address; empty in dev (cachePlugin.ts). */
declare module 'virtual:versions' {
  const versions: Record<string, string>;
  export default versions;
}
