"use strict";
// One schema shared by the native settings app, widget and offline workbench.
const THEMES = [
    {id: 'stock', zh: '原厂风格', en: 'Stock', description: '冰蓝与绯红机械仪表'},
    {id: 'stock_gold', family: 'stock', zh: '原厂黑金', en: 'Stock Black & Gold', description: '碳黑底色与香槟金原厂机械仪表'},
    {id: 'cyber', family: 'cyber', ambient: true, zh: '赛博夜城', en: 'Cyber City', description: '青色扫描纹与分段液晶'},
    {id: 'cyber_tunnel', family: 'cyber', zh: '赛博隧道', en: 'Cyber Tunnel', description: '静态隧道与分段液晶'},
    {id: 'mecha', family: 'mecha', ambient: true, zh: 'EVA 初号机', en: 'EVA-01', description: 'NERV 紫绿装甲与 MAGI 遥测'},
    {id: 'mecha_02', family: 'mecha', ambient: true, zh: 'EVA 贰号机', en: 'EVA-02', description: 'NERV 绯红装甲与熔金蜂格'},
    {id: 'mecha_00', family: 'mecha', ambient: true, zh: 'EVA 零号机', en: 'EVA-00', description: 'NERV 钴蓝装甲与冰青蜂格'},
    {id: 'frame_78', family: 'frame', ambient: true, zh: '高达 RX-78-2', en: 'RX-78-2', description: '联邦三色全景座舱'},
    {id: 'frame_zero', family: 'frame', ambient: true, zh: '飞翼零式', en: 'WING ZERO', description: 'ZERO 系统与翡翠导轨'},
    {id: 'frame_uni', family: 'frame', ambient: true, zh: '独角兽高达', en: 'UNICORN', description: 'NT-D 珍珠白装甲与绯红接缝'},
    {id: 'aerogp', family: 'aerogp', ambient: true, zh: '阿斯拉达', en: 'ASURADA', description: '高智能方程式三屏舱与光学感应'},
    {id: 'touge', family: 'touge', ambient: true, zh: '头文字D · AE86', en: 'INITIAL D · AE86', description: '秋名山夜战、熊猫 AE86 与水杯 G 仪'},
    {id: 'bayshore', family: 'bayshore', ambient: true, zh: '湾岸 Midnight · 恶魔Z', en: 'WANGAN · S30Z', description: '湾岸高速、恶魔Z 与红针三联表'},
    {id: 'calibrate', family: 'calibrate', zh: '屏幕标定', en: 'Calibrate', description: '像素坐标、边距与图层对齐标记'}
];
const groups = [
    { id: 'temp', name: '温度' },
    { id: 'pressure', name: '压力' },
    { id: 'perf', name: '性能与车况' },
    { id: 'tyre', name: '四轮单项' }
];
const catalog = [
    // Group, kind, and threshold are independent (e.g. tyre pressures).
    ['oil', 'temp', '机油温度', 'OIL TEMP', '°C', 0, 0, 150, 'temp', 'oil'],
    ['coolant', 'temp', '冷却液温度', 'WATER', '°C', 0, 0, 130, 'temp', 'coolant'],
    ['gearbox', 'temp', '变速箱油温', 'GEAR OIL', '°C', 0, 0, 150, 'temp', 'gearbox'],
    ['iat', 'temp', '进气温度', 'IAT', '°C', 0, -20, 100, 'temp', 'iat'],
    ['outside', 'temp', '车外温度', 'AMBIENT', '°C', 1, -30, 60, 'temp', 'outside'],
    ['oilPressure', 'pressure', '机油压力', 'OIL PRESS', 'bar', 1, 0, 10, 'pressure', 'oilPressure'],
    ['fuelRail', 'pressure', '高压油压', 'HPFP', 'bar', 0, 0, 350, 'pressure', 'fuelRail'],
    ['boost', 'pressure', '涡轮增压', 'BOOST', 'bar', 2, -0.8, 3, 'pressure', 'boost'],
    ['rpm', 'perf', '发动机转速', 'RPM', 'rpm', 0, 0, 7500, 'info', 'rpm'],
    ['speed', 'perf', '车速', 'SPEED', 'km/h', 0, 0, 300, 'info', null],
    ['power', 'perf', '实时功率', 'POWER', 'kW', 0, 0, 450, 'info', null],
    ['torque', 'perf', '实时扭矩', 'TORQUE', 'Nm', 0, -100, 700, 'info', null],
    ['pedal', 'perf', '油门开度', 'THROTTLE', '%', 0, 0, 100, 'info', null],
    ['steer', 'perf', '方向盘转角', 'STEER', '°', 0, -540, 540, 'info', null],
    ['gLat', 'perf', '横向 G 值', 'LAT G', 'g', 2, -2, 2, 'g', null],
    ['gLong', 'perf', '纵向 G 值', 'LONG G', 'g', 2, -2, 2, 'g', null],
    ['gTotal', 'perf', '合成 G 值', 'TOTAL G', 'g', 2, 0, 2, 'g', null],
    ['battery', 'perf', '12V 电量', '12V BATT', '%', 0, 0, 100, 'info', 'battery'],
    ['tank', 'perf', '油箱余量', 'FUEL', 'L', 0, 0, 55, 'info', 'tank'],
    ['range', 'perf', '剩余续航', 'RANGE', 'km', 0, 0, 650, 'info', null]
].map(([key, group, name, label, unit, decimals, min, max, kind, thresholdKey]) =>
    ({ key, group, name, label, unit, decimals, min, max, kind, thresholdKey }));

