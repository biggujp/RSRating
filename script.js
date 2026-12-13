/**
 * RS Stage Scanner (Fast + Multi-CDN Fallback + Web Worker CSV Parsing)
 * ดึงข้อมูลจาก lssee003/relative-strength แบบไม่ค้างหน้าจอและมีระบบสำรองหลายช่องทาง
 */

const MIRROR_SOURCES = [
  {
    name: 'GitHub Raw',
    stocks: 'https://raw.githubusercontent.com/lssee003/relative-strength/main/output/rs_stocks.csv',
    industries: 'https://raw.githubusercontent.com/lssee003/relative-strength/main/output/rs_industries.csv'
  },
  {
    name: 'jsDelivr CDN',
    stocks: 'https://cdn.jsdelivr.net/gh/lssee003/relative-strength@main/output/rs_stocks.csv',
    industries: 'https://cdn.jsdelivr.net/gh/lssee003/relative-strength@main/output/rs_industries.csv'
  },
  {
    name: 'GitHack Mirror',
    stocks: 'https://raw.githack.com/lssee003/relative-strength/main/output/rs_stocks.csv',
    industries: 'https://raw.githack.com/lssee003/relative-strength/main/output/rs_industries.csv'
  }
];

const CACHE_KEY = 'rs_scanner_parsed_v2';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // แคชข้อมูลที่ประมวลผลแล้ว 6 ชั่วโมง
const FETCH_TIMEOUT_MS = 12000; // ตัดต่อถ้าแหล่งข้อมูลใดช้าเกิน 12 วินาที แล้วสลับสำรองทันที
const PAGE_SIZE = 50;
const DATA_DATE_KEY = 'rs_scanner_data_date_v1';

let allStocks = [];
let filteredStocks = [];
let industryMap = new Map();
let currentPage = 1;
let currentPresetName = 'สะสมเตรียมขึ้น (Accumulation)';

const PRESETS = {
  accumulation: {
    label: 'สะสมเตรียมขึ้น (Accumulation)',
    minRs: 80,
    maxRs: 95,
    momentumUp: true,
    topIndustry: false,
    minFromHigh: -15,
    maxFromHigh: -2,
    minVol50: 300000,
    minMarketCap: 1000000000,
    revGrowth: false
  },
  early_base: {
    label: 'ต้นรอบสร้างฐาน (Early Stage)',
    minRs: 70,
    maxRs: 88,
    momentumUp: true,
    topIndustry: false,
    minFromHigh: -22,
    maxFromHigh: -5,
    minVol50: 300000,
    minMarketCap: 500000000,
    revGrowth: false
  },
  leader_breakout: {
    label: 'หุ้นผู้นำจ่อเบรก (Power Leader)',
    minRs: 90,
    maxRs: 99,
    momentumUp: false,
    topIndustry: true,
    minFromHigh: -6,
    maxFromHigh: 0,
    minVol50: 500000,
    minMarketCap: 2000000000,
    revGrowth: true
  },
  stage3: {
    label: 'ขึ้นยอด / แจกของ (Stage 3)',
    minRs: 50,
    maxRs: 95,
    momentumUp: false,
    momentumDown: true,
    topIndustry: false,
    minFromHigh: -20,
    maxFromHigh: -2,
    minVol50: 300000,
    minMarketCap: 1000000000,
    revGrowth: false
  },
  stage4: {
    label: 'ขาลง / แจกของหนัก (Stage 4)',
    minRs: 0,
    maxRs: 45,
    momentumUp: false,
    momentumDown: true,
    topIndustry: false,
    minFromHigh: -99,
    maxFromHigh: -20,
    minVol50: 300000,
    minMarketCap: 300000000,
    revGrowth: false
  },
  all: {
    label: 'แสดงทั้งหมด (ไม่กรอง)',
    minRs: 0,
    maxRs: 99,
    momentumUp: false,
    topIndustry: false,
    minFromHigh: -99,
    maxFromHigh: 0,
    minVol50: 0,
    minMarketCap: 0,
    revGrowth: false
  }
};

