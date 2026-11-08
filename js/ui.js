// Renderizado y eventos de la interfaz

const ICONS = {
    grip: [[9, 6], [15, 6], [9, 12], [15, 12], [9, 18], [15, 18]]
        .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6" fill="currentColor" stroke="none"/>`)
        .join(''),
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    swap: '<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'
};

// Plazos: corto, medio y viajes (la letra del badge sale de la primera letra: C, M, V)
const DEADLINE_LABELS = { corto: 'Corto', medio: 'Medio', viaje: 'Viajes' };
const NEXT_DEADLINE = { corto: 'medio', medio: 'viaje', viaje: 'corto' };

const EXPAND_DELAY = 250;   // ms para distinguir un toque simple de un doble toque
const EDGE_ZONE = 80;       // px cerca del borde donde se desplaza la lista al arrastrar
const SCROLL_STEP = 8;      // px por tick de desplazamiento

let currentFilter = 'todos';

const listElement = document.getElementById('taskList');
const filterControl = document.getElementById('filterControl');
const todoForm = document.getElementById('todoForm');
const taskInput = document.getElementById('taskInput');
const deadlineSelect = document.getElementById('deadlineInput');

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function createIcon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = ICONS[name];
    return svg;
}

function createActionButton(action, label, icon, extraClass = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `chip ${extraClass}`.trim();
    button.dataset.action = action;
    button.appendChild(createIcon(icon));
    button.appendChild(document.createTextNode(label));
    return button;
}

// Fila compacta: [badge] [texto de una línea] [arrastrar]. Las acciones quedan ocultas hasta tocar la tarea.
function createTaskItem(task) {
    const li = document.createElement('li');
    li.className = 'task-item';
    li.dataset.id = task.id;

    const row = document.createElement('div');
    row.className = 'task-row';

    // Tocar la letra pasa al siguiente plazo: Corto -> Medio -> Viajes -> Corto
    const badge = document.createElement('button');
    badge.type = 'button';
    badge.className = `task-badge badge-${task.deadline}`;
    badge.dataset.action = 'cycle-deadline';
    badge.setAttribute('aria-label', `Cambiar a ${DEADLINE_LABELS[NEXT_DEADLINE[task.deadline]]}`);
    badge.textContent = task.deadline.charAt(0).toUpperCase();

    const text = document.createElement('div');
    text.className = 'task-text';
    text.textContent = task.text;

    const handle = document.createElement('div');
    handle.className = 'drag-handle';
    handle.setAttribute('aria-label', 'Arrastrar para ordenar');
    handle.appendChild(createIcon('grip'));

    row.append(badge, text, handle);

    // Botones para elegir directamente cualquiera de los otros plazos
    const actions = document.createElement('div');
    actions.className = 'task-actions';
    Object.keys(DEADLINE_LABELS)
        .filter(deadline => deadline !== task.deadline)
        .forEach(deadline => {
            const button = createActionButton('set-deadline', `Pasar a ${DEADLINE_LABELS[deadline]}`, 'swap');
            button.dataset.deadline = deadline;
            actions.appendChild(button);
        });
    actions.append(
        createActionButton('edit', 'Editar', 'edit'),
        createActionButton('delete', 'Borrar', 'trash', 'danger')
    );

    // Deslizar a la izquierda descubre el botón rojo Borrar, como en el iPhone
    const swipeDelete = document.createElement('button');
    swipeDelete.type = 'button';
    swipeDelete.className = 'swipe-delete';
    swipeDelete.dataset.action = 'swipe-delete';
    const swipeLabel = document.createElement('span');
    swipeLabel.textContent = 'Borrar';
    swipeDelete.appendChild(swipeLabel);

    const front = document.createElement('div');
    front.className = 'task-front';
    front.append(row, actions);

    li.append(swipeDelete, front);
    return li;
}

