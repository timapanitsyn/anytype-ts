import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import Icon from '../../util/icon';
import HeaderMainEmpty from './empty';

type Entry = {
	id: string;
	sourceId: string;
	author: string;
	initials: string;
	color: string;
	action: 'commented' | 'replied' | 'sent a message';
	date: string;
	object: string;
	objectIcon: string;
	sourceEmoji?: string;
	sourceDone?: boolean;
	sourceKind?: 'chat' | 'object';
	excerpt: string;
	attachment?: string;
	unread: boolean;
	mine?: boolean;
	mentionsMe?: boolean;
	replyToMe?: boolean;
};

type InboxTab = 'inbox' | 'mine' | 'all';
type InboxFilter = 'unread' | 'all';
const currentSpace = 'Project';
const isAddressedToMe = (entry: Entry) => !entry.mine && Boolean(entry.mentionsMe || entry.replyToMe);

const labels = {
	en: {
		title: 'Discussions', unread: 'Unread', inbox: 'Inbox', mine: 'Sent', all: 'All',
		inboxTitle: 'Mentions and replies to you', filter: 'Filter', filterTitle: 'Filter inbox', allInbox: 'All messages',
		mineTitle: 'Messages you sent', allTitle: 'All discussions',
		search: 'Search', searchPlaceholder: 'Search...', searchDiscussions: 'Search discussions', closeSearch: 'Close search',
		markAll: 'Mark all as read', markAllIn: (space: string) => `Mark all as read in ${space}`,
		markRead: 'Mark as read', markUnread: 'Mark as unread',
		reply: 'Reply', replySent: 'Reply', writeReply: 'Write a reply', replyPlaceholder: 'Write a reply...', you: 'You',
		addAttachment: 'Add attachment (demo)', commands: 'Commands', emoji: 'Emoji', mention: 'Mention', send: 'Send',
		openChannel: 'Open channel', openObject: 'Open object', channelMessage: 'Channel message', objectComment: 'Object comment',
		showLess: 'Show less', showMore: (count: number) => `Show ${count} more ${count === 1 ? 'message' : 'messages'}`,
		noResults: 'No discussions found', noUnread: 'No unread discussions', noToMe: 'No discussions addressed to you',
		noMine: 'No sent discussions', noDiscussions: 'No discussions',
		workingMaterials: 'Working materials', channelDescription: 'Messages in this channel.',
		objectDescription: 'The object associated with the comment.', projectDescription: 'Project materials, decisions and team discussions.',
		openDiscussion: 'Open discussion', messages: 'Messages', comments: 'Comments',
		action: { commented: 'commented', replied: 'replied', 'sent a message': 'sent a message' },
		date: (value: string) => value,
	},
	ru: {
		title: 'Обсуждения', unread: 'Непрочитанные', inbox: 'Входящие', mine: 'Отправленные', all: 'Все',
		inboxTitle: 'Упоминания и ответы вам', filter: 'Фильтр', filterTitle: 'Фильтр входящих', allInbox: 'Все входящие',
		mineTitle: 'Отправленные вами сообщения', allTitle: 'Все обсуждения',
		search: 'Поиск', searchPlaceholder: 'Поиск...', searchDiscussions: 'Поиск обсуждений', closeSearch: 'Закрыть поиск',
		markAll: 'Отметить все прочитанными', markAllIn: (space: string) => `Отметить все прочитанными в ${space}`,
		markRead: 'Отметить прочитанным', markUnread: 'Отметить непрочитанным',
		reply: 'Ответить', replySent: 'Ответ', writeReply: 'Напишите ответ', replyPlaceholder: 'Напишите ответ...', you: 'Вы',
		addAttachment: 'Добавить вложение (демо)', commands: 'Команды', emoji: 'Эмодзи', mention: 'Упоминание', send: 'Отправить',
		openChannel: 'Открыть канал', openObject: 'Открыть объект', channelMessage: 'Сообщение в канале', objectComment: 'Комментарий к объекту',
		showLess: 'Свернуть', showMore: (count: number) => {
			const form = new Intl.PluralRules('ru').select(count);
			return `Ещё ${count} ${form === 'one' ? 'сообщение' : form === 'few' ? 'сообщения' : 'сообщений'}`;
		},
		noResults: 'Обсуждения не найдены', noUnread: 'Нет непрочитанных обсуждений', noToMe: 'Нет обсуждений, адресованных вам',
		noMine: 'Нет отправленных сообщений', noDiscussions: 'Нет обсуждений',
		workingMaterials: 'Рабочие материалы', channelDescription: 'Сообщения в этом канале.',
		objectDescription: 'Объект, с которым связан комментарий.', projectDescription: 'Материалы проекта, решения и обсуждения команды.',
		openDiscussion: 'Открыть обсуждение', messages: 'Сообщения', comments: 'Комментарии',
		action: { commented: 'комментарий', replied: 'ответ', 'sent a message': 'сообщение' },
		date: (value: string) => value === 'Yesterday' ? 'Вчера' : value.replace(/m$/, ' мин').replace(/h$/, ' ч'),
	},
};

