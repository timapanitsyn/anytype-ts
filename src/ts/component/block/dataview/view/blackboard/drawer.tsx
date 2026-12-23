import React, { useEffect, useId, useRef, useState } from 'react';
import { AutoSizer, List } from 'react-virtualized';
import { Filter, Icon, IconObject } from 'Component';
import { getCardColor } from 'Lib/cardColor';
import BlackboardCard, { BlackboardCardProps, getBlackboardCardRelations } from './card';

export const blackboardObjectDragType = 'application/x-anytype-blackboard-object';

export interface BlackboardDrawerRecord {
	id: string;
	name?: string;
	[key: string]: any;
};

interface Props {
	records: readonly BlackboardDrawerRecord[];
	placedIds: ReadonlySet<string> | readonly string[];
	cardProps: Omit<BlackboardCardProps, 'record' | 'preview'>;
	colorRelationKey: string;
	readOnly?: boolean;
	onLocate(id: string): void;
	onDragStart?(id: string, event: React.DragEvent<HTMLDivElement>): void;
	onDragEnd?(id: string, event: React.DragEvent<HTMLDivElement>): void;
};

type Tab = 'unplaced' | 'all';

export const selectBlackboardDrawerRecords = (records: readonly BlackboardDrawerRecord[], placed: ReadonlySet<string>, tab: Tab, query: string) => {
	const search = query.trim().toLocaleLowerCase();
	return records.filter(record => (tab === 'all' || !placed.has(record.id)) &&
		(!search || U.Object.name(record).toLocaleLowerCase().includes(search)));
};

// Matches the compact preview's title, padding, border, row gap and single-line properties.
export const blackboardDrawerCardRowHeight = (relationCount: number) => 46 + (relationCount ? 4 + relationCount * 25 : 0);

