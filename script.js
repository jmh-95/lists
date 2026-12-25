const $ = id => document.getElementById(id);
const app = $("app"), eraser = $("eraser"), undo = $("undo"), edit = $("edit"), moon = $("moon-button"), phaseName = $("phase-name"), header = $("phase-header"), selector = $("phase-selector"), list = $("checklist"), view = $("viewport"), extent = $("extent"), ghost = $("drag-ghost"), line = $("drop-line");
const backupOverlay = $("backup-overlay"), backupFile = $("backup-file"), importButton = $("import-backup"), exportButton = $("export-backup");
const phases = ["New Moon", "Waxing Crescent", "First Quarter", "Waxing Gibbous", "Full Moon", "Waning Gibbous", "Last Quarter", "Waning Crescent"];
const paths = ["", "M24 3 A21 21 0 0 1 24 45 Q44 24 24 3 Z", "M24 3 A21 21 0 0 1 24 45 Z", "M24 3 A21 21 0 0 1 24 45 Q-5 24 24 3 Z", "", "M24 3 A21 21 0 0 0 24 45 Q53 24 24 3 Z", "M24 3 A21 21 0 0 0 24 45 Z", "M24 3 A21 21 0 0 0 24 45 Q4 24 24 3 Z"];
const icons = { eraser: '<path d="M7 21 2.5 16.5a2 2 0 0 1 0-2.8L13 3.2a2 2 0 0 1 2.8 0l6 6a2 2 0 0 1 0 2.8L13 21Z"/><path d="m7 9 10 10M7 21h15"/>', pencil: '<path d="m15 5 4 4M4 20l4.5-1 12-12a2.8 2.8 0 0 0-4-4l-12 12L4 20Z"/>', save: '<path d="M4 3h13l4 4v14H3V3Z"/><path d="M7 3v6h9V3M7 21V13h10v8"/>', trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>', undo: '<path d="M9 5 3 11l6 6M3 11h11a6 6 0 0 1 0 12" transform="translate(0 -2)"/>' };
const MAX_DEPTH = 8, RELEASE_LENGTH = 64, STORAGE_KEY = "lunar-checklist-v1", HOLD_MS = 450, MOVE_TOLERANCE = 6;
let phase = 0, nextId = 1, editing = false, scale = 1, naming = null, pending = null;
let selection = new Set(), pointers = new Map(), gesture = null, pinch = null, blocked = false, suppressMouse = 0, consumeClick = 0;
let drag = null, ready = null, holdTimer = null, hoverTimer = null, hoverKey = null, dropTarget = null;
let scrollFrame = 0, lastFrame = 0, deletion = null, trees = phases.map(() => []);
let storageWarning = false, storageProtected = false, backupImporting = false;
const make = (name, children = []) => ({ id: nextId++, name, children, completed: false, collapsed: false });
// Permanent storage
function warnStorage(message) { if (storageWarning)
    return; storageWarning = true; alert(message); }
function saveData() { if (storageProtected)
    return false; try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, phase, nextId, trees }));
    return true;
}
catch (error) {
    console.error("Checklist could not be saved.", error);
    warnStorage("Your checklist could not be saved. Changes may be lost when this page closes.");
    return false;
} }
function loadData() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw === null)
            return;
        const data = JSON.parse(raw);
        if (data.version !== 1 || !Array.isArray(data.trees) || data.trees.length !== 8 || !data.trees.every(Array.isArray))
            throw new Error("Invalid checklist data");
        const ids = new Set();
        let highestId = 0;
        function validate(items, depth = 0) { if (items.length && depth > MAX_DEPTH)
            throw new Error("Invalid nesting depth"); return items.map(o => { if (!o || !Number.isSafeInteger(o.id) || o.id < 1 || ids.has(o.id) || typeof o.name !== "string" || !o.name.trim() || !Array.isArray(o.children) || typeof o.completed !== "boolean" || typeof o.collapsed !== "boolean")
            throw new Error("Invalid checklist item"); ids.add(o.id); highestId = Math.max(highestId, o.id); return { id: o.id, name: o.name, children: validate(o.children, depth + 1), completed: o.completed, collapsed: o.collapsed }; }); }
        const restored = data.trees.map(t => validate(t));
        trees = restored;
        phase = Number.isInteger(data.phase) && data.phase >= 0 && data.phase < 8 ? data.phase : 0;
        nextId = Math.max(highestId + 1, Number.isSafeInteger(data.nextId) ? data.nextId : 1);
        syncAll();
    }
    catch (error) {
        console.error("Checklist could not be loaded.", error);
        storageProtected = true;
        warnStorage("Saved checklist data could not be loaded. Automatic saving has been disabled to protect the existing data.");
    }
}
// Appearance
function moonSVG(i, s) { return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" stroke="currentColor" stroke-width="1" fill="' + (i === 4 ? "currentColor" : "none") + '"/><path d="' + paths[i] + '" fill="currentColor"/></svg>'; }
function tool(n) { return '<svg viewBox="0 0 24 24">' + icons[n] + '</svg>'; }
const ctx = document.createElement("canvas").getContext("2d");
function cap(s) { if (!ctx)
    return s * .716; ctx.font = s + "px " + getComputedStyle(list).fontFamily; return ctx.measureText("H").actualBoundingBoxAscent || s * .716; }
function fontPt(d) { return Math.max(2, 18 - d * 2); }
function containerWidth(d) { return 112 * fontPt(d) / 18; }
function containerPadding(d) { return 16 * fontPt(d) / 18; }
function renderHeader() { moon.innerHTML = moonSVG(phase, 40); phaseName.textContent = phases[phase]; moon.setAttribute("aria-expanded", !selector.hidden); eraser.innerHTML = tool(editing ? "trash" : "eraser"); edit.innerHTML = tool(editing ? "save" : "pencil"); undo.innerHTML = tool("undo"); undo.hidden = !editing || !deletion; eraser.setAttribute("aria-label", editing ? "Delete" : "Clear markings"); edit.setAttribute("aria-label", editing ? "Exit edit mode" : "Edit checklist"); app.classList.toggle("editing", editing); dim(); }
function switchPhase(i, carrying = false) { cancel(); if (!carrying) {
    selection.clear();
    ready = null;
} phase = i; if (!carrying)
    scale = 1; selector.hidden = true; renderHeader(); renderSelector(); render(0, 0); if (!carrying)
    saveData(); }
function renderSelector() { selector.replaceChildren(); phases.forEach((n, i) => { const b = document.createElement("button"); b.className = "phase-option" + (i === phase ? " selected" : ""); b.dataset.phase = i; b.innerHTML = moonSVG(i, 32); b.setAttribute("aria-label", n); b.onclick = () => { if (!drag)
    switchPhase(i); }; selector.append(b); }); }
// Checklist data and completion
function state(o) { if (!o.children.length)
    return o.completed ? "complete" : "incomplete"; const a = o.children.map(state); return a.every(s => s === "complete") ? "complete" : a.every(s => s === "incomplete") ? "incomplete" : "partial"; }
function syncCompletion(o) { o.children.forEach(syncCompletion); if (o.children.length)
    o.completed = state(o) === "complete"; }
function syncAll() { trees.forEach(t => t.forEach(syncCompletion)); }
function complete(o, v) { o.completed = v; o.children.forEach(c => complete(c, v)); }
function expand(o) { if (o.children.length) {
    o.collapsed = !o.collapsed;
    render();
    saveData();
} }
function find(id, items = trees[phase], parent = null, depth = 0) { for (let i = 0; i < items.length; i++) {
    const o = items[i];
    if (o.id === id)
        return { o, items, i, parent, depth };
    const r = find(id, o.children, o, depth + 1);
    if (r)
        return r;
} return null; }
function findAnywhere(id) { for (let p = 0; p < trees.length; p++) {
    const r = find(id, trees[p]);
    if (r)
        return { ...r, phase: p };
} return null; }
function family(o) { return [o.id, ...o.children.flatMap(family)]; }
function height(o) { return o.children.length ? 1 + Math.max(...o.children.map(height)) : 0; }
function select(o) { if (selection.has(o.id)) {
    family(o).forEach(id => selection.delete(id));
    let r = find(o.id);
    while (r && r.parent) {
        selection.delete(r.parent.id);
        r = find(r.parent.id);
    }
}
else {
    family(o).forEach(id => selection.add(id));
} render(); }
// Tap gestures and naming
function cancel() { if (pending) {
    clearTimeout(pending.timer);
    pending = null;
} }
function clearHold() { clearTimeout(holdTimer); holdTimer = null; }
function single(a, id) { const o = find(id)?.o; if (!editing) {
    if (o) {
        complete(o, state(o) !== "complete");
        syncAll();
        render();
        saveData();
    }
}
else if (a === "name" && o) {
    beginName(o, false);
} }
function double(a, id) { const r = find(id); if (!editing) {
    if (r)
        expand(r.o);
    return;
} if (a === "name" && r) {
    r.o.collapsed = true;
    const o = make("");
    r.items.splice(r.i + 1, 0, o);
    render();
    beginName(o, true);
}
else if (a === "blank") {
    const o = make("");
    trees[phase].push(o);
    render();
    beginName(o, true);
} }
function tap(a, id) { if (ready !== null) {
    ready = null;
    render();
    return;
} const o = find(id)?.o; if (editing && a === "square") {
    cancel();
    if (o)
        select(o);
    return;
} if (editing && a === "chevron") {
    cancel();
    if (o)
        expand(o);
    return;
} if (!editing && !o)
    return; const now = performance.now(); if (pending && pending.id === id && pending.a === a && now - pending.time <= 280) {
    cancel();
    double(a, id);
    return;
} if (pending) {
    const p = pending;
    cancel();
    single(p.a, p.id);
    if (naming)
        return;
} pending = { a, id, time: now, timer: setTimeout(() => { pending = null; single(a, id); }, 280) }; }
function beginName(o, isNew) { const row = list.querySelector('[data-id="' + o.id + '"]'); if (!row)
    return; const text = row.querySelector(".item-text"), input = document.createElement("input"); input.type = "text"; input.className = "name-input"; input.value = o.name; input.autocomplete = "off"; input.setAttribute("enterkeyhint", "done"); input.setAttribute("aria-label", "Item name"); input.style.width = Math.max(120, text.offsetWidth + 12) + "px"; naming = { o, input, isNew }; text.replaceWith(input); function resize() { if (ctx) {
    ctx.font = getComputedStyle(input).font;
    input.style.width = Math.max(120, ctx.measureText(input.value || " ").width + 18) + "px";
} layout(); } input.addEventListener("input", resize); input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) {
    e.preventDefault();
    finishName();
} }); resize(); input.focus({ preventScroll: true }); if (!isNew)
    input.select(); const r = input.getBoundingClientRect(), v = view.getBoundingClientRect(); if (r.bottom > v.bottom)
    view.scrollTop += r.bottom - v.bottom + 12; if (r.top < v.top)
    view.scrollTop -= v.top - r.top + 12; }