const sampleEntries: Entry[] = [
	{
		id: 'm1', sourceId: 'prepare-mockups', author: 'You', initials: 'AL', color: 'var(--color-light-blue)',
		action: 'commented', date: '5m', object: 'Prepare mockups', sourceDone: false,
		objectIcon: 'layout/task', excerpt: 'I’ve uploaded the revised presentation.', unread: false, mine: true,
	},
	{
		id: 'c6', sourceId: 'prepare-mockups', author: 'Anna Reed', initials: 'AR', color: 'var(--color-light-purple)',
		action: 'commented', date: '8m', object: 'Prepare mockups', sourceDone: false,
		objectIcon: 'layout/task', excerpt: '@Alex, let’s use the second layout for the next presentation.', unread: true, mentionsMe: true,
	},
	{
		id: 'c7', sourceId: 'project-channel', author: 'Mark Cole', initials: 'MC', color: 'var(--color-light-blue)',
		action: 'sent a message', date: '10m', object: 'Project channel', sourceKind: 'chat',
		objectIcon: 'type/chatbubble', excerpt: 'I’ll share the revised schedule after lunch.', unread: true,
	},
	{
		id: 'c1', sourceId: 'project-overview', author: 'Anna Reed', initials: 'AR', color: 'var(--color-light-purple)',
		action: 'commented', date: '12m', object: 'Project overview', sourceEmoji: '📐',
		objectIcon: 'layout/page', excerpt: '@Alex, I suggest refining the structure and showing this version at the meeting.', unread: true, mentionsMe: true,
	},
	{
		id: 'm2', sourceId: 'project-channel', author: 'You', initials: 'AL', color: 'var(--color-light-blue)',
		action: 'sent a message', date: '30m', object: 'Project channel', sourceKind: 'chat',
		objectIcon: 'type/chatbubble', excerpt: 'The new draft is ready for review.', unread: false, mine: true,
	},
	{
		id: 'c5', sourceId: 'project-channel', author: 'Irene Blake', initials: 'IB', color: 'var(--color-light-teal)',
		action: 'sent a message', date: '40m', object: 'Project channel', sourceKind: 'chat',
		objectIcon: 'type/chatbubble', excerpt: '@Alex, the meeting has moved to 3:00 PM.', unread: true, mentionsMe: true,
	},
	{
		id: 'c2', sourceId: 'prepare-mockups', author: 'Mark Cole', initials: 'MC', color: 'var(--color-light-blue)',
		action: 'replied', date: '1h', object: 'Prepare mockups', sourceDone: false,
		objectIcon: 'layout/task', excerpt: 'I added the updated version. Could you take a look?', attachment: 'Interface mockup.pdf', unread: true, replyToMe: true,
	},
	{
		id: 'm3', sourceId: 'prepare-mockups', author: 'You', initials: 'AL', color: 'var(--color-light-blue)',
		action: 'replied', date: '2h', object: 'Prepare mockups', sourceDone: false,
		objectIcon: 'layout/task', excerpt: 'Thanks! I’ll include your notes in the next version.', unread: false, mine: true,
	},
	{
		id: 'c3', sourceId: 'review-notes', author: 'Olivia Carter', initials: 'OC', color: 'var(--color-light-teal)',
		action: 'commented', date: 'Yesterday', object: 'Review meeting notes', sourceDone: true,
		objectIcon: 'layout/task', excerpt: 'Let’s record the decision and revisit the remaining questions on Friday.', unread: false,
	},
	{
		id: 'c4', sourceId: 'references', author: 'Anna Reed', initials: 'AR', color: 'var(--color-light-purple)',
		action: 'replied', date: 'Yesterday', object: 'References',
		objectIcon: 'layout/page', excerpt: 'I agree with this direction. Let’s keep the first version.', unread: false, replyToMe: true,
	},
];

