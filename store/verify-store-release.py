#!/usr/bin/env python3
"""Verify the published bytes offline. Set NODE8 to a Node 8.16.2 executable."""
import base64
import configparser
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(os.environ['ARCADE_RELEASE_WORKSPACE']).resolve()
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / 'apps/club-dashboard/tools'))
from skin_terms import TERMS

OUT = ROOT / 'release/out'
STORE = ROOT / 'store/arcade-dashboard'
TOOL_VERSION = "0.2.16"
SETTINGS_VERSION = "0.2.7"
RELEASE_URL = f'https://github.com/Hcaepllams/-87arcade-id8-widget/releases/download/v{TOOL_VERSION}'
NODE = os.environ.get('NODE8', 'node')
assert subprocess.check_output([NODE, '--version']).strip() == b'v8.16.2'
PATTERNS = {
    'brand': r'[z]estek|[燃]氪|[v]eloobd|[v]elolink|[s]cx',
    'key': r'-{4,5} *BEGIN [^\n]*(?:PRIVATE|PUBLIC|SSH2) KEY|[P]uTTY-User-Key-File-|[o]penssh-key-v1|'
           r'(?:ssh-(?:rsa|ed25519|dss)|(?:sk-)?ecdsa-sha2-\S+|sk-ssh-ed25519\S*)\s+[A-Za-z0-9+/]{20}',
    'VIN': r'(?<![A-Za-z0-9+/])[A-HJ-NPR-Z0-9]{17}(?![A-Za-z0-9+/])',
    'address': r'(?<![.\w])(?:\d{1,3}\.){3}\d{1,3}(?![.\w])|'
               r'(?<![\w:])(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f])(?::[0-9a-f]{0,4}){2,7}(?![\w:])',
    'chat configuration': r'[o]c_f4fdd|[f]eishu|[l]ark_(?:app|bot|webhook)|[h]ermes[_./-](?:agent|config)|飞'
                          r'书',
    'network or local path': r'\bssid\b|[/]Users/|[/]home/[^/\s]+/',
}
TEXT_BRANDS = re.compile(r'(?<![a-zA-Z0-9])(?:' + '|'.join(map(re.escape, TERMS)) + r')(?![a-zA-Z0-9])', re.I)
BASE64_VALUE = re.compile(r"""(['"])([A-Za-z0-9+/][A-Za-z0-9+/ \t\r\n]{2,}={0,2})\1""")
BASE64_BRANDS = re.compile('|'.join(map(re.escape, TERMS)), re.I)


def scan_text(path, text):
    for match in BASE64_VALUE.finditer(text):
        value = match[2]
        encoded = ''.join(value.split())
        if len(encoded) % 4 or re.fullmatch(r'[0-9a-f]{64}', encoded):
            continue
        if len(encoded) >= 64:
            assert not BASE64_BRANDS.search(value), (path, 'brand in Base64')
        decoded = base64.b64decode(encoded).decode('utf-8', errors='replace')
        if '\ufffd' not in decoded and ''.join(decoded.split()).isprintable():
            scan_text(path, decoded)
    assert not TEXT_BRANDS.search(text), (path, 'brand in text')
    for name, pattern in PATTERNS.items():
        assert not re.search(pattern, text, 0 if name == 'VIN' else re.I | re.ASCII), (path, name)


def scan(path, data, *, compressed_pixels=False):
    assert Path(path).suffix.lower() not in ('.log', '.dlt', '.blf'), (path, 'vehicle log')
    text = data.decode('utf-8', errors='replace')
    if '\ufffd' not in text and (not text or ''.join(text.split()).isprintable()):
        scan_text(path, text)
        return
    for name, pattern in PATTERNS.items():
        if compressed_pixels and name == 'brand':
            continue
        assert not re.search(pattern.encode(), data, 0 if name == 'VIN' else re.I), (path, name)


def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def run(*args):
    subprocess.run(args, check=True)


def js(source, *args):
    run(NODE, '-e', source, *args)


