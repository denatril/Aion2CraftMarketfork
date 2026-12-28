'use strict';

function bindAppEvents() {
  $('#regionSelect').addEventListener('change', onServerChange);
  $('#serverSelect').addEventListener('change', onServerChange);
  $('#searchInput').addEventListener('input', onSearchInput);
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $('#fCraft').addEventListener('change', () => { renderCatTree(); refreshList(); });
  $('#fTrade').addEventListener('change', () => {renderCatTree();refreshList();});
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#gatheringBtn').addEventListener('click', openGatheringPanel);
  $('#profitBtn').addEventListener('click', openProfitPanel);
  $('#tradeBtn').addEventListener('click', openTrades);
  $('#mustCraftBtn').addEventListener('click', () => openMustCraft());
  $('#refreshPricesBtn').addEventListener('click',refreshFrom);
  $('#exportBtn').addEventListener('click', async () => { const p = await window.api.exportData(); if (p) toast(uiText("Dışa aktarıldı")); });
  $('#importBtn').addEventListener('click', async () => { const s = await window.api.importData(); if (s) { state.store = s; renderAll(); toast(uiText("İçe aktarıldı")); } });
  window.addEventListener('resize', () => { sizeCanvasToView(); requestAnimationFrame(drawEdges); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
  enablePan();
  enableZoom();
}