const wheels = [['FL', '左前'], ['FR', '右前'], ['RL', '左后'], ['RR', '右后']];
for (const [wheel, name] of wheels) {
    catalog.push(
        { key: 'pressure' + wheel, group: 'tyre', name: name + '胎压', label: wheel + ' PRESS', unit: 'bar', decimals: 1, min: 0, max: 6, kind: 'pressure', thresholdKey: 'tyrePressure' },
        { key: 'tyre' + wheel, group: 'tyre', name: name + '胎温', label: wheel + ' TEMP', unit: '°C', decimals: 0, min: -40, max: 150, kind: 'temp', thresholdKey: 'tyreTemp' }
    );
}
const thresholdStyle = {
    temp: { lowColor: '#64bde9', lowLabel: '低温低于', highLabel: '高温达到' },
    pressure: { lowColor: '#f0b46c', lowLabel: '低压低于', highLabel: '高压达到' },
    info: { lowColor: '#f0b46c', lowLabel: '低于', highLabel: '高于' }
};
const thresholdCatalog = [
    ['oil', '机油温度', '°C', 'temp', 70, 125, 1, 5, 0, 160],
    ['coolant', '冷却液温度', '°C', 'temp', 60, 112, 1, 5, 0, 140],
    ['gearbox', '变速箱油温', '°C', 'temp', 55, 120, 1, 5, 0, 160],
    ['iat', '进气温度', '°C', 'temp', 5, 55, 1, 5, -20, 110],
    ['tyreTemp', '四轮胎温（共用）', '°C', 'temp', 20, 85, 1, 5, -20, 130],
    ['outside', '车外温度', '°C', 'temp', 3, 40, 1, 5, -30, 60],
    ['oilPressure', '机油压力', 'bar', 'pressure', 1.2, 6.5, 0.1, 0.5, 0, 10],
    ['fuelRail', '高压油压', 'bar', 'pressure', 40, 320, 5, 20, 0, 380],
    ['boost', '涡轮增压', 'bar', 'pressure', -0.6, 1.8, 0.1, 0.5, -0.8, 3.5],
    ['tyrePressure', '四轮胎压（共用）', 'bar', 'pressure', 2.1, 2.9, 0.1, 0.5, 0.5, 5],
    ['rpm', '发动机转速', 'rpm', 'info', 500, 6800, 100, 500, 0, 8000],
    ['battery', '12V 电量', '%', 'info', 50, 100, 5, 10, 0, 100],
    ['tank', '油箱余量', 'L', 'info', 8, 55, 2, 5, 0, 60]
].map(([key, name, unit, kind, low, high, smallStep, bigStep, min, max]) =>
    Object.assign({ key, name, unit, kind, default: {low, high}, smallStep, bigStep, min, max, highColor: '#ff4d45' }, thresholdStyle[kind]));
