import React, { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { computed } from 'mobx';
import { CellMeasurer, CellMeasurerCache, List, defaultCellRangeRenderer } from 'react-virtualized';
import { Icon, IconObject, ObjectName, Filter, Button, Loader } from 'Component';
import CommentForm from '../comment/form';
import type { DiscussionInboxEntry, InboxFilter } from 'Store/discussions';
import * as I from 'Interface';

type Tab = 'inbox' | 'sent' | 'all';
const OVERSCAN_ROWS = 6;
const FILTER_MENU = 'discussionsInboxFilter';

interface ReplyPayload {
	entry: DiscussionInboxEntry;
	parts: I.CommentContentPart[];
	attachments: I.ChatMessageAttachment[];
};

type InboxRow = {
	key: string;
	measureKey: string;
	groupId: string;
	endsGroup: boolean;
} & ({ kind: 'message'; entry: DiscussionInboxEntry; primary: boolean } | { kind: 'toggle'; count: number; expanded: boolean; replyOpen: boolean });

interface MeasuredRowProps {
	style: React.CSSProperties;
	className: string;
	groupId: string;
	measure: () => void;
	onMeasured: () => void;
	children: React.ReactNode;
};

// Measure the natural content (rather than the absolute-positioned row) when a
// native composer, excerpt or attachment changes size inside a virtualized row.
const MeasuredRow = forwardRef<HTMLDivElement, MeasuredRowProps>(({ style, className, groupId, measure, onMeasured, children }, ref) => {
	const contentRef = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const content = contentRef.current;
		if (!content) return;
		const update = () => { measure(); onMeasured(); };
		update();
		const observer = new ResizeObserver(update);
		observer.observe(content);
		return () => observer.disconnect();
	}, [ measure, onMeasured ]);
	return <div ref={ref} style={style} className="inboxVirtualRow" data-source-id={groupId}><div className={className} ref={contentRef}>{children}</div></div>;
});

