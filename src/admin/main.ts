import { connect } from '../common/net.ts';
import { mountControls } from '../common/controls.ts';

const controls = mountControls(document.getElementById('panel')!, (i) => net.send({ t: 'step', index: i }));
const net = connect(
  'admin',
  (msg) => {
    if (msg.t === 'step') controls.setStep(msg.index);
    if (msg.t === 'crowd') controls.setCrowd(msg.groups, msg.total);
  },
  (ok) => document.getElementById('conn')!.classList.toggle('on', ok),
);
