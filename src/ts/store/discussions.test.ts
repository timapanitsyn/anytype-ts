import { beforeEach, describe, expect, it, vi } from 'vitest';
import { autorun, observable, runInAction } from 'mobx';
import * as I from 'Interface';
import ChatMessage from 'Model/chatMessage';
import { Discussions, type DiscussionInboxEntry, type InboxFilter } from './discussions';

const own = 'account-a';
const chat = 'chat-a';
const space = 'space-a';
const journal = new Map<string, string>();
const auth = { account: { id: own } };
const sources = new Map<string, any>();
const rpcMessages = new Map<string, I.ChatMessage>();
const catalogs = observable.map<string, any[]>();
const history = new Map<string, I.ChatMessage[]>();
const getMessages = vi.fn((chatId, before, _after, limit, _boundary, callback) => {
	const messages = (history.get(chatId) || []).filter(message => !before || message.orderId < before).slice(-limit);
	callback({ error: { code: 0 }, messages });
});
let parentId = '';
let accessible = true;
const getMessagesByIds = vi.fn((_chat, ids, callback) => callback({
	error: { code: 0 }, messages: ids.map(id => rpcMessages.get(id)).filter(Boolean),
}));
const msg = (id: string, creator = 'other', extra: Partial<I.ChatMessage> = {}) => new ChatMessage({
	id, chatId: chat, creator, createdAt: 1, content: { text: 'private message text', marks: [], style: I.TextStyle.Paragraph }, ...extra,
} as I.ChatMessage);

beforeEach(() => {
	Discussions.clear();
	journal.clear();
	sources.clear();
	rpcMessages.clear();
	catalogs.clear();
	history.clear();
	parentId = '';
	accessible = true;
	auth.account.id = own;
	sources.set(chat, { id: chat, name: 'Chat', spaceId: space, layout: I.ObjectLayout.Chat });
	catalogs.set('chat', [ sources.get(chat) ]);
	catalogs.set('discussion', []);
	getMessagesByIds.mockClear();
	getMessages.mockClear();
	vi.stubGlobal('localStorage', {
		get length () { return journal.size; },
		key: index => [ ...journal.keys() ][index],
		getItem: key => journal.get(key) || null,
		setItem: (key, value) => journal.set(key, value),
	});
	vi.stubGlobal('S', {
		Auth: auth,
		Record: { recordMap: { get: id => catalogs.get(id)?.map(object => object.id), has: id => catalogs.has(id) }, getId: id => id, getRecords: id => catalogs.get(id) || [] },
		Chat: {
			getDiscussionParentId: () => parentId,
			getDiscussionParentDetail: (_space, id) => sources.get(id) || { _empty_: true },
			isMention: () => false,
		},
		Detail: {
			get: (_subId, id) => sources.get(id) || { _empty_: true },
			mapper: object => object,
		},
	});
	vi.stubGlobal('U', {
		Space: {
			getSpaceviewBySpaceId: id => ({ id, isAccountActive: accessible, spaceLocalStatus: I.SpaceStatus.Ok }),
			getParticipantId: (spaceId, accountId) => `${spaceId}/${accountId}`,
			getCreator: () => ({ _empty_: true }),
		},
		Chat: { collectDependencyIds: () => [] },
		Subscription: { spaceSubId: id => id, chatRelationKeys: () => [], participantRelationKeys: () => [] },
	});
	vi.stubGlobal('J', { Constant: { subId: { chat: 'chat', discussion: 'discussion', chatGlobal: 'chats', participant: 'participants' } }, Relation: { default: [] } });
	vi.stubGlobal('C', {
		ChatGetMessages: getMessages,
		ChatGetMessagesByIds: getMessagesByIds,
		ObjectSearch: (...args) => args[args.length - 1]({ error: { code: 0 }, records: [] }),
	});
});

