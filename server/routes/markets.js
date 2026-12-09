// Market data routes for X-style Smart Cashtags ($BTC, $NVDA, $AAPL, etc.)
// 100% live public APIs (CoinGecko + Yahoo Finance) — zero hardcoded ticker lists.
// UI & charting are 100% custom-built in Boo.

// Simple TTL cache to keep autocomplete & charts fast (<50ms warm) and respect public rate limits
const cache = new Map();
function getCache(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.exp) {
    cache.delete(key);
    return null;
  }
  return entry.val;
}
function setCache(key, val, ttlMs = 30_000) {
  cache.set(key, { val, exp: Date.now() + ttlMs });
  if (cache.size > 400) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
}

async function fetchJson(url, timeoutMs = 5500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCryptoListPrices(coinIds) {
  if (!coinIds.length) return {};
  const key = `cg_list:${coinIds.join(',')}`;
  const cached = getCache(key);
  if (cached) return cached;
  try {
    const url = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(coinIds.join(','))}&order=market_cap_desc&per_page=20&page=1&sparkline=true&price_change_percentage=24h`;
    const data = await fetchJson(url, 5000);
    const map = {};
    for (const c of Array.isArray(data) ? data : []) {
      map[c.id] = {
        symbol: String(c.symbol || '').toUpperCase(),
        name: c.name || '',
        price: c.current_price ?? 0,
        changePct: c.price_change_percentage_24h ?? 0,
        marketCap: c.market_cap ?? null,
        volume24h: c.total_volume ?? null,
        high24h: c.high_24h ?? null,
        low24h: c.low_24h ?? null,
        image: c.image || null,
        sparkline: Array.isArray(c.sparkline_in_7d?.price) ? c.sparkline_in_7d.price.slice(-24) : [],
      };
    }
    setCache(key, map, 45_000);
    return map;
  } catch {
    return {};
  }
}

async function fetchYahooQuoteQuick(symbol) {
  const key = `yf_quick:${symbol}`;
  const cached = getCache(key);
  if (cached) return cached;
  try {
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=15m`;
    const data = await fetchJson(url, 4500);
    const result = data?.chart?.result?.[0];
    const meta = result?.meta;
    if (!meta || meta.regularMarketPrice == null) return null;
    const price = Number(meta.regularMarketPrice);
    const prev = Number(meta.chartPreviousClose ?? meta.previousClose ?? price);
    const change = price - prev;
    const changePct = prev ? (change / prev) * 100 : 0;
    const closes = (result?.indicators?.quote?.[0]?.close || []).filter((v) => typeof v === 'number');
    const out = {
      symbol: String(meta.symbol || symbol).toUpperCase(),
      name: meta.shortName || meta.longName || symbol,
      type: meta.instrumentType === 'ETF' ? 'etf' : meta.instrumentType === 'CRYPTOCURRENCY' ? 'crypto' : 'stock',
      price,
      change,
      changePct,
      prevClose: prev,
      high24h: meta.regularMarketDayHigh ?? null,
      low24h: meta.regularMarketDayLow ?? null,
      volume24h: meta.regularMarketVolume ?? null,
      exchange: meta.fullExchangeName || meta.exchangeName || 'MARKET',
      sparkline: closes.slice(-24),
    };
    setCache(key, out, 45_000);
    return out;
  } catch {
    return null;
  }
}

