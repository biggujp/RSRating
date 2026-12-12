/**
 * RS Stage Scanner
 * ดึงข้อมูลอัตโนมัติทุกวันจาก GitHub Repository: lssee003/relative-strength
 */

const DATA_URLS = {
  stocks: 'https://raw.githubusercontent.com/lssee003/relative-strength/main/output/rs_stocks.csv',
  industries: 'https://raw.githubusercontent.com/lssee003/relative-strength/main/output/rs_industries.csv'
};

const CACHE_KEY = 'rs_scanner_cache_v1';
const CACHE_TTL_MS = 4 * 60 * 60 * 1000; // แคชในเบราว์เซอร์ 4 ชั่วโมง เพื่อความเร็วและลดโหลด
const PAGE_SIZE = 50;

let allStocks = [];
let filteredStocks = [];
let industryMap = new Map(); // Industry Name -> Percentile
let currentPage = 1;
let currentPresetName = 'สะสมเตรียมขึ้น (Accumulation)';

// Preset Configurations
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

// DOM References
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
  kpiAvgRs: document.getElementById('kpiAvgRs'),
  kpiTopIndustry: document.getElementById('kpiTopIndustry'),
  kpiTopIndustryCount: document.getElementById('kpiTopIndustryCount'),
  searchTicker: document.getElementById('searchTicker'),
  minRs: document.getElementById('minRs'),
  maxRs: document.getElementById('maxRs'),
  chkMomentumUp: document.getElementById('chkMomentumUp'),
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

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  loadData(false);
});

function bindEvents() {
  // Preset Buttons
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      applyPreset(btn.dataset.preset);
    });
  });

  // Live Filter Inputs
  const filterInputs = [
    els.searchTicker,
    els.minRs,
    els.maxRs,
    els.chkMomentumUp,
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

  // Refresh Button (Bypass Cache)
  els.btnRefresh.addEventListener('click', () => {
    localStorage.removeItem(CACHE_KEY);
    loadData(true);
  });

  // Reset Filters
  els.btnResetFilters.addEventListener('click', () => {
    document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
    document.querySelector('.preset-btn[data-preset="accumulation"]').classList.add('active');
    els.searchTicker.value = '';
    els.sectorFilter.value = 'ALL';
    els.sortBy.value = 'rs_desc';
    applyPreset('accumulation');
  });

  // Mobile Filter Drawer Toggle
  els.btnToggleFilter.addEventListener('click', () => {
    els.filterPanel.classList.toggle('open');
  });

  // Export CSV
  els.btnExportCsv.addEventListener('click', exportFilteredCsv);

  // Pagination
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
  els.chkTopIndustry.checked = p.topIndustry;
  els.minFromHigh.value = p.minFromHigh;
  els.maxFromHigh.value = p.maxFromHigh;
  els.minVol50.value = String(p.minVol50);
  els.minMarketCap.value = String(p.minMarketCap);
  els.chkRevGrowth.checked = p.revGrowth;

  currentPage = 1;
  runFilterAndRender();
}

async function loadData(forceRefresh = false) {
  setSyncStatus('loading', 'กำลังดึงข้อมูลล่าสุด...');
  els.stateMessage.hidden = false;
  els.tableContainer.hidden = true;
  els.mobileCardList.hidden = true;
  els.paginationBar.hidden = true;

  try {
    // Check LocalStorage Cache first (unless forceRefresh)
    if (!forceRefresh) {
      const cached = getCachedData();
      if (cached) {
        processLoadedData(cached.stocksCsv, cached.industriesCsv, cached.timestamp, true);
        return;
      }
    }

    // Add cache-busting timestamp query param so GitHub CDN serves latest commit
    const bust = `?t=${Date.now()}`;
    const [stocksRes, industriesRes] = await Promise.all([
      fetch(DATA_URLS.stocks + bust),
      fetch(DATA_URLS.industries + bust)
    ]);

    if (!stocksRes.ok) {
      throw new Error(`HTTP ${stocksRes.status} ขณะดึงไฟล์ rs_stocks.csv`);
    }

    const stocksCsv = await stocksRes.text();
    const industriesCsv = industriesRes.ok ? await industriesRes.text() : '';
    const now = Date.now();

    saveCachedData(stocksCsv, industriesCsv, now);
    processLoadedData(stocksCsv, industriesCsv, now, false);
  } catch (err) {
    console.error(err);
    setSyncStatus('error', 'โหลดข้อมูลไม่สำเร็จ');
    els.stateMessage.innerHTML = `
      <p style="color:#ef4444; font-weight:600; margin-bottom:8px;">ไม่สามารถดึงข้อมูลจาก GitHub ได้</p>
      <p style="font-size:0.85rem;">${err.message}</p>
      <button class="btn btn-outline" style="margin-top:12px;" onclick="loadData(true)">ลองใหม่อีกครั้ง</button>
    `;
  }
}

