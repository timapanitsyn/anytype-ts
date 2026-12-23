# Blackboard for Desktop 0.58.0

Choose Settings → Layout → Blackboard in a collection or query. Create a separate view first to keep another layout available. Graph stays available as its own tile. Heart receives the standard Graph type, so other clients show Graph. A default view name may change with the layout. Custom names are retained.

The desktop stores the mode, placements, camera, field choices and connection routing locally per account, space, root, block and view. A duplicated view has a new ID and starts without the original local preferences. Clearing local app storage loses the layout.

## Cards and connections

- Click a card to open the object. Click a field to edit it. Use Properties to choose the fields on the board. Page content stays in the object popup.
- Drag to move. Resize from any edge or corner. Shift-click or Shift-drag the background for multi-selection. Remove from board clears placement only.
- Choose a multi-valued Object property for connections or create Next step. Drag a selected card's port to another card. Removing a connection changes the source property. These writes and ordinary field edits affect real shared objects, including outside Blackboard.
- The drawer is virtualized. The canvas culls offscreen cards and paths. Check dense graphs with real icons and subscriptions separately from synthetic drawer benchmarks.

## Object drawer

- Start with a collection or query. Keep its active filters and search scope. Linked neighbours from ObjectGraph may fall outside this scope, so use the dataview search path instead.
- Search within the drawer by display name. Unplaced excludes IDs already on the board. All includes placed items and lets the user locate them. Object IDs distinguish equal titles.
- Drag a row or use its add action. Placement is local to the account, space, root, block and view. It must never add or remove a collection member, edit a relation, or delete an object.
- Resize the inline area from its bottom edge. Store the final height locally. The standard embed block stores size on the block itself, which would couple unrelated views here.

## Performance checks

1. Exercise 100, 500, 2,000 and 10,000 rows. Measure initial subscription time separately from the first visible frame. In a 500 px host keep the rendered list below 40 rows, including overscan. Check filtered results after placing an object and after clearing the query.
2. Measure input to the next painted result over repeated searches. Target a 95th percentile below 100 ms for 10,000 local names. Include duplicate names, missing icons and Cyrillic. Repeat with actual data and icons before claiming production latency.
3. Switch between Graph and Blackboard repeatedly. Change filters mid-request and close the view. Check for late replies, leaked subscriptions and stale objects. Mount two inline collections on one page and verify independent heights and placements.
4. Profile pointer movement with a performance trace. Avoid storage writes and full list reconciliation per pointer event. Verify cancellation, pointer loss and component teardown.