const els = {
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText'),
  btnRefresh: document.getElementById('btnRefresh'),
  btnExportCsv: document.getElementById('btnExportCsv'),
  btnResetFilters: document.getElementById('btnResetFilters'),
  btnToggleFilter: document.getElementById('btnToggleFilter'),
  filterPanel: document.getElementById('filterPanel'),
  kpiTotal: document.getElementById('kpiTotal'),
  kpiMatched: document.getElementById('kpiMatched'),
  kpiPresetLabel: document.getElementById('kpiPresetLabel'),
  kpiUpdateInfo: document.getElementById('kpiUpdateInfo'),
  kpiAvgRs: document.getElementById('kpiAvgRs'),
  kpiTopIndustry: document.getElementById('kpiTopIndustry'),
  kpiTopIndustryCount: document.getElementById('kpiTopIndustryCount'),
  searchTicker: document.getElementById('searchTicker'),
  minRs: document.getElementById('minRs'),
  maxRs: document.getElementById('maxRs'),
  chkMomentumUp: document.getElementById('chkMomentumUp'),
  chkMomentumDown: document.getElementById('chkMomentumDown'),
  chkTopIndustry: document.getElementById('chkTopIndustry'),
  minFromHigh: document.getElementById('minFromHigh'),
  maxFromHigh: document.getElementById('maxFromHigh'),
  minVol50: document.getElementById('minVol50'),
  minMarketCap: document.getElementById('minMarketCap'),
  sectorFilter: document.getElementById('sectorFilter'),
  chkRevGrowth: document.getElementById('chkRevGrowth'),
  sortBy: document.getElementById('sortBy'),
  displayCount: document.getElementById('displayCount'),
  stateMessage: document.getElementById('stateMessage'),
  tableContainer: document.getElementById('tableContainer'),
  stockTableBody: document.getElementById('stockTableBody'),
  mobileCardList: document.getElementById('mobileCardList'),
  paginationBar: document.getElementById('paginationBar'),
  btnPrevPage: document.getElementById('btnPrevPage'),
  btnNextPage: document.getElementById('btnNextPage'),
  pageInfo: document.getElementById('pageInfo')
};

document.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  loadData(false);
});

window.loadData = loadData;

function setLoadingDetail(msg) {
  const detailEl = document.getElementById('loadingDetail');
  if (detailEl) detailEl.textContent = msg;
}