async function fetchCryptoQuote(symbol, coinId, nameHint, range = '1D') {
  const daysMap = { '1D': '1', '1W': '7', '1M': '30', '3M': '90', '1Y': '365', 'ALL': 'max' };
  const days = daysMap[range] || '1';
  const cacheKey = `cg_quote:${coinId}:${days}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const [marketData, chartData] = await Promise.all([
    fetchCryptoListPrices([coinId]),
    fetchJson(`https://api.coingecko.com/api/v3/coins/${encodeURIComponent(coinId)}/market_chart?vs_currency=usd&days=${days}`, 6000).catch(() => null),
  ]);

  const info = marketData[coinId] || {};
  const rawPrices = Array.isArray(chartData?.prices) ? chartData.prices : [];
  let series = rawPrices.map(([t, p]) => ({ t, p }));
  if (series.length > 90) {
    const step = series.length / 90;
    const sampled = [];
    for (let i = 0; i < 90; i++) {
      sampled.push(series[Math.floor(i * step)]);
    }
    sampled[sampled.length - 1] = series[series.length - 1];
    series = sampled;
  }

  const currentPrice = info.price || (series.length ? series[series.length - 1].p : 0);
  const firstPrice = series.length ? series[0].p : currentPrice;
  const change = currentPrice - firstPrice;
  const changePct = range === '1D' && info.changePct != null
    ? info.changePct
    : (firstPrice ? (change / firstPrice) * 100 : 0);

  const quote = {
    symbol: info.symbol || symbol,
    name: info.name || nameHint || symbol,
    assetType: 'crypto',
    exchange: 'CRYPTO',
    currency: 'USD',
    price: currentPrice,
    change: range === '1D' && info.changePct != null ? currentPrice * (info.changePct / 100) / (1 + info.changePct / 100) : change,
    changePct,
    prevClose: firstPrice,
    high: info.high24h ?? (series.length ? Math.max(...series.map((s) => s.p)) : currentPrice),
    low: info.low24h ?? (series.length ? Math.min(...series.map((s) => s.p)) : currentPrice),
    volume24h: info.volume24h ?? null,
    marketCap: info.marketCap ?? null,
    image: info.image || null,
    range,
    series,
  };
  if (quote.price > 0) {
    setCache(cacheKey, quote, 35_000);
    return quote;
  }
  return null;
}

function normalizeYahooCrypto(yfQuote, baseSymbol, image = null) {
  if (!yfQuote || yfQuote.assetType !== 'crypto' || !(yfQuote.price > 0)) return null;
  const cleanName = String(yfQuote.name || baseSymbol)
    .replace(/\s+USD$/i, '')
    .trim();
  return {
    ...yfQuote,
    symbol: baseSymbol,
    name: cleanName || baseSymbol,
    assetType: 'crypto',
    exchange: 'CRYPTO',
    image: image || yfQuote.image || null,
  };
}

async function fetchYahooFullQuote(symbol, range = '1D') {
  const cfg = {
    '1D': { r: '1d', i: '5m' },
    '1W': { r: '5d', i: '30m' },
    '1M': { r: '1mo', i: '1d' },
    '3M': { r: '3mo', i: '1d' },
    '1Y': { r: '1y', i: '1wk' },
    'ALL': { r: '5y', i: '1mo' },
  }[range] || { r: '1d', i: '5m' };

  const cacheKey = `yf_full:${symbol}:${range}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${cfg.r}&interval=${cfg.i}`;
  const data = await fetchJson(url, 6000);
  const result = data?.chart?.result?.[0];
  const meta = result?.meta;
  if (!meta || meta.regularMarketPrice == null) return null;

  const timestamps = result.timestamp || [];
  const closes = result.indicators?.quote?.[0]?.close || [];
  const rawSeries = [];
  for (let idx = 0; idx < timestamps.length; idx++) {
    if (typeof closes[idx] === 'number' && Number.isFinite(closes[idx])) {
      rawSeries.push({ t: timestamps[idx] * 1000, p: closes[idx] });
    }
  }
  let series = rawSeries;
  if (series.length > 90) {
    const step = series.length / 90;
    const sampled = [];
    for (let i = 0; i < 90; i++) sampled.push(series[Math.floor(i * step)]);
    sampled[sampled.length - 1] = series[series.length - 1];
    series = sampled;
  }

  const price = Number(meta.regularMarketPrice);
  const base = range === '1D'
    ? Number(meta.chartPreviousClose ?? meta.previousClose ?? (series[0]?.p ?? price))
    : Number(series[0]?.p ?? meta.chartPreviousClose ?? price);
  const change = price - base;
  const changePct = base ? (change / base) * 100 : 0;

  const out = {
    symbol: String(meta.symbol || symbol).toUpperCase(),
    name: meta.shortName || meta.longName || symbol,
    assetType: meta.instrumentType === 'ETF' ? 'etf' : meta.instrumentType === 'CRYPTOCURRENCY' ? 'crypto' : 'stock',
    exchange: meta.fullExchangeName || meta.exchangeName || 'MARKET',
    currency: meta.currency || 'USD',
    price,
    change,
    changePct,
    prevClose: base,
    high: meta.regularMarketDayHigh ?? (series.length ? Math.max(...series.map((s) => s.p)) : price),
    low: meta.regularMarketDayLow ?? (series.length ? Math.min(...series.map((s) => s.p)) : price),
    volume24h: meta.regularMarketVolume ?? null,
    marketCap: null,
    image: null,
    range,
    series,
  };
  setCache(cacheKey, out, 35_000);
  return out;
}

