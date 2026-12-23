# Blackboard v20 audit and v21 corrections

Reviewed Desktop commit `363937a` against `89b67bc` with two independent GPT-6.3 Astra reviews at medium reasoning effort. The official Heart v0.51.16 source was inspected without modification. The user's installed v20 and working profile were left available for testing.

| Priority | Finding | Correction in v21 |
|---|---|---|
| High | Native BlockSetFields replaces the whole dataview field map. Two devices setting different view markers could overwrite each other. | Store the board mode in a deterministic root detail, using a separate key per view. v20 block fields are read-only compatibility data. |
| High | An RPC error could be interpreted as a missing legacy property. Completion of that migration could suppress later recovery on all devices. | Distinguish invalid data, retryable pre-write failures, and uncertain writes. Preserve the v19 snapshot and progress, offer explicit retry and read back uncertain operations. |
| High | Legacy migration could write writable cards before checking view and root write permission. | Check native view permissions and root metadata access before migration, publishing and geometry changes. |
| High | A remote removal or resize during a local drag could be overwritten by the old starting rectangle. | Compare the starting rectangle and the latest indexed position, reject changed or removed cards, and preserve the optimistic display during confirmed writes. |
| High | Escape contracted the board while a drag was active and intercepted native overlays. | Prioritize native overlays and cancel an active gesture without saving before contracting. |
| Medium | Tall headers could leave an inaccessible 0 px board. | Reserve a usable minimum height and allow normal scrolling on short pages. |
| Medium | Restoring properties from the Bin or another client could leave the recovery button and lock stale. | Refresh archive discovery when relation definitions change and make restoration idempotent for active validated properties. |
| Medium | Large group moves produced unbounded parallel reads/writes and many pending-state clones. | Batch optimistic state updates and cap concurrently executing geometry writes at eight. |
| Medium | Blocked migration left the board locked with no recovery action. | Display retry and keep persisted data intact, including malformed recovery records. |
| Low | Restricted cards had actionable drag or connection affordances. | Check per-card rights on drawer drag and connection controls. |

## Interface corrections

- Expand the mounted dataview in its page area, retain native controls and conditional filters, and leave the application sidebars under native control.
- Keep standard Anytype toolbar and filter spacing at the user's request. Balance horizontal board margins and zoom-control insets.
- List unplaced objects only. Open drawer search from the header icon. Stretch existing property cells to available card width.
- Use a selected card's circular close control and a native action popup to remove its placement. Remove the placement action from the zoom toolbar.
- Remove the live Discussions history count above the first comment. Keep unread indicators and move the partial-history recovery below the list.

## Verification and remaining limits

The v20 focused regression suite passed 155 tests. The broader suite reported 102 failures and 2858 passes. A separate v19 checkout with generated dependencies provided the comparison. 101 failure names matched; the sole v20-only AI Connect bundle timeout passed when rerun individually. Baseline also reported two test-suite load differences. There was no confirmed new failure in the focused Blackboard, calendar, Kanban or Discussions tests from this comparison.

A final independent Astra recheck of the v21 fixes found one additional race at the end of the first geometry import. Automatic publication now uses the same absent-only native marker write as the legacy mode upgrade, so a current remote enabled or disabled marker is preserved. Explicit user toggles may still change the marker. The final focused regression suite passed 175 tests, including the new Discussions history layout tests.

The isolated Chromium fixture uses the actual changed renderer with a simulated service. It exercises first-time migration, a second profile with no local layout, live incoming coordinates, link removal, symmetric canvas and zoom spacing, expanded native toolbar, drawer search, wide card property width, placement removal, Escape cancellation and a remote removal during a drag. Real device-to-device synchronization, live popup stacking with all native overlays and production latency are still unverified.

Heart v0.51.16 provides no compare-and-swap for a text detail. Overlapping writes to the same card from separate devices can still have last-writer-wins behavior. View removal and property archival are separate native operations. Cleanup covers view deletion through the native controls, with restoration through the Bin; removal of an entire root or inline block remains a separate future cleanup policy because those operations are undoable.

The v19 legacy shared-arrow import is temporary. Review removal around v22, after existing profiles have upgraded. Keep original shared-link values available until an explicit data-cleanup decision.