function bindEvents() {
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      applyPreset(btn.dataset.preset);
    });
  });

  const filterInputs = [
    els.searchTicker,
    els.minRs,
    els.maxRs,
    els.chkMomentumUp,
    els.chkMomentumDown,
    els.chkTopIndustry,
    els.minFromHigh,
    els.maxFromHigh,
    els.minVol50,
    els.minMarketCap,
    els.sectorFilter,
    els.chkRevGrowth,
    els.sortBy
  ];

  filterInputs.forEach((el) => {
    el.addEventListener('input', () => {
      currentPage = 1;
      runFilterAndRender();
    });
    el.addEventListener('change', () => {
      currentPage = 1;
      runFilterAndRender();
    });
  });

  els.chkMomentumUp.addEventListener('change', () => {
    if (els.chkMomentumUp.checked) els.chkMomentumDown.checked = false;
    currentPage = 1;
    runFilterAndRender();
  });
  els.chkMomentumDown.addEventListener('change', () => {
    if (els.chkMomentumDown.checked) els.chkMomentumUp.checked = false;
    currentPage = 1;
    runFilterAndRender();
  });

  els.btnRefresh.addEventListener('click', () => {
    localStorage.removeItem(CACHE_KEY);
    loadData(true);
  });

  els.btnResetFilters.addEventListener('click', () => {
    document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
    document.querySelector('.preset-btn[data-preset="accumulation"]').classList.add('active');
    els.searchTicker.value = '';
    els.sectorFilter.value = 'ALL';
    els.sortBy.value = 'rs_desc';
    applyPreset('accumulation');
  });

  els.btnToggleFilter.addEventListener('click', () => {
    els.filterPanel.classList.toggle('open');
  });

  els.btnExportCsv.addEventListener('click', exportFilteredCsv);

  els.btnPrevPage.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage--;
      renderCurrentPage();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  els.btnNextPage.addEventListener('click', () => {
    const totalPages = Math.ceil(filteredStocks.length / PAGE_SIZE);
    if (currentPage < totalPages) {
      currentPage++;
      renderCurrentPage();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

function applyPreset(presetKey) {
  const p = PRESETS[presetKey];
  if (!p) return;
  currentPresetName = p.label;
  els.kpiPresetLabel.textContent = `โหมด: ${p.label}`;

  els.minRs.value = p.minRs;
  els.maxRs.value = p.maxRs;
  els.chkMomentumUp.checked = p.momentumUp;
  els.chkMomentumDown.checked = !!p.momentumDown;
  els.chkTopIndustry.checked = p.topIndustry;
  els.minFromHigh.value = p.minFromHigh;
  els.maxFromHigh.value = p.maxFromHigh;
  els.minVol50.value = String(p.minVol50);
  els.minMarketCap.value = String(p.minMarketCap);
  els.chkRevGrowth.checked = p.revGrowth;

  currentPage = 1;
  runFilterAndRender();
}

async function fetchWithTimeout(url, timeoutMs = FETCH_TIMEOUT_MS, forceBust = false) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const targetUrl = forceBust ? `${url}?v=${Date.now()}` : url;
    const res = await fetch(targetUrl, {
      signal: controller.signal,
      cache: forceBust ? 'reload' : 'default'
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function parseCsvAsync(csvText, useWorker = true) {
  return new Promise((resolve, reject) => {
    if (!csvText) {
      resolve([]);
      return;
    }
    Papa.parse(csvText, {
      header: true,
      skipEmptyLines: true,
      worker: useWorker && typeof Worker !== 'undefined',
      complete: (results) => resolve(results.data || []),
      error: (err) => {
        if (useWorker) {
          // Fallback to main thread if worker fails
          Papa.parse(csvText, {
            header: true,
            skipEmptyLines: true,
            worker: false,
            complete: (r2) => resolve(r2.data || []),
            error: (e2) => reject(e2)
          });
        } else {
          reject(err);
        }
      }
    });
  });
}

async function loadData(forceRefresh = false) {
  setSyncStatus('loading', 'กำลังโหลด...');
  els.stateMessage.hidden = false;
  els.stateMessage.innerHTML = `
    <div class="spinner"></div>
    <p id="loadingDetail">กำลังเตรียมข้อมูลหุ้น...</p>
  `;
  els.tableContainer.hidden = true;
  els.mobileCardList.hidden = true;
  els.paginationBar.hidden = true;

  try {
    if (!forceRefresh) {
      const cached = getCachedParsed();
      if (cached) {
        setLoadingDetail('กำลังเปิดข้อมูลจากแคช...');
        applyParsedDataset(cached.stocks, cached.industries, cached.timestamp, true);
        return;
      }
    }

    let stocksCsv = null;
    let industriesCsv = '';
    let usedSourceName = '';
    const errors = [];

    for (const src of MIRROR_SOURCES) {
      try {
        setLoadingDetail(`กำลังดึงข้อมูลจาก ${src.name}...`);
        const [sCsv, iCsv] = await Promise.all([
          fetchWithTimeout(src.stocks, FETCH_TIMEOUT_MS, forceRefresh),
          fetchWithTimeout(src.industries, 8000, forceRefresh).catch(() => '')
        ]);
        if (sCsv && sCsv.includes('Ticker')) {
          stocksCsv = sCsv;
          industriesCsv = iCsv;
          usedSourceName = src.name;
          break;
        }
        throw new Error('ไฟล์ข้อมูลไม่ถูกต้อง');
      } catch (err) {
        const reason = err.name === 'AbortError' ? 'หมดเวลาเชื่อมต่อ (Timeout)' : err.message;
        errors.push(`${src.name}: ${reason}`);
      }
    }

    if (!stocksCsv) {
      throw new Error(errors.join(' | ') || 'ไม่สามารถเชื่อมต่อแหล่งข้อมูลได้');
    }

    setLoadingDetail(`กำลังประมวลผลข้อมูล ~6,000 หุ้น (${usedSourceName})...`);
    const [rawStocks, rawIndustries] = await Promise.all([
      parseCsvAsync(stocksCsv, true),
      parseCsvAsync(industriesCsv, false)
    ]);

    const industriesList = [];
    rawIndustries.forEach((row) => {
      if (row.Industry) {
        industriesList.push([row.Industry.trim(), Number(row.Percentile) || 0]);
      }
    });
    const indLookup = new Map(industriesList);

    const stocksList = rawStocks
      .filter((row) => row.Ticker && row.Percentile !== '')
      .map((row) => {
        const rs = parseFloat(row.Percentile) || 0;
        const rs1m = parseFloat(row['1M_RS_Percentile']) || 0;
        const rs3m = parseFloat(row['3M_RS_Percentile']) || 0;
        const rs6m = parseFloat(row['6M_RS_Percentile']) || 0;

        // แหล่งข้อมูลส่งค่า PctFrom52WkHigh มาเป็นเปอร์เซ็นต์อยู่แล้ว (เช่น -3.54 = ต่ำกว่า High 3.54%)
        const pctHigh = parseFloat(row.PctFrom52WkHigh);

        const sector = (row.Sector || 'Other').trim();
        const industry = (row.Industry || 'Other').trim();

        return {
          rank: parseInt(row.Rank, 10) || 9999,
          ticker: row.Ticker.trim(),
          exchange: (row.Exchange || '').trim(),
          sector,
          industry,
          industryRs: indLookup.has(industry) ? indLookup.get(industry) : null,
          rs,
          rs1m,
          rs3m,
          rs6m,
          rsGain1m: rs - rs1m,
          price: parseFloat(row.Price) || 0,
          marketCap: parseFloat(row.MarketCap) || 0,
          pctFromHigh: isNaN(pctHigh) ? -100 : pctHigh,
          avgVol50: parseFloat(row.AvgVol50) || 0,
          revGrowth:
            row.RevenueGrowth !== '' && row.RevenueGrowth != null
              ? parseFloat(row.RevenueGrowth)
              : null
        };
      });

    const now = Date.now();
    saveCachedParsed(stocksList, industriesList, now);
    applyParsedDataset(stocksList, industriesList, now, false, usedSourceName);
  } catch (err) {
    console.error(err);
    setSyncStatus('error', 'ดึงข้อมูลไม่สำเร็จ');
    els.stateMessage.innerHTML = `
      <p style="color:#ef4444; font-weight:600; margin-bottom:8px;">ดึงข้อมูลไม่สำเร็จหรือใช้เวลานานเกินกำหนด</p>
      <p style="font-size:0.83rem; color:#94a3b8; margin-bottom:14px;">สาเหตุ: ${err.message}</p>
      <button type="button" class="btn btn-primary" onclick="window.loadData(true)">ลองดึงข้อมูลใหม่อีกครั้ง</button>
    `;
  }
}

function getCachedParsed() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.stocks) || parsed.stocks.length === 0) return null;
    if (Date.now() - parsed.timestamp > CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveCachedParsed(stocks, industries, timestamp) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ stocks, industries, timestamp }));
  } catch {
    // Ignore if storage quota is full
  }
}

