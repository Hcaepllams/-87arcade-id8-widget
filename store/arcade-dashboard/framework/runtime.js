'use strict';
// Vehicle widget rendering and cluster IPC.
const path = require('path');
const ipc = require('./telemetry-ipc');
const { appState } = require('./state');
const { powerSleeping } = require('./lifecycle');

const SWEEP_MS = 1200;
const SWEEP_FRAME_MS = 35;
const UPLOAD_BYTES_PER_SECOND = 5500 * 1024;
const MAX_DIRTY = 16; // ClusterRender sends a whole image past this many rectangles.

function createUploadBudget(send, clock) {
    const recent = [];
    let bytesInWindow = 0, until = 0;
    return {
        protectThrough(at) { until = Math.max(until, at); },
        send(ref, rects, pixels) {
            const now = clock();
            while (recent.length && recent[0].at <= now - 1000) bytesInWindow -= recent.shift().bytes;
            const bytes = pixels.length + 19 + (rects ? rects.length * 8 : 0);
            if (now < until && bytesInWindow + bytes >= UPLOAD_BYTES_PER_SECOND) return false;
            if (!send(ref, rects, pixels)) return false;
            recent.push({at: now, bytes});
            bytesInWindow += bytes;
            return true;
        }
    };
}

function createIgnitionDetector() {
    let observedRunning = false, armed = false, stoppedAt = null, wasCranking = false, wasRunning = false;
    return ({rpm, combustion}, now) => {
        const cranking = combustion === 1, running = rpm >= 350;
        const edge = cranking && !wasCranking || running && !wasRunning;
        const qualifiedStop = armed || stoppedAt !== null && (!observedRunning || now - stoppedAt >= 3000);
        const ignition = edge && (qualifiedStop || cranking && !observedRunning);
        armed = qualifiedStop && !cranking && !running;
        if (!cranking && !ignition && (rpm === 0 || combustion === 0)) {
            if (stoppedAt === null) stoppedAt = now;
        } else stoppedAt = null;
        if (cranking || running || combustion === 2) observedRunning = true;
        wasCranking = cranking;
        wasRunning = running;
        return ignition;
    };
}

function bounds(a, b) {
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return {x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y};
}

const TILE = 24;

// Split the tight bounds of changed tiles where a cut saves the most RGBA bytes.
function dirtyRegions(pixels, prevPixels, w, h) {
    const next = new Uint32Array(pixels.buffer, pixels.byteOffset, w * h);
    const previous = new Uint32Array(prevPixels.buffer, prevPixels.byteOffset, w * h);
    const rowBytes = w * 4, changed = new Uint8Array(h);
    for (let row = 0, offset = 0; row < h; row++, offset += rowBytes) {
        changed[row] = pixels.compare(prevPixels, offset, offset + rowBytes, offset, offset + rowBytes) !== 0;
    }
    const tiles = [];
    for (let y = 0; y < h; y += TILE) for (let x = 0; x < w; x += TILE) {
        const endX = Math.min(w, x + TILE), endY = Math.min(h, y + TILE);
        let left = endX, top = endY, right = x, bottom = y;
        for (let row = y, offset = y * w; row < endY; row++, offset += w) {
            if (!changed[row]) continue;
            let first = x;
            while (first < endX && next[offset + first] === previous[offset + first]) first++;
            if (first === endX) continue;
            let last = endX - 1;
            while (last > first && next[offset + last] === previous[offset + last]) last--;
            left = Math.min(left, first);
            top = Math.min(top, row);
            right = Math.max(right, last + 1);
            bottom = row + 1;
        }
        if (right > left) tiles.push({x: left, y: top, w: right - left, h: bottom - top});
    }

    const area = r => r.w * r.h;
    const extend = (a, b) => a && b ? bounds(a, b) : a || b;
    function region(tiles) {
        const box = tiles.reduce(extend);
        let benefit = 8, axis, cut;
        for (const key of ['x', 'y']) {
            const strips = [];
            const first = Math.floor(box[key] / TILE);
            const last = Math.floor((box[key] + box[key === 'x' ? 'w' : 'h'] - 1) / TILE);
            for (const tile of tiles) {
                const strip = Math.floor(tile[key] / TILE) - first;
                strips[strip] = extend(strips[strip], tile);
            }
            const tails = [];
            for (let i = last - first; i >= 0; i--) tails[i] = extend(strips[i], tails[i + 1]);
            let head;
            for (let i = 0; i < last - first; i++) {
                head = extend(head, strips[i]);
                if (!strips[i] || !tails[i + 1]) continue;
                const saves = area(box) - area(head) - area(tails[i + 1]);
                if (saves > benefit) {
                    benefit = saves;
                    axis = key;
                    cut = (first + i + 1) * TILE;
                }
            }
        }
        return {box, tiles, benefit, axis, cut};
    }
    const regions = [region(tiles)];
    while (regions.length < MAX_DIRTY) {
        let best = 0;
        for (let i = 1; i < regions.length; i++) if (regions[i].benefit > regions[best].benefit) best = i;
        const {tiles, axis, cut} = regions[best];
        if (!axis) break;
        regions.splice(best, 1, region(tiles.filter(tile => tile[axis] < cut)), region(tiles.filter(tile => tile[axis] >= cut)));
    }
    return regions.map(region => region.box);
}

