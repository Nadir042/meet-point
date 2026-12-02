# Mobile journal home layout design

## Goal

Make the gathering calendar reachable quickly on 320px and 390px screens without changing the established desktop journal composition or the product's paper-journal visual language.

## Scope

- Compact the mobile journal introduction and primary action.
- Replace the tall selected-day preview with a summary card no taller than approximately 240px.
- Show one selected activity in the summary while retaining the total activity count and a link to the full journal.
- Remove the decorative calendar companion panel on narrow screens.
- Keep the mobile summary statistics compact.
- Prevent the workspace menu and primary journal action from wrapping at 320px.
- Preserve the existing desktop layout and all journal functionality.

## Mobile composition

The page keeps the same order—introduction, selected day, summary, calendar—but reduces non-task content. The selected-day summary contains the date, activity count, time, status, title, member count, and one full-width action. Photos and feelings remain available in the detail view rather than occupying the overview.

On days with multiple activities, the overview presents the first activity and reports the total in the heading. Empty days use the same compact card height and retain the create action.

## Responsive rules

- At 480px and below, the selected-day card is capped at approximately 240px and hides the photo preview and feeling excerpt.
- At 360px and below, the handwritten helper text is removed and the workspace menu becomes an icon control with an accessible text label.
- Primary touch actions remain at least 44px high and keep Chinese labels on one line.
- Decorative content may be hidden on mobile, but no journal action is removed.

## Verification

- Inspect 320×700 and 390×844 viewports for overflow, wrapping, component dimensions, and calendar position.
- Inspect a desktop viewport around 1440px to confirm the two-column hero and selected-day preview are unchanged.
- Run `npm run check`, `npm test`, and the Impeccable detector over the changed markup.