function applyParsedDataset(stocks, industries, timestamp, fromCache, sourceName = '') {
  allStocks = stocks;
  industryMap = new Map(industries || []);

  const sectorsSet = new Set();
  allStocks.forEach((s) => {
    if (s.sector) sectorsSet.add(s.sector);
  });

  const sortedSectors = Array.from(sectorsSet).sort();
  els.sectorFilter.innerHTML = '<option value="ALL">ทุก Sector</option>';
  sortedSectors.forEach((sec) => {
    const opt = document.createElement('option');
    opt.value = sec;
    opt.textContent = sec;
    els.sectorFilter.appendChild(opt);
  });

  const timeStr = new Date(timestamp).toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit'
  });
  const tag = fromCache ? 'แคช' : sourceName || 'อัปเดตสด';
  setSyncStatus('online', `ซิงก์ ${timeStr} (${tag})`);

  els.kpiTotal.textContent = allStocks.length.toLocaleString();
  els.stateMessage.hidden = true;
  refreshDataDate();

  runFilterAndRender();
}

function refreshDataDate() {
  const render = (iso) => {
    if (!iso) return;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return;
    const dateStr = d.toLocaleDateString('th-TH', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
    els.kpiUpdateInfo.textContent = `ข้อมูล ณ ${dateStr} • อัปเดตทุกวันหลังตลาดสหรัฐฯ ปิด`;
  };

  try {
    const cached = JSON.parse(localStorage.getItem(DATA_DATE_KEY) || 'null');
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      render(cached.date);
      return;
    }
  } catch {
    // ignore bad cache
  }

  // ดึงวันที่อัปเดตล่าสุดของไฟล์ข้อมูลจาก GitHub API (ถ้าล้มเหลวก็ข้ามไปเงียบ ๆ)
  fetch(
    'https://api.github.com/repos/lssee003/relative-strength/commits?path=output/rs_stocks.csv&per_page=1',
    { headers: { Accept: 'application/vnd.github+json' } }
  )
    .then((res) => (res.ok ? res.json() : null))
    .then((list) => {
      const iso = list && list[0] && list[0].commit && list[0].commit.committer.date;
      if (!iso) return;
      render(iso);
      try {
        localStorage.setItem(
          DATA_DATE_KEY,
          JSON.stringify({ date: iso, timestamp: Date.now() })
        );
      } catch {
        // ignore quota
      }
    })
    .catch(() => {});
}

