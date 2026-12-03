'use strict';
const { render, renderBackdrop, backdropSize, supportsSweep, TRANSPARENT_TOP } = require('./render');
const { carplayViewport } = require('./configured-render');
const { definitions, VehicleData } = require('./vehicle-data');
const { DiagProbe } = require('./diag-probe');
const {themeFor} = require('./themes');
module.exports = {
    renderBackdrop, backdropSize, supportsSweep,
    hasAmbient: config => !!themeFor(config).ambient,
    render, transparentTop: TRANSPARENT_TOP, frameTop: config => themeFor(config).family ? 0 : TRANSPARENT_TOP,
    carplayViewport, signals: definitions, createData: storage => new VehicleData(undefined, storage),
    createDiagProbe: (data, signals, log) => process.env.ID8_DIAG_PROBE === '0' ? null : new DiagProbe(data, signals, log)
};