const MenuDiscussions = forwardRef<I.MenuRef, I.Menu>((props, ref) => {
	const { param, position, close } = props;
	const { isPopup = false } = param.data;
	const { space, showRelativeDates, dateFormat, timeFormat } = S.Common;
	const [ tab, setTab ] = useState<Tab>('inbox');
	const [ inboxFilter, setInboxFilter ] = useState<InboxFilter>(() => S.Discussions.getInboxFilter(space));
	const [ retained, setRetained ] = useState<string[]>([]);
	const [ search, setSearch ] = useState(false);
	const [ query, setQuery ] = useState('');
	const [ expandedGroups, setExpandedGroups ] = useState(new Set<string>());
	const [ replyId, setReplyId ] = useState('');
	const [ pending, setPending ] = useState<ReplyPayload | null>(null);
	const [ sending, setSending ] = useState(false);
	const [ maxHeight, setMaxHeight ] = useState(560);
	const [ listSize, setListSize ] = useState({ width: 420, chromeHeight: 76 });
	const [ , setMeasurementVersion ] = useState(0);
	const filterRef = useRef<any>(null);
	const inboxFilterRef = useRef<HTMLButtonElement>(null);
	const formRef = useRef<any>(null);
	const rootRef = useRef<HTMLDivElement>(null);
	const listHostRef = useRef<HTMLDivElement>(null);
	const listRef = useRef<any>(null);
	const measurementKeys = useRef<string[]>([]);
	const cache = useMemo(() => new CellMeasurerCache({ fixedWidth: true, defaultHeight: 110, keyMapper: index => measurementKeys.current[index] || String(index) }), []);
	const previousKeys = useRef<string[]>([]);
	const previousWidth = useRef(420);
	const measureFrame = useRef(0);
	const positionRef = useRef(position);
	const scrollTopRef = useRef(0);
	const scrollAnchor = useRef({ key: '', offset: 0 });
	const visibleStart = useRef(0);
	positionRef.current = position;
	const sendingRef = useRef(false);
	const mounted = useRef(false);
	const previousSpace = useRef(space);
	const openingScope = useRef({ space, accountId: S.Auth.account?.id });
	const entries = S.Discussions.getEntries(space);
	const historyStatus = S.Discussions.getHistoryStatus(space);
	const historyLoading = historyStatus === 'idle' || historyStatus === 'loading';
	const historyPartial = historyStatus === 'partial';
	const searchText = query.trim().toLocaleLowerCase();
	const unreadCount = useMemo(() => entries.filter(entry => !entry.mine && entry.forMe && entry.unread).length, [ entries ]);
	const hasIncomingUnread = useMemo(() => entries.some(entry => !entry.mine && entry.unread), [ entries ]);
	const canMarkAll = historyStatus === 'complete' && hasIncomingUnread;

	const getName = (object: any, fallback: string) => {
		return object && !object._empty_ ? U.Object.name(object) : fallback;
	};

	const getSourceName = (entry: DiscussionInboxEntry) => getName(entry.sourceObject, translate('discussionsSourceUnavailable'));
	const getAuthorName = (entry: DiscussionInboxEntry) => entry.mine ? translate('discussionsYou') : getName(entry.authorObject, translate('discussionsAuthorUnavailable'));
	const getExcerpt = (entry: DiscussionInboxEntry) => {
		const message = entry.message;
		return String(message.content?.text || (message.blocks?.length ? U.Chat.blocksToText(message.blocks).text : '') || '').trim();
	};

	const getAttachments = (entry: DiscussionInboxEntry) => {
		const ids = new Set((entry.message.attachments || []).map(attachment => attachment.target));
		for (const block of entry.message.blocks || []) {
			if (block.link?.targetObjectId) ids.add(block.link.targetObjectId);
		}
		const subId = entry.sourceKind === 'chat' ? S.Chat.getChatSubId('chat', space, entry.chatId) : U.Comment.getSubId(I.CommentTargetType.Object, entry.chatId);
		return [...ids].map(id => {
			const details = entry.message.dependencies?.get?.(id) || S.Detail.get(subId, id);
			return { id, name: getName(details, translate('discussionsAttachment')) };
		});
	};

	const getAction = (entry: DiscussionInboxEntry) => {
		if (entry.message.replyToMessageId) return translate('discussionsReplied');
		return translate(entry.sourceKind === 'chat' ? 'discussionsSentMessage' : 'discussionsCommented');
	};

	// MobX also tracks the names and dependencies examined by search, so an updated
	// attachment label can invalidate the filter without rebuilding it on every resize.
	const filteredRows = useMemo(() => computed(() => {
		const retainedIds = new Set(retained);
		return entries.filter(entry => {
			if (tab === 'inbox' && (entry.mine || !entry.forMe || (inboxFilter === 'unread' && !entry.unread && !retainedIds.has(entry.id)))) return false;
			if (tab === 'sent' && !entry.mine) return false;
			if (!searchText) return true;
			return [ getAuthorName(entry), getSourceName(entry), getExcerpt(entry), ...getAttachments(entry).map(it => it.name) ]
				.some(text => text.toLocaleLowerCase().includes(searchText));
		});
	}), [ entries, tab, inboxFilter, retained, searchText, space ]);
	const rows = filteredRows.get();
	// Group after filtering. Map insertion order follows the newest matching message.
	const grouped = useMemo(() => {
		const groups = new Map<string, DiscussionInboxEntry[]>();
		for (const entry of rows) {
			const group = groups.get(entry.sourceId) || [];
			group.push(entry);
			groups.set(entry.sourceId, group);
		}
		return groups;
	}, [ rows ]);
	// Each primary message, sibling and toggle has its own measured virtual row.
	// Expanding even an exceptionally large source therefore mounts only the rows
	// near the viewport, plus an open reply composer if it has been scrolled away.
	const listRows = useMemo(() => {
		const result: InboxRow[] = [];
		for (const [ groupId, entries ] of grouped) {
			const count = entries.length - 1;
			const replyOpen = !!replyId && entries.some((entry, index) => index > 0 && entry.id === replyId);
			const expanded = !!searchText || expandedGroups.has(groupId) || replyOpen;
			const shown = expanded ? entries : entries.slice(0, 1);
			const hasToggle = count > 0 && !searchText;
			shown.forEach((entry, index) => {
				const primary = index === 0;
				const key = `message:${entry.id}`;
				const endsGroup = !hasToggle && index === shown.length - 1;
				result.push({ kind: 'message', key, measureKey: `${key}:${primary}:${endsGroup}:${entry.id === replyId}`, groupId, endsGroup, entry, primary });
			});
			if (hasToggle) {
				const key = `toggle:${groupId}`;
				result.push({ kind: 'toggle', key, measureKey: key, groupId, endsGroup: true, count, expanded, replyOpen });
			}
		}
		return result;
	}, [ grouped, searchText, expandedGroups, replyId ]);
	const currentKeys = useMemo(() => listRows.map(row => row.measureKey), [ listRows ]);
	measurementKeys.current = currentKeys;
	const pinnedIndex = useMemo(() => replyId ? listRows.findIndex(row => row.kind === 'message' && row.entry.id === replyId) : -1, [ listRows, replyId ]);

	const rowHeight = ({ index }: { index: number }) => cache.has(index, 0) ? cache.rowHeight({ index }) : listRows[index]?.kind === 'toggle' ? 34 : 110;
	const availableHeight = Math.max(0, maxHeight - listSize.chromeHeight);
	let listHeight = 0;
	for (let index = 0; index < listRows.length && listHeight < availableHeight; index++) listHeight += rowHeight({ index });
	listHeight = Math.min(availableHeight, Math.ceil(listHeight));

	const onRowMeasured = useCallback(() => {
		if (measureFrame.current) return;
		measureFrame.current = window.requestAnimationFrame(() => {
			measureFrame.current = 0;
			setMeasurementVersion(value => value + 1);
		});
	}, []);

	const saveScrollAnchor = (index: number) => {
		const row = listRows[index];
		const list = listRef.current;
		if (!row || !list || scrollTopRef.current <= 0) { scrollAnchor.current = { key: '', offset: 0 }; return; }
		const top = list.getOffsetForRow({ index, alignment: 'start' });
		scrollAnchor.current = { key: row.key, offset: scrollTopRef.current - top };
	};

	// The native size manager caches positions by index; refresh the affected
	// suffix when history imports, grouping or an editor change alters row order.
	const savedAnchor = { ...scrollAnchor.current };
	useLayoutEffect(() => {
		const previous = previousKeys.current;
		let changedAt = 0;
		while (changedAt < previous.length && changedAt < currentKeys.length && previous[changedAt] === currentKeys[changedAt]) changedAt++;
		const widthChanged = previousWidth.current !== listSize.width;
		if (widthChanged) {
			cache.clearAll();
			previousWidth.current = listSize.width;
			changedAt = 0;
		}
		if (widthChanged || changedAt < previous.length || changedAt < currentKeys.length) {
			listRef.current?.recomputeRowHeights(changedAt);
			const anchorIndex = savedAnchor.key ? listRows.findIndex(row => row.key === savedAnchor.key) : -1;
			if (anchorIndex >= 0 && scrollTopRef.current > 0) {
				const top = listRef.current?.getOffsetForRow({ index: anchorIndex, alignment: 'start' });
				if (typeof top === 'number') listRef.current?.scrollToPosition(Math.max(0, top + savedAnchor.offset));
			}
		}
		previousKeys.current = currentKeys;
	}, [ currentKeys, listSize.width ]);

	const cellRangeRenderer = (param: any) => {
		const options = { ...param, isScrolling: false, isScrollingOptOut: false };
		const cells = defaultCellRangeRenderer(options);
		if (pinnedIndex >= 0 && (pinnedIndex < param.rowStartIndex || pinnedIndex > param.rowStopIndex)) {
			cells.push(...defaultCellRangeRenderer({ ...options, rowStartIndex: pinnedIndex, rowStopIndex: pinnedIndex }));
		}
		return cells;
	};

	const highlight = (text: string) => {
		if (!searchText) return text;
		const expression = new RegExp(query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
		const parts: React.ReactNode[] = [];
		let start = 0;
		for (const match of text.matchAll(expression)) {
			const index = match.index!;
			parts.push(text.slice(start, index), <span className="highlight" key={index}>{match[0]}</span>);
			start = index + match[0].length;
		}
		parts.push(text.slice(start));
		return parts;
	};

	const renderName = (object: any, text: string) => {
		if (!object || object._empty_ || (searchText && text.toLocaleLowerCase().includes(searchText))) {
			return <span className="name">{highlight(text)}</span>;
		}
		return <ObjectName object={object} />;
	};

	const measure = () => {
		const element = typeof param.element === 'string' ? document.querySelector(param.element) : param.element;
		const bottom = element?.getBoundingClientRect()?.bottom || 40;
		setMaxHeight(Math.max(100, Math.min(560, window.innerHeight - bottom - 16)));
	};

	useEffect(() => {
		mounted.current = true;
		measure();
		window.addEventListener('resize', measure);
		rootRef.current?.focus();
		return () => {
			mounted.current = false;
			window.removeEventListener('resize', measure);
			if (measureFrame.current) window.cancelAnimationFrame(measureFrame.current);
			if (S.Menu.isOpen(FILTER_MENU)) S.Menu.close(FILTER_MENU);
		};
	}, []);

	useEffect(() => {
		if (previousSpace.current !== space) {
			previousSpace.current = space;
			resetScroll();
			close();
			return;
		}
		S.Discussions.refresh(space);
		return () => S.Discussions.close(space);
	}, [ space ]);

	useLayoutEffect(() => {
		const root = rootRef.current;
		if (!root) return;
		const updateSize = () => {
			const width = root.clientWidth;
			if (!width) return;
			const chromeHeight = Array.from(root.children).reduce((height, child) => child === listHostRef.current ? height : height + (child as HTMLElement).offsetHeight, 0);
			setListSize(old => old.width === width && old.chromeHeight === chromeHeight ? old : { width, chromeHeight });
			positionRef.current?.();
		};
		updateSize();
		const observer = new ResizeObserver(updateSize);
		observer.observe(root);
		for (const child of Array.from(root.children)) if (child !== listHostRef.current) observer.observe(child);
		return () => observer.disconnect();
	}, [ maxHeight, historyLoading, historyPartial ]);

	useEffect(() => {
		const input = filterRef.current?.getNode();
		if (input) {
			input.tabIndex = search ? 0 : -1;
			input.setAttribute('aria-label', translate('discussionsSearch'));
		}
		if (search) filterRef.current?.focus();
	}, [ search ]);

	useEffect(() => {
		if (replyId && !pending) formRef.current?.focus();
	}, [ replyId, pending ]);

	const setUnread = (entry: DiscussionInboxEntry, unread: boolean) => {
		if (entry.mine || entry.spaceId !== S.Common.space) return;
		if (entry.unread !== unread && !S.Discussions.setUnread(entry.id, unread)) {
			Preview.toastShow({ text: translate('discussionsMarkReadFailure') });
			return;
		}
		if (!unread && tab === 'inbox' && inboxFilter === 'unread') setRetained(old => old.includes(entry.id) ? old : [...old, entry.id]);
	};

	const cancelReply = () => {
		if (sendingRef.current) return;
		setPending(null);
		setReplyId('');
	};
	const resetScroll = () => {
		scrollTopRef.current = 0;
		scrollAnchor.current = { key: '', offset: 0 };
		visibleStart.current = 0;
		listRef.current?.scrollToPosition(0);
	};

	const selectTab = (next: Tab) => {
		if (tab === next || sendingRef.current) return;
		if (S.Menu.isOpen(FILTER_MENU)) S.Menu.close(FILTER_MENU);
		cancelReply();
		setTab(next);
		setRetained([]);
		setExpandedGroups(new Set());
		resetScroll();
	};

	const selectInboxFilter = (next: InboxFilter) => {
		if (!mounted.current || space !== S.Common.space || openingScope.current.space !== space || openingScope.current.accountId !== S.Auth.account?.id || sendingRef.current || inboxFilter === next) return;
		cancelReply();
		S.Discussions.setInboxFilter(space, next);
		setInboxFilter(next);
		setRetained([]);
		setExpandedGroups(new Set());
		resetScroll();
	};

	const openInboxFilter = () => {
		if (sendingRef.current || !inboxFilterRef.current) return;
		if (S.Menu.isOpen(FILTER_MENU)) {
			S.Menu.close(FILTER_MENU);
			return;
		}
		S.Menu.open(FILTER_MENU, {
			component: 'select', parentId: props.id, element: inboxFilterRef.current,
			className: param.className, classNameWrap: param.classNameWrap,
			width: 176, horizontal: I.MenuDirection.Right, offsetY: 4,
			onClose: () => { if (mounted.current && S.Menu.isOpen(props.id)) inboxFilterRef.current?.focus(); },
			data: {
				noFilter: true, noVirtualisation: true, value: inboxFilter,
				options: [ { id: 'unread', name: translate('widgetSection2') }, { id: 'all', name: translate('discussionsAllInbox') } ],
				onSelect: (event: any, option: I.Option) => selectInboxFilter(option.id as InboxFilter),
			},
		});
	};

	const markAllRead = () => {
		if (!canMarkAll || sendingRef.current || space !== S.Common.space) return;
		if (!S.Discussions.markAllRead(space)) Preview.toastShow({ text: translate('discussionsMarkAllFailure') });
		setRetained([]);
		if (tab === 'inbox' && inboxFilter === 'unread') {
			cancelReply();
			resetScroll();
		}
	};

	const toggleGroup = (groupId: string, expanded: boolean) => {
		setExpandedGroups(old => {
			const next = new Set(old);
			if (expanded) next.delete(groupId);
			else next.add(groupId);
			return next;
		});
	};

	const getMoreLabel = (count: number) => {
		const plural = S.Common.interfaceLang === 'ru-RU' ? new Intl.PluralRules('ru').select(count) : count === 1 ? 'one' : 'other';
		const suffix = plural.charAt(0).toUpperCase() + plural.slice(1);
		return U.String.sprintf(translate(`discussionsMoreMessages${suffix}`), count);
	};

	const updateQuery = (text: string) => {
		if (sendingRef.current) { filterRef.current?.setValue(query); return; }
		if (text !== query) cancelReply();
		setQuery(text);
		resetScroll();
	};

	const closeSearch = () => {
		if (sendingRef.current) return;
		updateQuery('');
		filterRef.current?.setValue('');
		filterRef.current?.setActive(false);
		filterRef.current?.blur();
		setSearch(false);
	};

	const toggleSearch = () => {
		if (search) { closeSearch(); return; }
		filterRef.current?.setActive(true);
		setSearch(true);
	};

	const canOpen = (entry: DiscussionInboxEntry) => !!entry.sourceId && !!entry.sourceObject && !entry.sourceObject._empty_ && !entry.sourceObject.isDeleted;
	const canReply = (entry: DiscussionInboxEntry) => !entry.mine && canOpen(entry) && !!entry.chatId && !!entry.messageId && !entry.message.isDeleted && !entry.sourceObject.isArchived && U.Space.canMyParticipantWrite(space);
	const getNavigationObject = (entry: DiscussionInboxEntry) => ({
		...entry.sourceObject,
		id: entry.sourceId,
		spaceId: entry.spaceId,
		layout: entry.sourceKind === 'chat' && !U.Object.rendersAsChat(entry.sourceObject.layout) ? I.ObjectLayout.Chat : entry.sourceObject.layout,
	});

	const openSource = (entry: DiscussionInboxEntry) => {
		if (entry.spaceId !== S.Common.space || !canOpen(entry)) return;
		setUnread(entry, false);
		close(() => {
			if (entry.spaceId === S.Common.space) U.Object.openAuto(getNavigationObject(entry));
		});
	};

	const openMessage = (entry: DiscussionInboxEntry, event: React.MouseEvent | React.KeyboardEvent) => {
		if (entry.spaceId !== S.Common.space || openingScope.current.accountId !== S.Auth.account?.id || !entry.messageId || !canOpen(entry)) return;
		event.preventDefault();
		event.stopPropagation();
		setUnread(entry, false);
		close(() => {
			if (entry.spaceId !== S.Common.space || openingScope.current.accountId !== S.Auth.account?.id) return;
			if (keyboard.getRootId(isPopup) === entry.sourceId) {
				if (entry.sourceKind === 'chat') {
					U.Dom.eventDispatch(window, 'scrollToMessage', { id: entry.messageId, rootId: entry.sourceId, isPopup });
				} else {
					U.Dom.eventDispatch(window, `commentReveal.${entry.sourceId}`, { messageId: entry.messageId, discussionId: entry.chatId, spaceId: entry.spaceId, isPopup });
				}
			} else {
				U.Object.openEvent(event, { ...getNavigationObject(entry), _routeParam_: { messageId: entry.messageId } });
			}
		});
	};

	const beginReply = (entry: DiscussionInboxEntry) => {
		if (!canReply(entry) || sendingRef.current || entry.spaceId !== S.Common.space) return;
		setUnread(entry, false);
		if (entry.sourceKind === 'chat') {
			close(() => {
				if (entry.spaceId !== S.Common.space) return;
				if (keyboard.getRootId(isPopup) === entry.sourceId) {
					U.Dom.eventDispatch(window, 'replyToMessage', { rootId: entry.sourceId, chatId: entry.chatId, id: entry.messageId, isPopup });
				} else {
					U.Object.openRoute({ ...getNavigationObject(entry), _routeParam_: { replyToMessageId: entry.messageId } });
				}
			});
			return;
		}
		setPending(null);
		setReplyId(entry.id);
	};

	const sendReply = (payload: ReplyPayload) => {
		const { entry, parts, attachments } = payload;
		if (sendingRef.current || entry.spaceId !== S.Common.space || !canReply(entry)) return;
		const blocks = U.Comment.partsToChatBlocks(parts);
		if (!blocks.length && !attachments.length) return;
		sendingRef.current = true;
		setSending(true);
		setPending(payload);
		C.ChatAddMessage(entry.chatId, {
			replyToMessageId: entry.message.replyToMessageId || entry.messageId,
			content: { text: '', style: I.TextStyle.Paragraph, marks: [] },
			blocks,
			attachments,
			reactions: [],
		}, (response: any) => {
			sendingRef.current = false;
			if (!mounted.current) {
				if (response.error?.code) Preview.toastShow({ text: translate('toastChatSendFailed') });
				return;
			}
			setSending(false);
			if (response.error?.code) return;
			setPending(null);
			setReplyId('');
		});
	};

	const renderEntry = (entry: DiscussionInboxEntry, primary: boolean) => {
		const createdAt = entry.createdAt || entry.message.createdAt;
		const relative = showRelativeDates && U.Date.dayString(createdAt);
		const date = [ relative || U.Date.dateWithFormat(dateFormat, createdAt), U.Date.timeWithFormat(timeFormat, createdAt) ].join(', ');
		const sourceName = getSourceName(entry);
		const stateLabel = translate(entry.unread ? 'discussionsMarkAsRead' : 'blockChatMarkAsUnread');
		const excerpt = getExcerpt(entry);
		return (
			<div className={`inboxRow ${entry.mine ? 'mine' : ''}`} key={entry.id} data-entry-id={entry.id} tabIndex={0} role="group" aria-label={`${translate('discussionsOpenMessage')}: ${sourceName}`} onClick={e => {
				if (!(e.target as HTMLElement).closest('button, input, textarea, .replyFormWrap, .button')) openMessage(entry, e);
			}} onKeyDown={e => {
				if (e.target === e.currentTarget && [ 'Enter', ' ' ].includes(e.key)) openMessage(entry, e);
			}}>
				{primary ? (
					<button type="button" className="source" title={sourceName} disabled={!canOpen(entry)} onClick={e => { e.stopPropagation(); openSource(entry); }}>
						{entry.sourceObject ? <IconObject object={entry.sourceObject} size={16} /> : <Icon name={entry.sourceKind === 'chat' ? 'type/chatbubble' : 'layout/page'} size={16} />}
						{renderName(entry.sourceObject, sourceName)}
					</button>
				) : null}
				<div className="rowHead">
					<IconObject object={{ ...entry.authorObject, layout: I.ObjectLayout.Participant }} size={24} />
					<div className="author">{entry.mine ? <span className="name">{highlight(getAuthorName(entry))}</span> : renderName(entry.authorObject, getAuthorName(entry))}<span className="action"> · {getAction(entry)}</span></div>
					<span className="date">{date}</span>
					{!entry.mine ? <button type="button" className={`readState ${entry.unread ? 'unread' : ''}`} title={stateLabel} aria-label={`${stateLabel}: ${sourceName}`} onClick={e => { e.stopPropagation(); setUnread(entry, !entry.unread); }}><span className="dot" /></button> : null}
				</div>
				<div className="rowBody">
					{excerpt ? <div className="excerpt">{highlight(excerpt)}</div> : null}
					{getAttachments(entry).map(attachment => <div key={attachment.id} className="inboxAttachment"><Icon name="chat/attachment/file" size={14} /><span>{highlight(attachment.name)}</span></div>)}
					{replyId === entry.id ? (
						<div className="commentSection inboxReply">
							<div className="replyFormWrap">
								{pending ? (
									<div className="replyPending" aria-busy={sending}>
										{sending ? translate('discussionsSending') : <><div>{translate('toastChatSendFailed')}</div><Button size={28} color="blank" text={translate('commonCancel')} onClick={cancelReply} /><Button size={28} color="accent" text={translate('commonRetry')} onClick={() => sendReply(pending)} /></>}
									</div>
								) : <CommentForm ref={formRef} rootId={entry.sourceId} subId={U.Comment.getSubId(I.CommentTargetType.Object, entry.chatId)} discussionId={entry.chatId} replyTo={entry.message.replyToMessageId || entry.messageId} isReply={true} placeholder={translate('commentReplyPlaceholder')} onCancel={cancelReply} onResize={position} onSubmit={(parts, attachments) => sendReply({ entry, parts, attachments: attachments || [] })} />}
							</div>
						</div>
					) : canReply(entry) ? <div className="replyActions"><Button size={28} color="blank" text={translate('commentReply')} onClick={event => { event.stopPropagation(); beginReply(entry); }} /></div> : null}
				</div>
			</div>
		);
	};

	const rowRenderer = ({ index, parent, style }: { index: number; parent: any; style: React.CSSProperties }) => {
		const row = listRows[index];
		if (!row) return null;
		const cn = [ 'inboxVirtualItem', row.endsGroup && index !== listRows.length - 1 ? 'groupEnd' : '', row.kind === 'message' && !row.primary ? 'sibling' : '' ];
		return (
			<CellMeasurer key={row.key} cache={cache} parent={parent} rowIndex={index} columnIndex={0}>
				{({ measure, registerChild }) => (
					<MeasuredRow ref={registerChild} style={style} className={cn.join(' ')} groupId={row.groupId} measure={measure} onMeasured={onRowMeasured}>
						{row.kind === 'message' ? renderEntry(row.entry, row.primary) : (
							<div className="groupActions">
								<button className="groupToggle" type="button" aria-expanded={row.expanded} disabled={row.replyOpen || sending} onClick={() => toggleGroup(row.groupId, row.expanded)}>{row.expanded ? translate('discussionsShowLess') : getMoreLabel(row.count)}<Icon name={row.expanded ? 'arrow/chevronUp' : 'arrow/chevronDown'} size={12} /></button>
							</div>
						)}
					</MeasuredRow>
				)}
			</CellMeasurer>
		);
	};

	return (
		<div className="discussionInbox" ref={rootRef} tabIndex={-1} style={{ maxHeight }} onKeyDown={event => {
			if (event.key !== 'Escape') return;
			if (S.Menu.list.some(it => it.id !== props.id)) return;
			event.preventDefault();
			event.stopPropagation();
			if (search) closeSearch();
			else if (replyId && !sendingRef.current) cancelReply();
			else close();
		}}>
			<div className="inboxHead">
				<div className="inboxTitle">{translate('discussionsTitle')}</div>
				<div className="actions">
					<Filter ref={filterRef} className="inboxSearch" iconParam={{ name: 'common/search' }} placeholder={translate('discussionsSearch')} onIconClick={toggleSearch} onChange={updateQuery} onClear={closeSearch} />
					{tab === 'inbox' ? (
						<button type="button" className="inboxToolButton inboxFilterButton" ref={inboxFilterRef} title={translate('discussionsFilterInbox')} aria-label={translate('discussionsFilter')} aria-haspopup="menu" aria-expanded={S.Menu.isOpen(FILTER_MENU)} disabled={sending} onClick={openInboxFilter}>
							<Icon name="control/dataview/filter" className={`${inboxFilter === 'unread' ? 'on' : ''} ${S.Menu.isOpen(FILTER_MENU) ? 'active' : ''}`} withBackground={true} />
						</button>
					) : null}
					<button type="button" className="inboxToolButton markAll" title={translate(historyStatus === 'complete' ? 'discussionsMarkAllAsRead' : 'discussionsMarkAllAfterLoad')} aria-label={translate('discussionsMarkAllAsRead')} disabled={!canMarkAll || sending} onClick={markAllRead}>
						<Icon name="common/checks" withBackground={true} />
					</button>
				</div>
			</div>
			<div className="inboxTabs" role="tablist" aria-label={translate('discussionsTitle')}>
				<button type="button" role="tab" title={translate('discussionsInboxHint')} aria-selected={tab === 'inbox'} className={tab === 'inbox' ? 'active' : ''} onClick={() => selectTab('inbox')}>{translate('discussionsInbox')}{unreadCount ? ` (${unreadCount})` : ''}</button>
				<button type="button" role="tab" title={translate('discussionsSentHint')} aria-selected={tab === 'sent'} className={tab === 'sent' ? 'active' : ''} onClick={() => selectTab('sent')}>{translate('discussionsSent')}</button>
				<button type="button" role="tab" title={translate('discussionsAllHint')} aria-selected={tab === 'all'} className={tab === 'all' ? 'active' : ''} onClick={() => selectTab('all')}>{translate('commonAll')}</button>
			</div>
			<div className="inboxListHost" ref={listHostRef} aria-busy={historyLoading}>
				{listRows.length && listHeight > 0 && listSize.width > 0 ? (
					<List
						ref={listRef}
						className="inboxList customScrollbar"
						aria-label={translate('discussionsTitle')}
						tabIndex={-1}
						width={listSize.width}
						height={listHeight}
						rowCount={listRows.length}
						rowHeight={rowHeight}
						rowRenderer={rowRenderer}
						deferredMeasurementCache={cache}
						cellRangeRenderer={cellRangeRenderer}
						overscanRowCount={OVERSCAN_ROWS}
						estimatedRowSize={110}
						onRowsRendered={({ startIndex }) => { visibleStart.current = startIndex; saveScrollAnchor(startIndex); }}
						onScroll={({ scrollTop }) => { scrollTopRef.current = scrollTop; saveScrollAnchor(visibleStart.current); }}
					/>
				) : null}
				{!listRows.length && historyLoading ? <div className="inboxEmpty" role="status" aria-label={translate('spaceStatus1')}><Loader /></div> : null}
				{!rows.length && !historyLoading && !historyPartial ? <div className="inboxEmpty">{translate(searchText ? 'discussionsSearchEmpty' : tab === 'inbox' ? inboxFilter === 'unread' ? 'discussionsUnreadEmpty' : 'discussionsInboxEmpty' : tab === 'sent' ? 'discussionsSentEmpty' : 'discussionsEmpty')}</div> : null}
			</div>
			{historyPartial ? (
				<div className="inboxHistoryStatus">
					<span role="status">{translate('discussionsHistoryPartial')}</span>
					<button type="button" className="button blank size28" onClick={() => S.Discussions.refresh(space)}>{translate('commonRetry')}</button>
				</div>
			) : null}
		</div>
	);
});

export default MenuDiscussions;
