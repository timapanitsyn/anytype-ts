# Blackboard concept

Blackboard is an optional desktop mode of a Graph view. The first milestone is the object drawer and local placement. Full cards and editable connections are separate milestones.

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

## Before adding cards and connections

Use board coordinates independent of screen dimensions. Migrate temporary positions explicitly. Index rectangles spatially, mount only the viewport plus a margin, pin active edits and simplify distant nodes. Use one camera transform per animation frame. Keep an adjacency index and update only affected edges during a drag. Cull by curve bounds so lines crossing the viewport survive. Measure dense fans and cycles with up to 10,000 edges before choosing a rendering backend.

Only selected properties belong on cards. Open the full object in a popup on click. Property clicks edit the field directly. Resize from any edge or corner with a cursor change only. Connection handles take precedence at edge midpoints. A relation edit must preserve links outside the current view.
