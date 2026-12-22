// Isolated preview state. No Anytype data, network requests or backend calls.
const $ = selector => document.querySelector(selector);
const $$ = selector => Array.from(document.querySelectorAll(selector));
const params = new URLSearchParams(location.search);
const atDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
const firstOfMonth = d => new Date(d.getFullYear(), d.getMonth(), 1, 12);
const startOfWeek = d => addDays(d, -((d.getDay() + 6) % 7));
const dateKey = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
const sameDate = (a, b) => dateKey(a) === dateKey(b);
const shortMonth = d => d.toLocaleDateString('en-GB', { month: 'short' });
const monthNames = Array.from({length: 12}, (_, m) => new Date(2026, m, 1).toLocaleDateString('en', { month: 'long' }));
const dateOverride = params.get('date');
const today = dateOverride ? atDay(new Date(dateOverride + 'T12:00:00')) : atDay(new Date());
const groups = {
  none: [{id: 'all', name: ''}],
  assignee: [
    {id: 'alex', name: 'Alex Morgan', initials: 'AM', color: 'purple'},
    {id: 'sam', name: 'Sam Lee', initials: 'SL', color: 'teal'},
    {id: 'jordan', name: 'Jordan Park', initials: 'JP', color: 'blue'},
    {id: 'unassigned', name: 'Unassigned'}
  ],
  status: [
    {id: 'todo', name: 'To do', color: 'grey'},
    {id: 'progress', name: 'In progress', color: 'orange'},
    {id: 'done', name: 'Done', color: 'green'}
  ]
};
const groupNames = {none: 'None', assignee: 'Assignee', status: 'Status'};
const cardColorOptions = {none: 'None', status: 'Status', priority: 'Priority'};
const dateProperties = {
  date: {name: 'Due date', writable: true},
  createdDate: {name: 'Creation date', writable: false},
  lastModifiedDate: {name: 'Last modified date', writable: false},
  lastOpenedDate: {name: 'Last opened date', writable: false}
};
const propertyRows = [
  {id: 'name', name: 'Name'},
  {id: 'status', name: 'Status'},
  {id: 'priority', name: 'Priority'},
  {id: 'assignee', name: 'Assignee'},
  {id: 'date', name: 'Due date'},
  {id: 'description', name: 'Description'}
];
const defaultProperties = ['status', 'priority', 'assignee'];
const priorities = [
  {name: 'High', color: 'red'},
  {name: 'Medium', color: 'yellow'},
  {name: 'Low', color: 'grey'}
];
const views = ['Calendar', 'Planning'];
const state = Object.fromEntries(views.map(view => {
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem('calendar-week-preview.' + view) || '{}'); } catch {}
  return [view, {display: stored.display === 'week' ? 'week' : 'month',
    group: groups[stored.group] ? stored.group : 'none', hideIcon: !!stored.hideIcon,
    colorBy: Object.hasOwn(cardColorOptions,stored.colorBy) ? stored.colorBy : 'none',
    dateProperty: Object.hasOwn(dateProperties, stored.dateProperty) ? stored.dateProperty : 'date',
    properties: Array.isArray(stored.properties) ? stored.properties.filter(id => propertyRows.some(row => row.id === id && id !== 'name')) : [...defaultProperties]}];
}));
let view = views[0];
let cursor = new Date(today);
let menuStage = 'settings';
let search = '';
let sortNames = false;
let hideDone = false;
let dayPopup = null;
let draggedRecord = null;
let recordId = 0;
const assignments = ['alex', 'sam', 'jordan', 'alex', 'unassigned', 'sam'];
const statuses = ['progress', 'todo', 'done', 'todo', 'progress', 'todo'];
const descriptions = [
  'Confirm the scope and next steps with the team.',
  'Check the latest project documents and comments.',
  'Collect feedback and record action items.',
  'Prepare the latest revision for review.',
  'Coordinate the schedule with project milestones.'
];
const seed = [
  [-8, 'Review project scope', 'Archive estimates'],
  [-6, 'Design review', 'Update brief', 'Review references'],
  [-5, 'Weekly planning', 'Book workshop'],
  [-4, 'Test prototype', 'Send notes', 'Draft checklist'],
  [-3, 'Prepare project plan', 'Collect feedback'],
  [-2, 'Review milestones', 'Create task list'],
  [-1, 'Organize references', 'Update meeting agenda'],
  [0, 'Weekly planning', 'Review design proposal', 'Client meeting', 'Update project schedule', 'Prepare material list', 'Review budget', 'Check drawing set', 'Send meeting notes', 'Approve estimates', 'Organize files'],
  [1, 'Revise concept', 'Team stand-up', 'Review material samples', 'Schedule site visit', 'Update brief', 'Check delivery dates', 'Write project notes'],
  [2, 'Design review', 'Update task board', 'Prepare presentation', 'Review estimate', 'Coordinate consultants'],
  [3, 'Client workshop', 'Check specifications', 'Confirm material order', 'Review action items', 'Document decisions', 'Update milestones'],
  [4, 'Send weekly report', 'Review progress', 'Submit drawings', 'Plan next sprint'],
  [5, 'Read design notes', 'Personal planning'],
  [6, 'Prepare next week'],
  [7, 'Sprint planning', 'Review project documents', 'Coordinate deliveries'],
  [8, 'Prepare workshop', 'Review outstanding items'],
  [9, 'Team review', 'Update schedule'],
  [10, 'Draft proposal', 'Check requirements'],
  [12, 'Send revised brief'],
  [14, 'Review project status', 'Prepare presentation'],
  [16, 'Site visit', 'Update project notes'],
  [20, 'Submit concept package']
];
let records = [];
for (const [offset, ...titles] of seed) {
  for (const [index, title] of titles.entries()) {
    const assignee = assignments[(index + Math.abs(offset)) % assignments.length];
    const status = statuses[(index + Math.abs(offset) * 2) % statuses.length];
    records.push({id: ++recordId, date: dateKey(addDays(today, offset)), title, assignee, status,
      createdDate: dateKey(addDays(today, offset - 2 - (index % 2))),
      lastModifiedDate: dateKey(addDays(today, offset - (index % 2))),
      lastOpenedDate: dateKey(addDays(today, offset + (index % 3) - 1)),
      priority: priorities[(index + Math.abs(offset)) % priorities.length].name,
      description: descriptions[(index + Math.abs(offset)) % descriptions.length]});
  }
}

