/**
 * The first-load cover (#boot in index.html): a calm canvas-coloured screen
 * with the eyes logo, painted with the very first byte of HTML. It stays until
 * the page is fully set up (camera measured, fonts in, first frame drawn), then
 * fades away as the intro starts, so a visitor never sees the half-built page
 * or a jump.
 */
let done = false
let open = () => {}
/** settles when the cover lifts: heavy setup waits for it, so it never holds the page back */
export const opened = new Promise<void>((ok) => (open = ok))
const waiting: (() => void)[] = []
let begun = false
function begin() {
  if (begun) return
  begun = true
  window.removeEventListener('scroll', begin)
  waiting.splice(0).forEach((f) => f())
}
/**
 * Work nobody sees on the first screen (pictures further down the page): held
 * back until the page has opened and gone quiet, so it never competes with what
 * the visitor is waiting for. The first scroll, or a link straight to another
 * page, starts it at once.
 */
export function afterBoot(f: () => void) {
  if (begun) f()
  else {
    waiting.push(f)
    window.addEventListener('scroll', begin, { passive: true })
    if (location.hash.length > 1 && location.hash !== '#hello') begin()
  }
  return () => {
    const i = waiting.indexOf(f)
    if (i >= 0) waiting.splice(i, 1)
  }
}

export function bootReady() {
  if (done) return
  done = true
  open()
  // the intro first (it is the busiest moment), then whatever was waiting
  window.setTimeout(() => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(begin, { timeout: 1500 })
    else begin()
  }, 1200)
  document.documentElement.classList.remove('is-booting')
  const el = document.getElementById('boot')
  if (!el) return
  el.classList.add('is-out')
  const remove = () => el.remove()
  el.addEventListener('transitionend', remove, { once: true })
  window.setTimeout(remove, 1000)
}
