import { describe, expect, it } from 'vitest';
import { boardSelectionId, cardInstanceId, changeLinks, getBoardSelection, getContextRecordInstances, getSelectionObjectId, weekSelectionId, insertAtEdge, inlineSelectionId } from './drag';

describe('object board link edits', () => {
	it('moves a single appearance and retains unrelated links', () => {
		expect(changeLinks(['a', 'c'], 'a', 'b', 'move')).toEqual(['c', 'b']);
		expect(changeLinks(['a', 'b', 'c'], 'a', 'b', 'move')).toEqual(['b', 'c']);
	});
	it('adds without duplicating an existing link and respects maximum count', () => {
		expect(changeLinks(['a', 'c'], 'a', 'b', 'add')).toEqual(['a', 'c', 'b']);
		expect(changeLinks(['a', 'b'], 'a', 'b', 'add')).toEqual(['a', 'b']);
		expect(changeLinks(['a', 'c'], 'a', 'b', 'add', 2)).toBeNull();
	});
	it('removes just the current link and supports an empty-source assignment', () => {
		expect(changeLinks(['a', 'c'], 'a', '', 'remove')).toEqual(['c']);
		expect(changeLinks(['a'], 'a', '', 'remove')).toEqual([]);
		expect(changeLinks([], '', 'b', 'move', 1)).toEqual(['b']);
	});
	it('rejects a stale source and ambiguous move to the empty column', () => {
		expect(changeLinks(['c'], 'a', 'b', 'move')).toBeNull();
		expect(changeLinks(['a', 'c'], 'a', '', 'move')).toBeNull();
	});
});

describe('board instances and insertion', () => {
	it('identifies separate appearances of one object', () => {
		expect(cardInstanceId('a', 'task')).not.toBe(cardInstanceId('b', 'task'));
		expect(getBoardSelection(boardSelectionId('board1', 'b', 'task'))).toEqual({ blockId: 'board1', groupId: 'b', recordId: 'task' });
		expect(getSelectionObjectId(weekSelectionId('calendar1', 'day~a', 'task'))).toBe('task');
		expect(getSelectionObjectId(weekSelectionId('calendar1', 'day~b', 'task'))).toBe('task');
		expect(inlineSelectionId('list1', 'task')).not.toBe(inlineSelectionId('list2', 'task'));
		expect(getSelectionObjectId(inlineSelectionId('list1', 'task'))).toBe('task');
	});
	it('inserts around a stable anchor and never duplicates an existing appearance', () => {
		expect(insertAtEdge(['x', 'y', 'z'], ['task'], 'y', true)).toEqual(['x', 'task', 'y', 'z']);
		expect(insertAtEdge(['x', 'task', 'y', 'z'], ['task'], 'z', false)).toEqual(['x', 'y', 'z', 'task']);
		expect(insertAtEdge(['x', 'task', 'y'], ['task'], 'task', false)).toEqual(['x', 'task', 'y']);
		expect(insertAtEdge(['x', 'y'], ['task'], 'removed', true)).toBeNull();
	});
});

describe('record context selection', () => {
	it('uses the clicked instance when the same object is selected in a different inline view or column', () => {
		const clicked = boardSelectionId('board1', 'column1', 'task');
		expect(getContextRecordInstances(clicked, [ boardSelectionId('board2', 'column1', 'task') ], [ 'task' ])).toEqual([ clicked ]);
		expect(getContextRecordInstances(clicked, [ boardSelectionId('board1', 'column2', 'task') ], [ 'task' ])).toEqual([ clicked ]);
	});

	it('preserves selected records only if they belong to the clicked board column and subscription', () => {
		const clicked = boardSelectionId('board', 'a', 'task');
		const selected = boardSelectionId('board', 'a', 'other');
		const stale = boardSelectionId('board', 'a', 'stale');
		const otherColumn = boardSelectionId('board', 'b', 'foreign');
		expect(getContextRecordInstances(clicked, [ clicked, selected, stale, otherColumn ], [ 'task', 'other', 'foreign' ])).toEqual([ clicked, selected ]);
	});

	it('uses the clicked week card and allows only records from the current inline calendar and query', () => {
		const clicked = weekSelectionId('calendar', 'monday~anna', 'task');
		const otherDay = weekSelectionId('calendar', 'tuesday~anna', 'other');
		const otherView = weekSelectionId('calendar2', 'tuesday~anna', 'foreign');
		expect(getContextRecordInstances(clicked, [ clicked, otherDay, otherView ], [ 'task', 'other', 'foreign' ])).toEqual([ clicked, otherDay ]);
		expect(getContextRecordInstances(clicked, [ clicked ], [ 'other' ])).toEqual([]);
	});
});
