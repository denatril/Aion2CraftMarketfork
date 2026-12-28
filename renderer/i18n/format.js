'use strict';

const fmt = (n) => (n == null || !isFinite(n)) ? '—' : Math.round(n).toLocaleString(uiText("tr-TR"));
const errText = (e) => uiError(String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': /, '').replace(/^(TypeError|Error): /, ''));
