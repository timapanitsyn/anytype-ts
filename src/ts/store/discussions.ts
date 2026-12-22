import { action, comparer, computed, IComputedValue, makeObservable, observable, onBecomeUnobserved, reaction, runInAction, _isComputingDerivation } from 'mobx';
import * as I from 'Interface';
import * as M from 'Model';

export interface DiscussionInboxEntry {
	id: string;
	spaceId: string;
	chatId: string;
	messageId: string;
	message: I.ChatMessage;
	sourceId: string;
	sourceKind: 'chat' | 'object';
	unread: boolean;
	forMe: boolean;
	mine: boolean;
	authorId?: string;
	createdAt?: number;
	sourceObject?: any;
	authorObject?: any;
};

export type InboxFilter = 'unread' | 'all';

interface InboxRecord {
	spaceId: string;
	chatId: string;
	messageId: string;
	parentId?: string;
	unread: boolean;
	mine: boolean;
	mentioned: boolean;
	replyToMessageId?: string;
	deleted: boolean;
};

type HistoryStatus = 'idle' | 'loading' | 'complete' | 'partial';
type HistorySource = { chatId: string; parentId?: string };
type HistoryJob = HistorySource & { spaceId: string; cancelled: boolean; done: boolean; failed: boolean; arrivals: Set<string>; preexisting: Map<string, string> };

const HISTORY_PAGE_SIZE = 100;
const HISTORY_WORKERS = 3;
const HISTORY_TIMEOUT = 30000;

const PREFIX = 'discussionInbox:v1:';
const idFor = (spaceId: string, chatId: string, messageId: string) => JSON.stringify([ spaceId, chatId, messageId ]);

class DiscussionsStore {

	private records = observable.map<string, InboxRecord>({}, { deep: false });
	private messages = observable.map<string, I.ChatMessage>({}, { deep: false });
	private entriesCache = new Map<string, IComputedValue<DiscussionInboxEntry[]>>();
	private replyCreators = observable.map<string, string>();
	private pending = new Set<string>();
	private accountId = '';
	private generation = 0;
	private activeSpace = '';
	private historyStatus = observable.box<HistoryStatus>('idle');
	private historySpace = '';
	private historyJobs = new Map<string, HistoryJob>();
	private historyWorkers = 0;
	private historyCatalogReady = false;
	private historyCatalogTimer: ReturnType<typeof setTimeout>;
	private disposeCatalog: () => void;
	private imported = new Set<string>();
	private deferredUpdates = new Map<string, Partial<I.ChatMessage>>();
	private deferredDeletes = new Set<string>();
	private historyMissing = observable.set<string>();

	constructor () {
		makeObservable<DiscussionsStore, 'accountId' | 'historySpace' | 'ensureAccount' | 'onStorage' | 'pumpHistory'>(this, {
			accountId: observable,
			historySpace: observable,
			ensureAccount: action,
			onStorage: action,
			pumpHistory: action,
			clear: action,
			capture: action,
			update: action,
			remove: action,
			setUnread: action,
			initialize: action,
			refresh: action,
			close: action,
		});
		if (typeof window !== 'undefined' && window.addEventListener) {
			window.addEventListener('storage', this.onStorage);
		};
	};

	private key (kind: string, id = '', accountId = this.accountId): string {
		return `${PREFIX}${accountId}:${kind}:${id}`;
	};

	private read (kind: string, id: string, accountId = this.accountId): string | null {
		try {
			return localStorage.getItem(this.key(kind, id, accountId));
		} catch {
			return null;
		};
	};

	private write (kind: string, id: string, value: string, accountId = this.accountId): boolean {
		try {
			localStorage.setItem(this.key(kind, id, accountId), value);
			return true;
		} catch (error) {
			console.warn('[Discussions] journal storage unavailable', error);
			return false;
		};
	};

	getInboxFilter (spaceId: string): InboxFilter {
		const accountId = S.Auth.account?.id || '';
		return accountId && spaceId && this.read('inboxFilter', spaceId, accountId) === 'all' ? 'all' : 'unread';
	};

	setInboxFilter (spaceId: string, filter: InboxFilter): boolean {
		const accountId = S.Auth.account?.id || '';
		return !!accountId && !!spaceId && (filter === 'unread' || filter === 'all') && this.write('inboxFilter', spaceId, filter, accountId);
	};

