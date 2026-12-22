# Weekly calendar for Anytype Desktop

Design draft for review. Base: Anytype Desktop `v0.58.0` (`a18a7e6de03581d73693aa635e3d54bfae46764d`), official Heart `v0.51.16`. Branch `feature/calendar-week-v0.58.0`. No application implementation has started.

## Display and interaction

Keep the existing Calendar view type with its seven weekday columns, task/object icons, checkbox state, native date property, filters, sorts, object creation and navigation. The existing Layout menu gains two rows:

| Setting | Options | Behavior |
|---|---|---|
| Display | Month / Week | Month is the default for existing views. Week renders the selected seven-day interval. |
| Group by | None / property | In Week, show aligned horizontal groups across all seven day columns. Available properties are selected from the current database. |

Use the native menu item and select submenu pattern. Preserve month and year selectors, Today, previous and next arrows. In Week, the arrows move by seven local calendar days. Show the actual date range, including month/year boundaries. The week starts on the day already chosen in Anytype preferences. Switching modes preserves the current date anchor; Today anchors the current week. The month is unchanged visually.

The weekly grid retains the day header and shows richer native-style object cards. Name and the normal task checkbox or object icon are followed by visible property values such as Status, Assignee, Priority, dates, and description. The exact properties and order come from the existing Properties menu of that Calendar view. Empty properties are hidden using the same presentation rules as Board/Gallery. A property value includes its native representation (status/option chip, linked-object icon and name, text, date, checkbox). Rows size naturally to the tallest day. Start with up to four rich cards per day, or up to eight compact previews when no additional properties are enabled; existing day overflow UI remains available. The same card is used in each grouped lane. The grouped week presents one section per distinct property value, with each section sharing the same weekday columns and a single date header. Section headers reuse native person/object icons or native select/status labels. Empty values form a separate Unassigned section, titled according to the property or using the existing uncategorized translation. For multiple values, an object appears in each matching group; those appearances refer to the same underlying object. Grouping by an arbitrary linked-object property supports people, rather than inventing a person-only schema.

Month mode keeps its existing compact calendar presentation and remembers the chosen grouping for the next switch to Week. Property visibility continues to belong to the native view and remains available when switching back to Week. Proposed scope is the desktop database calendar; the smaller calendar widget and date picker are independent components.

## Reuse and data flow

| Existing code | Proposed client change |
|---|---|
| `src/ts/component/menu/dataview/view/settings.tsx` (`getSections`) → `view/layout.tsx` (`getSections`, `onOver`) | Add Calendar-only native settings rows and `select` submenu. Persist local preferences directly, avoiding `Dataview.viewUpdate` for period and grouping. Guard the existing unconditional save-on-close for a local-only interaction. |
| `src/ts/lib/storage.ts` (`getAccountKey`, `setAccountKey`) | Store sparse local values scoped to account, space, root object, block and view ID. Default Month and no grouping. On change, notify the matching mounted Calendar via a scoped observable or event. Never serialize the fields into the view protocol. |
| `src/ts/component/block/dataview/view/calendar.tsx` (`ViewCalendar`, `onArrow`, `onToday`, `load`, `resize`) and `src/ts/lib/util/date.ts` (`getCalendarMonth`, `getWeekDays`, `getDateParam`, `timestamp`) | Render the week containing the anchor by selecting a seven-day row from the existing month data. Navigate using calendar dates, avoiding fixed 24-hour arithmetic through DST. Use the same `Item` mounting and stable date keys in ungrouped mode. |
| `src/ts/component/block/dataview/view/calendar/item.tsx` (`CalendarItem`, `loadData`, `onMore`, `onCreate`, `onRecordDrop`) | Parameterize the preview limit, keep date filtering and teardown. Reuse one WeekCard in grouped and ungrouped mode with collision-free row and cell keys. Use existing `IconObject`, `ObjectName`, context menu, tooltip, and task checkbox. |
| `src/ts/component/block/dataview/view/board/card.tsx`, `view/gallery/card.tsx`, and `src/scss/block/dataview/view/common.scss` | Reuse the native card styling and `Cell` renderer for additional visible properties (omit Name, already rendered by Calendar). For each property use the actual day/week `subId`, `getRecord`, `recordId`, unique ID prefix including day/lane, `relationKey`, `arrayLimit=2`, `withName`, `noInplace`, tooltip and native size. Rich card values are read-only initially; open the object to edit them. Do not mount the entire BoardCard or GalleryCard: their subscription IDs and interaction assumptions differ from Calendar. |
| `src/ts/component/menu/dataview/relation/list.tsx` (`onSwitch`, `onSortStart`, `getItems`), `src/ts/model/view.ts` (`getVisibleRelations`), and `src/ts/component/block/dataview.tsx` (`getVisibleRelations`, `getKeys`) | Use the existing Properties menu and native `isVisible`/relation order. The current `getKeys(view.id)` already fetches all view relation keys; switching visibility can render immediately without another query unless the relevant data source has changed. |
| `src/ts/lib/relation.ts` (`getGroupOptions`, `getArrayValue`) and native `board/column.tsx` (`Cell` in group header) | Build eligible grouping options from available visible relations without changing native board grouping or Calendar Date Property. Support Select, MultiSelect, Object; optionally Checkbox if its true/false values are displayed explicitly. Resolve option/person labels through native relations and object data. Render missing/deleted dependencies with a fallback. |
| `src/ts/component/block/dataview.tsx` (`getSubId`, `getKeys`, `getSearchIds`, `getTarget`) and `U.Subscription.subscribe` | Grouped weekly request uses selected date range, existing database source, collection, filters, sorts, search and required keys, including grouping property. Use a distinct subscription ID and destroy it upon scope, mode, period or view change. |
| `src/scss/block/dataview/view/calendar.scss`, `src/scss/menu/dataview/view.scss` | Extend existing grid and menu styling with minimal modifiers; reuse theme colors, type, icons, line height, and native overflow. |

