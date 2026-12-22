import { describe, expect, it } from 'vitest';
import { boardSelectionId, cardInstanceId, changeLinks, getBoardSelection, getSelectionObjectId, weekSelectionId, insertAtEdge } from './drag';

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
	});
	it('inserts around a stable anchor and never duplicates an existing appearance', () => {
		expect(insertAtEdge(['x', 'y', 'z'], ['task'], 'y', true)).toEqual(['x', 'task', 'y', 'z']);
		expect(insertAtEdge(['x', 'task', 'y', 'z'], ['task'], 'z', false)).toEqual(['x', 'y', 'z', 'task']);
		expect(insertAtEdge(['x', 'task', 'y'], ['task'], 'task', false)).toEqual(['x', 'task', 'y']);
		expect(insertAtEdge(['x', 'y'], ['task'], 'removed', true)).toBeNull();
	});
});
