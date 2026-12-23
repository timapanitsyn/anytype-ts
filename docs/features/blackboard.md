# Blackboard for Desktop 0.58.0

Choose Settings → Layout → Blackboard in a collection or query. Create a separate view first to keep another layout available. Graph stays available as its own tile. Heart receives the standard Graph type, so other clients show Graph. A default view name may change with the layout. Custom names are retained.

The desktop stores the mode, placements, camera and connection routing locally per account, space, root, block and view. A duplicated view has a new ID and starts without the original local preferences. Clearing local app storage loses the layout.

## Card colors

In Layout, choose Color cards by and select a status or tag property. Blackboard uses the Kanban palette and the first valid colored option. The selected property can be hidden on the card. Empty values keep the normal background. Choose None to reset. The setting is local to this view and independent of Kanban. The canvas is darker than the default cards in both themes.

## Cards and connections

- Hovering gives the card a subtle background tint like Kanban. Click the title to open an object. Click the card background to select it. Edit values directly on the card. Choose visible fields in the standard view Properties menu. Old toolbar selections are ignored. Page content stays in the object popup.
- Drag the background of a card to move it. Placement, movement and resizing snap to the visible dots at the current zoom. Multi-card moves preserve relative offsets. Resize from any edge or corner. Shift-click or Shift-drag the background for multi-selection. Remove from board clears placement only.
- Drag a selected card's port to another card in the same space. The source must be editable. Removing an arrow updates the source object's property.

## Connection scope in v19

Each view uses its own multi-object property. The English name includes the view name at creation and a short identifier. The key uses stable root, block and view IDs, so renaming the view preserves its connections. Separate arrow sets are ordinary Anytype data and do not limit who can see the properties.

The Shared selector is hidden. Existing board-specific views keep their data. On opening a legacy shared view the client takes a one-time snapshot of directed links between placed objects in the filtered result. Panning and zooming do not affect this selection. The client adds these links to the board property, keeping existing links and leaving the original Blackboard connections property untouched. Later changes to filters or placements do not import additional shared arrows.

The migration record is local to the account, device and view. Opening another device with an old layout can trigger that device's own import. Copying an arrow changes real object properties. The user must have write access to the source.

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