function renderTasks() {
    openSwipeItem = null;
    listElement.innerHTML = '';

    const visible = getVisibleTasks(currentFilter);
    if (visible.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'empty-state';
        empty.textContent = 'No hay tareas en esta vista';
        listElement.appendChild(empty);
        return;
    }

    visible.forEach(task => listElement.appendChild(createTaskItem(task)));
}

function syncFilterButtons() {
    filterControl.querySelectorAll('button[data-filter]').forEach(button => {
        const active = button.dataset.filter === currentFilter;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    });
}

function handleAction(button, item) {
    const action = button.dataset.action;
    const id = Number(item.dataset.id);

    if (action === 'edit') {
        startEdit(item);
        return;
    }

    if (action === 'swipe-delete') {
        removeWithAnimation(item);
        return;
    }

    if (action === 'delete') deleteTask(id);

    if (action === 'set-deadline') setTaskDeadline(id, button.dataset.deadline);

    if (action === 'cycle-deadline') {
        const task = tasks.find(t => t.id === id);
        if (task) setTaskDeadline(id, NEXT_DEADLINE[task.deadline]);
    }

    renderTasks();
}

// Solo una tarea expandida a la vez
let expandTimer = null;

function toggleExpanded(item) {
    const opening = !item.classList.contains('expanded');
    listElement.querySelectorAll('.task-item.expanded').forEach(el => el.classList.remove('expanded'));
    if (opening) item.classList.add('expanded');
}

function scheduleExpand(item) {
    clearTimeout(expandTimer);
    expandTimer = setTimeout(() => toggleExpanded(item), EXPAND_DELAY);
}

function startEdit(item) {
    const id = Number(item.dataset.id);
    const task = tasks.find(t => t.id === id);
    const textEl = item.querySelector('.task-text');
    if (!task || !textEl) return;

    clearTimeout(expandTimer);

    const textarea = document.createElement('textarea');
    textarea.className = 'edit-input';
    textarea.rows = 1;
    textarea.value = task.text;
    textarea.setAttribute('aria-label', 'Editar tarea');

    const autosize = () => {
        textarea.style.height = 'auto';
        textarea.style.height = `${textarea.scrollHeight}px`;
    };

    // Guardar al salir del campo (blur) o cancelar con Escape. Solo una vez.
    let finished = false;
    const finish = (save) => {
        if (finished) return;
        finished = true;
        if (save) {
            const newText = textarea.value.trim();
            if (newText !== '') updateTaskText(id, newText);
        }
        renderTasks();
    };

    textarea.addEventListener('input', autosize);
    textarea.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') finish(false);
    });
    textarea.addEventListener('blur', () => finish(true));

    textEl.replaceWith(textarea);
    item.classList.add('expanded');
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    autosize();
}

// Arrastrar para ordenar (puntero, funciona con dedo en iPhone)
let drag = null;

function startDrag(event, item, handle) {
    event.preventDefault();
    clearTimeout(expandTimer);
    listElement.querySelectorAll('.task-item.expanded').forEach(el => el.classList.remove('expanded'));

    const items = [...listElement.querySelectorAll('.task-item')];
    const fromIndex = items.indexOf(item);

    drag = {
        item,
        items,
        fromIndex,
        toIndex: fromIndex,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        decided: false,
        startScrollY: window.scrollY,
        clientY: event.clientY,
        // Distancia entre filas (alto + separación); las filas colapsadas tienen el mismo alto
        pitch: items.length > 1 ? items[1].offsetTop - items[0].offsetTop : item.offsetHeight,
        timer: null
    };

    handle.setPointerCapture(event.pointerId);
    item.classList.add('dragging');
    document.body.classList.add('is-dragging');

    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    drag.timer = setInterval(autoScroll, 16);
}