function setSyncStatus(state, text) {
  els.statusDot.className = `status-dot ${state}`;
  els.statusText.textContent = text;
}

function runFilterAndRender() {
  const query = els.searchTicker.value.trim().toUpperCase();
  const minRs = parseFloat(els.minRs.value) || 0;
  const maxRs = parseFloat(els.maxRs.value) || 99;
  const requireMomentum = els.chkMomentumUp.checked;
  // กันสถานะชนกันชั่วขณะตอนสลับ checkbox: ถ้าติ๊กทั้งคู่ ให้ยึด "เร่งตัวขึ้น" ก่อน
  const requireMomentumDown = els.chkMomentumDown.checked && !requireMomentum;
  const requireTopInd = els.chkTopIndustry.checked;
  const minFromHigh = parseFloat(els.minFromHigh.value);
  const maxFromHigh = parseFloat(els.maxFromHigh.value);
  const minVol50 = parseFloat(els.minVol50.value) || 0;
  const minMcap = parseFloat(els.minMarketCap.value) || 0;
  const sector = els.sectorFilter.value;
  const requireRevGrowth = els.chkRevGrowth.checked;

  filteredStocks = allStocks.filter((s) => {
    if (query) {
      const matchTicker = s.ticker.includes(query);
      const matchInd = s.industry.toUpperCase().includes(query);
      const matchSec = s.sector.toUpperCase().includes(query);
      if (!matchTicker && !matchInd && !matchSec) return false;
    }

    if (s.rs < minRs || s.rs > maxRs) return false;

    if (requireMomentum) {
      if (!(s.rs > s.rs1m && s.rs1m >= s.rs3m && s.rs3m > 0)) return false;
    }

    if (requireMomentumDown) {
      if (!(s.rs < s.rs1m && s.rs1m <= s.rs3m)) return false;
    }

    if (requireTopInd) {
      if (s.industryRs === null || s.industryRs < 75) return false;
    }

    if (!isNaN(minFromHigh) && s.pctFromHigh < minFromHigh) return false;
    if (!isNaN(maxFromHigh) && s.pctFromHigh > maxFromHigh) return false;

    if (s.avgVol50 < minVol50) return false;
    if (s.marketCap < minMcap) return false;

    if (sector !== 'ALL' && s.sector !== sector) return false;

    if (requireRevGrowth) {
      if (s.revGrowth === null || s.revGrowth <= 0) return false;
    }

    return true;
  });

  const sortMode = els.sortBy.value;
  filteredStocks.sort((a, b) => {
    switch (sortMode) {
      case 'rs_gain_desc':
        return b.rsGain1m - a.rsGain1m || b.rs - a.rs;
      case 'high_asc':
        return b.pctFromHigh - a.pctFromHigh;
      case 'vol_desc':
        return b.avgVol50 - a.avgVol50;
      case 'mcap_desc':
        return b.marketCap - a.marketCap;
      case 'rs_desc':
      default:
        return b.rs - a.rs || b.rsGain1m - a.rsGain1m;
    }
  });

  updateKpis();
  renderCurrentPage();
}

