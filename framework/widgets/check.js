'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { register } = require('./registry');
const { powerObserver } = require('./lifecycle');
function removeFixture(dir) {
    for (const name of fs.readdirSync(dir)) {
        const file = path.join(dir, name);
        if (fs.lstatSync(file).isDirectory()) removeFixture(file);
        else fs.unlinkSync(file);
    }
    fs.rmdirSync(dir);
}
// Run the real manager with stand-ins for the OEM renderer and its child entry points.
async function checkManager(tmp, apps, state) {
    const group = path.join(tmp, 'group');
    fs.mkdirSync(group);
    for (const name of ['manager', 'lifecycle', 'preferences'])
        fs.copyFileSync(require.resolve('./' + name), path.join(group, name + '.js'));
    fs.copyFileSync(require.resolve('./registry'), path.join(group, 'registry.js'));
    const preload = path.join(group, 'cluster.js');
    fs.writeFileSync(preload, `
        const Module = require('module'), load = Module._load, fs = require('fs');
        Module._load = function(name) {
            if (name.endsWith('/cluster_render_client')) return {
                ClusterRender: class extends require('events') {
                    connect() { this.ready = true; }
                    wakeWidget() { fs.appendFileSync(__dirname + '/wakes', '1'); }
                    close() {}
                }
            };
            return load.apply(this, arguments);
        };
    `);
    fs.writeFileSync(path.join(group, 'collector.js'), `
        require('fs').appendFileSync(__dirname + '/collectors', process.pid + '\\n');
        for (const state of ['WELCOME_SCREEN', 'FULL_ON_USER_ON', 'FULL_ON_USER_ON'])
            process.send({type:'power-state', state, tUs:123});
        process.on('message', () => {});
    `);
    fs.writeFileSync(path.join(group, 'runtime.js'), `
        const fs = require('fs'), path = require('path');
        const report = path.join(__dirname, path.basename(process.argv[2]));
        process.on('message', msg => fs.appendFileSync(report, JSON.stringify(msg) + '\\n'));
        process.on('SIGTERM', () => { fs.writeFileSync(report + '.stopped', '1'); process.exit(0); });
    `);
    const child = require('child_process').spawn(process.execPath, ['-r', preload, path.join(group, 'manager.js'), apps, state]);
    const exited = new Promise((resolve, reject) => { child.on('error', reject); child.once('exit', resolve); });
    async function waitFor(check) {
        const end = Date.now() + 5000;
        while (!check()) { assert(Date.now() < end, 'manager deadline: ' + check); await new Promise(r => setTimeout(r, 10)); }
    }
    const widgets = ['club-dashboard', 'track-view'];
    try {
        for (const id of widgets) {
            const report = path.join(group, id);
            await waitFor(() => fs.existsSync(report) && fs.readFileSync(report, 'utf8').trim().split('\n').length === 3);
            const msgs = fs.readFileSync(report, 'utf8').trim().split('\n').map(line => JSON.parse(line));
            assert.deepStrictEqual(msgs.map(m => m.state), ['WELCOME_SCREEN', 'FULL_ON_USER_ON', 'FULL_ON_USER_ON']);
            assert(msgs.every(m => m.type === 'power-state' && m.tUs === 123));
        }
        assert.strictEqual(fs.readFileSync(path.join(group, 'wakes'), 'utf8'), '1');
        const ids = fs.readFileSync(path.join(group, 'collectors'), 'utf8').trim().split('\n');
        assert.strictEqual(ids.length, 1);
        process.kill(Number(ids[0]), 'SIGTERM');
        await waitFor(() => child.exitCode !== null);
        assert.strictEqual(await exited, 1);
        await waitFor(() => widgets.every(id => fs.existsSync(path.join(group, id + '.stopped'))));
    } finally {
        if (child.exitCode === null) child.kill();
    }
}
(async () => {
    let calls = 0;
    const powerStates = [];
    const client = new (require('events').EventEmitter)();
    client.ready = true; client.wakeWidget = () => calls++;
    const receive = powerObserver(client, {info() {}}, state => powerStates.push(state));
    receive('FULL_ON_USER_ON'); assert.equal(calls, 1, 'cold startup already in ignition state requests recovery');
    receive('WELCOME_SCREEN'); receive('FULL_ON_USER_ON'); assert.equal(calls, 2);
    receive('FULL_ON_USER_ON'); receive('ENTERTAINMENT_MODE_USER_ON'); receive('FULL_ON_USER_ON');
    assert.equal(calls, 2);
    receive('GOODBYE_SCREEN'); receive('SHUTDOWN_MODE_USER_OFF');
    receive('WELCOME_SCREEN'); receive('FULL_ON_USER_ON'); assert.equal(calls, 3);
    client.ready = false;
    receive('WELCOME_SCREEN'); receive('FULL_ON_USER_ON'); assert.equal(calls, 3);
    client.ready = true; client.emit('ready'); assert.equal(calls, 4, 'a wake survives the connection handshake');
    client.emit('ready'); assert.equal(calls, 4, 'reconnect does not duplicate an already delivered wake');
    client.ready = false;
    receive('WELCOME_SCREEN'); receive('FULL_ON_USER_ON'); receive('GOODBYE_SCREEN');
    client.ready = true; client.emit('ready'); assert.equal(calls, 4, 'shutdown cancels an undelivered old wake');
    assert.equal(powerStates[0], 'FULL_ON_USER_ON');
    assert.equal(powerStates[powerStates.length - 1], 'GOODBYE_SCREEN', 'shared power state reaches widget consumers');
    delete client.wakeWidget;
    assert.doesNotThrow(() => receive('FULL_ON_USER_ON'), 'upstream client accepts ignition wake');
    assert.equal(powerStates[powerStates.length - 1], 'FULL_ON_USER_ON');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'id8-widget-registry-'));
    try {
        const apps = path.join(tmp, 'apps'); fs.mkdirSync(apps);
        const state = path.join(tmp, 'registry.json'), config = path.join(tmp, 'cluster-render.conf');
        const base = path.resolve(process.env.IDRIVE_APPS, 'native/cluster-render/cluster-render.conf');
        function app(id, title) {
            const dir = path.join(apps, id); fs.mkdirSync(dir);
            fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify({
                id, title, target: 'widget', entry: 'render.js', vehicle: 'widget.js'
            }));
        }
        app('club-dashboard', '87 Arcade'); app('track-view', 'Track View');
        const first = register(apps, state, base, config);
        const original = JSON.parse(fs.readFileSync(state, 'utf8'));
        assert.equal(first[0].spec.target, 'widget');
        assert.notEqual(first[0].spec.content, first[1].spec.content);
        assert.notEqual(first[0].spec.scene, first[1].spec.scene);
        assert.equal(new Set(first.map(a => a.spec.target)).size, 2);
        await checkManager(tmp, apps, state);
        const once = fs.readFileSync(config, 'utf8');
        register(apps, state, base, config);
        assert.equal(fs.readFileSync(config, 'utf8'), once, 're-registration is idempotent');
        app('another-widget', 'Another Widget');
        register(apps, state, base, config);
        const more = JSON.parse(fs.readFileSync(state, 'utf8'));
        assert.deepEqual(more.widgets['track-view'], original.widgets['track-view'], 'adding earlier-sorted app preserves IDs');
        fs.renameSync(path.join(apps, 'track-view'), path.join(tmp, 'track-removed'));
        register(apps, state, base, config);
        const removed = JSON.parse(fs.readFileSync(state, 'utf8'));
        assert.deepEqual(removed.widgets['track-view'], original.widgets['track-view'], 'removed identities remain reserved');
        fs.renameSync(path.join(tmp, 'track-removed'), path.join(apps, 'track-view'));
        register(apps, state, base, config);
        assert.deepEqual(JSON.parse(fs.readFileSync(state, 'utf8')).widgets['track-view'], original.widgets['track-view']);
        assert(fs.readFileSync(config, 'utf8').includes('id8_widget1_remember = 1'));
        console.log('PASS: one collector for two widgets, power broadcasts, one event per wake, failure exits the group, stable identities, idempotent registration, reinstall');
    } finally { removeFixture(tmp); }
})().catch(e => { console.error(e); process.exitCode = 1; });
