'use strict';

function toast(msg,warning=false) {
  const t = $('#toast'); t.textContent = msg; t.classList.toggle('notice',warning); t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), warning?6500:2600);
}
