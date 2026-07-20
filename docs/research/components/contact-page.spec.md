# ContactPage Specification

## Overview

- Target files: `src/blocks/staraigc/contact-page.tsx`, `src/components/staraigc/contact-form.tsx`, `src/styles/globals.css`
- Reference: `https://meeai.mantrakshdevs.com/contact`
- Interaction model: static layout, hover cards, native form controls

## DOM structure

- `StarPublicShell` with navigation, footer, orb background, and no generic CTA.
- Contact hero with uppercase amber eyebrow and a two-line display heading.
- Contact workspace grid:
  - Left column: image card followed by collaboration information card.
  - Right column: form card with heading, paired fields, full-width controls, and submit button.
- Contact channel grid with mail, location, and social/instant-contact cards.

## Computed styles

### Desktop geometry, 1440px

- Container: x=60, width=1320, horizontal padding=12px.
- Hero content: x=182, width=1076; eyebrow y=383; heading y=424.
- Hero heading: 120px, weight 900, line-height 120px.
- Workspace: y=1100, 5/12 + 7/12 columns.
- Form column: x=671, width=648.
- Form title: 40px, weight 600, line-height 60px.
- Paired fields: 312px each with 24px gap.
- Inputs: height 57px, 16px/24px type, transparent background, 16px 0 padding.
- Textarea: height 177px.
- Submit: 648x82px, rgba(255,255,255,.05), 1px rgba(255,255,255,.12) border, 16px radius, 20px 40px padding.
- Contact channel cards: three equal columns; body copy 16px/25.6px.

### Mobile geometry, 390px

- Container: width 390px with 12px outer padding.
- Hero heading: 60px, weight 900, line-height 60px.
- Workspace: single column; card content x=37 and width=316.
- Form title: about 28px/42px.
- Inputs: 316x57px; textarea 316x177px.
- Submit: 316x66px, 12px radius, 12px 24px padding, 18px type.

## Visual tokens

- Page background: `#09060e`.
- Primary accent: `#f59e0b`.
- Secondary accent: `#6366f1`.
- Success accent: `#1a976f`.
- Main text: `#fff`.
- Muted text: rgba(255,255,255,.6).
- Card surface: rgba(255,255,255,.02-.05), 1px rgba(255,255,255,.1-.12) border, 16px radius.
- Typeface: Plus Jakarta Sans Variable.

## States and behaviors

- Card hover: radial accent glow fades in over 500ms; border becomes accent at 30% opacity.
- Icon hover: icon tile receives solid accent and rotates 12 degrees.
- Input focus: bottom border brightens; no box shadow or filled background.
- Submit hover: background increases to rgba(255,255,255,.1); circular arrow shifts diagonally.
- Reduced motion: transforms and transitions are disabled by the project-wide rule.

## Assets

- Reference image: `public/meeai-contact/ai-hand.png` downloaded from `/images/ai-hand.png`.
- Icons: Lucide `Mail`, `MapPin`, `Radio`, and `ArrowUpRight`.

## Project content mapping

- Hero: `联系我们` / `让我们开始一场对话。`
- Collaboration: `hello@staraigc.cn`, Nanjing headquarters, nationwide remote service.
- Form fields retain the current data contract: name, company, email, service, budget, and message.
- Contact channels use the current project's email, office positioning, and Xiaohongshu presence.

## Responsive behavior

- Desktop >= 992px: 5/12 + 7/12 workspace and three channel cards.
- Tablet < 992px: workspace stacks; channel grid may remain two columns until 768px.
- Mobile < 768px: all cards stack, hero title reduces to 60px, and card padding reduces to 25px.
- Small mobile < 640px: paired form fields become one column.