	private ensureAccount (): boolean {
		const accountId = S.Auth.account?.id || '';
		if (this.accountId !== accountId) {
			this.clear();
			this.accountId = accountId;
		};
		return !!accountId;
	};

	clear (): void {
		this.stopHistory();
		this.generation++;
		this.entriesCache.clear();
		this.accountId = '';
		this.activeSpace = '';
		this.records.clear();
		this.messages.clear();
		this.replyCreators.clear();
		this.pending.clear();
		this.imported.clear();
		this.deferredUpdates.clear();
		this.deferredDeletes.clear();
		this.historyMissing.clear();
	};

	/** The journal stores event IDs and local read/delete flags, never message bodies. */
	private syncRecord (id: string): InboxRecord | undefined {
		let record = this.records.get(id);
		const raw = this.read('event', id);
		if (raw) {
			try {
				const event = JSON.parse(raw);
				if (!event.spaceId || !event.chatId || !event.messageId || id !== idFor(event.spaceId, event.chatId, event.messageId)) {
					return record;
				};
				record = {
					spaceId: event.spaceId, chatId: event.chatId, messageId: event.messageId, parentId: event.parentId,
					unread: event.unread ?? true, mine: !!event.mine, mentioned: !!event.mentioned, replyToMessageId: event.replyToMessageId, deleted: false,
				};
			} catch {
				return record;
			};
		};
		if (!record) {
			return;
		};
		const unread = this.read('unread', id);
		record = {
			...record,
			unread: !record.mine && (unread === null ? record.unread : unread === '1'),
			deleted: record.deleted || this.read('deleted', id) === '1',
		};
		this.records.set(id, record);
		if (record.deleted) {
			this.messages.delete(id);
		};
		return record;
	};

	private onStorage = (event: StorageEvent): void => {
		if (!this.accountId || this.accountId !== S.Auth.account?.id || !event.key) {
			return;
		};
		const replyPrefix = this.key('replyMine');
		if (event.key.startsWith(replyPrefix)) {
			this.replyCreators.set(event.key.slice(replyPrefix.length), event.newValue === '1' ? this.accountId : '');
			return;
		};
		for (const kind of [ 'event', 'unread', 'deleted' ]) {
			const prefix = this.key(kind);
			if (event.key.startsWith(prefix)) {
				const record = this.syncRecord(event.key.slice(prefix.length));
				if (kind === 'event' && record?.spaceId === this.activeSpace) {
					this.hydrate(this.activeSpace);
				};
				return;
			};
		};
	};

	capture (spaceId: string, chatId: string, message: I.ChatMessage, parentId?: string): void {
		if (!this.ensureAccount() || !spaceId || !chatId || !message?.id || !message.creator || message.isDeleted) {
			return;
		};
		const id = idFor(spaceId, chatId, message.id);
		const record = this.syncRecord(id);
		if (record?.deleted || this.deferredDeletes.has(id) || this.read('deleted', id) === '1') {
			return;
		};
		this.historyMissing.delete(id);
		this.replyCreators.set(id, message.creator);
		const job = this.historyJobs.get(chatId);
		if (job?.spaceId === spaceId && !job.done) {
			job.arrivals.add(message.id);
		};
		if (!record || this.imported.has(id)) {
			const mine = message.creator === this.accountId;
			const override = this.read('unread', id);
			const unread = !mine && (override === null ? (record?.unread ?? this.nativeUnread(message)) : override === '1');
			const entry: InboxRecord = { spaceId, chatId, messageId: message.id, parentId, unread, mine, mentioned: this.mentioned(spaceId, message), replyToMessageId: message.replyToMessageId, deleted: false };
			this.write('event', id, JSON.stringify(entry));
			this.records.set(id, entry);
			this.imported.delete(id);
		};
		if (record?.deleted || this.read('deleted', id) === '1' || this.messages.has(id)) {
			return;
		};
		this.messages.set(id, message);
		this.resolveLiveReply(spaceId, chatId, message);
		if (spaceId === this.activeSpace) {
			this.hydrate(spaceId);
		};
	};

