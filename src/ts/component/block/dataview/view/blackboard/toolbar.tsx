import React, { useRef, useState } from 'react';
import { Icon, Switch } from 'Component';
import * as I from 'Interface';
import { isLinkRelation } from './links';

interface Props {
	rootId: string;
	blockId: string;
	subId: string;
	relationKeys: string[];
	nextKey: string;
	readonly: boolean;
	viewProps?: I.ViewComponent;
	onRelationKeysChange: (keys: string[]) => void;
	onNextKeyChange: (key: string) => void;
};

const BlackboardToolbar = ({ rootId, blockId, relationKeys, nextKey, readonly, onRelationKeysChange, onNextKeyChange }: Props) => {
	const [ isOpen, setIsOpen ] = useState(false);
	const [ filter, setFilter ] = useState('');
	const nextRef = useRef<HTMLButtonElement>(null);
	const getProperties = () => S.Record.getRelations().filter(relation => !relation.isHidden && relation.relationKey != 'name')
		.sort(U.Data.sortByName);
	const nextRelation = S.Record.getRelationByKey(nextKey);
	const canCreate = !readonly && U.Space.canMyParticipantWrite() && S.Block.checkFlags(rootId, blockId, [ I.RestrictionDataview.Relation ]);
	const chooseNext = (key: string) => {
		if (key && !relationKeys.includes(key)) onRelationKeysChange([ ...relationKeys, key ]);
		onNextKeyChange(key);
	};
	const addNext = (_rootId: string, _blockId: string, relation: any) => {
		if (isLinkRelation(relation)) chooseNext(relation.relationKey);
		else Preview.toastShow({ text: translate('blockDataviewBlackboardInvalidRelation') });
	};
	const createNext = () => {
		if (!canCreate || !nextRef.current) return;
		S.Menu.open('dataviewRelationEdit', {
			element: nextRef.current,
			data: {
				rootId, blockId, ref: 'dataview', canEdit: true, filter: translate('blockDataviewBlackboardNextStep'),
				addParam: { name: translate('blockDataviewBlackboardNextStep'), format: I.RelationType.Object },
				addCommand: addNext,
				onChange: () => S.Menu.close('dataviewRelationEdit'),
			},
		});
	};
	const openNext = () => {
		if (!nextRef.current) return;
		const options = getProperties().filter(isLinkRelation).map(relation => ({
			id: relation.relationKey, name: relation.name, iconParam: { name: Relation.registryName(relation.relationKey, relation.format) },
		}));
		if (canCreate) options.unshift({ id: '__create__', name: translate('blockDataviewBlackboardCreateNext'), iconParam: { name: 'plus/menu' } });
		S.Menu.open('select', {
			element: nextRef.current,
			data: {
				options,
				filter: '',
				onSelect: (_e, option) => option.id == '__create__' ? createNext() : chooseNext(option.id),
			},
		});
	};

	return (
		<div className="blackboardPropertyToolbar" onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
			<button className="blackboardPropertyButton" onClick={() => setIsOpen(!isOpen)} aria-expanded={isOpen}>
				{translate('blockDataviewBlackboardProperties')}
			</button>
			<button ref={nextRef} className="blackboardPropertyButton" onClick={openNext} title={translate('blockDataviewBlackboardChooseNext')}>
				{nextRelation?.name || translate('blockDataviewBlackboardChooseNext')}
			</button>
			{isOpen && (
				<div className="blackboardPropertyPanel">
					<input value={filter} onChange={e => setFilter(e.target.value)} placeholder={translate('blockDataviewBlackboardSearchProperties')} />
					<div className="blackboardPropertyList">
						{getProperties().filter(relation => String(relation.name).toLocaleLowerCase().includes(filter.toLocaleLowerCase())).map(relation => (
							<div key={relation.relationKey} className="blackboardPropertyRow">
								<Icon name={Relation.registryName(relation.relationKey, relation.format)} />
								<span>{relation.name}</span>
								<Switch value={relationKeys.includes(relation.relationKey)} onChange={(_e, checked) => {
									onRelationKeysChange(checked ? [ ...relationKeys, relation.relationKey ] : relationKeys.filter(key => key != relation.relationKey));
								}} />
							</div>
						))}
					</div>
					{nextKey && <button className="blackboardPropertyButton" onClick={() => chooseNext('')}>{translate('blockDataviewBlackboardClearNext')}</button>}
				</div>
			)}
		</div>
	);
};

export default BlackboardToolbar;
