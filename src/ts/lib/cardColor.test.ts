import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as I from 'Interface';
import Storage from 'Lib/storage';
import { readBoardPreferences, writeBoardPreferences } from './boardGrouping';
import { calendarPreferenceKey, readCalendarPreferences, writeCalendarPreferences } from './calendarWeek';
import { cardColorRelationTypes, getCardColor, getCardColorOptions, withCardColorKey } from './cardColor';

vi.mock('Lib/storage', () => ({ default: { get: vi.fn(), set: vi.fn(), getAccountId: vi.fn() } }));

const status = { relationKey: 'status', name: 'Status', format: I.RelationType.Select };
const tags = { relationKey: 'tags', name: 'Tags', format: I.RelationType.MultiSelect };
const people = { relationKey: 'people', name: 'People', format: I.RelationType.Object };
const archived = { ...status, relationKey: 'archived', isArchived: true };
const hidden = { ...status, relationKey: 'hidden', isHidden: true };
const deleted = { ...status, relationKey: 'deleted', isDeleted: true };
const relations = [ status, tags, people, archived, hidden, deleted ];
const options = {
	red: { color: 'red' }, blue: { color: 'blue' },
	archive: { color: 'grey', isArchived: true }, deleted: { color: 'grey', isDeleted: true },
	uncolored: { color: '' }, wrong: { color: 'invalid' },
};

const commonMock = { space: 'space-color' };

beforeEach(() => {
	commonMock.space = 'space-color';
	vi.stubGlobal('S', {
		Common: commonMock,
		Record: { getRelationByKey: key => relations.find(it => it.relationKey == key), getDataviewRelations: () => relations },
	});
	vi.stubGlobal('Relation', {
		getOptions: value => (Array.isArray(value) ? value : [ value ]).map(id => options[id]).filter(Boolean),
		getSetOfObjects: vi.fn(() => [ tags ]),
	});
	vi.stubGlobal('U', { Common: { arrayUniqueObjects: (items, key) => [ ...new Map(items.map(item => [ item[key], item ])).values() ] } });
	vi.mocked(Storage.getAccountId).mockReturnValue('account-color');
	vi.mocked(Storage.get).mockReset();
	vi.mocked(Storage.set).mockClear();
});

afterEach(() => vi.unstubAllGlobals());

describe('card and column colors', () => {
	it('limits the native picker to Select and MultiSelect, including source relations', () => {
		expect(cardColorRelationTypes).toEqual([ I.RelationType.Select, I.RelationType.MultiSelect ]);
		expect(getCardColorOptions('root', 'block', 'target').map(it => it.id)).toEqual([ 'tags', 'status' ]);
		expect(Relation.getSetOfObjects).toHaveBeenCalledWith('root', 'target', I.ObjectLayout.Relation);
	});

	it('chooses the first available native color in record order, for scalar and multi values', () => {
		expect(getCardColor({ status: 'red' }, 'status')).toBe('red');
		expect(getCardColor({ tags: [ 'missing', 'archive', 'deleted', 'uncolored', 'wrong', 'blue', 'red' ] }, 'tags')).toBe('blue');
		expect(getCardColor({ tags: [ 'red', 'blue' ] }, 'tags')).toBe('red');
	});

	it('returns neutral for empty or unresolved values and unsupported or unavailable properties', () => {
		for (const key of [ '', 'people', 'missing', 'archived', 'deleted', 'hidden' ]) {
			expect(getCardColor({ [key]: 'red' }, key)).toBe('');
		};
		for (const value of [ null, [], 'missing', 'archive', 'deleted', 'uncolored', 'wrong' ]) {
			expect(getCardColor({ status: value }, 'status')).toBe('');
		};
	});

	it('extends subscription keys without mutating them or duplicating an existing property', () => {
		const keys = [ 'name', 'status' ];
		expect(withCardColorKey(keys, '')).toBe(keys);
		expect(withCardColorKey(keys, 'status')).toBe(keys);
		expect(withCardColorKey(keys, 'tags')).toEqual([ 'name', 'status', 'tags' ]);
		expect(keys).toEqual([ 'name', 'status' ]);
	});
});

describe('board color preference', () => {
	it('normalizes missing and malformed persisted colors and preserves board grouping, order and Week settings', () => {
		const args = [ 'root-color', 'block-color', 'view-color' ] as const;
		const existing = { relationKey: 'people', colorRelationKey: 123, groups: { people: [] }, orders: { people: { team: [ 'object' ] } } };
		vi.mocked(Storage.get).mockReturnValueOnce(existing);
		expect(readBoardPreferences(...args).colorRelationKey).toBe('');
		const week = calendarPreferenceKey('account-color', 'space-color', ...args);
		writeCalendarPreferences(week, { colorRelationKey: 'tags' });
		writeBoardPreferences(...args, { colorRelationKey: 'status' });
		expect(readBoardPreferences(...args)).toEqual({ ...existing, colorRelationKey: 'status' });
		expect(readCalendarPreferences(week).colorRelationKey).toBe('tags');
		expect(Storage.set).toHaveBeenLastCalledWith(`boardGrouping:${JSON.stringify([ 'account-color', 'space-color', ...args ])}`, readBoardPreferences(...args), true);
		writeBoardPreferences(...args, { colorRelationKey: '' });
		expect(readBoardPreferences(...args).relationKey).toBe('people');
	});

	it('isolates color for each account, space, root, block and view', () => {
		const args = [ 'root-scope', 'block-scope', 'view-scope' ] as const;
		writeBoardPreferences(...args, { colorRelationKey: 'status' });
		expect(readBoardPreferences('other-root', args[1], args[2]).colorRelationKey).toBe('');
		expect(readBoardPreferences(args[0], 'other-block', args[2]).colorRelationKey).toBe('');
		expect(readBoardPreferences(args[0], args[1], 'other-view').colorRelationKey).toBe('');
		commonMock.space = 'other-space';
		expect(readBoardPreferences(...args).colorRelationKey).toBe('');
		commonMock.space = 'space-color';
		vi.mocked(Storage.getAccountId).mockReturnValueOnce('other-account');
		expect(readBoardPreferences(...args).colorRelationKey).toBe('');
		expect(readBoardPreferences(...args).colorRelationKey).toBe('status');
	});
});