function updateKpis() {
  const count = filteredStocks.length;
  els.kpiMatched.textContent = count.toLocaleString();
  els.displayCount.textContent = count.toLocaleString();

  if (count === 0) {
    els.kpiAvgRs.textContent = '-';
    els.kpiTopIndustry.textContent = '-';
    els.kpiTopIndustryCount.textContent = 'ไม่มีหุ้นที่เข้าเกณฑ์';
    return;
  }

  const avgRs = filteredStocks.reduce((acc, s) => acc + s.rs, 0) / count;
  els.kpiAvgRs.textContent = avgRs.toFixed(1);

  const indCounts = {};
  filteredStocks.forEach((s) => {
    if (s.industry && s.industry !== 'Other') {
      indCounts[s.industry] = (indCounts[s.industry] || 0) + 1;
    }
  });

  let topInd = '-';
  let topCount = 0;
  for (const [ind, c] of Object.entries(indCounts)) {
    if (c > topCount) {
      topInd = ind;
      topCount = c;
    }
  }

  els.kpiTopIndustry.textContent = topInd;
  els.kpiTopIndustryCount.textContent = `พบ ${topCount} ตัวในกลุ่มนี้`;
}

const STAGE_META = {
  1: { cls: 's1', label: 'S1', title: 'Stage 1: สร้างฐาน / สะสม' },
  2: { cls: 's2', label: 'S2', title: 'Stage 2: ระยะขึ้น / ผู้นำ' },
  3: { cls: 's3', label: 'S3', title: 'Stage 3: ขึ้นยอด / แจกของ' },
  4: { cls: 's4', label: 'S4', title: 'Stage 4: ขาลง / อ่อนแรง' }
};

// ประเมินระยะคร่าว ๆ จาก RS กับโมเมนตัม (ไม่ใช่คำแนะนำลงทุน)
function classifyStage(s) {
  const down = s.rs < s.rs1m && s.rs1m <= s.rs3m;
  const up = s.rs > s.rs1m && s.rs1m >= s.rs3m;
  if (down && s.rs <= 45 && s.pctFromHigh <= -20) return 4;
  if (down && s.rs <= 45) return 4;
  if (down && (s.rs3m >= 70 || s.pctFromHigh <= -10)) return 3;
  if (up && s.rs >= 75) return 2;
  if (down) return 3;
  return s.rs >= 70 && s.pctFromHigh >= -15 ? 2 : 1;
}

function stageBadge(s) {
  const meta = STAGE_META[classifyStage(s)];
  return `<span class="stage-pill ${meta.cls}" title="${meta.title}">${meta.label}</span>`;
}

