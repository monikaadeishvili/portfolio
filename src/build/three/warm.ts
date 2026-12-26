/**
 * Getting shaders ready without freezing the page. A program that is asked
 * about (or drawn with) before the driver has finished it blocks the main
 * thread; compileFor polls instead. Two things make or break it:
 *   · three builds a different program for the screen than for a render target
 *     (tone mapping, output colour space), so each scene has to be compiled
 *     with the target it will be drawn into, or the work is thrown away and
 *     done again, blocking, on the first visible frame;
 *   · three's error check asks for the info log on first use, which blocks too:
 *     dev only.
 */
import type { Camera, Object3D, WebGLRenderer, WebGLRenderTarget } from 'three'

export function quietChecks(r: WebGLRenderer) {
  r.debug.checkShaderErrors = import.meta.env.DEV
}

/** build every program `scene` needs when drawn into `target` (null: the canvas) */
export function compileFor(r: WebGLRenderer, scene: Object3D, cam: Camera, target: WebGLRenderTarget | null) {
  const was = r.getRenderTarget()
  r.setRenderTarget(target)
  // the programs are requested here and now; only the waiting is async
  const left = r.compile(scene, cam)
  r.setRenderTarget(was)
  // three's own compileAsync throws (and never settles) when a material is
  // disposed while it waits, e.g. a resize that rebuilds the page: a material
  // without a program has nothing left to wait for
  return new Promise<void>((ok) => {
    const poll = () => {
      left.forEach((m) => {
        const p = (r.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram
        if (!p || p.isReady()) left.delete(m)
      })
      if (left.size) setTimeout(poll, 10)
      else ok()
    }
    poll()
  })
}

/** let the browser draw a frame between two heavy steps */
export const breathe = () => new Promise<void>((ok) => setTimeout(ok, 0))