function uploadFrame(layer, sendPixels) {
    const { canvas, prevPixels, ref } = layer;
    const { w, d } = canvas;
    const top = layer.transparentTop || 0, h = canvas.h - top;
    const pixels = Buffer.from(d.buffer, d.byteOffset + top * w * 4, w * h * 4);
    if (!prevPixels) {
        if (!sendPixels(ref, null, pixels)) return false;
        layer.prevPixels = Buffer.from(pixels);
        return true;
    }
    if (pixels.equals(prevPixels)) return true;

    const rects = dirtyRegions(pixels, prevPixels, w, h);
    const dirtyBytes = rects.reduce((sum, rect) => sum + rect.w * rect.h * 4, 0);
    if (dirtyBytes + rects.length * 8 >= pixels.length) {
        if (!sendPixels(ref, null, pixels)) return false;
        pixels.copy(prevPixels);
        return true;
    }
    const patch = Buffer.allocUnsafe(dirtyBytes);
    let dest = 0;
    for (const rect of rects) {
        const rowBytes = rect.w * 4;
        for (let y = rect.y; y < rect.y + rect.h; y++) {
            const offset = (y * w + rect.x) * 4;
            pixels.copy(patch, dest, offset, offset + rowBytes);
            dest += rowBytes;
        }
    }
    if (!sendPixels(ref, rects, patch)) return false;
    pixels.copy(prevPixels);
    return true;
}

function backdropSpec(plugin, config, mode) {
    if (plugin.backdropSpec) return plugin.backdropSpec(config, mode);
    const size = plugin.backdropSize && plugin.backdropSize(config);
    return size && {x: 0, y: 0, w: 2240, h: 896, iw: size.w, ih: size.h};
}

function reuseBackdrop(cr, layer, spec, theme) {
    if (!layer || !spec || layer.theme !== theme || layer.spec.iw !== spec.iw || layer.spec.ih !== spec.ih) return false;
    const {x, y, w, h} = spec;
    if (x !== layer.spec.x || y !== layer.spec.y || w !== layer.spec.w || h !== layer.spec.h) {
        cr.set(layer.ref, {x, y, w, h});
        layer.spec = spec;
        layer.cutout = undefined;
    }
    return true;
}

function sweepDelay(bytes) {
    return bytes > 512 * 1024 ? Math.max(320, Math.min(950, Math.ceil(bytes / (4000 * 1024) * 1000) + 120)) : 0;
}