	update (spaceId: string, chatId: string, update: Partial<I.ChatMessage>): void {
		if (!this.ensureAccount() || !update?.id) {
			return;
		};
		const id = idFor(spaceId, chatId, update.id);
		const record = this.syncRecord(id);
		if (update.isDeleted) {
			this.remove(spaceId, chatId, update.id);
			return;
		};
		if (!record || record.deleted) {
			if (!record && this.activeSpace === spaceId && this.historyJobs.has(chatId)) {
				this.deferredUpdates.set(id, update);
			};
			return;
		};
		// The ChatUpdate mapper supplies a complete content snapshot. Prefer it over an
		// in-flight get-by-ID response, even when this renderer has not hydrated the row yet.
		const previous = this.messages.get(id);
		const message = new M.ChatMessage({ ...previous, ...update, chatId } as I.ChatMessage);
		this.messages.set(id, message);
		const mine = message.creator === this.accountId;
		const next = { ...record, mine, unread: !mine && record.unread, mentioned: this.mentioned(spaceId, message), replyToMessageId: message.replyToMessageId };
		this.records.set(id, next);
		if (!this.imported.has(id)) {
			this.write('event', id, JSON.stringify(next));
		};
		this.resolveLiveReply(spaceId, chatId, message);
		if (spaceId === this.activeSpace) {
			this.hydrate(spaceId);
			this.fetchDependencies(spaceId, chatId, [ message ]);
		};
	};

	remove (spaceId: string, chatId: string, messageId: string): void {
		if (!this.ensureAccount()) {
			return;
		};
		const id = idFor(spaceId, chatId, messageId);
		const record = this.syncRecord(id);
		if (!record || record.deleted) {
			if (!record && this.activeSpace === spaceId && this.historyJobs.has(chatId)) {
				this.deferredDeletes.add(id);
				this.deferredUpdates.delete(id);
			};
			return;
		};
		this.write('deleted', id, '1');
		this.records.set(id, { ...record, deleted: true });
		this.messages.delete(id);
	};

	setUnread (id: string, unread: boolean): boolean {
		if (!this.ensureAccount()) {
			return false;
		};
		const record = this.syncRecord(id);
		if (!record || record.deleted || record.mine || this.messages.get(id)?.creator === this.accountId) {
			return false;
		};
		// Independent flag, so a duplicate ChatAdd in another renderer cannot reset it.
		if (!this.write('unread', id, unread ? '1' : '0')) {
			return false;
		};
		this.records.set(id, { ...record, unread });
		return true;
	};

	markAllRead (spaceId: string): boolean {
		if (!this.ensureAccount() || this.getHistoryStatus(spaceId) !== 'complete') {
			return false;
		};
		let saved = true;
		runInAction(() => {
			const sources = new Map<string, ReturnType<DiscussionsStore['getSource']>>();
			for (const [ id, record ] of this.records) {
				const message = this.messages.get(id);
				if (record.spaceId !== spaceId || record.mine || !record.unread || record.deleted || this.historyMissing.has(id) || !message || message.isDeleted || message.creator === this.accountId) {
					continue;
				};
				if (!sources.has(record.chatId)) {
					sources.set(record.chatId, this.getSource(record));
				};
				if (sources.get(record.chatId)) {
					if (this.write('unread', id, '0')) {
						this.records.set(id, { ...record, unread: false });
					} else {
						saved = false;
						break;
					};
				};
			};
		});
		return saved;
	};

	/** Restore journal flags after account selection, without requesting any messages. */
	initialize (): void {
		if (!this.ensureAccount()) {
			return;
		};
		const prefix = this.key('event');
		try {
			for (let i = 0; i < localStorage.length; i++) {
				const key = localStorage.key(i);
				if (key?.startsWith(prefix)) {
					this.syncRecord(key.slice(prefix.length));
				};
			};
		} catch (error) {
			console.warn('[Discussions] could not read journal', error);
		};
	};

	refresh (spaceId: string): void {
		if (!spaceId) {
			return;
		};
		this.initialize();
		if (!this.accountId) {
			return;
		};
		if (this.activeSpace && this.activeSpace !== spaceId) this.entriesCache.delete(this.activeSpace);
		this.activeSpace = spaceId;
		this.hydrate(spaceId);
		this.startHistory(spaceId);
	};

	close (spaceId: string): void {
		this.entriesCache.delete(spaceId);
		if (this.activeSpace === spaceId) {
			this.activeSpace = '';
			this.stopHistory();
		};
	};