function getCachedData() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Date.now() - parsed.timestamp > CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveCachedData(stocksCsv, industriesCsv, timestamp) {
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ stocksCsv, industriesCsv, timestamp })
    );
  } catch {
    // Ignore quota exceeded if CSV is large
  }
}

function processLoadedData(stocksCsv, industriesCsv, timestamp, fromCache) {
  // Parse Industries CSV
  industryMap.clear();
  if (industriesCsv) {
    const parsedInd = Papa.parse(industriesCsv, { header: true, skipEmptyLines: true });
    parsedInd.data.forEach((row) => {
      if (row.Industry) {
        industryMap.set(row.Industry.trim(), Number(row.Percentile) || 0);
      }
    });
  }

  // Parse Stocks CSV
  const parsedStocks = Papa.parse(stocksCsv, { header: true, skipEmptyLines: true });
  const sectorsSet = new Set();

  allStocks = parsedStocks.data
    .filter((row) => row.Ticker && row.Percentile !== '')
    .map((row) => {
      const rs = parseFloat(row.Percentile) || 0;
      const rs1m = parseFloat(row['1M_RS_Percentile']) || 0;
      const rs3m = parseFloat(row['3M_RS_Percentile']) || 0;
      const rs6m = parseFloat(row['6M_RS_Percentile']) || 0;

      // PctFrom52WkHigh in CSV may be negative decimal (-0.08) or percentage (-8.0)
      let pctHigh = parseFloat(row.PctFrom52WkHigh);
      if (!isNaN(pctHigh) && Math.abs(pctHigh) <= 1.5 && pctHigh !== 0) {
        pctHigh = pctHigh * 100;
      }

      const sector = (row.Sector || 'Other').trim();
      const industry = (row.Industry || 'Other').trim();
      if (sector) sectorsSet.add(sector);

      return {
        rank: parseInt(row.Rank, 10) || 9999,
        ticker: row.Ticker.trim(),
        exchange: (row.Exchange || '').trim(),
        sector,
        industry,
        industryRs: industryMap.get(industry) ?? null,
        rs,
        rs1m,
        rs3m,
        rs6m,
        rsGain1m: rs - rs1m,
        price: parseFloat(row.Price) || 0,
        marketCap: parseFloat(row.MarketCap) || 0,
        pctFromHigh: isNaN(pctHigh) ? -100 : pctHigh,
        avgVol50: parseFloat(row.AvgVol50) || 0,
        revGrowth: row.RevenueGrowth !== '' && row.RevenueGrowth != null ? parseFloat(row.RevenueGrowth) : null
      };
    });

  // Populate Sector Dropdown
  const sortedSectors = Array.from(sectorsSet).sort();
  els.sectorFilter.innerHTML = '<option value="ALL">ทุก Sector</option>';
  sortedSectors.forEach((sec) => {
    const opt = document.createElement('option');
    opt.value = sec;
    opt.textContent = sec;
    els.sectorFilter.appendChild(opt);
  });

  // Update Sync Status Badge
  const timeStr = new Date(timestamp).toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit'
  });
  setSyncStatus(
    'online',
    `ซิงก์ล่าสุด ${timeStr} (${fromCache ? 'แคช' : 'สดจาก GitHub'})`
  );

  els.kpiTotal.textContent = allStocks.length.toLocaleString();
  els.stateMessage.hidden = true;

  runFilterAndRender();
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

  // Sort Results
  const sortMode = els.sortBy.value;
  filteredStocks.sort((a, b) => {
    switch (sortMode) {
      case 'rs_gain_desc':
        return b.rsGain1m - a.rsGain1m || b.rs - a.rs;
      case 'high_asc':
        return b.pctFromHigh - a.pctFromHigh; // ใกล้ 0% มากที่สุดขึ้นก่อน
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

  // Find Top Industry among filtered stocks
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

  // Render Desktop Table Rows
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

  // Render Mobile Cards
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
    '﻿' + [headers.join(','), ...rows.map((r) => r.join(','))].join('
');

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
