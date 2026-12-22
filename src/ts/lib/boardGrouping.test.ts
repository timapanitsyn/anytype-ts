import { describe, expect, it } from 'vitest';
import { buildObjectBoardGroups, objectBoardGroupIds } from './boardGrouping';

describe('Object board grouping', () => {
	it('discovers each linked object once across all records', () => {
		expect(objectBoardGroupIds([ [ 'b', 'a', 'b' ], null, 'a', [ 'c' ], [], 7 ])).toEqual([ 'a', 'b', 'c' ]);
	});

	it('always provides an empty group, even when no records exist', () => {
		expect(buildObjectBoardGroups([], [])).toEqual([ { id: 'empty', value: [], isHidden: false, bgColor: 'grey' } ]);
	});

	it('restores locally saved group order, visibility and color without changing membership', () => {
		const saved = [ { groupId: 'b', index: 0, isHidden: true, bgColor: 'red' }, { groupId: 'a', index: 1 }, { groupId: 'old', index: 2 } ];
		const groups = buildObjectBoardGroups([ 'a', 'b', 'c' ], saved);
		expect(groups.map(it => it.id)).toEqual([ 'b', 'a', 'empty', 'c' ]);
		expect(groups[0]).toEqual({ id: 'b', value: [ 'b' ], isHidden: true, bgColor: 'red' });
	});
});
