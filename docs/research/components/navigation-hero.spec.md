# NavigationHero Specification

## Overview

- Target: `src/blocks/staraigc/navigation-hero.tsx`
- Reference: `docs/design-references/meeai-index2/desktop-top-1440.png`, `mobile-top-390.png`
- Interaction: fixed navigation + click mobile menu + time-driven hero gradients/marquee.

## Exact styles

- Page background `#09060e`; text `#d9d9eb`; font Plus Jakarta Sans.
- Header fixed top, z-index 50, translucent `rgba(14,14,33,.6)`, blur 30px, bottom border `rgba(255,255,255,.1)`.
- Container max-width 1320px, horizontal padding 24px.
- Hero min-height 100vh; desktop padding 180px 0 100px; mobile 150px 0 72px.
- H1 desktop 80px/1.1, mobile 48px/1.08, weight 700; outline line transparent with 1.5px white 40% stroke and italic.
- Announcement badge: white 6% background, blur 20px, 1px white 12% border, pill radius.
- CTA uses purple-white-purple animated gradient, pill radius, 20px vertical/48px horizontal padding.
- Five radial circles: amber, purple, cyan, red, yellow at 0.18–0.30 alpha.
- Marquee bordered top/bottom, 24s linear loop; logo height 45px desktop, 35px mobile, white at 30% opacity.

## Content

- Navigation: 首页 `/`, 关于 `/about`, 案例 `/portfolio`, AIGC学院 `/academy`, 联系我们 `/contact`.
- Hero content is imported from `content.ts`; all CTA routes use `/contact`.

## Responsive

- Desktop navigation at >=1200px.
- Mobile shows compact logo, contact CTA and menu button; menu opens beneath header.