function config() { return state[view]; }
function canMove() { return dateProperties[config().dateProperty].writable; }
function canCreateOn(date) { return canMove() || sameDate(date,today); }
function effectiveGroup() { return config().display === 'week' ? config().group : 'none'; }
function persist() {
  try { localStorage.setItem('calendar-week-preview.' + view, JSON.stringify(config())); } catch {}
}
function icon(name) { return icons[name] || ''; }
function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
function button(className, text, click, label) {
  const node = el('button', className, text);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  node.addEventListener('click', click);
  return node;
}
function iconButton(name, className, click, label) {
  const node = button(className, '', click, label);
  node.innerHTML = icon(name);
  return node;
}
function groupLabel(group) {
  const label = el('div', 'group-label');
  if (effectiveGroup() === 'assignee' && group.initials) label.append(el('span', 'avatar ' + group.color, group.initials));
  if (effectiveGroup() === 'status') label.append(el('span', 'status ' + group.color, group.name));
  else label.append(el('span', 'group-name', group.name));
  return label;
}
function recordsFor(date, group) {
  const key = dateKey(date);
  const groupKey = effectiveGroup();
  const visible = records.filter(record =>
    record[config().dateProperty] === key &&
    (groupKey === 'none' || record[groupKey] === group.id) &&
    (!hideDone || record.status !== 'done') &&
    record.title.toLowerCase().includes(search.toLowerCase()));
  return sortNames ? visible.sort((a,b) => a.title.localeCompare(b.title)) : visible;
}
function tagValue(value, color) {
  const tag = el('span', 'tagItem isSelect isSmall textColor-' + color);
  tag.append(el('span', 'inner', value));
  return tag;
}
function propertyValue(record, key) {
  const cell = el('div', 'cellContent property-value property-' + key);
  cell.dataset.property = key;
  const property = propertyRows.find(row => row.id === key);
  cell.title = property.name;
  switch (key) {
    case 'status': {
      const status = groups.status.find(item => item.id === record.status);
      cell.setAttribute('aria-label', property.name + ': ' + status.name);
      cell.append(tagValue(status.name, status.color === 'green' ? 'lime' : status.color));
      break;
    }
    case 'priority': {
      const priority = priorities.find(item => item.name === record.priority);
      if (!priority) return null;
      cell.setAttribute('aria-label', property.name + ': ' + priority.name);
      cell.append(tagValue(priority.name, priority.color));
      break;
    }
    case 'assignee': {
      const assignee = groups.assignee.find(item => item.id === record.assignee);
      if (!assignee || !assignee.initials) return null;
      cell.setAttribute('aria-label', property.name + ': ' + assignee.name);
      cell.append(el('span', 'avatar ' + assignee.color, assignee.initials), el('span', 'property-name', assignee.name));
      break;
    }
    case 'date': {
      const date = new Date(record.date + 'T12:00:00');
      const value = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
      cell.setAttribute('aria-label', property.name + ': ' + value);
      cell.textContent = value;
      break;
    }
    case 'description':
      if (!record.description) return null;
      cell.textContent = record.description;
      break;
  }
  return cell;
}
function cardTint(record) {
  const {colorBy} = config();
  if (colorBy === 'status') {
    const option = groups.status.find(item => item.id === record.status);
    return option?.color === 'green' ? 'lime' : option?.color;
  }
  if (colorBy === 'priority') return priorities.find(item => item.name === record.priority)?.color;
}
function recordElement(record) {
  const row = el('div', 'record');
  row.dataset.recordId = record.id;
  row.draggable = canMove();
  const dragHint = effectiveGroup() === 'none' ? 'Drag to another due date' : 'Drag to another due date or ' + groupNames[effectiveGroup()].toLowerCase();
  row.title = canMove() ? dragHint : dateProperties[config().dateProperty].name + ' is read-only';
  row.addEventListener('dragstart', event => {
    if (!canMove()) { event.preventDefault(); return; }
    draggedRecord = record;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(record.id));
    row.classList.add('isDragging');
  });
  row.addEventListener('dragend', clearDrag);
  const weekly = config().display === 'week';
  let title = row;
  if (weekly) {
    row.classList.add('card');
    const tint = cardTint(record);
    if (tint) row.dataset.cardTint = tint;
    title = el('div', 'cellContent isName card-title');
    const content = el('div','cardContent');
    content.append(title);
    row.append(content);
  }
  if (!config().hideIcon) {
    const done = record.status === 'done';
    const check = iconButton(done ? 'checked' : 'unchecked', 'task', () => {
      record.status = done ? 'todo' : 'done';
      render();
      if (dayPopup) openDay(dayPopup.date, dayPopup.group, dayPopup.element);
    }, record.title);
    check.setAttribute('role','checkbox');
    check.setAttribute('aria-checked', String(done));
    title.append(check);
  }
  const name = button('name', record.title, () => {
    const next = prompt('Object name', record.title);
    if (next !== null && next.trim()) { record.title = next.trim(); render(); closeMenus(); }
  });
  name.title = record.title + ' · ' + row.title;
  title.append(name);
  if (weekly) {
    const properties = el('div', 'card-properties');
    for (const {id} of propertyRows) {
      if (!config().properties.includes(id)) continue;
      const cell = propertyValue(record, id);
      if (cell) properties.append(cell);
    }
    if (properties.childElementCount) row.firstChild.append(properties);
  }
  return row;
}
function addRecord(date, group = {id: 'all'}) {
  if (!canCreateOn(date)) return;
  const title = prompt('New object');
  if (!title || !title.trim()) return;
  const record = {id: ++recordId, date: dateKey(date), title: title.trim(), assignee: 'unassigned', status: 'todo',
    priority: 'Medium', description: '', createdDate: dateKey(today), lastModifiedDate: dateKey(today), lastOpenedDate: dateKey(today)};
  if (effectiveGroup() !== 'none' && group.id !== 'all') record[effectiveGroup()] = group.id;
  records.push(record);
  closeMenus();
  render();
}
function clearDrag() {
  draggedRecord = null;
  $$('.isDragging, .drop-over').forEach(node => node.classList.remove('isDragging', 'drop-over'));
}
function canDrop() {
  return canMove() && draggedRecord;
}
function dayElement(date, group, index) {
  let className = 'day c' + ((date.getDay() + 6) % 7 + 1);
  if (sameDate(date, today)) className += ' active';
  if (date.getDay() === 0 || date.getDay() === 6) className += ' weekend';
  if (date.getMonth() !== cursor.getMonth() && config().display === 'month') className += ' other';
  if (index < 7) className += ' first';
  const day = el('div', className);
  day.dataset.date = dateKey(date);
  day.dataset.group = group.id;
  const head = el('div', 'head');
  const add = iconButton('plus', 'icon plus', () => addRecord(date, group), 'New object on ' + dateKey(date));
  add.title = 'New object';
  if (canCreateOn(date)) head.append(add);
  if (effectiveGroup() === 'none') {
    const number = button('number', '', () => openDay(date, group, day), 'Open ' + dateKey(date));
    number.append(el('span', 'inner', String(date.getDate())));
    head.append(number);
  }
  const items = el('div','items');
  const visible = recordsFor(date, group);
  const limit = config().display === 'week' && !config().properties.length ? 8 : 4;
  visible.slice(0, limit).forEach(record => items.append(recordElement(record)));
  if (visible.length > limit) {
    const remaining = visible.length - limit;
    items.append(button('record more', remaining + ' more object' + (remaining === 1 ? '' : 's'), () => openDay(date, group, day)));
  }
  day.addEventListener('dblclick', event => { if (!event.target.closest('button')) addRecord(date, group); });
  day.addEventListener('dragover', event => {
    if (!canDrop()) {
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    $$('.drop-over').filter(item => item !== day).forEach(item => item.classList.remove('drop-over'));
    day.classList.add('drop-over');
  });
  day.addEventListener('dragleave', event => {
    if (!day.contains(event.relatedTarget)) day.classList.remove('drop-over');
  });
  day.addEventListener('drop', event => {
    if (!canDrop()) { clearDrag(); return; }
    event.preventDefault();
    draggedRecord.date = dateKey(date);
    const grouping = effectiveGroup();
    if (grouping !== 'none') draggedRecord[grouping] = group.id;
    clearDrag();
    closeMenus();
    render();
  });
  day.append(head,items);
  return day;
}
function formatWeekRange(start, end) {
  if (start.getMonth() !== end.getMonth()) return start.getDate() + ' ' + shortMonth(start) + '–' + end.getDate() + ' ' + shortMonth(end);
  return start.getDate() + '–' + end.getDate() + ' ' + shortMonth(end);
}
// Stretch only the final seven-day row when the full weekly calendar fits
// within the current viewport. Recompute from the natural grid after resize.
function fitCalendarHeight() {
  const page = $('.blocks');
  page.classList.remove('week-fill');
  if (config().display !== 'week') return;
  const lastRow = $$('#calendarBody .day').slice(-7);
  lastRow.forEach(day => day.style.minHeight = '');
  if (!lastRow.length) return;
  const gridBottom = $('#calendarBody').getBoundingClientRect().bottom + window.scrollY;
  const remaining = Math.floor(window.innerHeight - gridBottom);
  if (remaining < 0) return;
  page.classList.add('week-fill');
  if (remaining === 0) return;
  const currentHeight = Math.max(...lastRow.map(day => day.getBoundingClientRect().height));
  lastRow.forEach(day => day.style.minHeight = (currentHeight + remaining) + 'px');
}
function render() {
  const weekly = config().display === 'week';
  const grouped = effectiveGroup() !== 'none';
  const start = startOfWeek(weekly ? cursor : firstOfMonth(cursor));
  const end = weekly ? addDays(start, 6) : addDays(startOfWeek(new Date(cursor.getFullYear(),cursor.getMonth()+1,0,12)),6);
  const body = $('#calendarBody');
  body.replaceChildren();
  const weekdays = ['Mo','Tu','We','Th','Fr','Sa','Su'];
  $('#weekdayHead').replaceChildren(...weekdays.map((name,index) => {
    const cell = el('div','item',name);
    if (grouped) {
      const date = addDays(start,index);
      const number = el('div','column-date' + (sameDate(date,today) ? ' active' : ''));
      number.append(el('span','inner',String(date.getDate())));
      cell.append(number);
    }
    return cell;
  }));
  $('#calendar').classList.toggle('week',weekly);
  $('.blocks').classList.toggle('week-page',weekly);
  $('#calendar').classList.toggle('rich-cards',weekly && config().properties.length > 0);
  $('#calendar').classList.toggle('grouped',grouped);
  $('#monthSelector').value = cursor.getMonth();
  $('#yearSelector').value = cursor.getFullYear();
  $('#weekRange').textContent = weekly ? formatWeekRange(start,end) : '';
  $('#weekRange').hidden = !weekly;
  const readOnlyDate = $('#readOnlyDate');
  readOnlyDate.hidden = canMove();
  readOnlyDate.textContent = dateProperties[config().dateProperty].name + ' · Read-only';
  readOnlyDate.title = 'This system property cannot be changed by dragging objects to another date.';
  $('#calendar').classList.toggle('read-only-date', !canMove());
  for (const group of groups[effectiveGroup()]) {
    if (grouped) body.append(groupLabel(group));
    for (let date = start, index = 0; date <= end; date = addDays(date,1), index++) {
      body.append(dayElement(date,group,index));
    }
  }
  $$('.viewItem').forEach(item => {
    item.classList.toggle('active',item.dataset.view === view);
    item.setAttribute('aria-pressed',String(item.dataset.view === view));
  });
  fitCalendarHeight();
}
function move(dir) {
  if (config().display === 'week') cursor = addDays(cursor,dir * 7);
  else cursor = new Date(cursor.getFullYear(),cursor.getMonth()+dir,1,12);
  closeMenus();
  render();
}
function setCalendarDate(year, month) {
  const lastDay = new Date(year, month+1, 0).getDate();
  cursor = new Date(year,month,Math.min(cursor.getDate(),lastDay),12);
  closeMenus();
  render();
}
function menuItem(name,caption,click,arrow=true) {
  const node = button('item','',click);
  node.append(el('span','name',name));
  if (caption) node.append(el('span','caption',caption));
  if (arrow) {
    const arrow = el('span','arrow');
    arrow.innerHTML = icon('prev');
    node.append(arrow);
  }
  return node;
}
function menuHeading(title, back) {
  const node = el('div','heading');
  if (back) node.append(iconButton('prev','',back,'Back to View settings'));
  node.append(el('span','',title));
  return node;
}
function closeMenus() {
  $('#settingsMenu').hidden = true;
  $('#optionMenu').hidden = true;
  $('#dayMenu').hidden = true;
  $('#settingsButton').setAttribute('aria-expanded','false');
  dayPopup = null;
}
function placeMenu(menu, top, left) {
  menu.hidden = false;
  const maxY = Math.max(8,innerHeight-menu.offsetHeight-8);
  menu.style.top = Math.min(maxY, Math.max(top,8)) + 'px';
  menu.style.left = Math.min(Math.max(8,innerWidth-menu.offsetWidth-8), Math.max(8,left)) + 'px';
}
function openSettings(stage = 'settings') {
  dayPopup = null;
  $('#dayMenu').hidden = true;
  $('#optionMenu').hidden = true;
  menuStage = stage;
  const panel = $('#settingsMenu');
  panel.replaceChildren();
  const anchor = $('#settingsButton').getBoundingClientRect();
  $('#settingsButton').setAttribute('aria-expanded','true');
  if (stage === 'settings') {
    panel.append(menuHeading('View settings'));
    const title = el('label','titleInput','View name');
    const field = el('input');
    field.value = view;
    field.readOnly = true;
    title.append(field);
    panel.append(title);
    const section = el('div','section');
    section.append(menuItem('Layout','Calendar',() => openSettings('layout')));
    const visibleProperties = ['Name', ...propertyRows.filter(row => config().properties.includes(row.id)).map(row => row.name)];
    const caption = config().display === 'week' ? visibleProperties.slice(0,2).join(', ') + (visibleProperties.length > 2 ? ' +' + (visibleProperties.length-2) : '') : 'Name, Due date';
    const propertyOption = menuItem('Properties',caption,() => openSettings('properties'));
    propertyOption.id = 'propertiesOption';
    section.append(propertyOption);
    panel.append(section);
    const tools = el('div','section');
    tools.append(menuItem('Filter',hideDone ? '1 applied' : '',() => openFilter(tools.firstChild)));
    tools.append(menuItem('Sort',sortNames ? '1 applied' : '',() => openSort(tools.lastChild)));
    panel.append(tools);
    const actions = el('div','section');
    for (const [label,name] of [['Duplicate view','duplicate'],['Remove view','remove']]) {
      const item = menuItem(label,'',() => {},false);
      item.prepend(iconButton(name,'icon',()=>{},label));
      item.setAttribute('aria-disabled','true');
      actions.append(item);
    }
    panel.append(actions);
  } else if (stage === 'properties') {
    panel.append(menuHeading('Properties', () => openSettings()));
    const section = el('div','section properties-list');
    for (const property of propertyRows) {
      const isName = property.id === 'name';
      const visible = isName || config().properties.includes(property.id);
      const row = button('item property-option', '', () => {
        if (isName) return;
        if (visible) config().properties = config().properties.filter(id => id !== property.id);
        else config().properties.push(property.id);
        persist();
        render();
        openSettings('properties');
      }, property.name);
      row.id = 'property-' + property.id;
      const drag = el('span','icon property-dnd');
      drag.innerHTML = icon('property-dnd');
      const propertyIcon = el('span','icon');
      propertyIcon.innerHTML = icon('relation-' + property.id);
      row.append(drag, propertyIcon, el('span','name',property.name));
      if (isName) row.disabled = true;
      else {
        row.setAttribute('role','switch');
        row.setAttribute('aria-checked',String(visible));
        row.append(el('span','switch' + (visible ? ' on' : '')));
      }
      section.append(row);
    }
    panel.append(section);
  } else {
    panel.append(menuHeading('Layout', () => openSettings()));
    const layouts = el('div','layouts');
    for (const [name,id] of [['Grid','grid'],['Gallery','gallery'],['List','list'],['Board','board'],['Calendar','calendar'],['Graph','graph']]) {
      const item = button('layout' + (id === 'calendar' ? ' active' : ''),'',()=>{});
      item.innerHTML = icon(id);
      item.append(el('span','label',name));
      if (id !== 'calendar') item.setAttribute('aria-disabled','true');
      layouts.append(item);
    }
    panel.append(layouts);
    const section = el('div','section');
    const dateOption = menuItem('Date Property',dateProperties[config().dateProperty].name,() => {
      openOptions('Date Property',dateOption,Object.entries(dateProperties).map(([id,property]) => [id,property.name]),config().dateProperty,value => {
        config().dateProperty = value;
        clearDrag();
        persist();
        render();
        openSettings('layout');
      });
      $$('#optionMenu .item').forEach(item => {
        const key = item.dataset.optionId;
        const property = dateProperties[key];
        if (!property.writable) {
          const label = el('span','readonly-caption','Read-only');
          item.insertBefore(label,item.lastChild);
          item.title = property.name + ' is a system date and cannot be edited by dragging';
        }
      });
    });
    dateOption.id = 'datePropertyOption';
    dateOption.title = canMove() ? 'Objects can be moved to another day' : 'The selected system date is read-only';
    section.append(dateOption);
    const display = menuItem('Display',config().display === 'week' ? 'Week' : 'Month',() => {
      openOptions('Display',display,[['month','Month'],['week','Week']],config().display,value => {
        config().display = value; persist(); render(); openSettings('layout');
      });
    });
    display.id = 'displayOption';
    section.append(display);
    const group = menuItem('Group by',groupNames[config().group],() => {
      openOptions('Group by',group,Object.entries(groupNames),config().group,value => {
        config().group = value; persist(); render(); openSettings('layout');
      });
    });
    group.id = 'groupOption';
    if (config().display === 'week') section.append(group);
    const cardColor = menuItem('Color cards by',cardColorOptions[config().colorBy],() => {
      openOptions('Color cards by',cardColor,Object.entries(cardColorOptions),config().colorBy,value => {
        config().colorBy = value;
        persist();
        render();
        openSettings('layout');
      });
    });
    cardColor.id = 'colorCardsOption';
    if (config().display === 'week') section.append(cardColor);
    const show = menuItem('Show icon','',() => {
      config().hideIcon = !config().hideIcon; persist(); render(); openSettings('layout');
    },false);
    show.setAttribute('role','switch');
    show.setAttribute('aria-checked',String(!config().hideIcon));
    show.append(el('span','switch' + (!config().hideIcon ? ' on' : '')));
    section.append(show);
    panel.append(section);
  }
  panel.setAttribute('aria-label',stage === 'settings' ? 'View settings' : stage === 'properties' ? 'Properties' : 'Layout');
  placeMenu(panel,anchor.bottom + 5,anchor.right - 360);
}
function openOptions(title, anchor, options, value, select) {
  const panel = $('#optionMenu');
  panel.replaceChildren();
  panel.setAttribute('aria-label', title);
  options.forEach(([id,label]) => {
    const item = button('item','',() => select(id));
    item.dataset.optionId = id;
    item.append(el('span','name',label));
    item.append(el('span','check',id === value ? '✓' : ''));
    item.setAttribute('aria-pressed',String(id === value));
    panel.append(item);
  });
  const bounds = anchor.getBoundingClientRect();
  panel.hidden = false;
  const width = panel.offsetWidth + 8;
  placeMenu(panel,bounds.top, bounds.left > width ? bounds.left - width : bounds.right + 4);
}
function openFilter(anchor) {
  openOptions('Filter',anchor,[['all','All objects'],['open','Incomplete tasks']],hideDone ? 'open' : 'all',value => {
    hideDone = value === 'open'; closeMenus(); render();
  });
}
function openSort(anchor) {
  openOptions('Sort',anchor,[['original','Default order'],['name','Name']],sortNames ? 'name' : 'original',value => {
    sortNames = value === 'name'; closeMenus(); render();
  });
}
function openDay(date, group, anchor) {
  const day = $$( '.day').find(node => node.dataset.date === dateKey(date) && node.dataset.group === group.id) || anchor;
  closeMenus();
  dayPopup = {date, group, element: day};
  const panel = $('#dayMenu');
  panel.replaceChildren(el('div','day-title',String(date.getDate())));
  const items = el('div','records');
  const visible = recordsFor(date,group);
  visible.forEach(record => items.append(recordElement(record)));
  panel.append(items);
  if (canCreateOn(date)) panel.append(button('new-object','+ New object',()=>addRecord(date,group)));
  const rect = day.getBoundingClientRect();
  panel.style.width = Math.max(140,rect.width + 8) + 'px';
  placeMenu(panel,rect.top-4,rect.left-4);
}

$$('[data-icon]').forEach(node => node.innerHTML = icon(node.dataset.icon));
monthNames.forEach((name,m) => $('#monthSelector').append(new Option(name,m)));
for (let year = 1900; year <= 2100; year++) $('#yearSelector').append(new Option(year,year));
['Mo','Tu','We','Th','Fr','Sa','Su'].forEach(day => $('#weekdayHead').append(el('div','item',day)));
$('#monthSelector').addEventListener('change',event => setCalendarDate(cursor.getFullYear(), Number(event.target.value)));
$('#yearSelector').addEventListener('change',event => setCalendarDate(Number(event.target.value),cursor.getMonth()));
$('#prev').onclick = () => move(-1);
$('#next').onclick = () => move(1);
$('#today').onclick = () => { cursor = new Date(today); closeMenus(); render(); };
$('#settingsButton').onclick = () => $('#settingsMenu').hidden ? openSettings() : closeMenus();
$('#searchButton').onclick = () => { $('.search-wrap').hidden = !$('.search-wrap').hidden; if (!$('.search-wrap').hidden) $('#searchInput').focus(); else {search=''; $('#searchInput').value=''; render();} };
$('#searchInput').oninput = event => {search=event.target.value; render();};
$('#filterButton').onclick = () => {closeMenus(); openFilter($('#filterButton'));};
$('#sortButton').onclick = () => {closeMenus(); openSort($('#sortButton'));};
$('#newRecord').onclick = $('#newRecordArrow').onclick = () => addRecord(canMove() ? cursor : today);
$$('.viewItem').forEach(item => item.addEventListener('click',() => {view=item.dataset.view; closeMenus(); render();}));
document.addEventListener('pointerdown',event => {
  if (!event.target.closest('.menu, .day, #settingsButton, #sortButton, #filterButton')) closeMenus();
});
document.addEventListener('keydown',event => {
  if (event.key === 'Escape') {
    if (!$('#optionMenu').hidden && !$('#settingsMenu').hidden) $('#optionMenu').hidden = true;
    else closeMenus();
  }
});
window.addEventListener('resize', fitCalendarHeight);
document.fonts.ready.then(fitCalendarHeight);
if (params.get('mode') === 'week' || params.get('mode') === 'month') config().display = params.get('mode');
if (groups[params.get('group')]) config().group = params.get('group');
if (Object.hasOwn(dateProperties, params.get('dateProperty'))) config().dateProperty = params.get('dateProperty');
if (Object.hasOwn(cardColorOptions,params.get('color'))) config().colorBy = params.get('color');
render();
if (params.get('menu') === 'display' || params.get('menu') === 'group') {
  openSettings('layout');
  $(params.get('menu') === 'display' ? '#displayOption' : '#groupOption').click();
}
if (params.get('menu') === 'properties') openSettings('properties');
if (params.get('menu') === 'date') {
  openSettings('layout');
  $('#datePropertyOption').click();
}
if (params.get('menu') === 'color') {
  openSettings('layout');
  $('#colorCardsOption')?.click();
}
