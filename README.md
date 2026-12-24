# Anytype Desktop — Personal Fork

This unofficial personal fork of [Anytype Desktop](https://github.com/anyproto/anytype-ts) adds planning views and a Discussions inbox. The builds below are for Windows x64 and are based on [Anytype Desktop 0.58.0](https://github.com/anyproto/anytype-ts/releases/tag/v0.58.0).

## Windows builds

| Build | Included features |
| --- | --- |
| [Blackboard Preview 25](https://github.com/timapanitsyn/anytype-ts/releases/tag/v0.58.0%2Btimapanitsyn.blackboard.25) | Blackboard, Kanban, weekly calendar, and Discussions |
| [Kanban & Calendar Preview 12.2](https://github.com/timapanitsyn/anytype-ts/releases/tag/v0.58.0%2Btimapanitsyn.kanban-calendar.12.2) | Kanban, weekly calendar, and Discussions |
| [Discussions 2.1.0](https://github.com/timapanitsyn/anytype-ts/releases/tag/v0.58.0%2Btimapanitsyn.discussions.2.1.0) | Discussions inbox and filters |

Installers and checksums are listed on the release pages. The installers are unsigned.

## Blackboard

Open a query or collection and select **Settings → Layout → Blackboard**. Drag objects from **Unplaced objects** onto the canvas, then move, resize, and connect them. Pan and zoom to work across the board. Choose which properties appear on cards and color the cards by status or tag. New cards fit up to four selected property rows at their initial size. Placements and connections are saved per board.

![Blackboard with sample project data](https://github.com/timapanitsyn/anytype-ts/releases/download/v0.58.0%2Btimapanitsyn.blackboard.25/blackboard-v25.png)

*Blackboard component preview with fictional project data.*

[Blackboard guide](https://github.com/timapanitsyn/anytype-ts/blob/feature/blackboard-v0.58.0/docs/features/blackboard.md)

## Kanban and weekly calendar

- **Kanban** supports grouping by a linked project, assignee, status, or tag. Card color can follow a different property from the grouping.
- **Weekly calendar** supports grouped rows, a pinned **No date** lane, collapsible weekends, and moving multiple selected cards together.

### Kanban

![Kanban grouped by project with cards colored by status](https://github.com/timapanitsyn/anytype-ts/releases/download/v0.58.0%2Btimapanitsyn.kanban-calendar.12.2/kanban-projects-detail-light.png)

### Weekly calendar in dark mode

![Weekly calendar in dark mode with a pinned No date lane](https://github.com/timapanitsyn/anytype-ts/releases/download/v0.58.0%2Btimapanitsyn.kanban-calendar.12.2/week-no-date-dark.png)

*Screenshots from the Windows 12.2 preview with sample data.*

[More Kanban and calendar screenshots in the release](https://github.com/timapanitsyn/anytype-ts/releases/tag/v0.58.0%2Btimapanitsyn.kanban-calendar.12.2#screenshots)

## Discussions

Browse object comments from one inbox. Filter discussions, jump to the source object, and reply in the thread.

| Inbox | Inbox filter |
| --- | --- |
| ![Discussions Inbox](docs/discussions/inbox.png) | ![Discussions Inbox filter](docs/discussions/inbox-filter.png) |

*Storybook previews with sample data.*

## Data safety

This fork is provided as is. Use it at your own risk and back up your data before testing. To the extent permitted by applicable law, the fork maintainer accepts no liability for data loss or corruption resulting from its use.

## License

Anytype Desktop is made available by Any Association under the [Any Source Available License 1.0](LICENSE.md). This personal build is distributed under those terms for non-commercial use.

## Upstream documentation

For build instructions, development setup, and contributing guidelines, see the [official Anytype Desktop README](https://github.com/anyproto/anytype-ts/blob/develop/README.md).
