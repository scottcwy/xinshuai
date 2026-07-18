# MeeAI Contact Page Topology

Target: `https://meeai.mantrakshdevs.com/contact`

## Page order

1. Fixed global navigation, 71px desktop / 67px mobile.
2. Contact hero, vertically centered in a tall first viewport.
3. Contact workspace, two columns on desktop and one column on mobile.
4. Three contact-channel cards, three columns on desktop and one column on mobile.
5. Global footer.

## Contact-page boundaries

- The project keeps its existing global navigation and footer so the contact page remains consistent with the other public pages.
- The contact page does not render the generic conversion CTA. The reference moves directly from contact channels into the footer.
- The fixed orb background remains a global project visual and sits behind all contact sections.

## Interaction models

- Hero: static composition with the existing ambient background.
- Contact cards: hover-driven border, glow, icon rotation, and color changes.
- Form: native input/select behavior; existing validation and `mailto:` submission remain intact.
- Contact channels: hover-driven card and icon states.
- Responsive layout: CSS breakpoint driven; two-column workspace stacks below 992px, field pair stacks below 640px.