function onDragMove(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;

    // Desde el asa también se puede deslizar a la izquierda para borrar
    if (!drag.decided) {
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (Math.abs(dx) < SWIPE_START && Math.abs(dy) < SWIPE_START) return;
        drag.decided = true;
        if (Math.abs(dx) > Math.abs(dy)) {
            const { item, startX, startY } = drag;
            stopDrag();
            startSwipe(event, item, startX, startY);
            onSwipeMove(event);
            return;
        }
    }

    drag.clientY = event.clientY;
    updateDrag();
}

function autoScroll() {
    if (!drag) return;
    const y = drag.clientY;
    const step = y > window.innerHeight - EDGE_ZONE ? SCROLL_STEP : y < EDGE_ZONE ? -SCROLL_STEP : 0;
    if (step) {
        window.scrollBy(0, step);
        updateDrag();
    }
}

function updateDrag() {
    // Incluye el desplazamiento de la página para que la tarea siga al dedo mientras se hace scroll
    const dy = drag.clientY - drag.startY + (window.scrollY - drag.startScrollY);
    drag.item.style.transform = `translateY(${dy}px)`;

    const target = clamp(
        drag.fromIndex + Math.round(dy / drag.pitch),
        0,
        drag.items.length - 1
    );
    if (target === drag.toIndex) return;
    drag.toIndex = target;

    // Las filas entre el origen y el destino se hacen espacio
    drag.items.forEach((el, i) => {
        if (el === drag.item) return;
        let shift = 0;
        if (drag.fromIndex < target && i > drag.fromIndex && i <= target) {
            shift = -drag.pitch;
        } else if (drag.fromIndex > target && i >= target && i < drag.fromIndex) {
            shift = drag.pitch;
        }
        el.style.transform = shift ? `translateY(${shift}px)` : '';
    });
}

function stopDrag() {
    clearInterval(drag.timer);
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
    document.body.classList.remove('is-dragging');
    drag.item.classList.remove('dragging');
    drag = null;
}

function endDrag(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;

    const { fromIndex, toIndex } = drag;
    const moved = event.type === 'pointerup' && fromIndex !== toIndex;
    stopDrag();

    if (moved) moveVisibleTask(currentFilter, fromIndex, toIndex);
    renderTasks();
}

// Deslizar a la izquierda para borrar (como en el iPhone): un deslizamiento corto deja
// abierto el botón Borrar; uno largo borra directamente.
const SWIPE_REVEAL = 84;          // px que queda abierto el botón Borrar
const SWIPE_START = 10;           // px de movimiento para decidir si el gesto es horizontal
const SWIPE_DELETE_RATIO = 0.55;  // fracción del ancho a partir de la cual se borra al soltar

let swipe = null;
let openSwipeItem = null;
let suppressClick = false;

function setSwipeOffset(item, x, animate) {
    const front = item.querySelector('.task-front');
    const button = item.querySelector('.swipe-delete');
    front.classList.toggle('swiping', !animate);
    button.classList.toggle('swiping', !animate);
    front.style.transform = x ? `translateX(${x}px)` : '';
    // El rojo ocupa solo el hueco que deja la fila (y un poco bajo su esquina redondeada)
    button.style.width = x ? `${-x + 12}px` : '';
}

function closeSwipe(item) {
    setSwipeOffset(item, 0, true);
    if (openSwipeItem === item) openSwipeItem = null;
}

function removeWithAnimation(item) {
    if (item.classList.contains('removing')) return;
    const id = Number(item.dataset.id);
    openSwipeItem = null;

    setSwipeOffset(item, -item.offsetWidth, true);
    item.style.height = `${item.offsetHeight}px`;
    item.classList.add('removing');
    setTimeout(() => { item.style.height = '0px'; }, 180);
    setTimeout(() => {
        deleteTask(id);
        renderTasks();
    }, 400);
}