	getHistoryStatus (spaceId: string): HistoryStatus {
		return this.historySpace === spaceId ? this.historyStatus.get() : 'idle';
	};

	private nativeUnread (message: I.ChatMessage): boolean {
		return message.creator !== this.accountId && (!message.isReadMessage || (!!message.hasMention && !message.isReadMention));
	};

	private mentioned (spaceId: string, message: I.ChatMessage): boolean {
		return message.creator !== this.accountId && (!!message.hasMention || S.Chat.isMention(message, U.Space.getParticipantId(spaceId, this.accountId)));
	};

	private forMe (record: InboxRecord, message?: I.ChatMessage): boolean {
		if (record.mine || message?.creator === this.accountId) {
			return false;
		};
		if (message ? this.mentioned(record.spaceId, message) : record.mentioned) {
			return true;
		};
		const replyId = message ? message.replyToMessageId : record.replyToMessageId;
		if (!replyId) {
			return false;
		};
		const replyKey = idFor(record.spaceId, record.chatId, replyId);
		return this.records.get(replyKey)?.mine || this.replyCreators.get(replyKey) === this.accountId || this.read('replyMine', replyKey) === '1';
	};

	private resolveLiveReply (spaceId: string, chatId: string, message: I.ChatMessage): void {
		if (message.creator === this.accountId || !message.replyToMessageId) {
			return;
		};
		const replyKey = idFor(spaceId, chatId, message.replyToMessageId);
		if (!this.pending.has(replyKey) && !this.replyCreators.has(replyKey) && !this.records.has(replyKey) && this.read('replyMine', replyKey) === null) {
			this.fetchMessages(spaceId, chatId, new Set(), new Set([ message.replyToMessageId ]));
		};
	};

	private stopHistory (): void {
		this.disposeCatalog?.();
		this.disposeCatalog = null;
		clearTimeout(this.historyCatalogTimer);
		for (const job of this.historyJobs.values()) {
			job.cancelled = true;
		};
		this.historyJobs.clear();
		this.deferredDeletes.clear();
		this.deferredUpdates.clear();
		this.historySpace = '';
		this.historyStatus.set('idle');
	};

	private spaceAvailable (view: any): boolean {
		return this.validObject(view) && view.isAccountActive && ![ I.SpaceStatus.Missing, I.SpaceStatus.RemoteWaitingDeletion, I.SpaceStatus.RemoteDeleted, I.SpaceStatus.Deleted ].includes(view.spaceLocalStatus);
	};

	private catalog (spaceId: string): { ready: boolean; sources: HistorySource[] } {
		const view = U.Space.getSpaceviewBySpaceId(spaceId);
		if (!this.spaceAvailable(view)) {
			return { ready: false, sources: [] };
		};
		const chatSubId = U.Subscription.spaceSubId(J.Constant.subId.chat, spaceId);
		const discussionSubId = U.Subscription.spaceSubId(J.Constant.subId.discussion, spaceId);
		const ready = [ chatSubId, discussionSubId ].every(id => S.Record.recordMap.has(S.Record.getId(id, '')));
		const sources = new Map<string, HistorySource>();
		for (const object of S.Record.getRecords(chatSubId)) {
			if (this.validObject(object) && object.spaceId === spaceId) {
				sources.set(object.id, { chatId: object.id });
			};
		};
		for (const object of S.Record.getRecords(discussionSubId)) {
			if (this.validObject(object) && object.spaceId === spaceId && object.discussionId) {
				sources.set(object.discussionId, { chatId: object.discussionId, parentId: object.id });
			};
		};
		if (view.isOneToOne && view.chatId && !sources.has(view.chatId)) {
			const direct = S.Detail.get(J.Constant.subId.chatGlobal, view.chatId);
			if (!direct.isArchived && !direct.isDeleted) {
				sources.set(view.chatId, { chatId: view.chatId });
			};
		};
		return { ready, sources: [ ...sources.values() ].sort((a, b) => a.chatId.localeCompare(b.chatId)) };
	};