export function registerMarketRoutes(app) {
  // 100% live API search & trending for $cashtags
  app.get('/api/markets/search', async (req, res) => {
    const rawQ = String(req.query.q || '').trim().replace(/^\$/, '').toUpperCase();
    const cacheKey = `mkt_search:${rawQ}`;
    const cached = getCache(cacheKey);
    if (cached) return res.json(cached);

    let items = [];

    if (!rawQ) {
      // Live trending crypto (CoinGecko top markets) + live trending US stocks (Yahoo Finance)
      const [cgTop, yfTrending] = await Promise.all([
        fetchJson('https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=4&page=1&sparkline=true&price_change_percentage=24h', 4500).catch(() => []),
        fetchJson('https://query2.finance.yahoo.com/v1/finance/trending/US?count=5', 4500).catch(() => null),
      ]);

      for (const c of Array.isArray(cgTop) ? cgTop : []) {
        items.push({
          symbol: String(c.symbol || '').toUpperCase(),
          name: c.name || '',
          type: 'crypto',
          coinId: c.id,
          exchange: 'CRYPTO',
          price: c.current_price ?? null,
          changePct: c.price_change_percentage_24h ?? null,
          sparkline: Array.isArray(c.sparkline_in_7d?.price) ? c.sparkline_in_7d.price.slice(-24) : [],
          image: c.image || null,
        });
      }

      const trendSyms = (yfTrending?.finance?.result?.[0]?.quotes || [])
        .map((q) => String(q.symbol || '').toUpperCase())
        .filter((s) => /^[A-Z]{1,5}$/.test(s))
        .slice(0, 4);

      const stockQuotes = await Promise.all(trendSyms.map((s) => fetchYahooQuoteQuick(s)));
      for (const sq of stockQuotes) {
        if (sq) {
          items.push({
            symbol: sq.symbol,
            name: sq.name,
            type: sq.type,
            exchange: sq.exchange,
            price: sq.price,
            changePct: sq.changePct,
            sparkline: sq.sparkline || [],
            image: null,
          });
        }
      }
    } else {
      const [cgRes, yfRes, yfCryptoDirect] = await Promise.all([
        fetchJson(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(rawQ)}`, 4500).catch(() => null),
        fetchJson(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(rawQ)}&quotesCount=6&newsCount=0`, 4500).catch(() => null),
        /^[A-Z0-9]{2,8}$/.test(rawQ) ? fetchYahooQuoteQuick(`${rawQ}-USD`) : Promise.resolve(null),
      ]);

      const cryptoCandidates = (cgRes?.coins || [])
        .filter((c) => c.symbol && c.id)
        .slice(0, 4);
      const stockCandidates = (yfRes?.quotes || [])
        .filter((q) => q.symbol && /^[A-Z]{1,6}$/.test(String(q.symbol).toUpperCase()) && (q.quoteType === 'EQUITY' || q.quoteType === 'ETF'))
        .slice(0, 4);

      const [cryptoPrices, stockQuotes] = await Promise.all([
        fetchCryptoListPrices(cryptoCandidates.map((c) => c.id)),
        Promise.all(stockCandidates.map((s) => fetchYahooQuoteQuick(String(s.symbol).toUpperCase()))),
      ]);

      const missingCrypto = cryptoCandidates.filter((c) => !cryptoPrices[c.id]);
      const yfCryptoFallback = await Promise.all(
        missingCrypto.map((c) => fetchYahooQuoteQuick(`${String(c.symbol).toUpperCase()}-USD`))
      );
      const yfCryptoMap = {};
      missingCrypto.forEach((c, idx) => {
        if (yfCryptoFallback[idx]) yfCryptoMap[c.id] = yfCryptoFallback[idx];
      });

      for (const c of cryptoCandidates) {
        const cp = cryptoPrices[c.id] || yfCryptoMap[c.id];
        items.push({
          symbol: String(c.symbol).toUpperCase(),
          name: c.name,
          type: 'crypto',
          coinId: c.id,
          exchange: 'CRYPTO',
          price: cp?.price ?? null,
          changePct: cp?.changePct ?? null,
          sparkline: cp?.sparkline ?? [],
          image: cryptoPrices[c.id]?.image ?? c.thumb ?? null,
        });
      }

      if (yfCryptoDirect && yfCryptoDirect.type === 'crypto' && yfCryptoDirect.price > 0) {
        const hasExactCrypto = items.some((it) => it.type === 'crypto' && it.symbol === rawQ && it.price != null);
        if (!hasExactCrypto) {
          items.unshift({
            symbol: rawQ,
            name: String(yfCryptoDirect.name || rawQ).replace(/\s+USD$/i, '').trim() || rawQ,
            type: 'crypto',
            exchange: 'CRYPTO',
            price: yfCryptoDirect.price,
            changePct: yfCryptoDirect.changePct,
            sparkline: yfCryptoDirect.sparkline || [],
            image: null,
          });
        }
      }

      for (const sq of stockQuotes) {
        if (sq) {
          items.push({
            symbol: sq.symbol,
            name: sq.name,
            type: sq.type,
            exchange: sq.exchange,
            price: sq.price,
            changePct: sq.changePct,
            sparkline: sq.sparkline || [],
            image: null,
          });
        }
      }
      const seen = new Set();
      const deduped = [];
      for (const it of items) {
        const k = `${it.type}:${it.symbol}`;
        if (!seen.has(k)) {
          seen.add(k);
          deduped.push(it);
        }
      }
      if (rawQ) {
        deduped.sort((a, b) => {
          const aExact = a.symbol === rawQ ? 0 : 1;
          const bExact = b.symbol === rawQ ? 0 : 1;
          if (aExact !== bExact) return aExact - bExact;
          const aHasPrice = a.price != null ? 0 : 1;
          const bHasPrice = b.price != null ? 0 : 1;
          if (aHasPrice !== bHasPrice) return aHasPrice - bHasPrice;
          // When exact symbol collides between native crypto and an ETF/trust (e.g. BTC vs Grayscale BTC ETF), prefer crypto
          const aTypeRank = a.type === 'crypto' ? 0 : a.type === 'stock' ? 1 : 2;
          const bTypeRank = b.type === 'crypto' ? 0 : b.type === 'stock' ? 1 : 2;
          return aTypeRank - bTypeRank;
        });
      }
      items = deduped;
    }

    const payload = { items: items.slice(0, 8) };
    setCache(cacheKey, payload, 25_000);
    return res.json(payload);
  });

  // 100% live API full quote + historical series for CashtagMarketModal & CashtagInlineCard
  app.get('/api/markets/quote/:symbol', async (req, res) => {
    const symbol = String(req.params.symbol || '').trim().replace(/^\$/, '').toUpperCase();
    const range = String(req.query.range || '1D').toUpperCase();
    const reqType = String(req.query.type || 'auto').toLowerCase();
    const reqCoinId = String(req.query.coinId || '').trim();

    if (!symbol || !/^[A-Z0-9.-]{1,12}$/.test(symbol)) {
      return res.status(400).json({ error: 'Invalid ticker symbol' });
    }

    try {
      if (reqType === 'stock' || reqType === 'etf') {
        const stockQuote = await fetchYahooFullQuote(symbol, range);
        if (stockQuote) return res.json(stockQuote);
        return res.status(404).json({ error: `Market data not found for $${symbol}` });
      }

      if (reqType === 'crypto' || reqCoinId) {
        let coinId = reqCoinId;
        let nameHint = symbol;
        const [cgSearch, yfCryptoRaw] = await Promise.all([
          !coinId
            ? fetchJson(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(symbol)}`, 4500).catch(() => null)
            : Promise.resolve(null),
          fetchYahooFullQuote(`${symbol}-USD`, range).catch(() => null),
        ]);
        if (!coinId) {
          const exact = (cgSearch?.coins || []).find((c) => String(c.symbol).toUpperCase() === symbol);
          coinId = exact?.id;
          nameHint = exact?.name || symbol;
        }
        if (coinId) {
          const quote = await fetchCryptoQuote(symbol, coinId, nameHint, range);
          if (quote && quote.price > 0) return res.json(quote);
        }
        const yfCrypto = normalizeYahooCrypto(yfCryptoRaw, symbol);
        if (yfCrypto) return res.json(yfCrypto);
      }

      // Auto-resolve dynamically via Yahoo Finance (both symbol & symbol-USD) + CoinGecko in parallel
      const [stockQuote, yfCryptoRaw, cgSearch] = await Promise.all([
        fetchYahooFullQuote(symbol, range).catch(() => null),
        !symbol.includes('-') ? fetchYahooFullQuote(`${symbol}-USD`, range).catch(() => null) : Promise.resolve(null),
        fetchJson(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(symbol)}`, 4500).catch(() => null),
      ]);

      const exactCoin = (cgSearch?.coins || []).find((c) => String(c.symbol).toUpperCase() === symbol);
      const yfCrypto = normalizeYahooCrypto(yfCryptoRaw, symbol, exactCoin?.large || exactCoin?.thumb || null);

      // Prefer native cryptocurrency over ETF/trust collisions (e.g. $BTC Bitcoin vs Grayscale Bitcoin Mini Trust ETF)
      if (exactCoin?.id && ((exactCoin.market_cap_rank != null && exactCoin.market_cap_rank <= 300) || !stockQuote || stockQuote.assetType === 'crypto')) {
        const quote = await fetchCryptoQuote(symbol, exactCoin.id, exactCoin.name, range);
        if (quote && quote.price > 0) return res.json(quote);
        if (yfCrypto) return res.json(yfCrypto);
      }

      if (
        yfCrypto &&
        (!stockQuote ||
          stockQuote.assetType === 'etf' ||
          /grayscale|ishares|bitwise|wisdomtree|proshares|vaneck|ark 21shares|bitcoin|ethereum|solana|crypto/i.test(stockQuote.name || '') ||
          (yfCrypto.volume24h || 0) >= 1_000_000)
      ) {
        return res.json(yfCrypto);
      }

      if (stockQuote) {
        return res.json(stockQuote);
      }
      if (yfCrypto) {
        return res.json(yfCrypto);
      }
      if (exactCoin?.id) {
        const quote = await fetchCryptoQuote(symbol, exactCoin.id, exactCoin.name, range);
        if (quote && quote.price > 0) return res.json(quote);
      }

      return res.status(404).json({ error: `Market data not found for $${symbol}` });
    } catch {
      return res.status(502).json({ error: 'Market data provider temporarily unavailable' });
    }
  });
}
