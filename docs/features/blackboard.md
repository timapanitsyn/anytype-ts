# Blackboard for Desktop 0.58.0

Choose Settings → Layout → Blackboard in a collection or query. Create a separate view first to keep another layout available. Graph stays available as its own tile. Heart receives the standard Graph type, so other clients show Graph. A default view name may change with the layout. Custom names are retained.

The desktop stores the mode, placements, camera and connection routing locally per account, space, root, block and view. A duplicated view has a new ID and starts without the original local preferences. Clearing local app storage loses the layout.

## Card colors

In Layout, choose Color cards by and select a status or tag property. Blackboard uses the Kanban palette and the first valid colored option. The selected property can be hidden on the card. Empty values keep the normal background. Choose None to reset. The setting is local to this view and independent of Kanban. The canvas is darker than the default cards in both themes.

## Cards and connections

- Hovering gives the card a subtle background tint like Kanban. Click the title to open an object. Click the card background to select it. Edit values directly on the card. Choose visible fields in the standard view Properties menu. Old toolbar selections are ignored. Page content stays in the object popup.
- Drag the background of a card to move it. Placement, movement and resizing snap to the visible dots at the current zoom. Multi-card moves preserve relative offsets. Resize from any edge or corner. Shift-click or Shift-drag the background for multi-selection. Remove from board clears placement only.
- Drag a selected card's port to another card in the same space. The first connection creates the shared multi-object property Blackboard connections (blackboardLinks) if needed. The source must be editable. Existing links in previously selected properties remain in those fields and are not migrated automatically. Removing a connection changes the source property. These writes and ordinary field edits affect real shared objects, including outside Blackboard.
- The drawer is virtualized. The canvas culls offscreen cards and paths. Check dense graphs with real icons and subscriptions separately from synthetic drawer benchmarks.

## Connection scope

- Layout → Connections → Shared uses the original Blackboard connections property. Two boards showing the same pair of objects will show the same arrow. Removing the shared arrow affects both.
- This board only uses a separate multi-object property created on the first new arrow for the view. Switching modes does not migrate or delete existing links. Switch back to see the other set.
- The choice is local to the view on this device. The properties are ordinary Anytype data visible to other users with access. Separate sets do not confer privacy.
- The four-corner button in the bottom-right zoom controls fits the visible board contents. The controls leave space for the inline resize handle.

## Object drawer

- Start with a collection or query. Keep its active filters and search scope. Linked neighbours from ObjectGraph may fall outside this scope, so use the dataview search path instead.
- Search within the drawer by display name. Unplaced excludes IDs already on the board. All includes placed items and lets the user locate them. Object IDs distinguish equal titles.
- Unplaced shows read-only previews using the configured property order and card color. Drag anywhere on a preview to place it. All keeps the compact list for locating cards. Placement is local to the account, space, root, block and view. It must never add or remove a collection member, edit a relation, or delete an object.
- Resize the inline area from its bottom edge. Store the final height locally. The standard embed block stores size on the block itself, which would couple unrelated views here.

## Performance checks

1. Exercise 100, 500, 2,000 and 10,000 rows. Measure initial subscription time separately from the first visible frame. In a 500 px host keep the rendered list below 40 rows, including overscan. Check filtered results after placing an object and after clearing the query.
2. Measure input to the next painted result over repeated searches. Target a 95th percentile below 100 ms for 10,000 local names. Include duplicate names, missing icons and Cyrillic. Repeat with actual data and icons before claiming production latency.
3. Switch between Graph and Blackboard repeatedly. Change filters mid-request and close the view. Check for late replies, leaked subscriptions and stale objects. Mount two inline collections on one page and verify independent heights and placements.
4. Profile pointer movement with a performance trace. Avoid storage writes and full list reconciliation per pointer event. Verify cancellation, pointer loss and component teardown.