	private startHistory (spaceId: string): void {
		// A failed source can be retried on reopening, and changes to either native
		// subscription are picked up while the inbox is open.
		this.stopHistory();
		this.historySpace = spaceId;
		this.historyCatalogReady = false;
		this.historyStatus.set('loading');
		this.disposeCatalog = reaction(() => this.catalog(spaceId), ({ ready, sources }) => {
			if (!ready) {
				clearTimeout(this.historyCatalogTimer);
				this.historyStatus.set('loading');
				this.historyCatalogTimer = setTimeout(action(() => {
					if (this.historySpace === spaceId && !this.historyCatalogReady) {
						this.historyStatus.set('partial');
					};
				}), HISTORY_TIMEOUT);
			};
			this.historyCatalogReady = ready;
			const current = new Map<string, HistorySource>(sources.map(source => [ source.chatId, source ]));
			for (const job of this.historyJobs.values()) {
				const source = current.get(job.chatId);
				if (!source || source.parentId !== job.parentId) {
					job.cancelled = true;
					this.historyJobs.delete(job.chatId);
				};
			};
			for (const id of this.imported) {
				const record = this.records.get(id);
				const source = current.get(record?.chatId);
				if (!record || record.spaceId !== spaceId || !source || source.parentId !== record.parentId) {
					this.imported.delete(id);
					this.records.delete(id);
					this.messages.delete(id);
				};
			};
			const newSources = sources.filter(source => !this.historyJobs.has(source.chatId));
			const preexisting = new Map<string, Map<string, string>>(newSources.map(source => [ source.chatId, new Map() ]));
			if (newSources.length) {
				for (const [ id, record ] of this.records) {
					if (record.spaceId === spaceId && !record.deleted) {
						preexisting.get(record.chatId)?.set(id, record.messageId);
					};
				};
			};
			for (const source of newSources) {
				this.historyJobs.set(source.chatId, { ...source, spaceId, cancelled: false, done: false, failed: false, arrivals: new Set(), preexisting: preexisting.get(source.chatId) });
			};
			this.pumpHistory();
		}, { equals: comparer.structural, fireImmediately: true });
	};

	private currentHistoryJob (job: HistoryJob): boolean {
		return !job.cancelled && this.historySpace === job.spaceId && this.accountId === S.Auth.account?.id && this.historyJobs.get(job.chatId) === job;
	};

	private pumpHistory (): void {
		if (!this.historySpace) {
			return;
		};
		for (const job of this.historyJobs.values()) {
			if (this.historyWorkers >= HISTORY_WORKERS) {
				break;
			};
			if (job.done || this.runningHistoryJobs.has(job)) {
				continue;
			};
			this.runningHistoryJobs.add(job);
			this.historyWorkers++;
			this.loadHistory(job).catch(() => { job.failed = true; }).finally(() => {
				this.runningHistoryJobs.delete(job);
				this.historyWorkers--;
				job.done = true;
				job.preexisting.clear();
				job.arrivals.clear();
				this.pumpHistory();
			});
		};
		const jobs = Array.from(this.historyJobs.values());
		if (jobs.some(job => !job.done)) {
			this.historyStatus.set('loading');
		} else if (this.historyCatalogReady) {
			clearTimeout(this.historyCatalogTimer);
			this.historyStatus.set(jobs.some(job => job.failed) ? 'partial' : 'complete');
		};
	};

	private runningHistoryJobs = new Set<HistoryJob>();

	private requestHistoryPage (chatId: string, before: string): Promise<any> {
		return new Promise(resolve => {
			const timeout = setTimeout(() => resolve(null), HISTORY_TIMEOUT);
			C.ChatGetMessages(chatId, before, '', HISTORY_PAGE_SIZE, false, response => {
				clearTimeout(timeout);
				resolve(response);
			});
		});
	};