describe('Discussions Inbox filter preference', () => {
	it('defaults to unread and restores the selected filter after reopening and restart', () => {
		expect(Discussions.getInboxFilter(space)).toBe('unread');
		expect(Discussions.setInboxFilter(space, 'all')).toBe(true);
		Discussions.close(space);
		expect(Discussions.getInboxFilter(space)).toBe('all');
		Discussions.clear();
		expect(Discussions.getInboxFilter(space)).toBe('all');
		expect(Discussions.setInboxFilter(space, 'unread')).toBe(true);
		Discussions.clear();
		expect(Discussions.getInboxFilter(space)).toBe('unread');
	});

	it('isolates preferences by account and space', () => {
		Discussions.setInboxFilter(space, 'all');
		expect(Discussions.getInboxFilter('other-space')).toBe('unread');
		Discussions.setInboxFilter('other-space', 'all');
		auth.account.id = 'account-b';
		expect(Discussions.getInboxFilter(space)).toBe('unread');
		expect(Discussions.getInboxFilter('other-space')).toBe('unread');
		Discussions.setInboxFilter(space, 'unread');
		auth.account.id = own;
		expect(Discussions.getInboxFilter(space)).toBe('all');
		expect(Discussions.getInboxFilter('other-space')).toBe('all');
		auth.account.id = '';
		expect(Discussions.getInboxFilter(space)).toBe('unread');
		expect(Discussions.setInboxFilter(space, 'all')).toBe(false);
	});

	it('defaults safely for missing, invalid or unavailable storage', () => {
		expect(Discussions.getInboxFilter('')).toBe('unread');
		expect(Discussions.setInboxFilter('', 'all')).toBe(false);
		Discussions.setInboxFilter(space, 'all');
		expect(Discussions.setInboxFilter(space, 'invalid' as InboxFilter)).toBe(false);
		expect(Discussions.getInboxFilter(space)).toBe('all');
		const key = [...journal.keys()][0];
		journal.set(key, 'invalid');
		expect(Discussions.getInboxFilter(space)).toBe('unread');
		const getItem = vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('unavailable'); });
		const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('unavailable'); });
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(Discussions.getInboxFilter(space)).toBe('unread');
		expect(Discussions.setInboxFilter(space, 'all')).toBe(false);
		getItem.mockRestore();
		setItem.mockRestore();
		warn.mockRestore();
		expect(Discussions.getInboxFilter(space)).toBe('unread');
	});
});

describe('Discussions reactive entry cache', () => {
	it('reuses entries across unrelated observed renders and refreshes on participant, read and access changes', () => {
		const participantId = `${space}/other`;
		const detail = observable.box({ id: participantId, name: 'Before' });
		const getDetail = vi.spyOn(S.Detail, 'get').mockImplementation((_subId, id) => id === participantId ? detail.get() : sources.get(id) || { _empty_: true });
		Discussions.capture(space, chat, msg('first'));
		Discussions.capture(space, chat, msg('second'));
		const rerender = observable.box(0);
		let entries: DiscussionInboxEntry[] = [];
		const dispose = autorun(() => {
			rerender.get();
			entries = Discussions.getEntries(space);
		});
		const initial = entries;
		expect(initial).toHaveLength(2);
		expect(initial.every(entry => entry.authorObject.name === 'Before')).toBe(true);
		expect(getDetail.mock.calls.filter(call => call[1] === participantId)).toHaveLength(1);
		runInAction(() => rerender.set(1));
		expect(entries).toBe(initial);
		expect(getDetail.mock.calls.filter(call => call[1] === participantId)).toHaveLength(1);
		runInAction(() => detail.set({ id: participantId, name: 'After' }));
		expect(entries).not.toBe(initial);
		expect(entries.every(entry => entry.authorObject.name === 'After')).toBe(true);
		expect(Discussions.setUnread(entries[0].id, false)).toBe(true);
		expect(entries[0].unread).toBe(false);
		runInAction(() => { catalogs.set('chat', []); });
		expect(entries).toHaveLength(0);
		dispose();
		getDetail.mockRestore();
	});

	it('evicts unobserved entries and uses each message dependency when canonical author details are missing', () => {
		const participantId = `${space}/other`;
		const dependency = (name: string) => new Map([[ participantId, { id: participantId, name } ]]);
		Discussions.capture(space, chat, msg('first', 'other', { dependencies: dependency('First dependency') }));
		Discussions.capture(space, chat, msg('second', 'other', { dependencies: dependency('Second dependency') }));
		let entries: DiscussionInboxEntry[] = [];
		let dispose = autorun(() => { entries = Discussions.getEntries(space); });
		const initial = entries;
		expect(entries.map(entry => entry.authorObject.name)).toEqual([ 'First dependency', 'Second dependency' ]);
		dispose();
		dispose = autorun(() => { entries = Discussions.getEntries(space); });
		expect(entries).not.toBe(initial);
		Discussions.clear();
		expect(entries).toHaveLength(0);
		dispose();
	});

	it('publishes the whole page dependency update as one observed snapshot', async () => {
		const participantId = `${space}/other`;
		const objectSearch = vi.spyOn(C, 'ObjectSearch').mockImplementation((...args: any[]) => {
			args[args.length - 1]({ error: { code: 0 }, records: [{ id: participantId, name: 'Author' }] });
		});
		history.set(chat, [ msg('first', 'other', { orderId: '001' }), msg('second', 'other', { orderId: '002' }), msg('third', 'other', { orderId: '003' }) ]);
		const snapshots: string[][] = [];
		const dispose = autorun(() => snapshots.push(Discussions.getEntries(space).map(entry => entry.authorObject?.name || '')));
		Discussions.refresh(space);
		await vi.waitFor(() => expect(Discussions.getHistoryStatus(space)).toBe('complete'));
		expect(snapshots.filter(snapshot => snapshot.length === 3).every(snapshot => snapshot.every(name => name === snapshot[0]))).toBe(true);
		expect(snapshots[snapshots.length - 1]).toEqual([ 'Author', 'Author', 'Author' ]);
		dispose();
		objectSearch.mockRestore();
	});
});

