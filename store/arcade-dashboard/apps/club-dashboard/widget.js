'use strict';
const { render, activate, renderBackdrop, backdropSpec, backdropSize, supportsSweep, frameTop } = require('./render');
const { carplayViewport } = require('./configured-render');
const { VehicleData } = require('./vehicle-data');
const {themeFor} = require('./themes');
module.exports = {
    activate, renderBackdrop, backdropSpec, backdropSize, supportsSweep,
    hasAmbient: config => !!themeFor(config).ambient,
    render, transparentTop: frameTop(null, 'road'), frameTop,
    carplayViewport, createData: (storage, clock) => new VehicleData(clock, storage)
};
