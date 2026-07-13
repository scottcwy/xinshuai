# MeeAi index2 Behavior Notes

- Header: fixed, `rgba(14,14,33,.6)`, 30px backdrop blur, 1px translucent bottom border.
- Hero: five large radial gradient circles use alternating diagonal motion (10–20s). Reduced-motion disables movement.
- Marquee: `scrollInfinite 24s linear infinite`; hover pauses; logos brighten and scale to 1.1.
- Cards: base transition 500ms ease-in-out; solution/blog cards lift 8px; icons rotate between -10deg and 12deg depending on card family.
- Use-case tabs: click-driven; active tab receives colored translucent background, border, and shadow.
- Resource images: zoom to 1.1 over 500ms on card hover.
- FAQ: click to expand/collapse; only local state changes.
- CTA: conic border rotates every 6s; three particles float on independent delayed 10s animations.
- Breakpoints observed: 1200px navigation collapse, 992px two-column stacks, 768px cards reduce padding, 576px compact mobile controls.