describe('Discussions historical messages', () => {
	it('loads all pages including read messages and comments without persisting message bodies or journal IDs', async () => {
		const parent = { id: 'parent', spaceId: space, discussionId: 'comments' };
		sources.set(parent.id, parent);
		catalogs.set('chat', [ sources.get(chat) ]);
		catalogs.set('discussion', [ parent ]);
		const items: I.ChatMessage[] = Array.from({ length: 205 }, (_, i) => msg(`m${i}`, 'other', {
			orderId: String(i).padStart(3, '0'), createdAt: i, isReadMessage: i !== 204,
		}));
		items[0] = msg('own-target', own, { orderId: '000' });
		items[1] = { ...items[1], isDeleted: true };
		items[204] = msg('reply', 'other', { orderId: '204', createdAt: 204, replyToMessageId: 'own-target' });
		history.set(chat, items);
		history.set('comments', [ msg('comment', 'other', { orderId: '001', isReadMessage: true, hasMention: true, isReadMention: false }), msg('own-comment', own, { orderId: '002' }) ]);
		Discussions.refresh(space);
		await vi.waitFor(() => expect(Discussions.getHistoryStatus(space)).toBe('complete'));
		const entries = Discussions.getEntries(space);
		expect(entries).toHaveLength(206);
		expect(entries[0]).toMatchObject({ messageId: 'reply', forMe: true, unread: true });
		expect(entries.find(entry => entry.messageId === 'comment')).toMatchObject({ sourceKind: 'object', unread: true });
		expect(entries.filter(entry => entry.mine).map(entry => [ entry.messageId, entry.unread, entry.forMe ])).toEqual(expect.arrayContaining([ [ 'own-target', false, false ], [ 'own-comment', false, false ] ]));
		expect(entries.filter(entry => entry.unread)).toHaveLength(2);
		expect(getMessages.mock.calls.filter(call => call[0] === chat).map(call => call[1])).toEqual([ '', '105', '005', '000' ]);
		expect(journal.size).toBe(0);
		Discussions.setUnread(entries[0].id, false);
		Discussions.clear();
		Discussions.refresh(space);
		await vi.waitFor(() => expect(Discussions.getHistoryStatus(space)).toBe('complete'));
		expect(Discussions.getEntries(space)[0].unread).toBe(false);
		expect(journal.size).toBe(1);
	});

	it('reacts to later catalog subscriptions and cancels work on close', async () => {
		catalogs.clear();
		Discussions.refresh(space);
		expect(Discussions.getHistoryStatus(space)).toBe('loading');
		history.set(chat, [ msg('old', 'other', { orderId: '001' }) ]);
		runInAction(() => {
			catalogs.set('chat', [ sources.get(chat) ]);
			catalogs.set('discussion', []);
		});
		await vi.waitFor(() => expect(Discussions.getHistoryStatus(space)).toBe('complete'));
		expect(Discussions.getEntries(space)).toHaveLength(1);
		runInAction(() => { catalogs.set('chat', []); });
		expect(Discussions.getEntries(space)).toHaveLength(0);
		Discussions.close(space);
		expect(Discussions.getHistoryStatus(space)).toBe('idle');
	});

	it('keeps explicit history-only read overrides when a later ChatAdd replays after restart', async () => {
		const incoming = msg('incoming', 'other', { orderId: '001' });
		const previouslyRead = msg('previously-read', 'other', { orderId: '002', isReadMessage: true });
		history.set(chat, [ incoming, previouslyRead ]);
		Discussions.refresh(space);
		await vi.waitFor(() => expect(Discussions.getHistoryStatus(space)).toBe('complete'));
		for (const entry of Discussions.getEntries(space)) {
			expect(Discussions.setUnread(entry.id, entry.messageId === 'previously-read')).toBe(true);
		};
		expect([...journal.keys()].every(key => key.includes(':unread:'))).toBe(true);
		Discussions.clear();
		Discussions.capture(space, chat, incoming);
		Discussions.capture(space, chat, previouslyRead);
		expect(Discussions.getEntries(space).map(entry => [ entry.messageId, entry.unread ])).toEqual([ [ 'incoming', false ], [ 'previously-read', true ] ]);
	});

	it('reports repeated cursor or RPC failure and retries when refreshed', async () => {
		catalogs.set('chat', [ sources.get(chat) ]);
		const old = msg('old', 'other', { orderId: '001' });
		getMessages.mockImplementationOnce((_chat, _before, _after, _limit, _boundary, callback) => callback({ error: { code: 0 }, messages: [ old ] }));
		getMessages.mockImplementationOnce((_chat, _before, _after, _limit, _boundary, callback) => callback({ error: { code: 0 }, messages: [ old ] }));
		Discussions.refresh(space);
		await vi.waitFor(() => expect(Discussions.getHistoryStatus(space)).toBe('partial'));
		expect(Discussions.getEntries(space)).toHaveLength(1);
		history.set(chat, [ old ]);
		expect(Discussions.markAllRead(space)).toBe(false);
		expect(Discussions.getEntries(space)[0].unread).toBe(true);
		Discussions.refresh(space);
		await vi.waitFor(() => expect(Discussions.getHistoryStatus(space)).toBe('complete'));
		expect(Discussions.getEntries(space)).toHaveLength(1);
	});

	it('bounds concurrent history requests and ignores responses after closing', async () => {
		const objects = Array.from({ length: 5 }, (_, i) => ({ id: `chat-${i}`, spaceId: space, layout: I.ObjectLayout.Chat }));
		objects.forEach(object => sources.set(object.id, object));
		catalogs.set('chat', objects);
		const callbacks: ((response: any) => void)[] = [];
		for (let i = 0; i < 3; i++) {
			getMessages.mockImplementationOnce((_chat, _before, _after, _limit, _boundary, callback) => callbacks.push(callback));
		};
		Discussions.refresh(space);
		expect(getMessages).toHaveBeenCalledTimes(3);
		Discussions.close(space);
		callbacks.forEach(callback => callback({ error: { code: 0 }, messages: [ msg('late', 'other', { orderId: '001' }) ] }));
		await Promise.resolve();
		await Promise.resolve();
		expect(getMessages).toHaveBeenCalledTimes(3);
		expect(Discussions.getEntries(space)).toHaveLength(0);
	});

	it('hides a previously journaled message absent from a complete native history', async () => {
		Discussions.capture(space, chat, msg('removed', 'other', { hasMention: true }));
		expect(Discussions.hasUnread(space)).toBe(true);
		Discussions.refresh(space);
		await vi.waitFor(() => expect(Discussions.getHistoryStatus(space)).toBe('complete'));
		expect(Discussions.getEntries(space)).toHaveLength(0);
		expect(Discussions.hasUnread(space)).toBe(false);
	});
});

