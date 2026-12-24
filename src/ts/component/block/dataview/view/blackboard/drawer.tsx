import React, { useEffect, useId, useRef, useState } from 'react';
import { AutoSizer, List } from 'react-virtualized';
import { Filter, Icon } from 'Component';
import { getCardColor } from 'Lib/cardColor';
import BlackboardCard, { BlackboardCardProps, getBlackboardCardRelations } from './card';
import { canUpdateLinks } from './links';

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
	onDragStart?(id: string, event: React.DragEvent<HTMLDivElement>): void;
	onDragEnd?(id: string, event: React.DragEvent<HTMLDivElement>): void;
};

export const selectBlackboardDrawerRecords = (records: readonly BlackboardDrawerRecord[], placed: ReadonlySet<string>, query: string) => {
	const search = query.trim().toLocaleLowerCase();
	return records.filter(record => !placed.has(record.id) &&
		(!search || U.Object.name(record).toLocaleLowerCase().includes(search)));
};

// Matches the compact preview's title, padding, border, row gap and single-line properties.
export const blackboardDrawerCardRowHeight = (relationCount: number) => 46 + (relationCount ? 4 + relationCount * 25 : 0);

const BlackboardDrawer = ({ records, placedIds, cardProps, colorRelationKey, readOnly = false, onDragStart, onDragEnd }: Props) => {
	const [ open, setOpen ] = useState(true);
	const [ query, setQuery ] = useState('');
	const [ searchOpen, setSearchOpen ] = useState(false);
	const panelId = useId();
	const toggleRef = useRef<HTMLButtonElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const filterRef = useRef<React.ElementRef<typeof Filter>>(null);
	const searchToggleRef = useRef<HTMLButtonElement>(null);
	const restoreSearchFocus = useRef(false);
	const placed = open ? new Set(placedIds) : null;
	const search = query.trim();
	const rows = open ? selectBlackboardDrawerRecords(records, placed, search) : [];
	const relationCount = getBlackboardCardRelations(cardProps.relationKeys).length;
	const rowHeight = blackboardDrawerCardRowHeight(relationCount);
	const toggleLabel = translate(open ? 'blockDataviewBlackboardDrawerHide' : 'blockDataviewBlackboardDrawerShow');
	const searchLabel = translate('blockDataviewBlackboardDrawerSearch');

	useEffect(() => {
		if (panelRef.current) {
			panelRef.current.inert = !open;
		};
		filterRef.current?.getNode()?.setAttribute('aria-label', searchLabel);
		if (!searchOpen && restoreSearchFocus.current) {
			restoreSearchFocus.current = false;
			searchToggleRef.current?.focus();
		};
	}, [ open, searchLabel, searchOpen ]);

	const toggleSearch = () => {
		if (searchOpen) {
			setQuery('');
			restoreSearchFocus.current = true;
		};
		setSearchOpen(!searchOpen);
	};

	const close = () => {
		setOpen(false);
		toggleRef.current?.focus();
	};

	const rowRenderer = ({ key, index, style }) => {
		const record = rows[index];
		const draggable = canUpdateLinks(readOnly, record);
		const name = U.Object.name(record);
		const color = getCardColor(record, colorRelationKey);

		return (
			<div key={key} style={style} className="blackboardDrawerRow isCardRow">
				<div
					key={record.id}
					className={`blackboardDrawerItem blackboardDrawerCard${draggable ? ' isDraggable' : ''}${color ? ` cardColor-${color}` : ''}`}
					title={name}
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
				>
					<BlackboardCard {...cardProps} record={record} preview={true} />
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
					if (event.key === 'Escape' && searchOpen) {
						toggleSearch();
					};
				}}
			>
				<div className={`blackboardDrawerHead${searchOpen ? ' isSearchOpen' : ''}`}>
					{searchOpen ? (
						<Filter ref={filterRef} focusOnMount={true} placeholder={translate('blockDataviewSearch')}
							iconParam={{ name: 'common/search' }} onIconClick={toggleSearch} onChange={setQuery} />
					) : (
						<>
							<div className="blackboardDrawerTitle">{translate('blockDataviewBlackboardDrawerTitle')}</div>
							<button ref={searchToggleRef} type="button" className="blackboardDrawerSearchToggle" aria-label={searchLabel} aria-expanded={false} title={searchLabel} onClick={toggleSearch}>
								<Icon name="common/search" size={20} />
							</button>
						</>
					)}
				</div>
				{open && <div className="blackboardDrawerListHost">
					{rows.length ? (
						<AutoSizer>
							{({ height, width }) => (
								<List
									key={search}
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
					) : <div className="blackboardDrawerEmpty" role="status">{translate(search ? 'blockDataviewBlackboardDrawerNoMatches' : 'blockDataviewBlackboardDrawerNoUnplaced')}</div>}
				</div>}
			</div>
		</div>
	);
};

export default BlackboardDrawer;
