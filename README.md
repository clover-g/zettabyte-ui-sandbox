# UI Parts Sandbox

Interactive UI studies from ZettaByte: liquid-glass windows, a frosted folder, a zero-gravity water blob, and an iridescent bubble edge.

Live demo: https://zettabyte-ui-sandbox.pages.dev

## Parts

Catalog numbers are permanent. They are not reused or reordered.

| No. | Name | Route | Short link |
| --- | --- | --- | --- |
| No.01 | Liquid Glass | `/parts/liquid-glass/` | `/01` |
| No.02 | Liquid Glass (Water) | `/parts/liquid-glass-water/` | `/02` |
| No.03 | Frosted Folder | `/parts/frosted-folder/` | `/03` |
| No.04 | Liquid Glass + Water | `/parts/liquid-glass-wave/` | `/04` |
| No.05 | Zero-G Water Blob | `/parts/zero-g-blob/` | `/05` |
| No.06 | Bubble Edge | `/parts/bubble-edge/` | `/06` |

- **No.01 Liquid Glass.** A dark control surface beside a clear glass window. Touch or pointer movement sends water rings across the garden photo.
- **No.02 Liquid Glass (Water).** The whole panel behaves like a water surface. Pointer trails bend the garden underneath.
- **No.03 Frosted Folder.** Photo cards sit in a frosted pocket and fan out on hover, tap, or keyboard focus.
- **No.04 Liquid Glass + Water.** A smoked-to-clear glass frame. Water rings start wherever you touch or drag.
- **No.05 Zero-G Water Blob.** The thumbnail liquid-glass blob, floating over the zen garden. Poke, drag, or flick it and it wobbles back to its resting shape.
- **No.06 Bubble Edge.** A dark glass card whose rim shimmers like a soap film. The rainbow edge brightens and ripples when a pointer or finger comes close, then settles to a slow drift.

## Run

```bash
npm i
npm run dev
```

Production build:

```bash
npm run build
npm run preview
```

`npm run build` writes a static site to `dist/`. Short routes `/01` through `/06` are redirect pages, and Cloudflare Pages also reads `dist/_redirects`.

## Browsers

The parts need WebGL. WebGL2 is used when the browser provides it.

The water simulations prefer a float render target. On iPhone Safari, the code checks a half-float target and falls back to an RGBA8 target when float rendering is unavailable. No.05 keeps its soft-body simulation on the CPU and uploads the outline in an RGBA8 texture, so it does not need a float render target. No.06 draws the bubble rim in a fragment shader and does not need a float render target. If WebGL is unavailable, No.06 falls back to an SVG turbulence edge.

`prefers-reduced-motion: reduce` calms or stops the motion. If WebGL is unavailable, each part shows a still fallback.

## Image credits

Photos are cropped, resized, and color-graded for the demo. Please follow each source license if you reuse them.

- **No.01 and No.05 garden.** Pixabay, photo ID 5533531. Source: https://pixabay.com/photos/zen-meditation-yoga-spirituality-5533531/ File: https://cdn.pixabay.com/photo/2020/08/31/20/24/zen-5533531_1280.jpg License: [Pixabay Content License](https://pixabay.com/service/license-summary/). Used as `garden-replica.jpg`. The No.05 plate `garden-blob.jpg` is a cleaned crop of the site thumbnail `og.jpg`, which uses the same garden.
- **No.02 and No.04 garden.** Christian Hembert, Pexels photo ID 35298174. Source: https://www.pexels.com/photo/serene-zen-garden-with-raked-sand-and-rocks-35298174/ License: [Pexels License](https://www.pexels.com/license/). Files: `garden-water.jpg` and `garden.jpg`.
- **No.03 folder cards.** Pexels License, cropped and resized:
  - Stephen Leonardi, desert sunset, ID 28638846. https://www.pexels.com/photo/mesmerizing-sunset-over-desert-dunes-landscape-28638846/
  - birkaybolushikayesi, Erg Chebbi dunes, ID 41247290. https://www.pexels.com/photo/sunset-over-erg-chebbi-dunes-merzouga-desert-41247290/
  - Jonas Robrecht, warm canyon, ID 23430433. https://www.pexels.com/photo/canyon-glowing-in-warm-colours-23430433/
  - Markus Spiske, mountain ridge, ID 117844. https://www.pexels.com/photo/landscape-mountains-nature-sky-117844/
  - Thomas P, meadow and hills, ID 16409259. https://www.pexels.com/photo/green-forest-and-meadow-16409259/
  - MAMADO UAE, purple night skyline, ID 27880458. https://www.pexels.com/photo/a-city-skyline-at-night-with-purple-lights-27880458/
  - TheOther Kev, neon street, ID 5969560. https://www.pexels.com/photo/an-illuminated-street-at-night-5969560/
- **`og.jpg`.** Site thumbnail designed for this sandbox. The garden in it is the Pixabay photo above.
- **`thumb-a.jpg`, `thumb-b.jpg`, `thumb-c.jpg`.** Small UI thumbnails used by the sandbox chrome.

The water height field follows the same two-buffer ripple method as the MIT-licensed [sirxemic/jquery.ripples](https://github.com/sirxemic/jquery.ripples) (Copyright (c) 2017 Pim Schreurs). This repository contains an original implementation. The plugin source is not included.

## License

Code is released under the MIT License. See `LICENSE`. Copyright (c) 2026 ZettaByte. Photos remain under their own licenses.

## 日本語

ZettaByte の UI パーツ見本です。ライブデモは https://zettabyte-ui-sandbox.pages.dev です。パーツは No.01 から No.06 までで、短いリンクは `/01` から `/06` です。`npm i` のあと `npm run dev` で起動し、`npm run build` で `dist/` に書き出します。表示には WebGL が必要です。iPhone では浮動小数の描画が使えない場合、RGBA8 の代替経路を使います。写真の出典とライセンスは上の Image credits にあります。
