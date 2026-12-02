'use strict';
const { render, TRANSPARENT_TOP } = require('./render');
const { carplayViewport } = require('./configured-render');
const { definitions, VehicleData } = require('./vehicle-data');
const { DiagProbe } = require('./diag-probe');
module.exports = {
    render, transparentTop: TRANSPARENT_TOP, carplayViewport, signals: definitions, createData: storage => new VehicleData(undefined, storage),
    createDiagProbe: (data, signals, log) => process.env.ID8_DIAG_PROBE === '0' ? null : new DiagProbe(data, signals, log)
};