function renderCurrentPage() {
  const total = filteredStocks.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;

  if (total === 0) {
    els.tableContainer.hidden = true;
    els.mobileCardList.hidden = true;
    els.paginationBar.hidden = true;
    els.stateMessage.hidden = false;
    els.stateMessage.innerHTML = `
      <p style="font-weight:600; color:#f1f5f9; margin-bottom:6px;">ไม่พบหุ้นที่ตรงตามเงื่อนไขทั้งหมด</p>
      <p style="font-size:0.85rem;">ลองขยายช่วงค่า RS หรือลดเงื่อนไขระยะห่างจาก 52W High ลงเล็กน้อย</p>
    `;
    return;
  }

  els.stateMessage.hidden = true;
  els.tableContainer.hidden = false;
  els.mobileCardList.hidden = false;
  els.paginationBar.hidden = totalPages <= 1;
  els.pageInfo.textContent = `หน้า ${currentPage} จาก ${totalPages}`;
  els.btnPrevPage.disabled = currentPage === 1;
  els.btnNextPage.disabled = currentPage === totalPages;

  const start = (currentPage - 1) * PAGE_SIZE;
  const pageItems = filteredStocks.slice(start, start + PAGE_SIZE);

  els.stockTableBody.innerHTML = pageItems
    .map((s) => {
      const tvUrl = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(s.ticker)}`;
      const gainStr = s.rsGain1m >= 0 ? `+${s.rsGain1m.toFixed(0)}` : s.rsGain1m.toFixed(0);
      const pillClass = s.rs >= 85 ? 'rs-pill' : 'rs-pill mid';

      return `
        <tr onclick="window.open('${tvUrl}', '_blank', 'noopener')">
          <td>
            <div class="ticker-cell">
              <span class="ticker-symbol">${s.ticker}</span>
              <span class="ticker-exch">${s.exchange}</span>
              ${stageBadge(s)}
            </div>
          </td>
          <td><span class="${pillClass}">${s.rs.toFixed(0)}</span></td>
          <td>
            <div class="rs-trend">
              <span>${s.rs3m.toFixed(0)}</span> &rarr;
              <span>${s.rs1m.toFixed(0)}</span> &rarr;
              <strong style="color:#f1f5f9">${s.rs.toFixed(0)}</strong>
              <span class="up-tag">(${gainStr})</span>
            </div>
          </td>
          <td class="num">$${s.price.toFixed(2)}</td>
          <td class="num">${s.pctFromHigh.toFixed(1)}%</td>
          <td class="num">${formatCompactNumber(s.avgVol50)}</td>
          <td class="num">$${formatCompactNumber(s.marketCap)}</td>
          <td class="sector-cell">
            <div class="sector-name">${s.sector}</div>
            <div class="industry-name" title="${s.industry}">${s.industry}</div>
          </td>
          <td class="num">${s.industryRs !== null ? s.industryRs.toFixed(0) : '-'}</td>
          <td onclick="event.stopPropagation()">
            <a class="tv-link" href="${tvUrl}" target="_blank" rel="noopener noreferrer">กราฟ &nearr;</a>
          </td>
        </tr>
      `;
    })
    .join('');

  els.mobileCardList.innerHTML = pageItems
    .map((s) => {
      const tvUrl = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(s.ticker)}`;
      const gainStr = s.rsGain1m >= 0 ? `+${s.rsGain1m.toFixed(0)}` : s.rsGain1m.toFixed(0);
      const pillClass = s.rs >= 85 ? 'rs-pill' : 'rs-pill mid';

      return `
        <article class="stock-card">
          <div class="stock-card-top">
            <div>
              <div style="display:flex; align-items:center; gap:8px;">
                <span class="ticker-symbol" style="font-size:1.05rem;">${s.ticker}</span>
                <span class="ticker-exch">${s.exchange}</span>
                ${stageBadge(s)}
              </div>
              <div class="industry-name" style="margin-top:2px;">${s.sector} &bull; ${s.industry}</div>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="${pillClass}">RS ${s.rs.toFixed(0)}</span>
              <a class="tv-link" href="${tvUrl}" target="_blank" rel="noopener noreferrer">กราฟ &nearr;</a>
            </div>
          </div>

          <div class="stock-card-grid">
            <div>
              <span>ราคาปิด</span>
              <strong>$${s.price.toFixed(2)}</strong>
            </div>
            <div>
              <span>ห่าง 52W High</span>
              <strong>${s.pctFromHigh.toFixed(1)}%</strong>
            </div>
            <div>
              <span>RS 3M&rarr;1M&rarr;Now</span>
              <strong>${s.rs3m.toFixed(0)}&rarr;${s.rs1m.toFixed(0)}&rarr;${s.rs.toFixed(0)} (${gainStr})</strong>
            </div>
            <div>
              <span>Vol 50D</span>
              <strong>${formatCompactNumber(s.avgVol50)}</strong>
            </div>
            <div>
              <span>Market Cap</span>
              <strong>$${formatCompactNumber(s.marketCap)}</strong>
            </div>
            <div>
              <span>Ind. RS</span>
              <strong>${s.industryRs !== null ? s.industryRs.toFixed(0) : '-'}</strong>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function formatCompactNumber(num) {
  if (!num || isNaN(num)) return '-';
  if (num >= 1e12) return (num / 1e12).toFixed(2) + 'T';
  if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
  if (num >= 1e6) return (num / 1e6).toFixed(1) + 'M';
  if (num >= 1e3) return (num / 1e3).toFixed(0) + 'K';
  return num.toFixed(0);
}

function exportFilteredCsv() {
  if (filteredStocks.length === 0) {
    alert('ไม่มีข้อมูลสำหรับ Export');
    return;
  }

  const headers = [
    'Ticker',
    'Exchange',
    'RS_Percentile',
    '1M_RS',
    '3M_RS',
    'Price',
    'PctFrom52WkHigh',
    'AvgVol50',
    'MarketCap',
    'Sector',
    'Industry',
    'Industry_RS'
  ];

  const rows = filteredStocks.map((s) => [
    s.ticker,
    s.exchange,
    s.rs,
    s.rs1m,
    s.rs3m,
    s.price,
    s.pctFromHigh.toFixed(2),
    s.avgVol50,
    s.marketCap,
    `"${s.sector.replace(/"/g, '""')}"`,
    `"${s.industry.replace(/"/g, '""')}"`,
    s.industryRs ?? ''
  ]);

  const csvContent =
    '﻿' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `rs_stage_accumulation_${dateStr}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