const styles = `
.inboxDemo { min-height: 100vh; color: var(--color-text-primary); background: var(--color-bg-primary); }
.inboxDemo .header { border-bottom: 1px solid var(--color-shape-secondary); }
.inboxDemo .iconButton { background: transparent; padding: 0; color: inherit; display: inline-flex; cursor: pointer; }
.inboxDemo .iconButton:focus-visible, .inboxDemo button:focus-visible { outline: 1px solid var(--color-system-accent-100); outline-offset: 2px; }
.inboxDemo .dot { width: 7px; height: 7px; flex: 0 0 7px; border-radius: 50%; background: var(--color-system-accent-100); }
.inboxDemo .icon .dot { position: absolute; right: 3px; top: 3px; border: 1px solid var(--color-bg-primary); }
.inboxDemo .menus .menu.inboxMenu { max-width: calc(100vw - 24px); width: 420px; display: flex; flex-direction: column; }
.inboxDemo .inboxHead { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px 10px 16px; }
.inboxDemo .inboxHead h2 { font-size: 15px; font-weight: 600; }
.inboxDemo .inboxHead .actions { display: flex; align-items: center; gap: 4px; }
.inboxDemo .inboxFilterWrap { position: relative; display: flex; flex-shrink: 0; }
.inboxDemo .inboxFilterButton .icon.on { color: var(--color-system-accent-100); }
.inboxDemo .inboxFilterButton .icon.on:hover { background-color: var(--color-system-selection) !important; }
.inboxDemo .inboxFilterPopup { position: absolute; z-index: 3; right: 0; top: calc(100% + 4px); min-width: 168px; padding: 4px; background: var(--color-bg-primary); border: 1px solid var(--color-shape-secondary); border-radius: 12px; box-shadow: 0 4px 16px rgba(0,0,0,.2); }
.inboxDemo .inboxFilterPopup button { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 12px; white-space: nowrap; padding: 6px 8px; border-radius: 6px; background: none; color: var(--color-text-primary); font: inherit; text-align: left; cursor: pointer; }
.inboxDemo .inboxFilterPopup button:hover { background: var(--color-shape-highlight-medium); }
.inboxDemo .markAll { color: var(--color-icon); }
.inboxDemo .markAll:disabled { color: var(--color-text-tertiary); cursor: default; }
.inboxDemo .markAll:disabled .icon { background: none !important; }
.inboxDemo .markAll .doubleTick { display: inline-flex; align-items: center; justify-content: center; color: inherit; }
.inboxDemo .inboxTabs { display: flex; gap: 16px; padding: 0 16px; border-bottom: 1px solid var(--color-shape-secondary); }
.inboxDemo .inboxTabs button { background: none; color: var(--color-text-secondary); font: inherit; font-weight: 500; padding: 7px 0 8px; border-bottom: 1px solid transparent; white-space: nowrap; cursor: pointer; }
.inboxDemo .inboxTabs button.active { color: var(--color-text-primary); border-bottom-color: var(--color-text-primary); }
.inboxDemo .menus .menu.inboxMenu .inboxSearch { margin: 0; padding: 0; flex-shrink: 0; }
.inboxDemo .inboxSearch .inner { width: auto; height: 28px; padding: 0 4px; gap: 0; background: transparent; }
.inboxDemo .inboxSearch .inner:hover, .inboxDemo .inboxSearch.isActive .inner { background: var(--color-shape-highlight-medium); }
.inboxDemo .inboxSearch .filterInputWrap { flex-shrink: 0; overflow: hidden; width: 0; transition: width 0.2s ease-out; }
.inboxDemo .inboxSearch.isActive .filterInputWrap { width: 120px; }
.inboxDemo .inboxSearch .iconButton { flex-shrink: 0; align-items: center; height: 28px; }
.inboxDemo .inboxSearch .icon.commonClear { opacity: 1; }
.inboxDemo .menus .menu.inboxMenu .content { flex: 1 1 auto; min-height: 0; max-height: none; padding: 0; overflow-x: hidden; overflow-y: auto; }
.inboxDemo .inboxGroup { border-bottom: 1px solid var(--color-shape-secondary); }
.inboxDemo .inboxGroup:last-child { border-bottom: 0; }
.inboxDemo .groupToggle { background: none; color: var(--color-text-secondary); display: flex; align-items: center; gap: 5px; font: inherit; font-size: 12px; padding: 4px 6px; margin: -4px 15px 10px 42px; border-radius: 4px; cursor: pointer; }
.inboxDemo .groupToggle:hover { background: var(--color-shape-highlight-medium); color: var(--color-text-primary); }
.inboxDemo .inboxRow { position: relative; padding: 13px 15px 13px 16px; cursor: pointer; }
.inboxDemo .inboxRow:not(:first-child) { border-top: 1px solid var(--color-shape-secondary); }
.inboxDemo .inboxRow:hover { background: var(--color-shape-highlight-light); }
.inboxDemo .inboxRow:focus-visible { outline: 1px solid var(--color-system-accent-100); outline-offset: -2px; }
.inboxDemo .highlight { color: var(--color-system-accent-100); }
.inboxDemo .rowHead { display: flex; align-items: center; gap: 8px; min-width: 0; line-height: 22px; }
.inboxDemo .avatar { flex: 0 0 24px; width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-size: 10px; font-weight: 600; color: var(--color-text-primary); }
.inboxDemo .rowHead .author { flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-weight: 500; }
.inboxDemo .action, .inboxDemo .date { font-weight: 400; color: var(--color-text-secondary); }
.inboxDemo .date { margin-left: auto; flex-shrink: 0; font-size: 12px; }
.inboxDemo .state { width: 13px; height: 24px; background: none; color: var(--color-text-secondary); display: grid; place-items: center; cursor: pointer; flex-shrink: 0; }
.inboxDemo .readDot { background: transparent; border: 1px solid var(--color-control-active); }
.inboxDemo .state:hover .readDot { border-color: var(--color-text-primary); }
.inboxDemo .rowBody { margin: 5px 13px 0 32px; }
.inboxDemo .sourceLine { display: flex; align-items: center; gap: 6px; min-width: 0; text-align: left; }
.inboxDemo .inboxRow > .sourceLine { margin-bottom: 8px; }
.inboxDemo .sourceLine > .icon { flex-shrink: 0; }
.inboxDemo .sourceLine span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.inboxDemo .sourceEmoji { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; line-height: 1; }
.inboxDemo .sourceLink { color: var(--color-text-primary); font: inherit; font-weight: 600; background: transparent; max-width: 100%; cursor: pointer; }
.inboxDemo .sourceLink:hover span { text-decoration: underline; }
.inboxDemo .excerpt { font: inherit; color: var(--color-text-primary); background: none; text-align: left; margin-top: 0; line-height: 1.45; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; cursor: pointer; }
.inboxDemo .attachment { display: inline-flex; align-items: center; gap: 5px; background: var(--color-shape-highlight-medium); border-radius: 4px; padding: 3px 6px; margin-top: 6px; color: var(--color-text-secondary); font: inherit; font-size: 12px; cursor: pointer; }
.inboxDemo .replyActions { margin-top: 8px; }
.inboxDemo .replyActions .button { cursor: pointer; }
.inboxDemo .replyActions .button { height: 24px; border-radius: 12px; padding: 0 8px; font-size: 12px; }
.inboxDemo .composer { margin-top: 10px; padding: 0; background: transparent; }
.inboxDemo .composer .replyFormWrap { padding: 10px 0 0; }
.inboxDemo .composer .iconObject.avatar { flex: 0 0 20px; width: 20px; height: 20px; font-size: 9px; }
.inboxDemo .composer .commentEditorInput { min-height: 40px; outline: none; user-select: text; }
.inboxDemo .composer .commentEditorInput:focus-visible { outline: none; }
.inboxDemo .composer .formToolbar .side { min-width: 0; }
.inboxDemo .composer .formToolbar .side.left { gap: 3px; }
.inboxDemo .composer .iconButton[disabled] { cursor: default; }
.inboxDemo .composer .commentForm .formToolbar .icon.send.disabled { opacity: 0; }
.inboxDemo .replySent { margin-top: 6px; color: var(--color-text-secondary); font-size: 12px; }
.inboxDemo .emptyList { padding: 26px 16px; text-align: center; color: var(--color-text-secondary); }
.inboxDemo .mockPage { max-width: 692px; width: calc(100% - 64px); margin: 86px auto 0; padding-bottom: 60px; }
.inboxDemo .pagePath { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--color-text-secondary); margin-bottom: 16px; }
.inboxDemo .mockPage h1 { font-size: 35px; line-height: 1.2; margin: 16px 0; font-weight: 600; }
.inboxDemo .mockPage p { font-size: 15px; line-height: 1.7; margin: 8px 0; }
.inboxDemo .mockThread { margin-top: 44px; padding-top: 18px; border-top: 1px solid var(--color-shape-secondary); }
.inboxDemo .mockThread h2 { font-size: 15px; margin-bottom: 12px; }
.inboxDemo .mockThread .commentPost { padding: 14px; }
.inboxDemo .mockThread .commentPost p { font-size: 14px; }
.inboxDemo .mockThread .threadTop { display: flex; align-items: center; gap: 8px; }
`;