// The clean texture stays resident. A slot transition changes only its covered texels.
function updateBackdrop(layer, hole, send) {
    const key = JSON.stringify(hole);
    if (layer.cutout === key) return true;
    const {canvas, clean} = layer;
    canvas.d.set(clean);
    if (hole) {
        const rect = layer.spec || {x: 0, y: 0, w: 2240, h: 896};
        const sx = canvas.w / rect.w, sy = canvas.h / rect.h;
        const x = Math.max(0, Math.floor((hole.x - rect.x) * sx));
        const y = Math.max(0, Math.floor((hole.y - rect.y) * sy));
        const right = Math.min(canvas.w, Math.ceil((hole.x + hole.w - rect.x) * sx));
        const bottom = Math.min(canvas.h, Math.ceil((hole.y + hole.h - rect.y) * sy));
        for (let row = y; right > x && row < bottom; row++)
            canvas.d.fill(0, (row * canvas.w + x) * 4, (row * canvas.w + right) * 4);
    }
    if (!uploadFrame(layer, send)) return false;
    layer.cutout = key;
    return true;
}

function carplayFeed(target, closeWindow, redraw) {
    const net = require('net');
    const socketPath = process.env.CARPLAY_FEED_SOCK || '/var/opt/id8-widgets/state/carplay-feed.sock';
    let socket, retry, connected = false, delay = 1000;
    let revision = 0, layout = {visible: false, mode: null, introActive: false, rect: null}, ready = false;

    function reset() {
        ready = false;
        closeWindow();
    }
    function publish() {
        if (connected) socket.write(JSON.stringify(Object.assign({type: 'layout', revision, target}, layout)) + '\n');
    }
    function connect() {
        const client = socket = net.createConnection(socketPath);
        let input = '';
        client.setEncoding('utf8');
        client.on('connect', () => {
            connected = true;
            delay = 1000;
            revision++;
            reset();
            publish();
        });
        client.on('data', chunk => {
            if (!connected || socket !== client) return;
            input += chunk;
            let end;
            while ((end = input.indexOf('\n')) >= 0) {
                const line = input.slice(0, end);
                input = input.slice(end + 1);
                let message;
                try { message = JSON.parse(line); } catch (e) { continue; }
                if (!message || message.type !== 'state' || message.revision !== revision) continue;
                if (message.state === 'ready' && layout.rect && !layout.introActive) {
                    if (!ready) {
                        ready = true;
                        redraw();
                    }
                } else if (message.state === 'offline' || message.state === 'waiting') {
                    reset();
                }
            }
        });
        client.on('error', () => client.destroy());
        client.on('close', () => {
            if (socket !== client) return;
            connected = false;
            reset();
            retry = setTimeout(connect, delay);
            delay = Math.min(delay + 1000, 3000);
        });
    }
    connect();
    return {
        update(next) {
            if (JSON.stringify(next) !== JSON.stringify(layout)) {
                layout = next;
                revision++;
                reset();
                publish();
            }
            return ready;
        },
        stop() {
            clearTimeout(retry);
            const client = socket;
            socket = null;
            client.destroy();
        }
    };
}