function finishName() { if (!naming)
    return; const { o, input, isNew } = naming; naming = null; const value = input.value.trim(); if (value) {
    o.name = value;
    if (isNew)
        ready = o.id;
}
else if (isNew) {
    const r = find(o.id);
    if (r)
        r.items.splice(r.i, 1);
    selection.delete(o.id);
} input.blur(); syncAll(); render(); saveData(); }
// Rendering
function renderItem(o, d, container, f) { const row = document.createElement("div"); row.className = "item"; row.dataset.id = o.id; row.dataset.depth = d; row.dataset.family = f; const pt = fontPt(d); row.style.fontSize = pt + "pt"; row.style.paddingLeft = d * 20 + "px"; row.style.setProperty("--item-width", containerWidth(d) + "px"); row.style.setProperty("--item-padding", containerPadding(d) + "px"); if (o.children.length)
    row.classList.add("branch"); if (drag && drag.ids.has(o.id))
    row.classList.add("drag-source"); if (ready === o.id)
    row.classList.add("drag-ready"); const hit = document.createElement("span"); hit.className = "item-container"; hit.dataset.action = "name"; const mark = document.createElement("span"); mark.className = "mark"; const symbol = document.createElement("span"), diameter = cap(pt * 4 / 3) * .5; symbol.style.width = diameter + "px"; symbol.style.height = diameter + "px"; if (editing) {
    symbol.className = "edit-square";
    symbol.dataset.action = "square";
    symbol.setAttribute("role", "checkbox");
    symbol.setAttribute("aria-checked", selection.has(o.id));
    if (selection.has(o.id))
        symbol.innerHTML = '<svg viewBox="0 0 12 12"><path d="M1 6l3 3 7-8" fill="none" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
else {
    symbol.className = "circle";
    const s = state(o);
    row.classList.add(s);
    row.setAttribute("role", "checkbox");
    row.setAttribute("aria-checked", s === "partial" ? "mixed" : String(s === "complete"));
    mark.style.setProperty("--circle-radius", diameter / 2 + "px");
} const text = document.createElement("span"); text.className = "item-text"; text.dataset.action = "name"; text.textContent = o.name; mark.append(symbol, text); hit.append(mark); if (editing && o.children.length) {
    const b = document.createElement("button");
    b.className = "chevron";
    b.dataset.action = "chevron";
    b.setAttribute("aria-label", o.collapsed ? "Expand" : "Collapse");
    b.innerHTML = '<svg viewBox="0 0 12 12"><path d="' + (o.collapsed ? "M4 2l4 4-4 4" : "M2 4l4 4 4-4") + '"/></svg>';
    hit.append(b);
} row.append(hit); if (o.children.length)
    row.setAttribute("aria-expanded", !o.collapsed); container.append(row); if (!o.collapsed)
    o.children.forEach(c => renderItem(c, d + 1, container, f)); }
function layout() { list.style.minWidth = view.clientWidth + "px"; list.style.minHeight = view.clientHeight + "px"; list.style.transform = "scale(" + scale + ")"; extent.style.width = Math.ceil(list.offsetWidth * scale) + "px"; extent.style.height = Math.ceil(list.offsetHeight * scale) + "px"; }
function render(x = view.scrollLeft, y = view.scrollTop) { const f = document.createDocumentFragment(); trees[phase].forEach(o => renderItem(o, 0, f, o.id)); list.replaceChildren(f); layout(); view.scrollLeft = x; view.scrollTop = y; dim(); }
function dim() { const first = trees[phase][0]; if (!first) {
    header.classList.remove("dim");
    return;
} const v = view.getBoundingClientRect(); const visible = Array.from(list.querySelectorAll('[data-family="' + first.id + '"] .mark')).some(m => { const r = m.getBoundingClientRect(); return r.bottom > v.top && r.top < v.bottom && r.right > v.left && r.left < v.right; }); header.classList.toggle("dim", !visible); }
// Pinch and pan
function geometry() { const [a, b] = Array.from(pointers.values()); return { distance: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
function beginPinch() { clearHold(); cancel(); gesture = null; blocked = true; pinch = { initial: geometry().distance, active: false }; }
function movePinch() { if (drag)
    return; const g = geometry(), v = view.getBoundingClientRect(), x = g.x - v.left, y = g.y - v.top; if (!pinch.active) {
    if (Math.abs(g.distance - pinch.initial) < 24)
        return;
    pinch.active = true;
    pinch.distance = Math.max(1, g.distance);
    pinch.scale = scale;
    pinch.x = (view.scrollLeft + x) / scale;
    pinch.y = (view.scrollTop + y) / scale;
    return;
} scale = Math.min(8, Math.max(1, pinch.scale * Math.pow(Math.max(.01, g.distance / pinch.distance), .65))); layout(); view.scrollLeft = pinch.x * scale - x; view.scrollTop = pinch.y * scale - y; dim(); }
// Deletion and undo
function selectedRoots(items, result = []) { for (const o of items) {
    if (selection.has(o.id))
        result.push(o);
    else
        selectedRoots(o.children, result);
} return result; }
function deletionEntry(o, source, originalCollapse = null) { const r = find(o.id, trees[source]); if (!r)
    return null; return { item: o, parentId: r.parent?.id ?? null, index: r.i, phase: source, beforeId: r.items[r.i - 1]?.id ?? null, afterId: r.items[r.i + 1]?.id ?? null, collapsed: originalCollapse?.get(o.id) ?? o.collapsed }; }
function deleteRoots(roots, source, originalCollapse = null) { if (!roots.length)
    return false; syncAll(); const entries = roots.map(o => deletionEntry(o, source, originalCollapse)).filter(Boolean); if (entries.length !== roots.length)
    return false; deletion = { entries, phase: source }; entries.forEach(entry => { const r = find(entry.item.id, trees[source]); if (r)
    r.items.splice(r.i, 1); family(entry.item).forEach(id => selection.delete(id)); }); ready = null; syncAll(); return true; }
function deleteEverything() { if (!editing || drag || naming)
    return; cancel(); if (!confirm("Delete everything?"))
    return; syncAll(); const entries = trees.flatMap((items, p) => items.map(o => deletionEntry(o, p))); if (!entries.length)
    return; deletion = { entries, phase }; trees = phases.map(() => []); selection.clear(); ready = null; renderHeader(); render(); saveData(); }
function restoreDeletion() { if (!editing || !deletion || drag)
    return; cancel(); ready = null; const record = deletion, entries = record.entries.slice().sort((a, b) => a.index - b.index); let restoredPhase = record.phase; for (const entry of entries) {
    const parent = entry.parentId === null ? null : findAnywhere(entry.parentId);
    if (parent && parent.depth + 1 + height(entry.item) > MAX_DEPTH) {
        alert("Undo is unavailable at the original nesting depth. Move the original parent to a shallower level and try again.");
        return;
    }
} for (const entry of entries) {
    const parent = entry.parentId === null ? null : findAnywhere(entry.parentId);
    const destination = parent ? parent.o.children : trees[entry.phase];
    if (parent)
        restoredPhase = parent.phase;
    let index = entry.index;
    const after = destination.findIndex(o => o.id === entry.afterId), before = destination.findIndex(o => o.id === entry.beforeId);
    if (after >= 0)
        index = after;
    else if (before >= 0)
        index = before + 1;
    entry.item.collapsed = entry.collapsed;
    destination.splice(Math.min(index, destination.length), 0, entry.item);
    if (parent)
        parent.o.collapsed = false;
} deletion = null; selection.clear(); syncAll(); if (phase !== restoredPhase) {
    phase = restoredPhase;
    scale = 1;
    selector.hidden = true;
    renderHeader();
    renderSelector();
    render(0, 0);
}
else {
    renderHeader();
    render();
} saveData(); }
function tapDelete() { if (drag || naming)
    return; cancel(); if (!editing) {
    if (!confirm("Erase all markings?"))
        return;
    trees.forEach(t => t.forEach(o => complete(o, false)));
    render();
    saveData();
    return;
} const roots = selectedRoots(trees[phase]); if (roots.length) {
    if (!confirm("Delete selected item(s)?"))
        return;
    if (deleteRoots(roots, phase)) {
        renderHeader();
        render();
        saveData();
    }
}
else {
    if (!trees[phase].length)
        return;
    if (!confirm("Delete everything on this page?"))
        return;
    if (deleteRoots(trees[phase].slice(), phase)) {
        renderHeader();
        render();
        saveData();
    }
} }
// Dragging
function startDrag(id, x, y, forceSingle = false) { if (!editing || drag)
    return; const r = find(id); if (!r)
    return; cancel(); clearHold(); const roots = !forceSingle && selection.has(id) ? selectedRoots(trees[phase]) : [r.o]; const ids = new Set(roots.flatMap(family)); const metrics = roots.map(o => { const loc = find(o.id), d = loc.depth, pt = fontPt(d), size = pt * 4 / 3; const row = list.querySelector('[data-id="' + o.id + '"] .item-container'); let width = containerWidth(d); if (row) {
    width = row.getBoundingClientRect().width / scale;
}
else if (ctx) {
    ctx.font = size + "px " + getComputedStyle(list).fontFamily;
    width = Math.max(width, ctx.measureText(o.name).width + cap(size) * .5 + 10 + containerPadding(d) + (o.children.length ? 21 : 0));
} return { size: size * scale, width: width * scale, height: 38 * scale, left: (cap(size) * .5 + 10) * scale }; }); drag = { roots, ids, source: phase, sourceScale: scale, sourceX: view.scrollLeft, sourceY: view.scrollTop, selection: new Set(selection), originalCollapse: new Map(roots.map(o => [o.id, o.collapsed])), handleLength: Math.max(0, view.clientWidth - 16 - MAX_DEPTH * 20 - 20), x, y, width: Math.max(...metrics.map(m => m.width)), height: Math.max(...roots.map(height)) }; ready = null; roots.forEach(o => { if (o.children.length)
    o.collapsed = true; }); ghost.replaceChildren(); ghost.classList.remove("deleting"); ghost.style.width = drag.width + "px"; roots.forEach((o, i) => { const m = metrics[i], label = document.createElement("div"); label.className = "ghost-item"; label.textContent = o.name; label.style.fontSize = m.size + "px"; label.style.width = m.width + "px"; label.style.height = m.height + "px"; label.style.paddingLeft = m.left + "px"; ghost.append(label); }); ghost.hidden = false; app.classList.add("dragging"); render(); updateDrag(x, y); lastFrame = performance.now(); scrollFrame = requestAnimationFrame(edgeScroll); }
function clearTarget() { dropTarget = null; line.hidden = true; eraser.classList.remove("drag-hover"); ghost.classList.remove("deleting"); list.querySelectorAll(".drop-parent").forEach(r => r.classList.remove("drop-parent")); }
function clearHover() { clearTimeout(hoverTimer); hoverTimer = null; hoverKey = null; selector.querySelectorAll(".drag-hover").forEach(b => b.classList.remove("drag-hover")); }
function hover(key, callback, delay = 650) { if (hoverKey === key)
    return; clearHover(); hoverKey = key; hoverTimer = setTimeout(() => { hoverTimer = null; if (drag && hoverKey === key)
    callback(); }, delay); }
function releaseGeometry(fingerX, fingerY) { const left = fingerX - drag.width; return { left, right: left + RELEASE_LENGTH, mid: left + RELEASE_LENGTH / 2, y: fingerY }; }
function intersects(el, release) { const r = el.getBoundingClientRect(); return release.y >= r.top && release.y <= r.bottom && release.right >= r.left && release.left <= r.right; }
function nearestTarget(elements, release) { return Array.from(elements).filter(el => intersects(el, release)).sort((a, b) => { const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect(); return Math.abs((ar.left + ar.right) / 2 - release.mid) - Math.abs((br.left + br.right) / 2 - release.mid); })[0] || null; }
function validDepth(depth) { return depth >= 0 && depth + drag.height <= MAX_DEPTH; }
function showLine(x, y) {
    const v = view.getBoundingClientRect();
    const left = Math.max(v.left, x), right = Math.min(v.right, x + drag.handleLength);
    if (y < v.top || y > v.bottom || right <= left) return;
    line.style.left = left + "px";
    line.style.top = y + "px";
    line.style.width = (right - left) + "px";
    line.hidden = false;
}
function makeBoundaryTarget(rows, boundary, x) { const prev = rows[boundary - 1] || null, next = rows[boundary] || null, candidates = []; function add(parentId, index, depth) { if (!validDepth(depth))
    return; if (parentId !== null && drag.ids.has(parentId))
    return; candidates.push({ parentId, index, depth, phase }); } if (next) {
    const r = find(Number(next.dataset.id));
    if (r)
        add(r.parent?.id ?? null, r.i, r.depth);
} if (prev) {
    let r = find(Number(prev.dataset.id));
    if (r) {
        if (!r.o.collapsed && r.o.children.length && next && Number(next.dataset.depth) > r.depth)
            add(r.o.id, 0, r.depth + 1);
        while (r) {
            const after = r.items[r.i + 1], nextId = next ? Number(next.dataset.id) : null;
            if (after) {
                if (after.id === nextId)
                    add(r.parent?.id ?? null, r.i + 1, r.depth);
                break;
            }
            add(r.parent?.id ?? null, r.i + 1, r.depth);
            if (!r.parent)
                break;
            r = find(r.parent.id);
        }
    }
} if (!rows.length)
    add(null, 0, 0); if (!candidates.length)
    return null; {
    const rect = list.getBoundingClientRect();
    const desired = (x - drag.handleLength - rect.left - 16 * scale) / (20 * scale);
    candidates.sort((a, b) => Math.abs(a.depth - desired) - Math.abs(b.depth - desired));
    return candidates[0];
} }
function updateDrag(fingerX, fingerY) { if (!drag)
    return; drag.x = fingerX; drag.y = fingerY; ghost.style.left = fingerX + "px"; ghost.style.transform = "translate(-100%,-50%)"; ghost.style.top = fingerY + "px"; const release = releaseGeometry(fingerX, fingerY), x = release.mid, y = release.y; clearTarget(); const tools = [eraser, moon]; if (!selector.hidden)
    tools.push(...selector.querySelectorAll(".phase-option")); const targetTool = nearestTarget(tools, release); if (editing && targetTool === eraser) {
    clearHover();
    eraser.classList.add("drag-hover");
    ghost.classList.add("deleting");
    dropTarget = { trash: true };
    return;
} if (targetTool === moon) {
    hover("moon", () => { selector.hidden = false; moon.setAttribute("aria-expanded", "true"); layout(); }, 500);
    return;
} if (targetTool?.classList.contains("phase-option")) {
    const i = Number(targetTool.dataset.phase);
    hover("phase-" + i, () => { switchPhase(i, true); clearHover(); updateDrag(drag.x, drag.y); }, 650);
    targetTool.classList.add("drag-hover");
    dropTarget = { phase: i, parentId: null, index: trees[i].length, depth: 0, directPhase: true };
    return;
} const releaseInView = intersects(view, release); const viewportRect = view.getBoundingClientRect(); const fingerInView = fingerX >= viewportRect.left && fingerX <= viewportRect.right && y >= viewportRect.top && y <= viewportRect.bottom; if (!releaseInView && !fingerInView) {
    clearHover();
    return;
} const rows = Array.from(list.querySelectorAll(".item")); let boundary = rows.length, over = null; for (let i = 0; i < rows.length; i++) {
    const r = rows[i].getBoundingClientRect();
    if (y < r.top) {
        boundary = i;
        break;
    }
    if (y <= r.bottom) {
        const fraction = (y - r.top) / Math.max(1, r.height);
        if (fraction < .25)
            boundary = i;
        else if (fraction > .75)
            boundary = i + 1;
        else
            over = rows[i];
        break;
    }
} if (over) {
    if (!releaseInView && !fingerInView) { clearHover(); return; }
    const id = Number(over.dataset.id), r = find(id);
    if (!r || drag.ids.has(id)) {
        clearHover();
        return;
    }
    if (validDepth(r.depth + 1)) {
        dropTarget = { phase, parentId: id, index: r.o.children.length, depth: r.depth + 1 };
        over.classList.add("drop-parent");
        if (r.o.children.length) {
            hover("parent-" + id, () => { r.o.collapsed = !r.o.collapsed; render(); updateDrag(drag.x, drag.y); }, 750);
        }
        else
            clearHover();
    }
    else
        clearHover();
    return;
} clearHover(); const target = makeBoundaryTarget(rows, boundary, fingerX); if (!target)
    return; dropTarget = target; const rect = list.getBoundingClientRect(); const lineY = rows[boundary] ? rows[boundary].getBoundingClientRect().top : rows.length ? rows[rows.length - 1].getBoundingClientRect().bottom : rect.top + 8 * scale; showLine(rect.left + (16 + target.depth * 20) * scale, lineY); ghost.style.transform = "translate(-25%,-50%)"; }
function edgeSpeed(distance) { if (distance >= 42)
    return 0; return 65 + 155 * (1 - Math.max(0, distance) / 42); }
function edgeScroll(now) { if (!drag)
    return; const dt = Math.min(.05, (now - lastFrame) / 1000); lastFrame = now; const v = view.getBoundingClientRect(), { x, y } = drag; let dx = 0, dy = 0; if (x >= v.left && x <= v.right && y >= v.top && y <= v.bottom) {
    if (x - v.left < 42)
        dx = -edgeSpeed(x - v.left);
    else if (v.right - x < 42)
        dx = edgeSpeed(v.right - x);
    if (y - v.top < 42)
        dy = -edgeSpeed(y - v.top);
    else if (v.bottom - y < 42)
        dy = edgeSpeed(v.bottom - y);
} const sx = view.scrollLeft, sy = view.scrollTop; view.scrollLeft += dx * dt; view.scrollTop += dy * dt; if (sx !== view.scrollLeft || sy !== view.scrollTop) {
    dim();
    updateDrag(x, y);
} scrollFrame = requestAnimationFrame(edgeScroll); }
function finishDrag(commit) { if (!drag)
    return; const d = drag, t = dropTarget; let moved = false, deleted = false; if (commit && t?.trash) {
    deleted = deleteRoots(d.roots, d.source, d.originalCollapse);
}
else if (commit && t && (t.phase === phase || t.directPhase) && validDepth(t.depth)) {
    const parent = t.parentId === null ? null : find(t.parentId, trees[t.phase])?.o;
    if (t.parentId === null || (parent && !d.ids.has(parent.id))) {
        const destination = parent ? parent.children : trees[t.phase], locations = d.roots.map(o => find(o.id, trees[d.source]));
        if (locations.every(Boolean)) {
            let index = t.index;
            locations.forEach(r => { if (r.items === destination && r.i < t.index)
                index--; });
            syncAll();
            d.roots.forEach(o => { const r = find(o.id, trees[d.source]); if (r)
                r.items.splice(r.i, 1); });
            destination.splice(Math.max(0, index), 0, ...d.roots);
            if (parent)
                parent.collapsed = false;
            syncAll();
            phase = t.phase;
            moved = true;
        }
    }
} cancelAnimationFrame(scrollFrame); clearHover(); clearTarget(); ghost.hidden = true; app.classList.remove("dragging"); drag = null; selector.hidden = true; if (deleted) {
    selection = new Set([...d.selection].filter(id => find(id)));
    renderHeader();
    renderSelector();
    render();
}
else if (moved) {
    selection = new Set([...d.selection].filter(id => find(id)));
    if (t.directPhase)
        scale = 1;
    renderHeader();
    renderSelector();
    if (t.directPhase)
        render(0, 0);
    else
        render();
}
else {
    phase = d.source;
    scale = d.sourceScale;
    selection = d.selection;
    renderHeader();
    renderSelector();
    render(d.sourceX, d.sourceY);
} saveData(); }
// Checklist gesture handling
document.addEventListener("pointerdown", e => { if (naming && e.target !== naming.input) {
    e.preventDefault();
    e.stopImmediatePropagation();
    finishName();
    consumeClick = performance.now() + 500;
    return;
} consumeClick = 0; }, true);
document.addEventListener("click", e => { if (performance.now() < consumeClick || drag) {
    e.preventDefault();
    e.stopImmediatePropagation();
} }, true);
view.addEventListener("pointerdown", e => { if (naming || drag)
    return; if (e.pointerType === "mouse" && (e.button !== 0 || performance.now() < suppressMouse))
    return; e.preventDefault(); view.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pointers.size === 1) {
    blocked = false;
    const row = e.target.closest(".item"), target = e.target.closest("[data-action]"), hit = e.target.closest(".item-container");
    gesture = { x: e.clientX, y: e.clientY, sx: view.scrollLeft, sy: view.scrollTop, id: row && hit ? Number(row.dataset.id) : null, a: row && hit ? (editing ? target?.dataset.action || "name" : "item") : "blank", moved: false, time: performance.now(), pointer: e.pointerId };
    if (editing && ready === null && gesture.a === "name") {
        const g = gesture;
        holdTimer = setTimeout(() => { if (gesture === g && !g.moved && pointers.size === 1)
            startDrag(g.id, g.x, g.y); }, HOLD_MS);
    }
}
else if (pointers.size === 2) {
    beginPinch();
}
else {
    clearHold();
    cancel();
    gesture = null;
    pinch = null;
    blocked = true;
} });
view.addEventListener("pointermove", e => { if (!pointers.has(e.pointerId))
    return; e.preventDefault(); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (drag) {
    if (gesture && e.pointerId === gesture.pointer)
        updateDrag(e.clientX, e.clientY);
    return;
} if (pointers.size === 2 && pinch) {
    movePinch();
    return;
} if (blocked || !gesture || pointers.size !== 1)
    return; const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y; if (Math.hypot(dx, dy) > MOVE_TOLERANCE && !gesture.moved) {
    gesture.moved = true;
    clearHold();
    cancel();
    if (editing && ready !== null) {
        startDrag(ready, e.clientX, e.clientY, true);
        return;
    }
} if (gesture.moved) {
    view.scrollLeft = gesture.sx - dx;
    view.scrollTop = gesture.sy - dy;
    dim();
} });
function finishPointer(e, cancelled) { if (!pointers.has(e.pointerId))
    return; clearHold(); const p = gesture, b = blocked; pointers.delete(e.pointerId); if (e.pointerType !== "mouse")
    suppressMouse = performance.now() + 350; if (drag) {
    if (p && e.pointerId === p.pointer) {
        if (!cancelled)
            updateDrag(e.clientX, e.clientY);
        finishDrag(!cancelled);
        gesture = null;
        blocked = pointers.size > 0;
        consumeClick = performance.now() + 500;
    }
    return;
} if (pinch) {
    pinch = null;
    blocked = true;
    gesture = null;
} if (!pointers.size) {
    gesture = null;
    blocked = false;
    if (!cancelled && !b && p && !p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= MOVE_TOLERANCE) {
        if (ready !== null) {
            ready = null;
            render();
        }
        else if (p.a !== "none" && performance.now() - p.time < 500) {
            tap(p.a, p.id);
        }
    }
} dim(); }
view.addEventListener("pointerup", e => finishPointer(e, false));
view.addEventListener("pointercancel", e => finishPointer(e, true));
view.addEventListener("lostpointercapture", e => finishPointer(e, true));
view.addEventListener("scroll", dim, { passive: true });
view.addEventListener("contextmenu", e => { if (!naming)
    e.preventDefault(); });
// Backup and restoration
function openBackupMenu() { if (drag || naming || backupImporting)
    return; cancel(); window.getSelection()?.removeAllRanges(); backupOverlay.hidden = false; }
function closeBackupMenu() { backupOverlay.hidden = true; }
function backupStructure(items) { return items.map(o => ({ name: o.name, children: backupStructure(o.children) })); }
function exportBackup() { if (drag || naming || backupImporting)
    return; const data = { format: "lunar-checklist-backup", version: 1, trees: trees.map(backupStructure) }; const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }); const url = URL.createObjectURL(blob), link = document.createElement("a"); link.href = url; link.download = "lunar-checklist-backup.json"; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); closeBackupMenu(); }