const byKey = new Map(catalog.map(m => [m.key, m]));
const kinds = { tyres: '轮胎', g: 'G 值表', data: '数据卡片', carplay: 'CarPlay' };
const carplayDescription = '将 CarPlay 地图投到仪表，等比完整显示，不占用中控屏';
const carplayMoveHint = '选择 CarPlay 会移到本栏，原栏恢复为数据卡片';
const copy = value => JSON.parse(JSON.stringify(value));
const dataCard = keys => ({ type: 'data', metrics: keys.slice() });
const tyreCard = () => ({ type: 'tyres', pressure: true, temperature: true });
const thresholdDefaults = 2;
const coreThresholds = ['oil', 'coolant', 'gearbox', 'iat', 'tyreTemp', 'tyrePressure', 'oilPressure', 'boost'];
function defaultThresholds() {
    const thresholds = {};
    for (const key of coreThresholds) thresholds[key] = copy(thresholdCatalog.find(t => t.key === key).default);
    return thresholds;
}
function defaults() {
    return { version: 2, theme: 'stock', ignitionSweep: true, ambientLightSync: false, obdCoexistence: false, obdIntervalMs: OBD_INTERVAL.default, modes: {
        road: { primary: null, hidden: [], columns: [dataCard(['oil', 'coolant', 'gearbox', 'iat']), tyreCard(), dataCard(['oilPressure', 'fuelRail', 'boost'])] },
        sport: { primary: 1, hidden: [], columns: [tyreCard(), { type: 'g' }, dataCard(['oil', 'coolant', 'gearbox', 'iat', 'oilPressure', 'fuelRail', 'boost'])] }
    }, thresholdDefaults, thresholds: defaultThresholds() };
}
function resize(layout, count) {
    const cards = layout.columns.concat(layout.hidden || []);
    while (cards.length < count) cards.push(dataCard(['oil', 'coolant']));
    layout.columns = cards.slice(0, count);
    const carplay = layout.columns.findIndex(card => card.type === 'carplay');
    if (carplay >= 0) setCardType(layout, carplay, 'carplay');
    layout.hidden = cards.slice(count);
    if (layout.primary >= count) {
        layout.hiddenPrimary = layout.primary;
        layout.primary = null;
    } else if (layout.hiddenPrimary < count) {
        setPrimary(layout, layout.hiddenPrimary);
    }
}
function setPrimary(layout, primary) {
    layout.primary = primary;
    delete layout.hiddenPrimary;
}
const sportLeft = 54;
function geometry(mode, layout) {
    const w = mode === 'sport' ? 840 : 1040, h = mode === 'sport' ? 528 : 608;
    const left = mode === 'sport' ? sportLeft : 14, right = mode === 'sport' ? 12 : 14, top = mode === 'sport' ? 72 : 94;
    const gap = mode === 'sport' ? 10 : 14, available = w - left - right - gap * (layout.columns.length - 1);
    const primaryWeight = mode === 'sport' ? 1.4 : 1.6;
    const weights = layout.columns.map((_, i) => layout.primary === i ? primaryWeight : 1);
    const sum = weights.reduce((a, b) => a + b, 0);
    let x = left;
    return layout.columns.map((_, i) => {
        const width = i === layout.columns.length - 1 ? w - right - x : Math.floor(available * weights[i] / sum);
        const r = { x, y: top, w: width, h: h - top - 18 };
        x += width + gap;
        return r;
    });
}
function capacity(mode, layout, index) {
    return (geometry(mode, layout)[index].w >= 420 ? 2 : 1) * 7;
}
function switchCardType(card, nextType) {
    if (card.type === nextType) return card;
    const saved = copy(card.saved || {});
    if (card.type === 'data') saved.metrics = card.metrics.slice();
    if (card.type === 'tyres') {
        saved.pressure = card.pressure;
        saved.temperature = card.temperature;
    }
    const next = nextType === 'data' ? dataCard(saved.metrics || ['oil', 'coolant'])
        : nextType === 'tyres' ? tyreCard() : {type: nextType};
    if (nextType === 'tyres' && saved.pressure !== undefined) {
        next.pressure = saved.pressure;
        next.temperature = saved.temperature;
    }
    if (Object.keys(saved).length) next.saved = saved;
    return next;
}
function setCardType(layout, index, nextType) {
    if (nextType === 'carplay') {
        layout.columns.forEach((card, i) => {
            if (i !== index && card.type === 'carplay') layout.columns[i] = switchCardType(card, 'data');
        });
    }
    layout.columns[index] = switchCardType(layout.columns[index], nextType);
}
function color(key, value, config) {
    if (!Number.isFinite(value)) return '#7890a6';
    const metric = byKey.get(key);
    const limit = metric && metric.thresholdKey && config.thresholds[metric.thresholdKey];
    if (!limit) return '#ffffff';
    if (value < limit.low) return thresholdStyle[metric.kind].lowColor;
    const high = metric.kind === 'info' ? value > limit.high : value >= limit.high;
    return high ? '#ff4d45' : '#ffffff';
}
const OBD_INTERVAL = {min: 240, max: 2400, step: 120, bigStep: 600, default: 480};
const obdSteps = [-OBD_INTERVAL.bigStep, -OBD_INTERVAL.step, OBD_INTERVAL.step, OBD_INTERVAL.bigStep];
const nextObdInterval = (current, delta) => Math.max(OBD_INTERVAL.min, Math.min(OBD_INTERVAL.max, current + delta));
const validObdInterval = v => Number.isInteger(v) && v >= OBD_INTERVAL.min && v <= OBD_INTERVAL.max && v % OBD_INTERVAL.step === 0;
const legacyIntervals = new Map([['standard', 480], ['coex_240', 240], ['coex_360', 360],
    ['coex_480', 480], ['coex_600', 600], ['coex_1530', 1560]]);