function run(directory, target) {
    const manifest = require(path.join(directory, 'app.json'));
    const plugin = require(path.join(directory, manifest.vehicle));
    const managedSettings = manifest.preferences && typeof process.send === 'function';
    const kit = process.env.CLUB_KIT || path.join(directory, 'source/javascript/kit');
    const { Canvas } = require(path.join(kit, 'canvas'));
    const { ClusterRender } = require('/var/opt/cluster-render/current/cluster_render_client');
    const render = plugin.render;
    const layouts = {
        road: { x: 590, y: 176, w: 1040, h: 608 },
        sport: { x: 690, y: 198, w: 840, h: 528 }
    };
    const telemetryMs = () => ipc.nowUs() / 1000;
    const data = plugin.createData(appState(manifest.id), telemetryMs), log = { info: console.log, warn: console.error };
    let settings, sleeping;
    const powerReady = () => sleeping === false;
    let introStarted = false, introAt = null, startupSweep = false, lastIgnition = -Infinity;
    let sweepTimer, sweepWake, opening = null, prewarm = null, generation = 0;
    let ignition = createIgnitionDetector();
    const theme = config => config && config.theme || 'stock';
    process.on('message', message => {
        if (message.type === 'widget-settings') {
            const changed = theme(settings) !== theme(message.config);
            settings = message.config;
            sendControl();
            if (changed && backdrop) dropBackdrop(backdrop.ref);
            if (changed && plugin.activate) plugin.activate(settings);
            if (!introStarted) startFirstSweep();
            else if (changed) prepareSweep();
            renderFrame();
            return;
        }
        if (message.type === 'widget-sweep') {
            if (targetShown && powerReady()) {
                startSweep();
                renderFrame();
            }
            return;
        }
        if (message.type === 'power-state') applyPower(message.state, message.tUs);
    });
    let powerAt = -Infinity;
    function applyPower(state, tUs, restoring) {
        const asleep = powerSleeping(state);
        if (asleep === undefined) return;
        if (tUs !== undefined && tUs <= powerAt) return;
        if (tUs !== undefined) powerAt = tUs;
        const changed = asleep !== sleeping;
        sleeping = asleep;
        if (changed && asleep) {
            hideLayers();
            introStarted = false;
            prewarm = null;
            endSweep();
            ignition = createIgnitionDetector();
        }
        if (changed) sendControl();
        if (data.powerState) data.powerState(state, tUs === undefined ? undefined : tUs / 1000);
        if (restoring) return;
        if (asleep && feed) updateCarplay();
        if (!asleep && (changed || startFirstSweep())) renderFrame();
    }
    const cr = new ClusterRender(manifest.id);
    const budget = createUploadBudget((ref, rects, pixels) =>
        (!cr.blocked || backdrop && !rects) && cr.pixels(ref, rects, pixels), Date.now);
    let mode = null, modeAt = 0, current = null, pending = null, stopping = false, skipRoadTick = false;
    let backdrop = null;
    let targetShown = false;
    const feed = plugin.carplayViewport && manifest.target === 'widget' ? carplayFeed(target, closeCarplay, renderFrame) : null;
    cr.on('error', e => console.error(String(e)));
    cr.on('ready', () => {
        if (current) current.prevPixels = null;
        if (pending) pending.prevPixels = null;
        console.log('renderer ready', cr.targets);
    });
    cr.on('target', (t, state, holder, reason) => {
        console.log('target', t, state, reason || '');
        if (t !== target) return;
        targetShown = state === 'shown';
        if (!targetShown && opening) endSweep();
        sendControl();
        if (startFirstSweep()) renderFrame();
        if (feed) updateCarplay();
    });
    cr.on('disconnected', () => {
        targetShown = false;
        if (opening) endSweep();
        sendControl();
        if (feed) updateCarplay();
    });
    function dropPending() {
        const ref = pending.ref;
        pending = null;
        cr.drop(ref);
    }
    function dropBackdrop(ref) {
        if (!backdrop || backdrop.ref !== ref) return;
        backdrop = null;
        cr.drop(ref);
    }
    cr.on('layer', (ref, state) => {
        if (state === 'error') dropBackdrop(ref);
        if (!pending || pending.ref !== ref) return;
        if (state === 'error') dropPending();
        if (state !== 'shown') return;
        const old = current;
        current = pending;
        pending = null;
        if (old) cr.drop(old.ref);
    });
    cr.on('refused', (op, ref, reason) => {
        if (op === 'layer') dropBackdrop(ref);
        if (!pending || pending.ref !== ref) return;
        log.warn(op + ' ' + ref + ': ' + reason);
        dropPending();
    });
    function control() {
        return {type: 'control', shown: targetShown && powerReady(), theme: theme(settings),
            ambientLightSync: !!(settings && settings.ambientLightSync),
            obdCoexistence: !!(settings && settings.obdCoexistence),
            obdIntervalMs: settings && settings.obdIntervalMs};
    }
    function sendControl() { telemetry.send(control()); }
    const telemetry = ipc.connect({
        open: send => send(control()),
        message(msg) {
            if (msg.type === 'snapshot' && msg.v === 1) {
                data.resetSamples();
                mode = msg.mode && msg.mode.value;
                modeAt = msg.mode ? msg.mode.tUs / 1000 : 0;
                if (msg.power) applyPower(msg.power.value, msg.power.tUs, true);
                for (const sample of msg.fields)
                    data.receive(sample.field, sample.value, sample.tUs / 1000, sample);
                for (const sample of msg.diag) data.receiveDiag(sample.key, sample.value, sample.ttlMs, sample.tUs / 1000);
                // Establish one complete engine baseline without replaying historical ignition edges.
                if (data.engine) ignition(data.engine(), Date.now());
                renderFrame();
            } else if (msg.type === 'field') {
                if (msg.field === 'statusDisplayKombi') {
                    const next = ipc.displayMode(mode, msg.value);
                    const redraw = next !== mode || next && telemetryMs() - modeAt > 6000;
                    mode = next;
                    modeAt = msg.tUs / 1000;
                    if (redraw) renderFrame();
                } else if (msg.field === 'powerStateDetailed') applyPower(msg.value, msg.tUs);
                else {
                    data.receive(msg.field, msg.value, msg.tUs / 1000);
                    if ((msg.field === 'statusEngineSpeed2' || msg.field === 'basicDataSet') && checkIgnition()) renderFrame();
                }
            } else if (msg.type === 'diag') data.receiveDiag(msg.key, msg.value, msg.ttlMs, msg.tUs / 1000);
            else if (msg.type === 'diag-clear') data.clearDiag();
        }
    });
    data.onDiagCleared = renderFrame;
    cr.connect();
    function stop(code) {
        if (stopping) return;
        stopping = true;
        clearInterval(timer);
        endSweep();
        telemetry.close();
        if (feed) {
            targetShown = false;
            updateCarplay();
            feed.stop();
        }
        cr.close();
        process.exit(code);
    }
    function cancelWake() {
        generation++;
        clearTimeout(sweepWake);
        sweepWake = null;
    }
    function prepareSweep(startup) {
        endSweep();
        if (!targetShown || !powerReady() || plugin.supportsSweep && !plugin.supportsSweep(settings)) return;
        startupSweep = !!startup;
        opening = startup && prewarm && prewarm.mode === mode && prewarm.theme === theme(settings)
            ? prewarm : {bytes: 0};
        prewarm = null;
    }
    function sendOpening(ref, rects, pixels) {
        // pixels() can accept a whole image into the client's queue while its socket is blocked.
        if ((opening || !introStarted) && cr.blocked) return false;
        if (!budget.send(ref, rects, pixels)) return false;
        if (!opening && !introStarted && (!prewarm || prewarm.mode !== mode || prewarm.theme !== theme(settings)))
            prewarm = {bytes: 0, mode, theme: theme(settings)};
        const first = opening || (!introStarted && prewarm);
        if (first) {
            if (sweepWake) cancelWake();
            first.bytes += pixels.length + 19 + (rects ? rects.length * 8 : 0);
            first.at = Date.now();
        }
        return true;
    }
    function openingSent() {
        if (!opening || sweepWake) return;
        const token = generation, delay = Math.max(0, (opening.at || 0) + sweepDelay(opening.bytes) - Date.now());
        function beginSweep() {
            if (token !== generation) return;
            if (!targetShown || !powerReady() || !cr.ready || !mode || telemetryMs() - modeAt > 6000) return endSweep();
            startSweep(Date.now(), startupSweep);
        }
        if (delay) sweepWake = setTimeout(beginSweep, delay);
        else beginSweep();
    }
    function startSweep(now = Date.now(), startup = false) {
        endSweep();
        if (plugin.supportsSweep && !plugin.supportsSweep(settings)) return;
        startupSweep = startup;
        introAt = now;
        budget.protectThrough(now + SWEEP_MS);
        sweepTimer = sweepClock(now, renderFrame, () => {
            endSweep();
            renderFrame();
        });
    }
    function endSweep() {
        cancelWake();
        opening = null;
        if (sweepTimer) sweepTimer();
        sweepTimer = null;
        introAt = null;
        startupSweep = false;
    }
    function startFirstSweep() {
        if (!targetShown || !powerReady() || introStarted || !cr.ready || !mode || telemetryMs() - modeAt > 6000 ||
            (managedSettings && !settings)) return false;
        introStarted = true;
        if (!settings || settings.ignitionSweep !== false) prepareSweep(true);
        prewarm = null;
        return true;
    }
    function checkIgnition() {
        if (!data.engine || !powerReady()) return false;
        const now = Date.now();
        if (!ignition(data.engine(), now) || opening || now - lastIgnition < 15000 ||
            !targetShown || (managedSettings && !settings) || (settings && settings.ignitionSweep === false)) return false;
        lastIgnition = now;
        startSweep(now);
        return true;
    }
    function updateCarplay() {
        const visible = Boolean(cr.ready && targetShown && introStarted && powerReady() && mode && telemetryMs() - modeAt <= 6000);
        const r = visible && plugin.carplayViewport(mode, settings);
        const rect = r ? {x: layouts[mode].x + r.x, y: layouts[mode].y + r.y, w: r.w, h: r.h} : null;
        const introActive = startupSweep && (!!opening || introAt !== null && Date.now() - introAt < SWEEP_MS);
        return feed.update({visible, mode, introActive, rect});
    }
    function closeCarplay() {
        if (backdrop) updateBackdrop(backdrop, null, budget.send);
        for (const layer of [current, pending]) {
            if (!layer || !layer.carplay) continue;
            const {frame, config} = layer.carplay;
            layer.carplay = null;
            render(layer.canvas, frame, config);
            // Seal the old viewport before the feed moves or drops its video layer.
            uploadFrame(layer, budget.send);
        }
    }
    function hideLayers() {
        for (const layer of [backdrop, current, pending]) {
            if (layer && layer.visible) {
                layer.visible = false;
                cr.set(layer.ref, {visible: false});
            }
        }
    }
    function renderFrame() {
        if (stopping || (managedSettings && !settings)) return;
        startFirstSweep();
        if (opening) budget.protectThrough(Date.now() + 1000);
        const carplayReady = feed && updateCarplay();
        if (!cr.ready || !powerReady()) return;
        if (!mode || telemetryMs() - modeAt > 6000) {
            hideLayers();
            return;
        }
        const transparentTop = plugin.frameTop ? plugin.frameTop(settings, mode) : plugin.transparentTop || 0;
        const size = backdropSpec(plugin, settings, mode);
        const backdropTheme = size ? theme(settings) : null;
        const matches = layer => layer && layer.mode === mode && layer.transparentTop === transparentTop && layer.backdropTheme === backdropTheme;
        if (matches(current) && pending && !matches(pending)) dropPending();
        let layer = pending || current, backdropReady = true;
        try {
            if (backdrop && !reuseBackdrop(cr, backdrop, size, backdropTheme)) {
                cr.drop(backdrop.ref);
                backdrop = null;
            }
            if (size) {
                if (!backdrop) {
                    const canvas = new Canvas(size.iw, size.ih);
                    if (!plugin.renderBackdrop(canvas, settings, mode)) return;
                    const ref = cr.image(Object.assign({target, z: 0, fps: 1, klass: 'content', prewarm: true, remember: true}, size));
                    if (!ref) return;
                    backdrop = {ref, spec: size, canvas, clean: Buffer.from(canvas.d), theme: backdropTheme, visible: true};
                }
                if (!backdrop.visible) {
                    cr.set(backdrop.ref, {visible: true});
                    backdrop.visible = true;
                }
                const slot = carplayReady && plugin.carplayViewport(mode, settings);
                backdropReady = updateBackdrop(backdrop, slot ? {x: layouts[mode].x + slot.x, y: layouts[mode].y + slot.y,
                    w: slot.w, h: slot.h} : null, sendOpening);
            }
            if (!matches(layer)) {
                const oldPending = pending;
                const r = layouts[mode];
                const height = r.h - transparentTop;
                const ref = cr.image({target, z: size ? 1 : 0, x: r.x, y: r.y + transparentTop, w: r.w, h: height,
                    iw: r.w, ih: height, klass: 'content', fps: 30, prewarm: true, remember: true});
                if (!ref) return;
                layer = pending = {ref, mode, backdropTheme, transparentTop, canvas: new Canvas(r.w, r.h), prevPixels: null, visible: true};
                // image() assigns a local ref before the server accepts the layer.
                if (oldPending && !current) current = oldPending;
                else if (oldPending) cr.drop(oldPending.ref);
                console.log('layout', mode, JSON.stringify(r));
            }
            if (!layer.visible) {
                layer.visible = true;
                cr.set(layer.ref, { visible: true });
            }
            let frame = data.snapshot(mode);
            if (introAt !== null) {
                const now = Date.now();
                frame = Object.assign({}, frame, {intro: Math.min(1, (now - introAt) / SWEEP_MS)});
                if (frame.intro < 1) budget.protectThrough(now + 1000);
            }
            if (opening || !introStarted && (!settings || settings.ignitionSweep !== false)) {
                frame = Object.assign({}, frame, {intro: 0});
            }
            if (plugin.hasAmbient && plugin.hasAmbient(settings)) frame = Object.assign({}, frame, {ambientMs: process.uptime() * 1000});
            if (carplayReady) {
                layer.carplay = {frame, config: settings};
                frame = Object.assign({}, frame, {carplayState: 'ready', keepCarplay: true});
            }
            render(layer.canvas, frame, settings);
            const foregroundReady = uploadFrame(layer, sendOpening);
            if (opening && foregroundReady && backdropReady) openingSent();
            else if (opening && sweepWake) cancelWake();
            skipRoadTick = mode === 'road';
        } catch (e) { console.error(e.stack); stop(1); }
    }
    const timer = setInterval(() => {
        const fired = checkIgnition();
        if (!fired && (introAt !== null || sweepWake)) return;
        if (!fired && !opening && mode === 'road' && skipRoadTick) { skipRoadTick = false; return; }
        renderFrame();
    }, 100);
    process.on('SIGTERM', () => stop(0));
    process.on('SIGINT', () => stop(0));

}

function sweepClock(start, draw, done, clock = Date.now) {
    let timer, deadline = start;
    const end = start + SWEEP_MS, frames = Math.round(SWEEP_MS / SWEEP_FRAME_MS);
    function schedule() {
        // Space samples through the end frame; a short final interval can merge two dirty uploads.
        const now = clock();
        const last = Math.round((deadline - start) * frames / SWEEP_MS);
        const next = Math.max(last, Math.floor((now - start) * frames / SWEEP_MS)) + 1;
        deadline = Math.min(end, start + Math.round(next * SWEEP_MS / frames));
        timer = setTimeout(frame, Math.ceil(deadline - now));
    }
    function frame() {
        if (clock() >= end) return done();
        schedule();
        draw();
    }
    schedule();
    return () => clearTimeout(timer);
}

module.exports = { backdropSpec, reuseBackdrop, sweepDelay, updateBackdrop, run, uploadFrame, createUploadBudget, sweepClock, SWEEP_MS, SWEEP_FRAME_MS, UPLOAD_BYTES_PER_SECOND };
if (require.main === module) run(path.resolve(process.argv[2]), process.argv[3]);
