'use strict';
const { render, activate, renderBackdrop, backdropSpec, backdropSize, supportsSweep, frameTop } = require('./render');
const { carplayViewport } = require('./configured-render');
const { definitions, VehicleData } = require('./vehicle-data');
const { DiagProbe } = require('./diag-probe');
const { AmbientLight } = require('./ambient-light');
const {themeFor} = require('./themes');
module.exports = {
    activate, renderBackdrop, backdropSpec, backdropSize, supportsSweep,
    hasAmbient: config => !!themeFor(config).ambient,
    render, transparentTop: frameTop(null, 'road'), frameTop,
    carplayViewport, signals: definitions, createData: storage => new VehicleData(undefined, storage),
    createAmbientLight: (signals, log) => new AmbientLight(signals, log),
    createDiagProbe: (data, signals, log) => process.env.ID8_DIAG_PROBE === '0' ? null : new DiagProbe(data, signals, log)
};
