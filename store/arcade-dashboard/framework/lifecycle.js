'use strict';
// One observer for all widgets, using the power sequence verified on the vehicle.
function powerObserver(client, log, onState) {
    let wakePending = true, recoveryPending = false;
    const deliver = () => {
        if (recoveryPending && client.ready) {
            recoveryPending = false;
            if (typeof client.wakeWidget === 'function') client.wakeWidget();
        }
    };
    client.on('ready', deliver);
    return (state, tUs) => {
        if (onState) onState(state, tUs);
        if (['WELCOME_SCREEN', 'GOODBYE_SCREEN', 'SHUTDOWN_MODE_USER_OFF', 'SLEEP_MODE_ALL_OFF'].indexOf(state) >= 0) {
            wakePending = true;
            recoveryPending = false;
        }
        if (state === 'FULL_ON_USER_ON' && wakePending) {
            wakePending = false;
            log.info('widget-manager: ignition wake');
            recoveryPending = true;
            deliver();
        }
    };
}
module.exports = { powerObserver };
