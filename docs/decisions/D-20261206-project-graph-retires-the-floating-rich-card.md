# D-20261206-project-graph-retires-the-floating-rich-card — Project graph retires the floating rich card
**Status:** accepted (2026-12-06)

**Context.** D-219 (issue #188) added an on-demand rich card anchored to a node, opened by
double-click and later by an inspector button. The inspector drawer now shows the same analyzer
facts in full, and the floating card duplicated them with less detail. The inspector button was
reported as useless ("it opens a floating element that shows fewer details"), and its anchored
placement could leave a tall card partly off screen. The request then was to remove the card
itself, not only the button.

**Decision.**

1. The floating rich card is retired: the inspector drawer is the only node-details surface.
   Double-click no longer opens a card; a single click selects the node and opens the inspector.
2. The card-only modules (`card-position`, `card-trigger`, `card-facts`, the rich-card
   components and `use-graph-surface-card`) and their tests are deleted. The surface no longer
   owns a card layer, and the Escape ladder loses its rich-card step.
3. The inspector's "Open rich card" action and the `projectGraph.surface.card.*` strings are
   gone. The inspector keeps its own close control and the lens answer links, so reachability is
   unchanged.
4. SPEC §10's project-graph row drops "on-demand rich cards"; D-219's lens and drawer contract is
   unchanged.

**Consequences.** One details surface and one place to fix layout issues. A future on-canvas
preview needs a new decision rather than reviving the deleted modules.
