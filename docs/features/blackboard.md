# Blackboard for Desktop 0.58.0

Choose Settings → Layout → Blackboard in a collection or query. Create a separate view first to keep another layout available. Graph stays available as its own tile. Heart receives the standard Graph type, so other clients show Graph. A default view name may change with the layout. Custom names are retained.

The desktop stores camera, zoom, inline height and card color locally per account, space, root, block and view. Since v21 the Blackboard layout marker is an independent synchronized detail on the root object, keyed by the board. The v20 block-fields marker is a read-only compatibility source. A duplicated view has a new ID and starts with its own geometry and connections.

## Card colors

In Layout, choose Color cards by and select a status or tag property. Blackboard uses the Kanban palette and the first valid colored option. The selected property can be hidden on the card. Empty values keep the normal background. Choose None to reset. The setting is local to this view and independent of Kanban. The canvas is darker than the default cards in both themes.

## Cards and connections

- Hovering gives the card a subtle background tint like Kanban. Click the title to open an object. Click the card background to select it. Properties are temporarily display-only on Blackboard, including the unplaced drawer. Drag across displayed values or empty card space to move the card. Click the title to open its object and edit properties there. The title and remove button use the pointer cursor, the card body uses the grab cursor, and the resize and connection handles retain their directional cursors. Choose visible fields in the standard view Properties menu. Old toolbar selections are ignored. Page content stays in the object popup.
- Drag the background of a card to move it. Placement, movement and resizing snap to the visible dots at the current zoom. Newly placed cards start at a nominal width of 220 px and one title row plus up to four selected property rows. Scroll or resize to see additional properties. Saved card dimensions are retained. Multi-card moves preserve relative offsets. Resize from any edge or corner. Shift-click or Shift-drag the background for multi-selection. Remove from board clears placement only. Geometry edits require write access to the board and the affected card.
- Drag a selected card's port to another card in the same space. The source must be editable. Removing an arrow updates the source object's property.

## Connection scope in v19

Each view uses its own multi-object property. The English name includes the view name at creation and a short identifier. The key uses stable root, block and view IDs, so renaming the view preserves its connections. Separate arrow sets are ordinary Anytype data and do not limit who can see the properties.

The Shared selector is hidden. Existing board-specific views keep their data. On opening a legacy shared view the client takes a one-time snapshot of directed links between placed objects in the filtered result. Panning and zooming do not affect this selection. The client adds these links to the board property, keeping existing links and leaving the original Blackboard connections property untouched. Later changes to filters or placements do not import additional shared arrows.

In v19 the migration record was local to the account, device and view. In v20 the shared layout marker stops subsequent devices from importing their old connections again. Copying an arrow changes real object properties. The user must have write access to the source.

### Temporary compatibility code

The legacy shared-arrow import (`migration.ts`, its host orchestration and the related storage progress keys) is temporary. Keep it through the next approximately two Blackboard builds so existing profiles can upgrade. Review usage and migration completion around v22, then remove the legacy import path, its messages and tests as part of the next cleanup. The permanent per-board relationship and geometry synchronization continue to operate independently. The retention schedule applies to migration code, not to deleting the original shared property or its existing values.

## Shared geometry and cleanup

Each board has two deterministic, ordinary Anytype card properties. Blackboard connections is an unrestricted multi-object property containing outgoing links. Blackboard geometry is a versioned long-text property containing a card's position, size and outgoing edge ports. Both values live on the source card. A third technical property, Blackboard layout, stores the enabled/disabled mode only on the root object. Each view writes its own root detail key, avoiding concurrent replacement of the v20 block-wide fields map. The board identifier depends on its root, block and view IDs, so boards using the same objects have independent layouts.

The client saves the geometry after a placement, move, resize or routing interaction. Native subscriptions deliver changes to other clients. The client merges patches with a freshly read card value, serializes local writes to a given card, and checks the resulting value. Changes to different cards use distinct object values. v21 checks the starting rectangle and current indexed position before committing a drag. A remote removal or resize detected during a local drag cancels that card's update. Heart has no compare-and-swap for this text property, so simultaneous writes to the same card can still overwrite each other across devices in the interval between read and write. A multi-card move consists of individual native changes with limited concurrency and may partly succeed if access changes. Removing a card from the canvas writes a null position with retained routes, which prevents old local geometry from restoring it.

When opening a legacy local board for the first time, the client checks root, view and card permissions, finishes the connection migration, copies its existing geometry only into absent values, then publishes the shared layout marker. It retains the old local data for recovery. If copying fails, Retry sync is available. Transient errors retain the arrow snapshot and its progress. A valid v20 shared marker is upgraded independently without copying geometry again. If clients independently upgrade the same legacy board before receiving the shared marker, they may contribute different initial geometry; the earliest existing value for each card takes precedence on subsequent imports.

Deleting a view through the native view controls archives the exact validated properties for that view after confirmed deletion, including the root layout property if it exists. The archived properties and values remain recoverable in the Bin. If Undo restores the view, the board offers Restore board properties. Restoration is also possible from the Bin or the archive notification. Root and inline-block deletion can be undone and do not trigger this cleanup. A cleanup operation and an in-flight write from another device are separate transactions. No cleanup is triggered by hiding a card, filtering, changing layout, closing, or moving an object to the Bin.

- The four-corner button in the bottom-right zoom controls fits the visible board contents. The expand/contract button fills the current page area, keeping the native dataview toolbar, optional filter row, navigation and independently controlled application sidebars. Escape cancels a gesture before contracting the board. Standalone boards fill the remaining viewport below native headers and filters, with balanced horizontal margins and concentric corners around the inset controls. The 25 px outer radius includes the 12 px panel radius, 12 px inset, and 1 px host border. Cards use 10 px. Inline boards retain their adjustable height outside expanded mode.
- The selected card's circular close icon opens the native action menu and removes that placement when confirmed. The object and its connections remain available.

## Object drawer

- Start with a collection or query. Keep its active filters and search scope. Linked neighbours from ObjectGraph may fall outside this scope, so use the dataview search path instead.
- The drawer lists unplaced objects only. Opening the native search field replaces the header title and uses the full header space with the standard search icon inside the field, matching the dataview search. Closing it clears the search and restores the title. Object IDs distinguish equal titles.
- Unplaced shows read-only previews using the configured property order and card color. Drag anywhere on an editable object's preview to place it. Placement is stored on the source card in its board geometry property. It must never add or remove a collection member or delete an object.
- Resize the inline area from its bottom edge. Store the final height locally. The standard embed block stores size on the block itself, which would couple unrelated views here.

## Performance checks

1. Exercise 100, 500, 2,000 and 10,000 rows. Measure initial subscription time separately from the first visible frame. In a 500 px host keep the rendered list below 40 rows, including overscan. Check filtered results after placing an object and after clearing the query.
2. Measure input to the next painted result over repeated searches. Target a 95th percentile below 100 ms for 10,000 local names. Include duplicate names, missing icons and Cyrillic. Repeat with actual data and icons before claiming production latency.
3. Switch between Graph and Blackboard repeatedly. Change filters mid-request and close the view. Check for late replies, leaked subscriptions and stale objects. Mount two inline collections on one page and verify independent heights and placements.
4. Profile pointer movement with a performance trace. Avoid storage writes and full list reconciliation per pointer event. Verify cancellation, pointer loss and component teardown.