const BlackboardDrawer = ({ records, placedIds, cardProps, colorRelationKey, readOnly = false, onLocate, onDragStart, onDragEnd }: Props) => {
	const [ open, setOpen ] = useState(true);
	const [ query, setQuery ] = useState('');
	const [ tab, setTab ] = useState<Tab>('unplaced');
	const panelId = useId();
	const toggleRef = useRef<HTMLButtonElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const filterRef = useRef<React.ElementRef<typeof Filter>>(null);
	const placed = open ? new Set(placedIds) : null;
	const search = query.trim();
	const rows = open ? selectBlackboardDrawerRecords(records, placed, tab, search) : [];
	const previewCards = tab === 'unplaced';
	const relationCount = previewCards ? getBlackboardCardRelations(cardProps.relationKeys).length : 0;
	const rowHeight = previewCards ? blackboardDrawerCardRowHeight(relationCount) : 36;
	const toggleLabel = translate(open ? 'blockDataviewBlackboardDrawerHide' : 'blockDataviewBlackboardDrawerShow');
	const searchLabel = translate('blockDataviewBlackboardDrawerSearch');

	useEffect(() => {
		if (panelRef.current) {
			panelRef.current.inert = !open;
		};
		filterRef.current?.getNode()?.setAttribute('aria-label', searchLabel);
	}, [ open, searchLabel ]);

	const close = () => {
		setOpen(false);
		toggleRef.current?.focus();
	};

	const rowRenderer = ({ key, index, style }) => {
		const record = rows[index];
		const isPlaced = placed.has(record.id);
		const draggable = !isPlaced && !readOnly;
		const name = U.Object.name(record);
		const actionLabel = U.String.sprintf(translate(isPlaced ? 'blockDataviewBlackboardDrawerLocate' : 'blockDataviewBlackboardDrawerPlace'), name);
		const color = previewCards ? getCardColor(record, colorRelationKey) : '';
		const cardClass = previewCards ? ` blackboardDrawerCard${color ? ` cardColor-${color}` : ''}` : '';

		return (
			<div key={key} style={style} className={`blackboardDrawerRow${previewCards ? ' isCardRow' : ''}`}>
				<div
					key={record.id}
					className={`blackboardDrawerItem${isPlaced ? ' isPlaced' : ''}${draggable ? ' isDraggable' : ''}${cardClass}`}
					title={previewCards ? name : undefined}
					draggable={draggable}
					onDragStart={event => {
						if (!draggable) {
							event.preventDefault();
							return;
						};
						event.dataTransfer.effectAllowed = 'copy';
						event.dataTransfer.setData(blackboardObjectDragType, record.id);
						onDragStart?.(record.id, event);
					}}
					onDragEnd={event => onDragEnd?.(record.id, event)}
					onClick={isPlaced ? () => {
						close();
						onLocate(record.id);
					} : undefined}
				>
					{previewCards ? <BlackboardCard {...cardProps} record={record} readonly={true} preview={true} /> : (
						<>
							<IconObject object={record} size={20} noClick={true} />
							{isPlaced ? (
								<button type="button" className="blackboardDrawerName" title={actionLabel} aria-label={actionLabel}>
									{name}
								</button>
							) : <span className="blackboardDrawerName" title={name}>{name}</span>}
							{isPlaced && <Icon name="common/tick" size={16} />}
						</>
					)}
				</div>
			</div>
		);
	};

	return (
		<div className={`blackboardDrawer${open ? ' isOpen' : ''}`}>
			<button
				ref={toggleRef}
				type="button"
				className="blackboardDrawerToggle"
				aria-expanded={open}
				aria-controls={panelId}
				aria-label={toggleLabel}
				title={toggleLabel}
				onClick={() => open ? close() : setOpen(true)}
				onPointerDown={event => event.stopPropagation()}
				onMouseDown={event => event.stopPropagation()}
			>
				<Icon name="widget/sidebarToggle" size={20} />
			</button>
			<div
				ref={panelRef}
				id={panelId}
				className="blackboardDrawerPanel"
				role="region"
				aria-label={translate('blockDataviewBlackboardDrawerTitle')}
				aria-hidden={!open}
				onPointerDown={event => event.stopPropagation()}
				onMouseDown={event => event.stopPropagation()}
				onClick={event => event.stopPropagation()}
				onDoubleClick={event => event.stopPropagation()}
				onDragOver={event => event.stopPropagation()}
				onDrop={event => event.stopPropagation()}
				onWheel={event => event.stopPropagation()}
				onKeyDown={event => {
					event.stopPropagation();
					if (event.key === 'Escape' && !query) {
						close();
					};
				}}
			>
				<div className="blackboardDrawerHead">
					<div className="blackboardDrawerTitle">{translate('blockDataviewBlackboardDrawerTitle')}</div>
					<Filter ref={filterRef} iconParam={{ name: 'common/search' }} placeholder={searchLabel} onChange={setQuery} />
					<div className="blackboardDrawerTabs" role="group" aria-label={translate('blockDataviewBlackboardDrawerTitle')}>
						<button type="button" aria-pressed={tab === 'unplaced'} onClick={() => setTab('unplaced')}>{translate('blockDataviewBlackboardDrawerUnplaced')}</button>
						<button type="button" aria-pressed={tab === 'all'} onClick={() => setTab('all')}>{translate('blockDataviewBlackboardDrawerAll')}</button>
					</div>
				</div>
				{open && <div className="blackboardDrawerListHost">
					{rows.length ? (
						<AutoSizer>
							{({ height, width }) => (
								<List
									key={`${tab}:${search}`}
									className="blackboardDrawerList customScrollbar"
									width={width}
									height={height}
									rowCount={rows.length}
									rowHeight={rowHeight}
									rowRenderer={rowRenderer}
									overscanRowCount={8}
								/>
							)}
						</AutoSizer>
					) : <div className="blackboardDrawerEmpty" role="status">{translate(search ? 'blockDataviewBlackboardDrawerNoMatches' : tab === 'all' ? 'blockDataviewBlackboardDrawerNoObjects' : 'blockDataviewBlackboardDrawerNoUnplaced')}</div>}
				</div>}
			</div>
		</div>
	);
};

export default BlackboardDrawer;