def main():
    for directory in (STORE.parent, ROOT / 'release'):
        for f in directory.rglob('*'):
            scan(f.name, f.name.encode())
            if f.is_file() and f.suffix != '.tgz':
                scan(f.name, f.read_bytes(), compressed_pixels=f.name.endswith('.rgba.z'))
    catalog = OUT / 'catalog.json'
    for parser in ['mgu-store/native/mgu-updater/js/catalog.js', 'idrive-apps/release/catalog.js']:
        js("require(process.argv[1]).parse(require('fs').readFileSync(process.argv[2],'utf8'))", ROOT / parser, catalog)
    entries = json.loads(catalog.read_text())['components']
    assert [c['id'] for c in entries] == ['arcade-dashboard', 'arcade_settings']
    assert [c['version'] for c in entries] == [TOOL_VERSION, SETTINGS_VERSION]
    assert entries[0]['description'] == 'Vehicle readings and fourteen cluster themes, including a screen calibration target.'
    for locale in ('zh-CN', 'zh-Hans'):
        assert entries[0]['texts'][locale]['description'] == '显示车辆数据，提供十四款仪表主题，含屏幕标定。'
    assert [c['releaseNotes'] for c in entries] == [
        '仪表和转速桥接共用独立遥测采集进程。',
        '主题列表新增原厂黑金，颜色阈值页可单独关闭默认开启的提醒。',
    ]
    js("""const compare = require(process.argv[1]).compareVersions;
    require('assert')(compare(process.argv[2], process.argv[3]) >= 0);""",
       ROOT / 'mgu-store/native/mgu-updater/js/catalog.js', entries[0]['version'],
       entries[1]['requires']['arcade-dashboard'])
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for entry in entries:
            a = entry['artifact']
            assert a['name'] == f"{entry['id']}@{entry['version']}.tgz"
            name = f"{entry['id']}-{entry['version']}.tgz"
            file, icon = OUT / name, OUT / entry['icon']
            assert a['url'] == a['downloadUrl'] == f'{RELEASE_URL}/{name}'
            assert (file.stat().st_size, sha(file)) == (a['size'], a['sha256'])
            assert (icon.stat().st_size, sha(icon)) == (entry['iconSize'], entry['iconSha256'])
            assert icon.stat().st_size <= 131072 and icon.read_bytes().startswith(b'\x89PNG\r\n\x1a\n')
            dest = root / entry['id']
            with tarfile.open(file) as tar:
                members = tar.getmembers()
                assert len(set(m.name for m in members)) == len(members)
                for m in members:
                    path = Path(m.name)
                    assert m.isfile() and not path.is_absolute() and '..' not in path.parts
                    assert not {'node_modules', 'oap-sdk', 'artifacts', 'test', 'tests', '__pycache__'} & set(path.parts)
                    assert not path.name.startswith('.') and not path.name.endswith(('.test.js', '.spec.js', '~'))
                    assert path.suffix not in ('.node', '.zip', '.tmp', '.bak', '.swp')
                    data = tar.extractfile(m).read()
                    scan(m.name, data, compressed_pixels=m.name.endswith('.rgba.z'))
                    scan(m.name, m.name.encode())
                    tar.extract(m, dest)
            scripts = list(dest.rglob('*.js'))
            for script in scripts:
                run(NODE, '--check', script)
            print(entry['id'], len(members), 'members;', len(scripts), 'Node 8 syntax checks')
        tool = root / 'arcade-dashboard'
        source = json.loads((STORE / 'component.json').read_text())
        manifest = json.loads((tool / 'component.json').read_text())
        for key in ('id', 'version', 'kind', 'description', 'title', 'mguHmi', 'units', 'enable', 'recmgr', 'restart'):
            assert manifest[key] == source[key]
        assert manifest['version'] == entries[0]['version']
        assert entries[0]['requires'] == source['requires'] == {'mgu-deploy': '0.7.0', 'cluster-render': '0.5.10'}
        assert entries[0]['releaseNotes'] == source['releaseNotes']
        assert [(f['path'], f['mode']) for f in manifest['files']] == [(f['path'], f['mode']) for f in source['files']]
        expected = {'component.json'}
        for f in manifest['files']:
            path = tool / 'files' / f['path']
            assert sha(path) == f['sha256'] == sha(STORE / f['path'])
            assert path.stat().st_mode & 0o777 == int(f['mode'], 8)
            if path.suffix == '.sh':
                run('sh', '-n', path)
            expected.add('files/' + f['path'])
        for name in manifest['restart']:
            unit = tool / 'units' / name
            assert sha(unit) == sha(STORE / name)
            cfg = configparser.ConfigParser(interpolation=None)
            cfg.read(unit)
            assert cfg['Install']['WantedBy'] == 'multi-user.target'
            assert cfg['Service']['Restart'] == 'on-failure'
            assert cfg['Service']['User'] == cfg['Service']['Group'] == 'hmi_5000'
            command = cfg['Service']['ExecStart']
            prefix = '/var/opt/arcade-dashboard/current/'
            assert command.startswith(prefix) and os.access(tool / 'files' / command[len(prefix):], os.X_OK)
            pre = cfg['Service']['ExecStartPre']
            assert pre.startswith("-+/bin/sh -c '") and pre.endswith("'")
            run('sh', '-n', '-c', pre.split("'", 1)[1][:-1])
            expected.add('units/' + name)
        assert expected == {str(f.relative_to(tool)) for f in tool.rglob('*') if f.is_file()}
        payload = tool / 'files'
        framework = payload / 'framework'
        bridge = ROOT / 'private/nrf52840-rpm-bridge/mgu'
        for script in framework.glob('*.js'):
            assert sha(script) == sha(ROOT / 'framework/widgets' / script.name), script
        for name in ('collector.js', 'telemetry-ipc.js'):
            assert (framework / name).stat().st_mode & 0o7777 == 0o644
        assert sha(tool / 'units/arcade-dashboard.service') == 'b93120b31c160304d93baec5c2b3a0d7f4984bc8af985c8bf107de9d2a36ab38'
        assert sha(payload / 'run-dashboard.sh') == '012a8da00ff9d0951ad74c2f7c0669a6a3d3577abe4198457c0fe441ffb21b82'
        assert sha(framework / 'telemetry-ipc.js') == sha(bridge / 'telemetry-ipc.js')
        js("""const assert = require('assert'), ipc = require(process.argv[1]);
        delete process.env.ID8_TELEMETRY_SOCKET;
        assert.strictEqual(ipc.socketPath(), '/var/opt/id8-widgets/state/arcade-telemetry/vehicle.sock');
        process.env.ID8_TELEMETRY_SOCKET = '/test.sock'; assert.strictEqual(ipc.socketPath(), '/test.sock');""",
           framework / 'telemetry-ipc.js')
        for script in (framework / 'manager.js', framework / 'runtime.js', bridge / 'mgu-rpm-feeder.js',
                       payload / 'apps/club-dashboard/widget.js'):
            assert not re.search(r"someip|['\"][^'\"]*signals['\"]", script.read_text(), re.I), script
        for script in (framework / 'collector.js', framework / 'runtime.js', bridge / 'mgu-rpm-feeder.js'):
            assert "require('./telemetry-ipc')" in script.read_text(), script
        for script in (bridge / 'mgu-rpm-feeder.js', bridge / 'telemetry-ipc.js'):
            run(NODE, '--check', script)
        print('PASS shared telemetry socket, collector isolation, framework mirrors and pinned service/launcher hashes')
        dashboard = ROOT / 'apps/club-dashboard'
        packaged = payload / 'apps/club-dashboard'
        for pattern in ('*.js', 'someip-manifest.json', 'someipInterfaces/*.json',
                        'assets/fonts/*.json', 'assets/themes/*.json', 'assets/themes/*.rgba.z'):
            for src in dashboard.glob(pattern):
                if not src.name.endswith('.test.js'):
                    assert sha(src) == sha(packaged / src.relative_to(dashboard)), src.name
        assert json.loads((packaged / 'app.json').read_text())['version'] == manifest['version']
        dropin = payload / 'cluster-render.d/arcade87.conf'
        assert dropin.stat().st_mode & 0o7777 == 0o644
        targets, scenes, *options = dropin.read_text().splitlines()
        assert targets == 'id8_targets += arcade87'
        assert scenes == 'id8_scene_ids_allowed += 0x4d4755000087'
        preview = 'apps/club-dashboard/assets/preview.png'
        assert dict(line.split(' = ', 1) for line in options) == {
            'id8_arcade87_category': '43100301',
            'id8_arcade87_content': '43204087',
            'id8_arcade87_scene_id': '0x4d4755000087',
            'id8_arcade87_size': '2240x896',
            'id8_arcade87_linger_ms': '3000',
            'id8_arcade87_description': '87 Arcade',
            'id8_arcade87_order': '50',
            'id8_arcade87_preview': '/var/opt/arcade-dashboard/current/' + preview,
            'id8_arcade87_focus': '0',
        }
        assert len(options) == 9 and (payload / preview).is_file()
        js("""const p=process.argv[1], s=require(p+'/kit/signals'), m=require(p+'/apps/club-dashboard/someip-manifest');
        require(p+'/kit/canvas'); require(p+'/apps/club-dashboard/widget');
        for(const i of Object.keys(m.proxies)) s.loadConfig(i);
        const lc=s.loadConfig('de.bmw.infotainment.lifecycle.lifecycle.Lifecycle');
        const assert=require('assert');
        assert(lc.instances.Front && lc.fields.powerStateDetailed.event);
        const ambient=s.loadConfig(require(p+'/apps/club-dashboard/ambient-light').IFACE);
        assert.strictEqual(ambient.fields.statusAmbientLightInteriorColour.getter.id, 3);
        assert.strictEqual(ambient.fields.statusAmbientLightInteriorColour.event.id, 32771);
        assert.strictEqual(ambient.fields.ambientLightInteriorColour.setter.id, 26);""", payload)
        elf = payload / 'carplay/build/arcade-carplay-feed'
        assert b'ELF 64-bit LSB' in subprocess.check_output(['file', elf]) and elf.read_bytes()[18:20] == b'\x3e\0'
        versions = re.findall(rb'\bGLIBC_(\d+(?:\.\d+)+)\b', subprocess.check_output(['objdump', '-p', elf]))
        highest = max(tuple(map(int, v.split(b'.'))) for v in versions)
        assert highest <= (2, 15)
        print('ELF x86-64, max GLIBC', '.'.join(map(str, highest)))
        app = root / 'arcade_settings'
        m = json.loads((app / 'mgu-app.json').read_text())
        pkg = json.loads((app / m['tree'] / 'package.json').read_text())
        assert m['id'] == pkg['name'] == entries[1]['id'] and m['version'] == pkg['version'] == entries[1]['version']
        staged = STORE.parent / 'arcade_settings'
        settings = ROOT / 'apps/club-settings'
        component = json.loads((staged / 'component.json').read_text())
        for key in ('id', 'version', 'kind', 'releaseNotes', 'requires'):
            assert component[key] == entries[1][key]
        assert {f['path'] for f in component['files']} == {str(f.relative_to(app)) for f in app.rglob('*') if f.is_file()}
        for f in component['files']:
            path = f['path']
            assert (app / path).stat().st_mode & 0o777 == int(f['mode'], 8)
            assert sha(app / path) == sha(staged / path) == sha(settings / path)
        assert sha(app / 'src/settings.js') == sha(packaged / 'settings.js')
        assert sha(staged / 'src/font-cjk.json') == sha(settings / 'src/font-cjk.json')
        js("""const p=process.argv[1], fs=require('fs'), atlas=require(p+'/src/font-atlas'), assert=require('assert');
        assert.strictEqual(atlas.source, 'PingFang.ttc');
        const face=atlas.sizes[0];
        const modules=require(p+'/mgu-app.json').modules;
        const expected=new Set(Array.from({length:95}, (_,i)=>String.fromCharCode(i+32)).concat(Array.from('°·–—…×±↑↓→←≥≤')));
        for(const f of modules.filter(f=>f!=='src/font-atlas.js'))
            for(const c of fs.readFileSync(p+'/'+f,'utf8').match(/[^\\x00-\\x7f\\s]/gu)||[]) expected.add(c);
        for(const c of expected) assert(face.glyphs[c.codePointAt(0)], c);
        assert.strictEqual(Object.keys(face.glyphs).length, expected.size);
        console.log(Object.keys(face.glyphs).length+' glyphs, 0 missing');""", app)
        js("""const p=process.argv[1], w=process.argv[2], d=w+'/donor.tgz';
        require(p+'/tools/test/synthetic_donor').tgz(d,{main:'javascript/entry.js'});
        const r=require(p+'/tools/oap_link').build(w+'/arcade_settings',w+'/linked.tgz',{donors:[d]});
        console.log('Offline donor link:',r.moduleCount,'modules');""", ROOT / 'mgu-store', root)
        # The lifecycle test uses a companion JSON atlas outside the source package.
        js("require('fs').writeFileSync(process.argv[1]+'/src/font-cjk.json',JSON.stringify(require(process.argv[1]+'/src/font-atlas')))", app)
        shutil.copyfile(ROOT / 'apps/club-settings/lifecycle.test.js', app / 'lifecycle.test.js')
        (root / 'club-dashboard').mkdir()
        shutil.copyfile(payload / 'apps/club-dashboard/settings.js', root / 'club-dashboard/settings.js')
        run(NODE, app / 'lifecycle.test.js')
    print('PASS catalog, payload hashes and modes, unit directives and SDK exclusions')
    print('PASS compliance scan: 0 matches in store/ and both packages (including Base64 payloads)')


if __name__ == '__main__':
    main()