const obdModes = [
    {id: 'standard', label: '标准 100ms', description: '未接外部 OBD 设备时使用。'},
    {id: 'coex', label: '外设共存', description: '调整采集间隔，为外接设备留出时间。'}
];
const object = v => v && typeof v === 'object' && !Array.isArray(v);
function migrate(raw) {
    if (!object(raw) || (raw.version !== 1 && raw.version !== 2)) return raw;
    const ambientLightSync = Object.prototype.hasOwnProperty.call(raw, 'ambientLightSync') ? raw.ambientLightSync : false;
    if (typeof ambientLightSync !== 'boolean') throw Error('氛围灯联动设置必须为布尔值');
    const obdCoexistence = Object.prototype.hasOwnProperty.call(raw, 'obdCoexistence') ? raw.obdCoexistence : false;
    if (typeof obdCoexistence !== 'boolean') throw Error('OBD 外设共存设置必须为布尔值');
    const hasMode = Object.prototype.hasOwnProperty.call(raw, 'obdMode');
    if (hasMode && !legacyIntervals.has(raw.obdMode)) throw Error('OBD 采集模式无效');
    const interval = Object.prototype.hasOwnProperty.call(raw, 'obdIntervalMs') ? raw.obdIntervalMs :
        hasMode ? legacyIntervals.get(raw.obdMode) : OBD_INTERVAL.default;
    if (!validObdInterval(interval)) throw Error('OBD 采集间隔无效');
    const value = raw.version === 2 ? Object.assign({}, raw) : copy(raw);
    Object.assign(value, {
        theme: raw.theme === undefined ? 'stock' : raw.theme,
        ignitionSweep: raw.ignitionSweep === undefined ? true : raw.ignitionSweep,
        ambientLightSync,
        obdCoexistence: hasMode ? raw.obdMode !== 'standard' : obdCoexistence, obdIntervalMs: interval
    });
    delete value.obdMode;
    if (raw.version === 2) {
        const limits = raw.thresholds;
        if (raw.thresholdDefaults === undefined && object(limits) &&
            Object.keys(limits).length === 2 && Object.keys(limits).includes('oil') && Object.keys(limits).includes('coolant')) {
            value.thresholds = Object.assign(defaultThresholds(), limits);
        }
        value.thresholdDefaults = thresholdDefaults;
        return value;
    }
    value.version = 2;
    value.thresholdDefaults = thresholdDefaults;
    if (object(value.thresholds)) {
        const limits = value.thresholds;
        // When corners differ, retain the first configured threshold in wheel order.
        for (const [prefix, shared] of [['pressure', 'tyrePressure'], ['tyre', 'tyreTemp']]) {
            for (const [wheel] of wheels) {
                const key = prefix + wheel;
                if (!Object.prototype.hasOwnProperty.call(limits, key)) continue;
                if (!Object.prototype.hasOwnProperty.call(limits, shared)) limits[shared] = limits[key];
                delete limits[key];
            }
        }
        for (const key of Object.keys(limits)) {
            const t = limits[key];
            if (object(t)) limits[key] = {low: t.cold, high: t.hot};
        }
    }
    if (object(value.modes)) for (const mode of ['road', 'sport']) {
        const layout = value.modes[mode];
        if (!layout) continue;
        for (const cards of [layout.columns, layout.hidden]) if (Array.isArray(cards)) {
            for (const card of cards) {
                if (card && card.type === 'tyres' && card.pressure === false && card.temperature === false) card.pressure = true;
            }
        }
    }
    return value;
}
function validate(raw) {
    const value = migrate(raw);
    if (!object(value) || value.version !== 2) throw Error('设置版本不支持');
    if (!object(value.modes) || !object(value.thresholds)) throw Error('设置格式不正确');
    if (!THEMES.some(theme => theme.id === value.theme)) throw Error('仪表皮肤无效');
    if (typeof value.ignitionSweep !== 'boolean') throw Error('点火扫表设置必须为布尔值');
    if (typeof value.ambientLightSync !== 'boolean') throw Error('氛围灯联动设置必须为布尔值');
    const out = {version: 2, theme: value.theme, ignitionSweep: value.ignitionSweep, ambientLightSync: value.ambientLightSync,
        obdIntervalMs: value.obdIntervalMs, obdCoexistence: value.obdCoexistence, modes: {}, thresholdDefaults, thresholds: {}};
    function metrics(keys) {
        if (!Array.isArray(keys) || keys.length > catalog.length || new Set(keys).size !== keys.length || keys.some(key => !byKey.has(key))) throw Error('数据项目无效');
        return keys.slice();
    }
    function tyres(card) {
        if (typeof card.pressure !== 'boolean' || typeof card.temperature !== 'boolean') throw Error('轮胎设置无效');
        if (!card.pressure && !card.temperature) throw Error('轮胎卡片至少需要保留胎压或胎温中的一项');
        return {pressure: card.pressure, temperature: card.temperature};
    }
    function validateCard(card) {
        if (!object(card) || !Object.prototype.hasOwnProperty.call(kinds, card.type)) throw Error('显示内容无效');
        const next = {type: card.type};
        if (card.type === 'data') next.metrics = metrics(card.metrics);
        if (card.type === 'tyres') Object.assign(next, tyres(card));
        if (card.saved !== undefined) {
            if (!object(card.saved)) throw Error('保留卡片配置无效');
            next.saved = {};
            if (card.saved.metrics !== undefined) next.saved.metrics = metrics(card.saved.metrics);
            if (card.saved.pressure !== undefined || card.saved.temperature !== undefined) Object.assign(next.saved, tyres(card.saved));
        }
        return next;
    }
    for (const mode of ['road', 'sport']) {
        const layout = value.modes[mode];
        if (!object(layout) || !Array.isArray(layout.columns) || layout.columns.length < 1 || layout.columns.length > 3) throw Error('请选择一至三栏');
        if (layout.primary !== null && (!Number.isInteger(layout.primary) || layout.primary < 0 || layout.primary >= layout.columns.length)) throw Error('主视图位置无效');
        const hidden = layout.hidden === undefined ? [] : layout.hidden;
        if (!Array.isArray(hidden) || hidden.length + layout.columns.length > 3) throw Error('保留栏配置无效');
        out.modes[mode] = {primary: layout.primary, columns: layout.columns.map(validateCard), hidden: hidden.map(validateCard)};
        if (out.modes[mode].columns.filter(card => card.type === 'carplay').length > 1) throw Error('每种模式最多显示一张 CarPlay 卡片');
        const index = layout.hiddenPrimary;
        if (layout.primary === null && Number.isInteger(index) && index >= layout.columns.length && index < layout.columns.length + hidden.length) {
            out.modes[mode].hiddenPrimary = index;
        }
    }
    for (const key of Object.keys(value.thresholds)) {
        const m = thresholdCatalog.find(m => m.key === key), t = value.thresholds[key];
        if (!m || !object(t) || !Number.isFinite(t.low) || !Number.isFinite(t.high)) throw Error('颜色阈值数值无效');
        if (t.low >= t.high) throw Error(m.name + ' 的低阈值必须低于高阈值');
        out.thresholds[key] = {low: t.low, high: t.high};
    }
    return out;
}
module.exports = { THEMES, OBD_INTERVAL, obdSteps, nextObdInterval, validObdInterval, obdModes, groups, catalog, thresholdCatalog, kinds, carplayDescription, carplayMoveHint, defaults, copy, dataCard, tyreCard, sportLeft, geometry, capacity, color, migrate, validate, resize, setPrimary, switchCardType, setCardType };