function validateBackup(data) { if (!data || data.format !== "lunar-checklist-backup" || data.version !== 1 || !Array.isArray(data.trees) || data.trees.length !== 8 || !data.trees.every(Array.isArray))
    throw new Error("Invalid backup format"); let importedNextId = 1; function restoreItems(items, depth = 0) { if (!Array.isArray(items))
    throw new Error("Invalid item list"); if (items.length && depth > MAX_DEPTH)
    throw new Error("Invalid nesting depth"); return items.map(o => { if (!o || typeof o.name !== "string" || !o.name.trim() || !Array.isArray(o.children))
    throw new Error("Invalid checklist item"); const id = importedNextId++, children = restoreItems(o.children, depth + 1); return { id, name: o.name, children, completed: false, collapsed: children.length > 0 }; }); } return { trees: data.trees.map(items => restoreItems(items)), nextId: importedNextId }; }
async function importBackup(file) { if (!file || backupImporting || drag || naming)
    return; backupImporting = true; closeBackupMenu(); let restored; try {
    restored = validateBackup(JSON.parse(await file.text()));
}
catch (error) {
    console.error("Invalid backup file.", error);
    alert("Invalid backup file.");
    backupImporting = false;
    return;
} if (drag || naming || pointers.size) {
    backupImporting = false;
    alert("Finish the current action and try again.");
    return;
} if (!confirm("Replace all existing data?")) {
    backupImporting = false;
    return;
} cancel(); clearHold(); const replacement = { version: 1, phase, nextId: restored.nextId, trees: restored.trees }; try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(replacement));
}
catch (error) {
    console.error("Import could not be saved.", error);
    alert("The backup could not be saved. Existing data has not been replaced.");
    backupImporting = false;
    return;
} trees = restored.trees; nextId = restored.nextId; storageProtected = false; storageWarning = false; selection.clear(); ready = null; deletion = null; scale = 1; selector.hidden = true; syncAll(); renderHeader(); renderSelector(); render(0, 0); backupImporting = false; }
backupOverlay.addEventListener("click", e => { if (e.target === backupOverlay)
    closeBackupMenu(); });