	private async loadHistory (job: HistoryJob): Promise<void> {
		const { spaceId, chatId, parentId } = job;
		let before = '';
		const seen = new Set<string>();
		while (this.currentHistoryJob(job)) {
			const response = await this.requestHistoryPage(chatId, before);
			if (!this.currentHistoryJob(job)) {
				return;
			};
			if (!response || response.error?.code || !Array.isArray(response.messages)) {
				job.failed = true;
				return;
			};
			const rawMessages: I.ChatMessage[] = response.messages;
			const imported: I.ChatMessage[] = [];
			runInAction(() => {
				for (const raw of rawMessages) {
					if (!raw.id || !raw.creator) {
						continue;
					};
					seen.add(raw.id);
					const id = idFor(spaceId, chatId, raw.id);
					this.historyMissing.delete(id);
					this.replyCreators.set(id, raw.creator);
					const existing = this.syncRecord(id);
					if (raw.isDeleted) {
						if (existing) {
							this.remove(spaceId, chatId, raw.id);
						};
						continue;
					};
					if (existing?.deleted || this.deferredDeletes.has(id) || this.read('deleted', id) === '1') {
						continue;
					};
					if (!existing || this.imported.has(id)) {
						const override = this.read('unread', id);
						const mine = raw.creator === this.accountId;
						const unread = !mine && (override === null ? this.nativeUnread(raw) : override === '1');
						this.records.set(id, { spaceId, chatId, messageId: raw.id, parentId, unread, mine, mentioned: this.mentioned(spaceId, raw), replyToMessageId: raw.replyToMessageId, deleted: false });
						this.imported.add(id);
					};
					const previous = this.messages.get(id);
					const update = this.deferredUpdates.get(id);
					this.deferredUpdates.delete(id);
					if (!previous || update || Number(raw.modifiedAt) > previous.modifiedAt) {
						const message = new M.ChatMessage({ ...raw, ...update, chatId });
						this.messages.set(id, message);
						imported.push(message);
					} else if (!previous.dependencies?.size) {
						imported.push(previous);
					};
				};
			});
			await this.fetchHistoryDependencies(job, imported);
			if (!this.currentHistoryJob(job)) {
				return;
			};
			if (!rawMessages.length) {
				// A complete RPC walk is authoritative for hard-deleted messages, which
				// are absent rather than represented as tombstones.
				runInAction(() => {
					for (const [ id, messageId ] of job.preexisting) {
						if (!seen.has(messageId) && !job.arrivals.has(messageId) && this.records.has(id)) {
							if (this.imported.delete(id)) {
								this.records.delete(id);
							} else {
								this.historyMissing.add(id);
							};
							this.messages.delete(id);
						};
					};
				});
				return;
			};
			// The RPC returns ascending order IDs even for backward requests. Use
			// every raw item, including own messages and tombstones, as a cursor.
			const next = rawMessages.reduce((min, raw) => raw.orderId && (!min || raw.orderId < min) ? raw.orderId : min, '');
			if (!next || (before && next >= before)) {
				job.failed = true;
				return;
			};
			before = next;
		};
	};

	private fetchHistoryDependencies (job: HistoryJob, messages: I.ChatMessage[]): Promise<void> {
		return new Promise(resolve => {
			if (!messages.length) {
				resolve();
				return;
			};
			const timeout = setTimeout(resolve, HISTORY_TIMEOUT);
			this.fetchDependencies(job.spaceId, job.chatId, messages, () => {
				clearTimeout(timeout);
				resolve();
			}, () => this.currentHistoryJob(job));
		});
	};

	private validObject (object: any): boolean {
		return !!object && !object._empty_ && !object.isDeleted && !object.isArchived;
	};

	private getSource (record: InboxRecord): { sourceId: string; sourceKind: 'chat' | 'object'; sourceObject: any } | null {
		const view = U.Space.getSpaceviewBySpaceId(record.spaceId);
		if (!this.spaceAvailable(view)) {
			return null;
		};
		const parentId = S.Chat.getDiscussionParentId(record.spaceId, record.chatId) || record.parentId;
		const chatSubId = U.Subscription.spaceSubId(J.Constant.subId.chat, record.spaceId);
		const subId = parentId ? U.Subscription.spaceSubId(J.Constant.subId.discussion, record.spaceId) : chatSubId;
		const membership = S.Record.recordMap.get(S.Record.getId(subId, ''));
		const isDirect = !parentId && view.isOneToOne && view.chatId === record.chatId;
		if (membership && !membership.includes(parentId || record.chatId) && !isDirect) {
			return null;
		};
		const local = S.Detail.get(chatSubId, record.chatId);
		let sourceObject = parentId
			? S.Chat.getDiscussionParentDetail(record.spaceId, parentId, J.Relation.default)
			: (!local._empty_ ? local : S.Detail.get(J.Constant.subId.chatGlobal, record.chatId));
		// The native notification path does not require the global chat detail in a 1:1
		// space. Its spaceview and other participant identify that chat unambiguously.
		if (isDirect) {
			if (sourceObject.isDeleted || sourceObject.isArchived) {
				return null;
			};
			const participant = U.Space.getOneToOneParticipant(view);
			if (this.validObject(participant)) {
				sourceObject = { ...participant, spaceId: record.spaceId };
			};
		};
		if (!this.validObject(sourceObject) || sourceObject.spaceId !== record.spaceId) {
			return null;
		};
		if (parentId && sourceObject.discussionId !== record.chatId) {
			return null;
		};
		return { sourceId: parentId || record.chatId, sourceKind: parentId ? 'object' : 'chat', sourceObject };
	};

