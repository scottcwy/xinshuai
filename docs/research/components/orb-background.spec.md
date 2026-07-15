# OrbBackground Specification

## Overview

- **Target file:** `src/components/visuals/orb-background.tsx`
- **Reference:** `https://meeai.mantrakshdevs.com/`
- **Interaction model:** time-driven WebGL animation; optional pointer-driven warp
- **Scope:** the fixed background effect only, not the surrounding MeeAi landing page

## Layer topology

The reference inserts three viewport-fixed siblings before the navigation:

```text
body
├── canvas#bg-stars (z-index: 4)
├── div#bg-blur (z-index: 3)
└── canvas#orb-bg (z-index: 2)
```

All three layers cover the viewport and use `pointer-events: none`. Page content sits above the effect. The orb and blur are transparent; the page background supplies the dark base.

## Exact reference values

### WebGL canvas

- CSS: `position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; z-index: 2; pointer-events: none`
- Context: `webgl({ alpha: true, premultipliedAlpha: false })`
- Clear: `clearColor(0, 0, 0, 0)`
- Backing store: `floor(innerWidth * devicePixelRatio)` × `floor(innerHeight * devicePixelRatio)`
- CSS size: viewport width/height in CSS pixels
- Blend: `enable(BLEND)` and `blendFunc(ONE, ONE_MINUS_SRC_ALPHA)`
- Full-screen triangle: `[-1, -1, 3, -1, -1, 3]`
- Uniforms: `iTime`, `iRes`, `hover`, `rot`, `hoverIntensity`
- Default uniforms: `hover = 1`, `hoverIntensity = .2`, `iTime = .001 * timestamp`
- Rotation state: `p += .3 * elapsedSeconds`

### Vertex shader

```glsl
attribute vec2 pos;
varying vec2 vUv;
void main() {
  vUv = pos * .5 + .5;
  gl_Position = vec4(pos, 0., 1.);
}
```

### Fragment shader model

The source contains:

- `hash33(vec3)` value noise hash;
- `snoise(vec3)` simplex-style 3D noise;
- `extractAlpha(vec3)` premultiplied output conversion;
- `draw(vec2)` for the orb body, noisy radius, edge falloff, rotating highlight and color blend;
- `main()` for centered aspect-correct coordinates, rotation, hover warp, and output.

Shader constants:

```glsl
const vec3 bc1 = vec3(.611765, .262745, .996078);
const vec3 bc2 = vec3(.298039, .760784, .913725);
const vec3 bc3 = vec3(.062745, .078431, .600000);
const float IR = 0.6;
const float NS = 0.65;
```

The final color clamps to `[0, 1]` and writes `vec4(col.rgb * col.a, col.a)`.

## Stars layer

The reference uses 160 particles and reinitializes them on resize:

- `x`: random `[0, viewportWidth]`
- `y`: random `[0, viewportHeight]`
- `radius`: random `[0.3, 1.4]`
- `alpha`: random `[0.2, 0.9]`
- `speed`: random `[0.08, 0.22]`
- `drift`: random `[-0.04, 0.04]`
- `twink`: random `[0, 2π]`
- alpha per frame: `alpha * (.6 + .4 * sin(phase + twink))`
- phase increment: `.012`
- movement: `y -= speed`, `x += drift`
- wrapping: y wraps to `height + 2` below `-2`; x wraps between `-2` and `width + 2`

The implementation uses a seeded generator for stable playground comparisons while preserving these ranges.

## Blur layer

```css
background:
  radial-gradient(
    ellipse 60% 50% at 50% 40%,
    rgba(99, 102, 241, 0.18) 0,
    transparent 70%
  ),
  radial-gradient(
    ellipse 40% 35% at 70% 30%,
    rgba(245, 158, 11, 0.1) 0,
    transparent 65%
  ),
  radial-gradient(
    ellipse 35% 30% at 30% 60%,
    rgba(26, 151, 111, 0.12) 0,
    transparent 65%
  );
backdrop-filter: blur(32px);
-webkit-backdrop-filter: blur(32px);
```

The component exposes blur strength through `--orb-blur-strength` and preserves the gradient geometry.

## States and fallback

- **Default:** animated WebGL orb, 160 stars, reference blur, no pointer interaction.
- **Interactive:** optional pointer listener maps normalized pointer coordinates into bounded hover and rotation uniforms.
- **Reduced motion:** media query or explicit prop freezes time and pointer response while retaining a static render.
- **WebGL unavailable/compile failure:** keep the layer stack mounted and show a static CSS radial-gradient orb with no console-throwing failure.
- **Unmount:** cancel RAF, remove resize/media/pointer listeners, and delete WebGL program/buffer.

## Responsive behavior

- **Desktop (1440px):** viewport-fixed full-screen canvases; orb scales from the short viewport dimension and remains centered.
- **Tablet (768px):** same layout and shader; backing store follows DPR and short dimension.
- **Mobile (390px):** same layout; no page-specific minimum width; the playground control panel stacks and remains scrollable above the effect.

## Playground controls

`/dev/orb` passes local state to the component for speed, rotation speed, hover intensity, star count, star speed, blur strength, interactive pointer, star visibility, and reduced-motion preview. The default reset must return to the values above.