function startSwipe(event, item, startX = event.clientX, startY = event.clientY) {
    swipe = {
        item,
        pointerId: event.pointerId,
        startX,
        startY,
        base: item === openSwipeItem ? -SWIPE_REVEAL : 0,
        x: 0,
        decided: false,
        horizontal: false
    };
    swipe.x = swipe.base;

    window.addEventListener('pointermove', onSwipeMove);
    window.addEventListener('pointerup', endSwipe);
    window.addEventListener('pointercancel', endSwipe);
}

function onSwipeMove(event) {
    if (!swipe || event.pointerId !== swipe.pointerId) return;
    const dx = event.clientX - swipe.startX;
    const dy = event.clientY - swipe.startY;

    if (!swipe.decided) {
        if (Math.abs(dx) < SWIPE_START && Math.abs(dy) < SWIPE_START) return;
        swipe.decided = true;
        swipe.horizontal = Math.abs(dx) > Math.abs(dy);
        if (swipe.horizontal) clearTimeout(expandTimer);
    }
    if (!swipe.horizontal) return;

    event.preventDefault();
    swipe.x = clamp(swipe.base + dx, -swipe.item.offsetWidth, 0);
    setSwipeOffset(swipe.item, swipe.x, false);
}

function endSwipe(event) {
    if (!swipe || event.pointerId !== swipe.pointerId) return;
    window.removeEventListener('pointermove', onSwipeMove);
    window.removeEventListener('pointerup', endSwipe);
    window.removeEventListener('pointercancel', endSwipe);

    const { item, x, base, horizontal } = swipe;
    swipe = null;

    if (!horizontal) {
        // Tocar o desplazar una fila abierta la cierra
        if (base) closeSwipe(item);
        return;
    }

    suppressClick = true;
    if (event.type === 'pointerup' && x < -item.offsetWidth * SWIPE_DELETE_RATIO) {
        removeWithAnimation(item);
    } else if (x < -SWIPE_REVEAL / 2) {
        setSwipeOffset(item, -SWIPE_REVEAL, true);
        openSwipeItem = item;
    } else {
        closeSwipe(item);
    }
}

// Con una fila abierta, tocar en cualquier otro sitio la cierra sin hacer nada más
document.addEventListener('pointerdown', (event) => {
    suppressClick = false;
    if (!openSwipeItem || event.target.closest('.swipe-delete')) return;
    suppressClick = true;
    if (!openSwipeItem.contains(event.target)) closeSwipe(openSwipeItem);
}, true);

document.addEventListener('click', (event) => {
    if (!suppressClick) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
}, true);

// Eventos

todoForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = taskInput.value.trim();
    if (text === '') return;

    addTask(text, deadlineSelect.value);
    taskInput.value = '';
    renderTasks();
    taskInput.blur();
});

filterControl.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-filter]');
    if (!button) return;

    currentFilter = button.dataset.filter;
    syncFilterButtons();
    renderTasks();
});

listElement.addEventListener('pointerdown', (event) => {
    if (drag || swipe || !event.isPrimary || event.button !== 0) return;

    const handle = event.target.closest('.drag-handle');
    if (handle) {
        if (openSwipeItem) closeSwipe(openSwipeItem);
        startDrag(event, handle.closest('.task-item'), handle);
        return;
    }

    const item = event.target.closest('.task-item');
    if (!item || item.classList.contains('removing')) return;
    if (!event.target.closest('.task-front') || event.target.closest('textarea')) return;
    startSwipe(event, item);
});

listElement.addEventListener('click', (event) => {
    const item = event.target.closest('.task-item');
    if (!item) return;

    const button = event.target.closest('button[data-action]');
    if (button) {
        handleAction(button, item);
        return;
    }

    if (event.target.closest('.task-text')) {
        scheduleExpand(item);
    }
});

listElement.addEventListener('dblclick', (event) => {
    const item = event.target.closest('.task-item');
    if (!item || !event.target.closest('.task-text')) return;

    startEdit(item);
});

// PWA: registrar el service worker (requiere https, como GitHub Pages)
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
}

syncFilterButtons();
renderTasks();