	private getAuthor (spaceId: string, authorId: string, message: I.ChatMessage, participants: Map<string, { participantId: string; participant: any }>): any {
		if (!participants.has(authorId)) {
			const participantId = U.Space.getParticipantId(spaceId, authorId);
			let participant = S.Detail.get(U.Subscription.spaceSubId(J.Constant.subId.participant, spaceId), participantId);
			if (participant._empty_) {
				participant = U.Space.getCreator(spaceId, participantId);
			};
			participants.set(authorId, { participantId, participant });
		};
		const { participantId, participant } = participants.get(authorId);
		if (!participant._empty_) {
			return this.validObject(participant) ? participant : undefined;
		};
		const dependency = message.dependencies?.get(participantId);
		return this.validObject(dependency) ? S.Detail.mapper({ ...dependency }) : undefined;
	};

	hasUnread (spaceId: string): boolean {
		if (!spaceId || this.accountId !== S.Auth.account?.id) {
			return false;
		};
		for (const [ id, record ] of this.records) {
			if (record.spaceId === spaceId && record.unread && !record.deleted && !this.historyMissing.has(id) && this.forMe(record, this.messages.get(id)) && this.getSource(record)) {
				return true;
			};
		};
		return false;
	};

	getEntries (spaceId: string): DiscussionInboxEntry[] {
		if (!spaceId || this.accountId !== S.Auth.account?.id) {
			return [];
		};
		// Like Detail.get(), build directly for one-off callers and memoize only while a
		// reactive consumer (the Inbox menu) is subscribed to this space's entries.
		if (!_isComputingDerivation()) {
			return this.buildEntries(spaceId);
		};
		let entry = this.entriesCache.get(spaceId);
		if (!entry) {
			// Bound abandoned/suspended derivations that might never fire onBecomeUnobserved.
			if (this.entriesCache.size >= 4) this.entriesCache.clear();
			entry = computed(() => this.buildEntries(spaceId));
			onBecomeUnobserved(entry, () => {
				if (this.entriesCache.get(spaceId) === entry) this.entriesCache.delete(spaceId);
			});
			this.entriesCache.set(spaceId, entry);
		};
		return entry.get();
	};

	private buildEntries (spaceId: string): DiscussionInboxEntry[] {
		if (!spaceId || this.accountId !== S.Auth.account?.id) {
			return [];
		};
		const entries: DiscussionInboxEntry[] = [];
		const sources = new Map<string, ReturnType<DiscussionsStore['getSource']>>();
		const participants = new Map<string, { participantId: string; participant: any }>();
		for (const [ id, record ] of this.records) {
			if (record.spaceId !== spaceId || record.deleted || this.historyMissing.has(id)) {
				continue;
			};
			const message = this.messages.get(id);
			if (!sources.has(record.chatId)) {
				sources.set(record.chatId, this.getSource(record));
			};
			const source = sources.get(record.chatId);
			if (!message || !source || message.isDeleted) {
				continue;
			};
			const mine = message.creator === this.accountId;
			entries.push({
				id, spaceId, chatId: record.chatId, messageId: record.messageId, message,
				...source, unread: !mine && record.unread, mine, authorId: message.creator, createdAt: message.createdAt,
				forMe: this.forMe(record, message),
				authorObject: this.getAuthor(spaceId, message.creator, message, participants),
			});
		};
		return entries.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
	};

