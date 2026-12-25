/** What draws the city: a graphics card, the processor's own graphics, or no hardware at all. */
export interface Gpu {
  name: string;
  /** 'built-in': many laptops have this and a stronger card, and browsers often pick this one. */
  kind: 'card' | 'built-in' | 'software';
}

/** Read the name that the browser gives for its renderer; null when it keeps it to itself. */
export function gpuOf(renderer: string | null | undefined): Gpu | null {
  if (!renderer) return null;
  // "ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 (0x000025A2) Direct3D11 vs_5_0 ps_5_0, D3D11)"
  const inside = /^ANGLE \([^,]+, (.*)\)$/.exec(renderer)?.[1] ?? renderer;
  const name = inside
    .replace(/^ANGLE Metal Renderer: /, '')
    .replace(/,? or similar$/, '')
    .replace(/ \(0x[0-9a-f]+\).*$/i, '')
    .replace(/ (Direct3D|OpenGL|Vulkan).*$/, '')
    .replace(/,[^,]*$/, '')
    .replace(/\((R|TM)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name || /^(webkit|mozilla|google)\b/i.test(name)) return null;
  const kind = /swiftshader|llvmpipe|basic render|software/i.test(renderer)
    ? 'software'
    : /intel(?!.*\barc\b)|radeon(\(tm\))? (vega \d+ )?graphics/i.test(inside)
      ? 'built-in'
      : 'card';
  const known = /swiftshader|llvmpipe/i.exec(renderer)?.[0];
  return { name: known ?? name, kind };
}

export function readGpu(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name: unknown = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  return gpuOf(typeof name === 'string' ? name : null);
}
