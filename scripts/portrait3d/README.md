# Portrait: cut-out and 3-D relief (Hello)

How `public/monika-new.webp` and `public/monika-new-depth.png` were made from
`MONIKA NEW IMAGE.jpeg` (4000×6000, 48 MB). Run the steps from a scratch folder.

## The cut-out (no downloads)

Apple Vision's subject mask is only 512×512, so one mask over the whole photo gives
lumpy, blurred edges. This runs it on ~40 close crops and then works the soft edges
out from the photo's own pixels.

1. `node prep.mjs` → `src.png`, an sRGB crop of the original
2. `swiftc -O tiles.swift -o tiles && ./tiles src.png fg fg 0 0 2280 3660` → `fg0.png`, the rough mask
3. `node stack.mjs` → `stack.png`, the close-crop masks averaged
4. `clang++ -O3 -std=c++17 -ffast-math matte.cpp -o matte && node matte.mjs` → `full.png`
   - against the sky: alpha from colour (hair, fringe, gaps between threads)
   - against the rock: alpha from the mask (legs, foot, hanging panel)
   - sky and rock colour taken back out of the edge pixels; camera grain reduced
   - the polygons in `matte.mjs` mark cloth and rock the masks got wrong
5. `node export.mjs` → `monika-cutout-full.png` (2021×3455) and the web copy (1404×2400)

## The depth map

Unchanged; it still fits because the framing is the same. To rebuild it: `cutout.swift` →
`defringe.mjs` → `depth.mjs` (Depth Anything V2 through transformers.js, downloads
~385 MB into `./hf-cache`) → `assets.mjs`.

The scripts import `sharp` from the website's `node_modules`; paths inside them
are absolute to this machine, so adjust them before running elsewhere.
