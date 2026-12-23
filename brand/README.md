# GuestLight brand

The GuestLight mark is a gold G whose crossbar becomes the stand of a microphone: the pill-shaped mic head rests in a U holder inside the G. The gradients make it look lit by a stage light.

## Files

| File | Use |
| --- | --- |
| `logo-mark.svg` | The mark alone, transparent background. Docs, splash screens, anywhere a logo sits on navy or dark. |
| `app-icon.svg`, `app-icon-1024.png` | Full app icon: navy rounded tile with the mark. Store listings, social avatars. |
| `app-icon-small.svg` | Simplified icon for 32 px and below: thicker strokes, no shine. |
| `wordmark-on-light.svg` / `.png` | Icon plus "GuestLight" for white or light backgrounds. |
| `wordmark-on-dark.svg` / `.png` | Icon plus "GuestLight" for navy or dark backgrounds. |

The wordmark text is converted to outlines (Sora Bold), so it looks the same everywhere without the font installed.

The app's own icons live in `public/`: `favicon.ico`, `favicon.svg`, `icon.svg`, `apple-touch-icon.png`, `pwa-192.png`, `pwa-512.png` and `maskable-512.png`. They are wired into `index.html` and the PWA manifest in `vite.config.ts`.

## Colors

| Name | Hex | Use |
| --- | --- | --- |
| Navy | `#1E1B4B` | Icon tile, dark backgrounds, wordmark "Guest" on light |
| Gold | `#FFE89A` → `#FFC83D` → `#FF9A1F` | The G (gradient, top-left to bottom-right) |
| Rose | `#FFA3B4` → `#FF5C7A` → `#D93655` | The mic head (gradient) |
| Coral | `#E0405C` | Wordmark "Light" on light backgrounds |
| Yellow | `#FFC83D` | Wordmark "Light" on dark backgrounds |

## Proportions

- The mark fills about 72% of the icon tile, in line with standard app-icon proportions.
- Rounded tiles use a corner radius of 22.37% of the tile's width, close to the macOS and iOS icon shape.
- `apple-touch-icon.png` and `maskable-512.png` are full-bleed squares, because iOS and Android apply their own masks. The mark stays inside Android's 80% safe zone.

## Don'ts

- Don't recolor the mark or put it on busy photos; use the navy tile instead.
- Don't add a spotlight beam or overlay; the gradient is the light.
- Don't stretch, rotate or outline the mark.