The protocol `heart/pkg/lib/pb/model/protos/models.proto` (`Block.Content.Dataview.View`) has `Calendar` type and `groupRelationKey` (used for Calendar's date property), but no period or second grouping field. The Desktop mapper and existing Heart binary need no schema additions. The local period and grouping preferences are personal to the current desktop profile, so they will not sync to another device through the current protocol. Do not overload the date relation key with the grouping property. In contrast, property visibility and order use the existing `View.Relation.isVisible` and `BlockDataviewViewRelationReplace`/`BlockDataviewViewRelationSort` operations and follow the existing per-view synchronization behavior, with no change to the Heart implementation or protocol.

## Grouped weeks and performance

Ungrouped Month already mounts approximately 28–42 day subscriptions. Ungrouped Week mounts seven day subscriptions. At four rich preview records per day it requests at most 28 record previews, or up to 56 for eight compact records, versus up to 168 month previews. Keep card height dynamic based on visible properties; use shared card style, clamp long values using native cell rules, avoid separate per-day scrollbars, and reveal remaining cards through the overflow control. Keep the existing per-day overflow and destruction lifecycle. Reissue the relevant day queries when the preview limit or view constraints change, including overlapping days during a period switch.

For grouped Week, prefer a single weekly-range subscription instead of a separate subscription for every day/group intersection. Include the group property in the fetched keys, build groups by stable option or object ID and bucket records by local calendar day. Preserve the native sort order in each cell. Begin with a bounded 500-record request and measure real IPC and render latency. If server metadata reports more records, explicitly show incomplete state and support further loading within a verified limit. Only report exact totals after receiving complete results; in extremely large weeks the ungrouped calendar remains available. Limit rendered groups and cell previews using existing native list virtualization or bounded native overflow when measurements warrant it. Grouped cells can reveal remaining records locally, with no extra per-cell subscription.

Creation in grouped cells may set the date and selected group property only when the property is writable. Existing group labels and cards can open their native objects. For the first implementation, drag within a group changes only the date. Moving between groups should either be disabled or explicitly edit the selected relation after agreeing on multi-assignee semantics. Ordinary Week uses native date drag and drop.

## Implementation plan

1. Add local per-view period and grouping preferences and English/Russian settings labels, with no protocol changes.
2. Add weekly date selection, navigation, compact range header, richer native-style WeekCard and automatic day/lane height. Connect cards to existing Properties visibility and order. Preserve existing Month behavior.
3. Implement eligible grouping property selector and single grouped-week subscription with correct cleanup, limits, and native card rendering.
4. Check grouping and task actions using synthetic and isolated account scenarios. Measure visible row counts, subscription count, layout and latency with ordinary and dense weekly data.
5. After visual approval, build a separate Desktop installer from the calendar feature branch. Integrate with Discussions through a separate release/integration branch when both features are ready.

## Acceptance checks

- Existing month view opens unchanged; each Calendar view recalls its own selected mode and grouping after restart.
- Month → Week → Month retains the date anchor. Arrows and Today behave correctly across months, years, leap days and DST. Monday/Sunday first day matches the application setting.
- Seven day columns align in every grouping row. Status, assignee, multiple assignees and unassigned values are represented accurately. Deleted or unavailable values do not crash the display.
- Date-property changes, filters, sort, search and collections constrain the same records as the original calendar; grouping does not rewrite those settings.
- Existing native card click, task checkbox, add, overflow and within-group date change behave correctly. Read-only data remains read-only.
- Enabling/disabling and sorting properties in the native Properties menu changes all Week cards immediately, including repeated objects in different groups. Missing, empty, hidden and archived values follow the native card rules; false and zero remain meaningful values. Month cards remain compact. Toggling properties alone should not multiply subscriptions.
- Month subscriptions terminate when Week mounts; Week subscriptions terminate on navigation or switch. The grouped request count is independent of the number of group rows. Overflow is honest when data is incomplete.
- Inline and full-page calendars, light/dark theme, narrow viewport and keyboard interactions follow the native interface. Verify using a separate preview/profile, with no access to the working account.

The accompanying interactive mock is a design preview with synthetic data. Its approval is required before changing production calendar components.

## Interactive preview

Open [calendar-week-preview/index.html](calendar-week-preview/index.html) in a browser. Use View settings → Layout → Display → Week, then Group by to select None, Assignee or Status. In View settings → Properties, toggle the additional card properties. The mock uses invented task records and browser-local demo preferences; real native property settings follow the view synchronization described above. Screenshots illustrate [Week](calendar-week-preview/week.png), [Properties settings](calendar-week-preview/properties-settings.png), [All example properties](calendar-week-preview/week-all-properties.png), [Display settings](calendar-week-preview/display-settings.png), [Assignee grouping](calendar-week-preview/week-assignee.png), and [Status grouping](calendar-week-preview/week-status.png). The revised offline prototype passed 18 isolated browser checks, including independent property switches, rich and compact overflow, week/month switching, grouped lanes, navigation and per-view preference restoration.
