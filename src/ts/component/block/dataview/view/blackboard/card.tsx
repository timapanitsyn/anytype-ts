import React, { useRef, useState } from 'react';
import { Cell, IconObject, ObjectName } from 'Component';
import * as I from 'Interface';
import { canWrite } from '../calendar/week';
import { useCardTitleTooltip } from '../cardTitleTooltip';

interface Props {
	rootId: string;
	blockId: string;
	subId: string;
	record: any;
	relationKeys: string[];
	nextKey?: string;
	readonly: boolean;
	viewProps: I.ViewComponent;
};

const BlackboardCard = ({ rootId, subId, record, relationKeys, nextKey, readonly, viewProps }: Props) => {
	const [ revision, setRevision ] = useState(0);
	const originalValues = useRef(new Map<string, string[]>());
	const cells = useRef(new Map<string, I.CellRef>());
	const tooltip = useCardTitleTooltip('.blackboardCardName > .name');
	const { getView, block, isInline } = viewProps;
	const view = getView();
	const idPrefix = `blackboard-${subId}`;
	const cannotEdit = readonly || !U.Space.canMyParticipantWrite(record.spaceId) || record.isArchived || record.isDeleted;

	const onCellChange = (id: string, key: string, value: any, callback?: (message: any) => void) => {
		const relation = S.Record.getRelationByKey(key);
		const current = S.Detail.get(subId, id);
		if (!canWrite(cannotEdit, relation, current)) return;
		value = Relation.formatValue(relation, value, true);
		const finish = (message: any) => {
			if (message.error?.code) {
				Preview.toastShow({ text: message.error.description || translate('blockDataviewBlackboardEditError') });
				S.Menu.closeAll(J.Menu.cell);
				setRevision(i => i + 1);
				return;
			};
			callback?.(message);
		};
		// The next-step property is also the graph's edge list. Apply only the changes made in the cell editor.
		if (key == nextKey && relation.format == I.RelationType.Object) {
			const previous = originalValues.current.get(key) || Relation.getArrayValue(current[key]);
			const selected = Relation.getArrayValue(value);
			const add = selected.filter(target => !previous.includes(target));
			const remove = previous.filter(target => !selected.includes(target));
			if (add.includes(id)) {
				finish({ error: { code: 1, description: translate('blockDataviewBlackboardLinkError') } });
				return;
			};
			if (!add.length && !remove.length) {
				finish({ error: { code: 0 } });
				return;
			};
			C.ObjectListModifyDetailValues([ id ], [ { relationKey: key, add, remove } ], message => {
				if (!message.error?.code) originalValues.current.set(key, selected);
				finish(message);
			});
			return;
		};
		// Use the card's subscription and wait for Heart's authoritative update.
		C.ObjectListSetDetails([ id ], [ { key, value } ], finish);
	};

	return (
		<div className="blackboardCardContent" onMouseMove={tooltip.onMouseMove} onMouseOut={tooltip.onMouseOut} onMouseDownCapture={tooltip.clear}>
			<div className="blackboardCardName">
				{view?.hideIcon ? null : <IconObject object={record} size={20} canEdit={false} noClick={true} />}
				<ObjectName object={record} />
			</div>
			<div className="blackboardCardFields" onWheel={e => { if (e.currentTarget.scrollHeight > e.currentTarget.clientHeight) e.stopPropagation(); }}>
				{relationKeys.filter(key => key != 'name').map(key => {
					const relation = S.Record.getRelationByKey(key);
					if (!relation || relation.isDeleted || relation.isArchived || relation.isHidden) return null;
					const editable = canWrite(cannotEdit, relation, record);
					const id = Relation.cellId(idPrefix, key, record.id);
					return (
						<div className="blackboardCardProperty" key={key}>
							<div className="blackboardCardPropertyName">{relation.name}</div>
							<Cell
								key={revision} rootId={rootId} block={block} subId={subId} isInline={isInline}
								getView={getView} getRecord={() => S.Detail.get(subId, record.id)}
								elementId={id} idPrefix={idPrefix} recordId={record.id} relationKey={key}
								viewType={I.ViewType.Graph} readonly={!editable} withName={true} noInplace={true}
								iconSize={16} size={16} arrayLimit={2}
								ref={ref => { if (ref) cells.current.set(key, ref); else cells.current.delete(key); }}
								onCellChange={onCellChange}
								onClick={e => {
									e.stopPropagation();
									if (U.Common.checkAuxButton(e) || e.shiftKey) return;
									if (key == nextKey) originalValues.current.set(key, Relation.getArrayValue(S.Detail.get(subId, record.id)[key]));
									cells.current.get(key)?.onClick?.(e);
								}}
							/>
						</div>
					);
				})}
			</div>
		</div>
	);
};

export default BlackboardCard;