	private hydrate (spaceId: string): void {
		const groups = new Map<string, InboxRecord[]>();
		for (const [ id, record ] of this.records) {
			if (record.spaceId === spaceId && !record.deleted && !this.imported.has(id) && !this.historyMissing.has(id)) {
				const group = groups.get(record.chatId) || [];
				group.push(record);
				groups.set(record.chatId, group);
			};
		};
		for (const [ chatId, records ] of groups) {
			const ids = new Set<string>();
			const replies = new Set<string>();
			for (const record of records) {
				const key = idFor(spaceId, chatId, record.messageId);
				const message = this.messages.get(key);
				if (!message && !this.pending.has(key)) {
					ids.add(record.messageId);
				};
				if (message?.replyToMessageId) {
					const replyKey = idFor(spaceId, chatId, message.replyToMessageId);
					if (!this.replyCreators.has(replyKey) && !this.pending.has(replyKey)) {
						replies.add(message.replyToMessageId);
					};
				};
			};
			if (ids.size || replies.size) {
				this.fetchMessages(spaceId, chatId, ids, replies);
			};
		};
	};

	private fetchMessages (spaceId: string, chatId: string, ids: Set<string>, replies: Set<string>): void {
		const requested = [ ...new Set([ ...ids, ...replies ]) ];
		const generation = this.generation;
		requested.forEach(id => this.pending.add(idFor(spaceId, chatId, id)));
		C.ChatGetMessagesByIds(chatId, requested, action(response => {
			if (generation !== this.generation || this.accountId !== S.Auth.account?.id) {
				return;
			};
			requested.forEach(id => this.pending.delete(idFor(spaceId, chatId, id)));
			if (response.error.code) {
				return;
			};
			const hydrated: I.ChatMessage[] = [];
			for (const raw of response.messages || []) {
				const key = idFor(spaceId, chatId, raw.id);
				if (replies.has(raw.id)) {
					this.replyCreators.set(key, raw.creator || '');
					if (raw.creator) {
						this.write('replyMine', key, raw.creator === this.accountId ? '1' : '0');
					};
				};
				if (!ids.has(raw.id) || !this.records.has(key) || this.records.get(key).deleted || this.historyMissing.has(key) || this.messages.has(key)) {
					continue;
				};
				if (raw.isDeleted) {
					this.remove(spaceId, chatId, raw.id);
					continue;
				};
				const message = new M.ChatMessage({ ...raw, chatId });
				this.messages.set(key, message);
				const record = this.records.get(key);
				const mine = message.creator === this.accountId;
				const entry = { ...record, mine, unread: !mine && record.unread, mentioned: this.mentioned(spaceId, message), replyToMessageId: message.replyToMessageId };
				this.records.set(key, entry);
				this.write('event', key, JSON.stringify(entry));
				hydrated.push(message);
			};
			// Only resolve reply targets of captured messages, never walk a chat history.
			const missingReplies = new Set<string>();
			for (const message of hydrated) {
				const replyKey = idFor(spaceId, chatId, message.replyToMessageId);
				if (message.replyToMessageId && !this.replyCreators.has(replyKey) && !this.pending.has(replyKey)) {
					missingReplies.add(message.replyToMessageId);
				};
			};
			if (missingReplies.size && this.activeSpace === spaceId) {
				this.fetchMessages(spaceId, chatId, new Set(), missingReplies);
			};
			this.fetchDependencies(spaceId, chatId, hydrated);
		}));
	};

	private fetchDependencies (spaceId: string, chatId: string, messages: I.ChatMessage[], done?: () => void, isCurrent?: () => boolean): void {
		if (!messages.length) {
			done?.();
			return;
		};
		const generation = this.generation;
		const ids = new Set(messages.map(message => U.Space.getParticipantId(spaceId, message.creator)));
		U.Chat.collectDependencyIds(messages, null, [], []).forEach(id => ids.add(id));
		const keys = [ ...new Set([ ...U.Subscription.chatRelationKeys(), ...U.Subscription.participantRelationKeys() ]) ];
		C.ObjectSearch(spaceId, [ { relationKey: 'id', condition: I.FilterCondition.In, value: [ ...ids ] } ], [], keys, '', 0, ids.size, action(response => {
			if (generation !== this.generation || this.accountId !== S.Auth.account?.id || response.error.code || (isCurrent && !isCurrent())) {
				done?.();
				return;
			};
			const dependencies = new Map<string, any>((response.records || []).map(object => [ object.id, object ]));
			for (const message of messages) {
				const key = idFor(spaceId, chatId, message.id);
				if (this.messages.get(key) === message && !this.records.get(key)?.deleted && (dependencies.size || message.dependencies?.size)) {
					message.dependencies = dependencies;
				};
			};
			done?.();
		}));
	};

};

export const Discussions = new DiscussionsStore();
