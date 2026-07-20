# MeeAI Contact Page Behaviors

## Reference observations

- The navigation stays fixed and uses a translucent dark background.
- Page entrance animation is a vertical fade-up in the reference. The project does not add a new animation dependency; contact elements use the existing page motion language.
- Cards use a 500ms ease-in-out hover transition. Hover adds a low-opacity radial glow, increases the accent border, and rotates the icon tile by 12 degrees.
- Inputs are transparent with a bottom border. Focus keeps the transparent surface and brightens the border instead of creating a filled control.
- The submit button is full width. Desktop height is 82px with a 16px radius; mobile height is 66px with a 12px radius.

## Responsive observations

- Desktop, 1440x1000: page height about 3080px; hero copy begins near y=383; contact workspace begins near y=1100.
- Desktop workspace: 5/12 information column and 7/12 form column inside a 1320px container.
- Mobile, 390x844: page height about 4711px on the reference; hero heading is 60px/60px; workspace stacks with 25px inner card padding.
- Mobile field pair is single column. Inputs remain 57px high and textarea remains 177px high.
- Contact channel cards stack with generous vertical separation.

## Accessibility behavior retained

- Visible labels remain associated with controls.
- Invalid fields keep `aria-invalid` and error descriptions.
- Submission status remains announced through an `aria-live` region.
- Reduced-motion users receive no decorative transform animation.
