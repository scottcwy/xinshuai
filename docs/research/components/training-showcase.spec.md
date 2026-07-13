# TrainingShowcase Specification

## Overview

- Target: `src/blocks/staraigc/training-showcase.tsx`
- Interaction: hover-driven course cards and click-driven path tabs.

## Exact styles

- Section padding 100px 0; container max-width 1320px.
- Section label pill uses purple at 12% alpha.
- H2 desktop 56px/1.15, mobile 38px; first line italic normal weight, second line gradient and bold.
- Glass cards: white 5% background, 1px white 10% border, blur 35px, radius 16px, 500ms transition.
- Course grid desktop spans 8/4 then 4/8 columns; tablet two columns; mobile one column.
- Card hover lifts 8px and changes background/border to its accent at 8%/30%; icon rotates -10deg.
- Decorative pulse circle is 120px, positioned -20px right/bottom, 2s pulse.
- Learning paths use 5/7 column layout. Tab buttons have white 5% background and 1px border; active uses purple 10%, purple border and shadow.
- Detail panel has progress bar, badges, dashed glass inset and 300ms fade/translate transition.

## Content

- Four course families and two learning paths come from `content.ts`.
- Buttons link to `/academy` or `/contact` only.

## Responsive

- Below 992px path selector stacks above detail panel.
- Below 768px card padding reduces from 40px to 28px.
