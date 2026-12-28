'use strict';

const UA = 'Aion2CraftMarket/0.1 (desktop app)';

async function getJson(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status} - ${url}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

module.exports = { getJson };