const CommentsInboxPreview = ({ initialOpen }: { initialOpen: boolean }) => {
	const language = new URLSearchParams(window.location.search).get('lang') === 'ru' ? 'ru' : 'en';
	const label = labels[language];
	const authorName = (entry: Entry) => entry.mine ? label.you : entry.author;
	const [ entries, setEntries ] = useState(sampleEntries);
	const [ open, setOpen ] = useState(initialOpen);
	const [ activeTab, setActiveTab ] = useState<InboxTab>('inbox');
	const [ inboxFilter, setInboxFilter ] = useState<InboxFilter>('unread');
	const [ filterOpen, setFilterOpen ] = useState(false);
	const [ retainedUnread, setRetainedUnread ] = useState<string[]>([]);
	const [ searchOpen, setSearchOpen ] = useState(false);
	const [ query, setQuery ] = useState('');
	const [ expandedGroups, setExpandedGroups ] = useState<string[]>([]);
	const [ position, setPosition ] = useState({ left: 12, top: 44 });
	const [ selectedId, setSelectedId ] = useState<string>();
	const [ showThread, setShowThread ] = useState(false);
	const [ replyId, setReplyId ] = useState<string>();
	const [ replyText, setReplyText ] = useState('');
	const [ replies, setReplies ] = useState<Record<string, string>>({});
	const anchorRef = useRef<HTMLButtonElement>(null);
	const menuRef = useRef<HTMLDivElement>(null);
	const filterWrapRef = useRef<HTMLDivElement>(null);
	const filterButtonRef = useRef<HTMLButtonElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const replyEditorRef = useRef<HTMLDivElement>(null);
	const selected = entries.find(entry => entry.id === selectedId);
	const unreadCount = entries.filter(entry => isAddressedToMe(entry) && entry.unread).length;
	const hasUnread = entries.some(entry => !entry.mine && entry.unread);
	const searchText = query.trim().toLocaleLowerCase(language);
	const visibleEntries = entries.filter(entry => {
		const inInbox = isAddressedToMe(entry) && (inboxFilter === 'all' || entry.unread || retainedUnread.includes(entry.id));
		const inTab = activeTab === 'all' || (activeTab === 'mine' && entry.mine) || (activeTab === 'inbox' && inInbox);
		return inTab && (!searchText || [authorName(entry), entry.object, entry.excerpt, entry.attachment].some(text => text?.toLocaleLowerCase(language).includes(searchText)));
	});
	// The source order follows the newest matching entry, independently for each tab.
	const groups = new Map<string, Entry[]>();
	for (const entry of visibleEntries) {
		const group = groups.get(entry.sourceId) || [];
		group.push(entry);
		groups.set(entry.sourceId, group);
	}

	const highlightMatches = (text: string) => {
		if (!searchText) return text;
		const pattern = new RegExp(query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
		const parts: React.ReactNode[] = [];
		let start = 0;
		for (const match of text.matchAll(pattern)) {
			const index = match.index!;
			parts.push(text.slice(start, index), <span className="highlight" key={index}>{match[0]}</span>);
			start = index + match[0].length;
		}
		parts.push(text.slice(start));
		return parts;
	};

	useEffect(() => {
		if (searchOpen && open) searchRef.current?.focus();
	}, [ searchOpen, open ]);

	useEffect(() => {
		if (replyId && open) replyEditorRef.current?.focus();
	}, [ replyId, open ]);

	useEffect(() => {
		if (filterOpen) filterWrapRef.current?.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"]')?.focus();
	}, [ filterOpen ]);

	useEffect(() => {
		if (!open) {
			setFilterOpen(false);
			setRetainedUnread([]);
			setExpandedGroups([]);
			setReplyText('');
			setReplyId(undefined);
		}
	}, [ open ]);

	useLayoutEffect(() => {
		const html = document.documentElement;
		const hadTheme = html.classList.contains('themeDark');
		const previousLanguage = html.lang;
		html.lang = language;
		html.classList.add('themeDark', 'platformWindows');
		return () => {
			if (!hadTheme) html.classList.remove('themeDark');
			html.classList.remove('platformWindows');
			html.lang = previousLanguage;
		};
	}, [ language ]);

	useLayoutEffect(() => {
		if (!open) return;
		const alignMenu = () => {
			const anchor = anchorRef.current?.getBoundingClientRect();
			if (!anchor) return;
			const width = Math.min(420, window.innerWidth - 24);
			setPosition({ left: Math.max(12, Math.min(anchor.left, window.innerWidth - width - 12)), top: anchor.bottom + 4 });
		};
		alignMenu();
		window.addEventListener('resize', alignMenu);
		return () => window.removeEventListener('resize', alignMenu);
	}, [ open ]);

	useEffect(() => {
		if (!open) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				if (filterOpen) {
					setFilterOpen(false);
					filterButtonRef.current?.focus();
					return;
				}
				setOpen(false);
				anchorRef.current?.focus();
			}
		};
		const onOutside = (event: PointerEvent) => {
			const target = event.target as Node;
			if (!menuRef.current?.contains(target) && !anchorRef.current?.contains(target)) setOpen(false);
			if (filterOpen && !filterWrapRef.current?.contains(target)) setFilterOpen(false);
		};
		document.addEventListener('keydown', onKeyDown);
		document.addEventListener('pointerdown', onOutside);
		return () => {
			document.removeEventListener('keydown', onKeyDown);
			document.removeEventListener('pointerdown', onOutside);
		};
	}, [ open, filterOpen ]);

	const markRead = (id: string, unread = false) => {
		if (entries.find(entry => entry.id === id)?.mine) return;
		if (activeTab === 'inbox' && inboxFilter === 'unread' && !unread) {
			setRetainedUnread(previous => previous.includes(id) ? previous : [...previous, id]);
		}
		setEntries(previous => previous.map(entry => entry.id === id ? { ...entry, unread } : entry));
	};

	const openSource = (group: Entry[], withDiscussion: boolean) => {
		const ids = new Set(group.map(entry => entry.id));
		setEntries(previous => previous.map(entry => ids.has(entry.id) && !entry.mine ? { ...entry, unread: false } : entry));
		setSelectedId(group[0].id);
		setShowThread(withDiscussion || group[0].sourceKind === 'chat');
		setOpen(false);
	};

	const markAllRead = () => {
		setEntries(previous => previous.map(entry => entry.mine ? entry : { ...entry, unread: false }));
		setRetainedUnread([]);
		if (activeTab === 'inbox' && inboxFilter === 'unread') cancelReply();
	};

	const toggleGroup = (sourceId: string) => {
		if (expandedGroups.includes(sourceId) && groups.get(sourceId)?.slice(1).some(entry => entry.id === replyId)) cancelReply();
		setExpandedGroups(previous => previous.includes(sourceId) ? previous.filter(id => id !== sourceId) : [...previous, sourceId]);
	};

	const sendReply = (id: string) => {
		const message = replyText.trim();
		if (!message) return;
		setReplies(previous => ({ ...previous, [id]: message }));
		markRead(id);
		setReplyText('');
		setReplyId(undefined);
	};

	const toggleSearch = () => {
		if (searchOpen) setQuery('');
		setSearchOpen(!searchOpen);
	};

	const cancelReply = () => {
		setReplyText('');
		setReplyId(undefined);
	};

	const selectTab = (tab: InboxTab) => {
		if (tab === activeTab) return;
		setActiveTab(tab);
		setFilterOpen(false);
		setRetainedUnread([]);
		setExpandedGroups([]);
		cancelReply();
	};

	const selectInboxFilter = (next: InboxFilter) => {
		setFilterOpen(false);
		filterButtonRef.current?.focus();
		if (next === inboxFilter) return;
		setInboxFilter(next);
		setRetainedUnread([]);
		setExpandedGroups([]);
		cancelReply();
	};

	const beginReply = (id: string) => {
		markRead(id);
		setReplyId(id);
		setReplyText('');
	};

	const insertReplyText = (text: string) => {
		const node = replyEditorRef.current;
		if (!node) return;
		node.focus();
		document.execCommand('insertText', false, text);
		setReplyText(node.innerText);
	};

	const renderLeftIcons = () => (
		<>
			<Icon name="widget/vaultToggle" className="vaultToggle" withBackground={true} />
			<Icon name="header/widget" withBackground={true} />
			<Icon name="common/expand" withBackground={true} />
			<div className="arrowWrapper">
				<Icon name="common/back" withBackground={true} />
				<Icon name="common/back" className="forward disabled" withBackground={true} />
			</div>
			<Icon name="common/clock" id="button-recently-open" withBackground={true} />
			<button className="iconButton" id="button-comments-inbox" ref={anchorRef} type="button" title={label.title} aria-label={label.title} aria-expanded={open} aria-controls="comment-inbox" onClick={() => setOpen(!open)}>
				<Icon name="comment/discussion" size={18} className={open ? 'active' : ''} withBackground={true} inner={unreadCount ? <span className="dot" /> : null} />
			</button>
			<Icon name="header/graph" withBackground={true} />
		</>
	);

	const renderAvatar = (entry: Entry) => <span className="avatar" style={{ background: entry.color }}>{entry.initials}</span>;
	const renderSourceIcon = (entry: Entry, size: number) => {
		if (entry.sourceEmoji) {
			return <span className="sourceEmoji" style={{ width: size, height: size, fontSize: size }} aria-hidden="true">{entry.sourceEmoji}</span>;
		}
		if (entry.sourceDone !== undefined) {
			return <Icon name={entry.sourceDone ? 'object/checkbox2' : 'object/checkbox0'} size={size} style={{ color: entry.sourceDone ? 'var(--color-icons-lime)' : 'var(--color-text-tertiary)' }} />;
		}
		return <Icon name={entry.objectIcon} size={size} />;
	};

	return (
		<div className="inboxDemo">
			<style>{styles}</style>
			<div className="header mainEmpty isCommon"><HeaderMainEmpty renderLeftIcons={renderLeftIcons} /></div>
			<main className="mockPage">
				<div className="pagePath"><Icon name="settings/space/space" size={14} />{currentSpace}</div>
				{selected ? renderSourceIcon(selected, 44) : <Icon name="layout/page" size={44} />}
				<h1>{selected?.object || label.workingMaterials}</h1>
				<p>{selected?.sourceKind === 'chat' ? label.channelDescription : selected ? label.objectDescription : label.projectDescription}</p>
				{selected && !showThread ? (
					<button type="button" className="button blank size28" onClick={() => openSource([selected], true)}>{label.openDiscussion}</button>
				) : null}
				{selected && showThread ? (
					<section className="commentSection mockThread">
						<h2>{selected.sourceKind === 'chat' ? label.messages : label.comments}</h2>
						<div className="commentPost isHighlighted">
							<div className="threadTop">{renderAvatar(selected)}<strong>{authorName(selected)}</strong><span className="date">{label.date(selected.date)}</span></div>
							<p>{selected.excerpt}</p>
							{selected.attachment ? <div className="attachment"><Icon name="chat/attachment/file" size={14} />{selected.attachment}</div> : null}
							{replies[selected.id] ? <p><strong>{label.you}</strong> · {replies[selected.id]}</p> : null}
						</div>
					</section>
				) : null}
			</main>
			{open ? (
				<div className="menus">
					<div className="menuWrap fixed fromHeader" style={{ pointerEvents: 'none' }}>
						<div ref={menuRef} id="comment-inbox" role="dialog" aria-label={label.title} className="menu vertical fixed show noAnimation inboxMenu" style={{ ...position, maxHeight: `min(560px, calc(100vh - ${position.top + 12}px))`, pointerEvents: 'auto' }}>
							<div className="inboxHead">
								<h2>{label.title}</h2>
								<div className="actions">
									<div className={`filter withIcon inboxSearch ${searchOpen ? 'isActive' : ''}`}>
										<div className="inner">
											<button className="iconButton" type="button" title={label.search} aria-label={label.search} aria-expanded={searchOpen} onClick={toggleSearch}><Icon name="common/search" /></button>
											<div className="filterInputWrap" aria-hidden={!searchOpen}><input ref={searchRef} className="input" aria-label={label.searchDiscussions} placeholder={label.searchPlaceholder} tabIndex={searchOpen ? 0 : -1} value={query} onChange={event => setQuery(event.target.value)} /></div>
											{searchOpen ? <button className="iconButton" type="button" title={label.closeSearch} aria-label={label.closeSearch} onClick={toggleSearch}><Icon name="common/clear" /></button> : null}
										</div>
									</div>
									{activeTab === 'inbox' ? (
										<div className="inboxFilterWrap" ref={filterWrapRef}>
											<button className="iconButton inboxFilterButton" ref={filterButtonRef} type="button" title={label.filterTitle} aria-label={label.filter} aria-haspopup="menu" aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}>
												<Icon name="control/dataview/filter" className={`${inboxFilter === 'unread' ? 'on' : ''} ${filterOpen ? 'active' : ''}`} withBackground={true} />
											</button>
											{filterOpen ? (
												<div className="inboxFilterPopup" role="menu" aria-label={label.filter} onKeyDown={event => {
													if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
														event.preventDefault();
														Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button')).find(button => button !== document.activeElement)?.focus();
													}
												}}>
													{(['unread', 'all'] as const).map(value => (
														<button type="button" role="menuitemradio" key={value} data-filter-value={value} aria-checked={inboxFilter === value} onClick={() => selectInboxFilter(value)}>
															{value === 'unread' ? label.unread : label.allInbox}{inboxFilter === value ? <Icon name="common/tick" /> : null}
														</button>
													))}
												</div>
											) : null}
										</div>
									) : null}
									<button className="iconButton markAll" type="button" title={label.markAllIn(currentSpace)} aria-label={label.markAll} disabled={!hasUnread} onClick={markAllRead}>
										{/* Outline geometry from Tabler Icons Checks (MIT), https://tabler.io/icons/icon/checks. */}
										<span className="icon withBackground doubleTick" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 12l5 5l10 -10" /><path d="M2 12l5 5m5 -5l5 -5" /></svg></span>
									</button>
								</div>
							</div>
							<div className="inboxTabs" role="tablist" aria-label={label.title}>
								<button type="button" role="tab" title={label.inboxTitle} className={activeTab === 'inbox' ? 'active' : ''} aria-selected={activeTab === 'inbox'} onClick={() => selectTab('inbox')}>{label.inbox}{unreadCount ? ` (${unreadCount})` : ''}</button>
								<button type="button" role="tab" title={label.mineTitle} className={activeTab === 'mine' ? 'active' : ''} aria-selected={activeTab === 'mine'} onClick={() => selectTab('mine')}>{label.mine}</button>
								<button type="button" role="tab" title={label.allTitle} className={activeTab === 'all' ? 'active' : ''} aria-selected={activeTab === 'all'} onClick={() => selectTab('all')}>{label.all}</button>
							</div>
							<div className="content customScrollbar">
								{Array.from(groups).map(([ sourceId, group ]) => {
									const source = group[0];
									const expanded = expandedGroups.includes(sourceId);
									const moreCount = group.length - 1;
									const shown = expanded || searchText ? group : group.slice(0, 1);
									return (
										<section className="inboxGroup" key={sourceId} data-source-id={sourceId} aria-label={source.object}>
											{shown.map((entry, index) => (
									<div className="inboxRow" key={entry.id} data-entry-id={entry.id} role="group" tabIndex={0} aria-label={`${entry.sourceKind === 'chat' ? label.channelMessage : label.objectComment}: ${entry.object}`} onClick={event => { if (!(event.target as HTMLElement).closest('button, input, .composer')) markRead(entry.id); }} onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); markRead(entry.id); } }}>
										{index === 0 ? <button type="button" className="sourceLine sourceLink" title={`${entry.sourceKind === 'chat' ? label.openChannel : label.openObject}: ${entry.object}`} onClick={event => { event.stopPropagation(); openSource([entry], false); }}>{renderSourceIcon(entry, 16)}<span>{highlightMatches(entry.object)}</span></button> : null}
											<div className="rowHead">
												{renderAvatar(entry)}
												<div className="author">{highlightMatches(authorName(entry))} <span className="action">· {label.action[entry.action]}</span></div>
												<span className="date">{label.date(entry.date)}</span>
												{!entry.mine ? <button type="button" className="state" title={entry.unread ? label.markRead : label.markUnread} aria-label={`${entry.unread ? label.markRead : label.markUnread}: ${entry.object}`} onClick={event => { event.stopPropagation(); markRead(entry.id, !entry.unread); }}><span className={`dot ${entry.unread ? '' : 'readDot'}`} /></button> : null}
											</div>
											<div className="rowBody">
												<button type="button" className="excerpt" onClick={event => { event.stopPropagation(); markRead(entry.id); }}>{highlightMatches(entry.excerpt)}</button>
												{entry.attachment ? <button type="button" className="attachment" onClick={event => { event.stopPropagation(); markRead(entry.id); }}><Icon name="chat/attachment/file" size={14} /><span>{highlightMatches(entry.attachment)}</span></button> : null}
												{replyId === entry.id ? (
													<div className="commentSection composer">
														<div className="replyFormWrap">
															<form className={`commentForm isReply isFocused ${replyText.trim() ? 'hasContent' : ''}`} onSubmit={event => { event.preventDefault(); sendReply(entry.id); }}>
																<div className="contentArea">
																	<span className="iconObject avatar" title={label.you} style={{ background: 'var(--color-light-blue)' }}>AL</span>
																	<div className="commentEditorWrap">
																		<div ref={replyEditorRef} className="commentEditorInput" role="textbox" aria-label={label.writeReply} aria-multiline="true" contentEditable suppressContentEditableWarning onInput={event => setReplyText(event.currentTarget.innerText)} onKeyDown={event => {
																			if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelReply(); }
																			if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendReply(entry.id); }
																		}} />
																		{!replyText ? <div className="commentEditorPlaceholder">{label.replyPlaceholder}</div> : null}
																	</div>
																</div>
																<div className="formToolbar">
																	<div className="side left">
																		<button className="iconButton" type="button" title={label.addAttachment} aria-label={label.addAttachment} disabled><Icon name="plus/comment" className="plus" withBackground={true} /></button><div className="div" />
																		<button className="iconButton" type="button" title={label.commands} aria-label={label.commands} onClick={() => insertReplyText('/')}><Icon name="comment/slash" className="slash" withBackground={true} /></button>
																		<button className="iconButton" type="button" title={label.emoji} aria-label={label.emoji} onClick={() => insertReplyText('🙂')}><Icon name="chat/buttons/emoji" className="emoji" withBackground={true} /></button>
																		<button className="iconButton" type="button" title={label.mention} aria-label={label.mention} onClick={() => insertReplyText('@')}><Icon name="common/mention" className="mention" withBackground={true} /></button>
																	</div>
																	<div className="side right"><button type="submit" className="iconButton" title={label.send} aria-label={label.send} disabled={!replyText.trim()}><Icon name="comment/send" className={`send ${replyText.trim() ? '' : 'disabled'}`} color="white" /></button></div>
																</div>
															</form>
														</div>
													</div>
												) : !entry.mine ? (
													<div className="replyActions"><button type="button" className="button blank size28" aria-label={`${label.reply}: ${entry.object}`} onClick={event => { event.stopPropagation(); beginReply(entry.id); }}>{label.reply}</button>{replies[entry.id] ? <div className="replySent">{label.replySent}: {replies[entry.id]}</div> : null}</div>
												) : null}
											</div>
										</div>
											))}
											{moreCount > 0 && !searchText ? (
												<button type="button" className="groupToggle" aria-expanded={expanded} onClick={() => toggleGroup(sourceId)}>{expanded ? label.showLess : label.showMore(moreCount)}<Icon name={expanded ? 'arrow/chevronUp' : 'arrow/chevronDown'} size={12} /></button>
											) : null}
										</section>
									);
								})}
								{!visibleEntries.length ? <div className="emptyList">{searchText ? label.noResults : activeTab === 'inbox' ? inboxFilter === 'unread' ? label.noUnread : label.noToMe : activeTab === 'mine' ? label.noMine : label.noDiscussions}</div> : null}
							</div>
						</div>
					</div>
				</div>
			) : null}
		</div>
	);
};

const meta: Meta<typeof CommentsInboxPreview> = {
	title: 'Header/Comments Inbox',
	component: CommentsInboxPreview,
	parameters: { layout: 'fullscreen' },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Interactive: Story = { args: { initialOpen: false } };
export const Open: Story = { args: { initialOpen: true } };