describe('Discussions journal', () => {
	it('captures incoming and own entries once and stores event identifiers only', () => {
		Discussions.capture(space, chat, msg('new'));
		Discussions.capture(space, chat, msg('new'));
		Discussions.capture(space, chat, msg('own', own));
		Discussions.capture('', chat, msg('invalid'));
		Discussions.update(space, chat, msg('old'));
		expect(Discussions.getEntries(space).map(entry => entry.messageId)).toEqual([ 'new', 'own' ]);
		const sent = Discussions.getEntries(space).find(entry => entry.messageId === 'own');
		expect(sent).toMatchObject({ mine: true, unread: false, forMe: false });
		Discussions.setUnread(sent.id, true);
		expect(Discussions.getEntries(space).find(entry => entry.messageId === 'own').unread).toBe(false);
		Discussions.update(space, chat, msg('own', own, { content: { text: 'edited sent', marks: [], style: I.TextStyle.Paragraph } }));
		expect(Discussions.getEntries(space).find(entry => entry.messageId === 'own')).toMatchObject({ mine: true, unread: false, message: { content: { text: 'edited sent' } } });
		expect([...journal.values()].join('')).not.toContain('private message text');
		expect(journal.size).toBe(2);
		expect(getMessagesByIds).not.toHaveBeenCalled();
		Discussions.remove(space, chat, 'own');
		expect(Discussions.getEntries(space).map(entry => entry.messageId)).toEqual([ 'new' ]);
	});

	it('hydrates only captured IDs and preserves local unread state across account changes and restart', () => {
		const message = msg('new');
		rpcMessages.set(message.id, message);
		Discussions.capture(space, chat, message);
		Discussions.setUnread(Discussions.getEntries(space)[0].id, false);
		Discussions.capture(space, chat, message);
		expect(Discussions.getEntries(space)[0].unread).toBe(false);
		expect(Discussions.getEntries('other-space')).toEqual([]);
		Discussions.clear();
		auth.account.id = 'account-b';
		Discussions.refresh(space);
		expect(Discussions.getEntries(space)).toEqual([]);
		expect(getMessagesByIds).not.toHaveBeenCalled();
		auth.account.id = own;
		Discussions.refresh(space);
		expect(getMessagesByIds.mock.calls[0].slice(0, 2)).toEqual([ chat, [ 'new' ] ]);
		expect(Discussions.getEntries(space)[0].unread).toBe(false);
	});

	it('restores unread flags for the header before fetching any message content', () => {
		Discussions.capture(space, chat, msg('new', 'other', { hasMention: true }));
		Discussions.clear();
		Discussions.initialize();
		expect(Discussions.hasUnread(space)).toBe(true);
		expect(Discussions.hasUnread('other-space')).toBe(false);
		expect(Discussions.getEntries(space)).toEqual([]);
		expect(getMessagesByIds).not.toHaveBeenCalled();
	});

	it('shows the header badge only for unread incoming mentions and replies to my messages', () => {
		Discussions.capture(space, chat, msg('ordinary'));
		Discussions.capture(space, chat, msg('sent', own, { hasMention: true }));
		Discussions.capture(space, chat, msg('read-mention', 'other', { hasMention: true, isReadMention: true, isReadMessage: true }));
		Discussions.capture(space, chat, msg('reply-other', 'other', { replyToMessageId: 'other-target' }));
		expect(Discussions.hasUnread(space)).toBe(false);
		rpcMessages.set('old-own-target', msg('old-own-target', own));
		Discussions.capture(space, chat, msg('reply-own', 'other', { replyToMessageId: 'old-own-target' }));
		expect(Discussions.getEntries(space).find(entry => entry.messageId === 'reply-own')).toMatchObject({ mine: false, forMe: true, unread: true });
		expect(Discussions.hasUnread(space)).toBe(true);
		Discussions.clear();
		Discussions.initialize();
		expect(Discussions.hasUnread(space)).toBe(true);
	});

	it('marks all loaded incoming entries read only in the active complete space and preserves flags after reopening', async () => {
		const otherSpace = 'space-other';
		const otherChat = 'chat-other';
		const otherSource = { id: otherChat, spaceId: otherSpace, layout: I.ObjectLayout.Chat };
		sources.set(otherChat, otherSource);
		catalogs.set('chat', [ sources.get(chat), otherSource ]);
		const incoming = msg('incoming', 'other', { orderId: '001' });
		const mention = msg('mention', 'other', { orderId: '002', hasMention: true });
		const sent = msg('sent', own, { orderId: '003' });
		history.set(chat, [ incoming, mention, sent ]);
		Discussions.capture(space, chat, mention);
		Discussions.capture(otherSpace, otherChat, msg('other-space', 'other', { hasMention: true }));
		Discussions.markAllRead(space);
		expect(Discussions.hasUnread(space)).toBe(true);
		Discussions.refresh(space);
		await vi.waitFor(() => expect(Discussions.getHistoryStatus(space)).toBe('complete'));
		Discussions.markAllRead(space);
		expect(Discussions.getEntries(space).every(entry => !entry.unread)).toBe(true);
		expect(Discussions.hasUnread(space)).toBe(false);
		expect(Discussions.hasUnread(otherSpace)).toBe(true);
		const future = msg('future', 'other', { orderId: '004', hasMention: true });
		history.set(chat, [ incoming, mention, sent, future ]);
		Discussions.capture(space, chat, future);
		expect(Discussions.hasUnread(space)).toBe(true);
		Discussions.clear();
		Discussions.refresh(space);
		await vi.waitFor(() => expect(Discussions.getHistoryStatus(space)).toBe('complete'));
		expect(Discussions.getEntries(space).filter(entry => entry.unread).map(entry => entry.messageId)).toEqual([ 'future' ]);
		expect(Discussions.getEntries(space).find(entry => entry.messageId === 'sent')).toMatchObject({ mine: true, unread: false, forMe: false });
		expect(Discussions.hasUnread(otherSpace)).toBe(true);
	});

	it('reports bulk storage failure and leaves failed messages unread for retry', async () => {
		const incoming = msg('incoming', 'other', { orderId: '001' });
		history.set(chat, [ incoming ]);
		Discussions.refresh(space);
		await vi.waitFor(() => expect(Discussions.getHistoryStatus(space)).toBe('complete'));
		const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(Discussions.setUnread(Discussions.getEntries(space)[0].id, false)).toBe(false);
		expect(Discussions.getEntries(space)[0].unread).toBe(true);
		expect(Discussions.markAllRead(space)).toBe(false);
		expect(Discussions.getEntries(space)[0].unread).toBe(true);
		setItem.mockRestore();
		warn.mockRestore();
		expect(Discussions.markAllRead(space)).toBe(true);
		expect(Discussions.getEntries(space)[0].unread).toBe(false);
	});

	it('updates/deletes only captured messages and keeps tombstones against duplicate adds', () => {
		Discussions.capture(space, chat, msg('first'));
		Discussions.capture(space, chat, msg('second'));
		Discussions.update(space, chat, msg('never-captured'));
		Discussions.update(space, chat, msg('first', 'other', { content: { text: 'edited', marks: [], style: I.TextStyle.Paragraph } }));
		expect(Discussions.getEntries(space).find(entry => entry.messageId === 'first').message.content.text).toBe('edited');
		Discussions.remove(space, chat, 'first');
		Discussions.capture(space, chat, msg('first'));
		Discussions.update(space, chat, { id: 'second', isDeleted: true });
		expect(Discussions.getEntries(space)).toEqual([]);
		Discussions.clear();
		Discussions.refresh(space);
		expect(getMessagesByIds).not.toHaveBeenCalled();
	});

	it('classifies mentions and replies to my own messages using only direct reply IDs', () => {
		Discussions.capture(space, chat, msg('mention', 'other', { hasMention: true }));
		Discussions.capture(space, chat, msg('reply', 'other', { replyToMessageId: 'target' }));
		rpcMessages.set('target', msg('target', own));
		Discussions.refresh(space);
		expect(getMessagesByIds.mock.calls[0].slice(0, 2)).toEqual([ chat, [ 'target' ] ]);
		expect(Discussions.getEntries(space).every(entry => entry.forMe)).toBe(true);
		expect(Discussions.getEntries(space).map(entry => entry.messageId).sort()).toEqual([ 'mention', 'reply' ]);
	});

	it('requires a current source and space access, and excludes stale parents', () => {
		parentId = 'parent';
		sources.set(parentId, { id: parentId, spaceId: space, layout: I.ObjectLayout.Task, discussionId: chat, done: true });
		catalogs.set('discussion', [ sources.get(parentId) ]);
		Discussions.capture(space, chat, msg('new'), parentId);
		const entry = Discussions.getEntries(space)[0];
		expect(entry.sourceKind).toBe('object');
		expect(entry.sourceObject.done).toBe(true);
		sources.set(parentId, { ...sources.get(parentId), discussionId: 'another-chat' });
		expect(Discussions.getEntries(space)).toEqual([]);
		sources.set(parentId, { ...sources.get(parentId), discussionId: chat, isArchived: true });
		expect(Discussions.getEntries(space)).toEqual([]);
		sources.set(parentId, { ...sources.get(parentId), isArchived: false });
		accessible = false;
		expect(Discussions.getEntries(space)).toEqual([]);
	});
});