backupOverlay.addEventListener("contextmenu", e => e.preventDefault());
document.addEventListener("selectstart", e => { if (!backupOverlay.hidden || e.target.closest?.("#edit,#eraser"))
    e.preventDefault(); }, true);
document.addEventListener("keydown", e => { if (e.key === "Escape")
    closeBackupMenu(); });
exportButton.onclick = exportBackup;
importButton.onclick = () => { if (backupImporting || drag || naming)
    return; closeBackupMenu(); backupFile.value = ""; backupFile.click(); };
backupFile.addEventListener("change", () => { const file = backupFile.files[0]; backupFile.value = ""; if (file)
    importBackup(file); });
function containsFiles(e) { return Array.from(e.dataTransfer?.types || []).includes("Files"); }
document.addEventListener("dragenter", e => { if (!containsFiles(e))
    return; e.preventDefault(); if (!drag && !naming && !backupImporting)
    document.body.classList.add("file-hover"); });
document.addEventListener("dragover", e => { if (!containsFiles(e))
    return; e.preventDefault(); e.dataTransfer.dropEffect = drag || naming || backupImporting ? "none" : "copy"; });
document.addEventListener("dragleave", e => { if (!e.relatedTarget)
    document.body.classList.remove("file-hover"); });
document.addEventListener("drop", e => { document.body.classList.remove("file-hover"); if (!containsFiles(e))
    return; e.preventDefault(); if (drag || naming || backupImporting)
    return; const files = e.dataTransfer.files; if (files.length !== 1) {
    alert("Select one backup file.");
    return;
} importBackup(files[0]); });
// Header controls: one immediate long-press implementation for both tools.
function bindHeaderPress(button, onTap, onHold, canHold) {
    let press = null, timer = null, suppressClick = false;
    function clear() { clearTimeout(timer); timer = null; press = null; }
    button.addEventListener("pointerdown", e => { clear(); suppressClick = false; if (e.button !== 0 || drag || naming || !canHold())
        return; press = { id: e.pointerId, x: e.clientX, y: e.clientY }; button.setPointerCapture(e.pointerId); timer = setTimeout(() => { timer = null; suppressClick = true; onHold(); }, HOLD_MS); });
    button.addEventListener("pointermove", e => { if (press && press.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_TOLERANCE)
        clear(); });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
        button.addEventListener(event, e => { if (press && press.id === e.pointerId)
            clear(); });
    button.addEventListener("contextmenu", e => e.preventDefault());
    button.onclick = e => { if (suppressClick) {
        suppressClick = false;
        return;
    } onTap(e); };
    window.addEventListener("blur", clear);
}
function toggleEditing() { if (drag || !backupOverlay.hidden || backupImporting)
    return; cancel(); ready = null; editing = !editing; selection.clear(); if (!editing)
    deletion = null; renderHeader(); render(); saveData(); }
bindHeaderPress(edit, toggleEditing, openBackupMenu, () => !backupImporting);
bindHeaderPress(eraser, tapDelete, deleteEverything, () => editing);
undo.onclick = restoreDeletion;
moon.onclick = () => { if (drag)
    return; cancel(); ready = null; const x = view.scrollLeft, y = view.scrollTop; selector.hidden = !selector.hidden; moon.setAttribute("aria-expanded", !selector.hidden); render(x, y); };
// Lifecycle
window.addEventListener("resize", () => { layout(); dim(); });
window.addEventListener("blur", () => document.body.classList.remove("file-hover"));
function saveBeforeLeaving() { if (drag || naming)
    return; if (pending) {
    const p = pending;
    cancel();
    if (!editing && p.a === "item") {
        const o = find(p.id)?.o;
        if (o) {
            complete(o, state(o) !== "complete");
            syncAll();
        }
    }
} saveData(); }
window.addEventListener("pagehide", saveBeforeLeaving);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden")
    saveBeforeLeaving(); });
// Initialization
loadData();
renderHeader();
renderSelector();
render(0, 0);
saveData();
