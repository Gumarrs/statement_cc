/**
 * ============================================================================
 * STATEMENT COST CONTROL GENERATOR
 * Sumber data : Folder Google Drive (Tahun > Bulan > DATA ANALYSIS - <STORE>)
 * Sumber finding : Folder Finding (Tahun > "2026 - November"), sheet sesuai CONFIG.FINDING_SHEETS
 * ============================================================================
 */

const CONFIG = {
  // Folder data analysis: root > 2025 / 2026 > "2026 - Januari" > "DATA ANALYSIS - <STORE>"
  ROOT_FOLDER_ID: "1d6SIwk4rwlt5YeaQO-AVJEeni0y6Z3YB",
  FILE_PREFIX: "DATA ANALYSIS - ",

  // Folder finding: root > 2026 > file spreadsheet "2026 - November"
  FINDING_ROOT_FOLDER_ID: "1nSNdRVzE58lvDUgxU0iDFVWhW3DaUI-v",
  FINDING_SHEETS: ["REGION 1", "REGION 2"],

  // Daftar store (HURUF BESAR). Ejaan harus sama dengan nama di file "DATA ANALYSIS - <STORE>"
  // dan dengan kolom STORE di file finding. Link per store tidak diperlukan lagi.
  STORES: [
    "HARAPAN INDAH", "JELAMBAR", "PONDOK UNGU", "GRAND WISATA", "RA KARTINI",
    "PETUKANGAN", "KALIDERES", "GREEN VILLE", "PEKAYON", "JATIASIH",
    "JABABEKA", "JAGAKARSA", "JATIWARINGIN", "BUARAN", "TAMBUN",
    "SAWANGAN", "SEMANAN", "KARANG SATRIA", "CIJANTUNG", "CITRA RAYA",
    "CILEDUG", "BINTARO", "CIOMAS", "TAJUR", "CIRENDEU",
    "KARAWANG", "MERUYA", "PEJATEN", "CIBINONG", "CIANGSANA",
    "BINTARA", "BOJONGSARI", "TOLE ISKANDAR", "CINERE", "CIPAYUNG",
    "MODERNLAND", "CIKARANG", "GRAHA RAYA", "PULOGEBANG", "PAMULANG",
    "KARAWACI", "RADAR AURI", "SUKARAJA", "CIPONDOH", "MEGA CIKARANG",
    "SERUA", "KARAWANG KOSAMBI", "SUBANG", "PURWAKARTA", "BALARAJA",
    "CILEGON", "CIKAMPEK", "SERANG"
  ]
};

const MONTH_LABEL = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli",
                     "Agustus", "September", "Oktober", "November", "Desember"];
const MONTH_ALIAS = [["JANUARI", "JANUARY"], ["FEBRUARI", "FEBRUARY"], ["MARET", "MARCH"], ["APRIL"],
                     ["MEI", "MAY"], ["JUNI", "JUNE"], ["JULI", "JULY"], ["AGUSTUS", "AUGUST"],
                     ["SEPTEMBER"], ["OKTOBER", "OCTOBER"], ["NOVEMBER"], ["DESEMBER", "DECEMBER"]];

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Cost Control - Statement Generator')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * ============================================================================
 * NAVIGASI FOLDER DRIVE
 * ============================================================================
 */
function getStoreList() {
  return CONFIG.STORES;
}

function norm_(s) {
  return String(s || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
}

function monthIndexFromName_(name) {
  const n = " " + norm_(name) + " ";
  for (let i = 0; i < MONTH_ALIAS.length; i++) {
    for (let j = 0; j < MONTH_ALIAS[i].length; j++) {
      if (n.indexOf(" " + MONTH_ALIAS[i][j] + " ") > -1) return i;
    }
  }
  return -1;
}

// Dropdown tahun: subfolder 4 digit di root
function getYearList() {
  const out = [];
  const it = DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID).getFolders();
  while (it.hasNext()) {
    const nm = it.next().getName().trim();
    if (/^\d{4}$/.test(nm)) out.push(nm);
  }
  return out.sort().reverse();
}

// Dropdown bulan: subfolder di dalam folder tahun, mis. "2026 - Januari"
function getMonthList(year) {
  const yIt = DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID).getFoldersByName(String(year));
  if (!yIt.hasNext()) return [];
  const out = [];
  const it = yIt.next().getFolders();
  while (it.hasNext()) {
    const f = it.next();
    const idx = monthIndexFromName_(f.getName());
    if (idx > -1) out.push({ id: f.getId(), label: MONTH_LABEL[idx], order: idx });
  }
  return out.sort(function(a, b) { return a.order - b.order; });
}

// Peta semua Google Sheet di folder bulan (cache 10 menit)
function getMonthFileMap_(monthFolderId, forceRefresh) {
  const cache = CacheService.getScriptCache();
  const key = "MF_" + monthFolderId;
  if (!forceRefresh) {
    const hit = cache.get(key);
    if (hit) return JSON.parse(hit);
  }
  const map = {};
  const it = DriveApp.getFolderById(monthFolderId).getFilesByType(MimeType.GOOGLE_SHEETS);
  while (it.hasNext()) {
    const f = it.next();
    map[norm_(f.getName())] = { id: f.getId(), name: f.getName() };
  }
  try { cache.put(key, JSON.stringify(map), 600); } catch (e) {}
  return map;
}

function resolveStoreFile_(storeName, monthFolderId) {
  const map = getMonthFileMap_(monthFolderId, false);
  const hit = map[norm_(CONFIG.FILE_PREFIX + storeName)];
  if (!hit) {
    const names = Object.keys(map).map(function(k) { return map[k].name; });
    throw new Error("File '" + CONFIG.FILE_PREFIX + storeName + "' tidak ada di folder bulan ini. File yang ada: " +
                    (names.join(", ") || "(folder kosong)"));
  }
  return hit;
}

// File finding: root finding > folder tahun > file "2026 - November"
// - Hanya Google Sheets yang dipakai; file .xlsx dengan nama sama diabaikan.
// - Dicari di semua folder bernama <tahun>, lalu (jika belum ketemu) di seluruh subfolder root Finding.
// - Jika ada beberapa Google Sheets untuk bulan yang sama, dipakai yang terakhir diubah.
function collectFindingCandidates_(folder, year, monthIdx, recursive, sheets, xlsx, depth) {
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const nm = f.getName();
    if (monthIndexFromName_(nm) !== monthIdx) continue;
    if (recursive && (" " + norm_(nm) + " ").indexOf(" " + year + " ") === -1) continue;
    const mt = f.getMimeType();
    if (mt === MimeType.GOOGLE_SHEETS) sheets.push(f);
    else if (mt === MimeType.MICROSOFT_EXCEL || mt === MimeType.MICROSOFT_EXCEL_LEGACY) xlsx.push(f);
  }
  if (recursive && depth < 4) {
    const sub = folder.getFolders();
    while (sub.hasNext()) collectFindingCandidates_(sub.next(), year, monthIdx, true, sheets, xlsx, depth + 1);
  }
}

function resolveFindingFile_(year, monthIdx) {
  const root = DriveApp.getFolderById(CONFIG.FINDING_ROOT_FOLDER_ID);
  const sheets = [];
  const xlsx = [];

  // 1) folder tahun (semua folder yang namanya sama dengan tahun)
  const yIt = root.getFoldersByName(String(year));
  while (yIt.hasNext()) collectFindingCandidates_(yIt.next(), year, monthIdx, false, sheets, xlsx, 0);

  // 2) fallback: cari di seluruh subfolder root Finding
  if (sheets.length === 0) collectFindingCandidates_(root, year, monthIdx, true, sheets, xlsx, 0);

  if (sheets.length === 0 && xlsx.length > 0) {
    throw new Error("Di folder Finding hanya ada file .XLSX '" + xlsx[0].getName() + "'. Hasil Save as Google Sheets belum ditemukan; " +
      "pindahkan file Google Sheets tersebut ke dalam folder Finding (folder tahun " + year + ") dan pastikan namanya memuat bulan & tahun.");
  }
  if (sheets.length === 0) throw new Error("File Finding bulan " + MONTH_LABEL[monthIdx] + " " + year + " tidak ditemukan di folder Finding.");

  sheets.sort(function(a, b) { return b.getLastUpdated().getTime() - a.getLastUpdated().getTime(); });
  return { id: sheets[0].getId(), name: sheets[0].getName() };
}

function refreshFileIndex(monthFolderId) {
  getMonthFileMap_(monthFolderId, true);
  return true;
}

// Jalankan manual dari editor Apps Script untuk mengetes akses folder (lihat Execution log)
function testResolve() {
  const years = getYearList();
  Logger.log("Tahun: " + years);
  const months = getMonthList(years[0]);
  Logger.log("Bulan: " + JSON.stringify(months));
  if (!months.length) return;
  CONFIG.STORES.forEach(function(s) {
    try { Logger.log("OK    " + s + " -> " + resolveStoreFile_(s, months[0].id).name); }
    catch (e) { Logger.log("GAGAL " + s + " -> " + e.message); }
  });
  try { Logger.log("Finding -> " + resolveFindingFile_(Number(years[0]), months[0].order).name); }
  catch (e) { Logger.log("Finding GAGAL -> " + e.message); }
}

/**
 * ============================================================================
 * FUNGSI UTAMA
 * ============================================================================
 */
function generateWeeklyStatement(storeName, startDate, endDate, periodLabel, monthFolderId, year, monthIdx) {
  try {
    const startDay = parseInt(startDate, 10);
    const endDay = parseInt(endDate, 10);
    if (isNaN(startDay) || isNaN(endDay) || startDay < 1 || endDay > 31 || startDay > endDay) {
      throw new Error("Rentang tanggal tidak valid. Pastikan Tanggal Mulai <= Tanggal Selesai (1 - 31).");
    }
    if (!monthFolderId) throw new Error("Folder bulan belum dipilih.");

    const file = resolveStoreFile_(storeName, monthFolderId);
    const storeSs = SpreadsheetApp.openById(file.id);

    const inTitoData = analyzeInTito(storeSs, startDay, endDay);
    const wasteData = analyzeWasteManagement(storeSs, startDay, endDay);
    const varianceData = analyzeVarianceUsage(storeSs, startDay, endDay, inTitoData.priceMap);
    const penyusutanData = analyzePenyusutan(storeSs, startDay, endDay);
    const kitchenData = analyzeKitchenSupplies(storeSs, startDay, endDay);
    const openFindings = getStoreFindings(storeName, Number(year), Number(monthIdx), startDay, endDay);

    const built = buildSections_({
      inTito: inTitoData,
      waste: wasteData,
      variance: varianceData,
      penyusutan: penyusutanData,
      kitchen: kitchenData,
      openFindings: openFindings
    });

    return {
      success: true,
      storeName: storeName,
      meta: {
        storeName: storeName,
        periodLabel: periodLabel || ("Tgl " + startDay + " - " + endDay),
        startDay: startDay,
        endDay: endDay
      },
      sections: built.sections,
      rca: built.rca,
      rekom: built.rekom,
      details: {
        inTito: inTitoData.issues,
        waste: wasteData.issues,
        variance: varianceData.summaryItems,
        varianceTotals: {
          totalLossRp: varianceData.grandTotalLossRp,
          overuseRp: varianceData.grandOveruseRp,
          underuseRp: varianceData.grandUnderuseRp
        },
        penyusutan: penyusutanData.summaryItems,
        kitchen: kitchenData.issues,
        finding: openFindings.items,
        findingStats: {
          total: openFindings.items.length,
          adjustment: openFindings.adjustment,
          notClear: openFindings.notClear
        }
      },
      counts: {
        inTito: inTitoData.issues.length,
        waste: wasteData.issues.length,
        variance: varianceData.summaryItems.length,
        penyusutan: penyusutanData.summaryItems.length,
        kitchen: kitchenData.issues.length,
        finding: openFindings.items.length
      }
    };
  } catch (e) {
    return { success: false, storeName: storeName, error: e.message };
  }
}

/**
 * ============================================================================
 * 1. IN, TITO  (Hanya memuat item dengan indikator ADJUST BY CC dan NOT CLEAR)
 * ============================================================================
 */
function analyzeInTito(ss, startDay, endDay) {
  const sheet = getSheetCaseInsensitive(ss, "In, TITO");
  const result = { totalTx: 0, issues: [], estimatedLoss: 0, priceMap: {} };
  if (!sheet) return result;

  const data = sheet.getDataRange().getValues();
  const effectiveSJ = getExpandedColumnValues(sheet, 7, data.length);

  result.priceMap = buildPriceMapFromInTito(data);

  for (let i = 1; i < data.length; i++) {
    const day = extractDayNumber(data[i][0]);
    if (day === null || day < startDay || day > endDay) continue;

    const kategori = String(data[i][1] || "").trim();
    const sourceStore = String(data[i][2] || "").trim();
    const item = String(data[i][3] || "").trim();
    const uom = String(data[i][4] || "").trim();
    const qty = toNumberOrNull(data[i][5]);
    const evidence = String(effectiveSJ[i] || "").trim();
    const status = normalizeText(data[i][7]);

    if (!item && !kategori) continue;
    result.totalTx++;

    const statusCompact = status.replace(/\s+/g, "");
    const isTargetIndicator = (statusCompact === "ADJUSTBYCC" || statusCompact === "NOTCLEAR");

    if (isTargetIndicator) {
      const displayStatus = (statusCompact === "ADJUSTBYCC") ? "ADJUST BY CC" : "NOT CLEAR";
      const reason = ["Indicator: " + displayStatus];
      if (evidence === "") reason.push("Tidak ada evidence Surat Jalan");

      const priceInfo = lookupItemPrice(item, kategori, result.priceMap);
      let estValue = 0;
      if (qty !== null && priceInfo) {
        const conv = convertQtyToPriceUom(Math.abs(qty), uom, priceInfo.uom, item);
        if (conv.ok) estValue = Math.round(conv.qty * priceInfo.price);
      }
      result.estimatedLoss += estValue;

      result.issues.push({
        date: day,
        kategori: kategori,
        source: sourceStore,
        item: item,
        uom: uom,
        qty: qty !== null ? qty : "-",
        status: displayStatus,
        issue: reason.join(" | "),
        estValue: estValue
      });
    }
  }
  return result;
}

/**
 * ============================================================================
 * 2. WASTE - MANAGEMENT
 * ============================================================================
 */
function analyzeWasteManagement(ss, startDay, endDay) {
  const sheet = getSheetCaseInsensitive(ss, "Waste - Management");
  const result = { totalEntries: 0, issues: [], remarkSummary: {} };
  if (!sheet) return result;

  const data = sheet.getDataRange().getValues();
  const effectiveEvidence = getExpandedColumnValues(sheet, 6, data.length);

  for (let i = 1; i < data.length; i++) {
    const day = extractDayNumber(data[i][0]);
    if (day === null || day < startDay || day > endDay) continue;

    const kategori = String(data[i][1] || "").trim();
    const item = String(data[i][2] || "").trim();
    const uom = String(data[i][3] || "").trim();
    const qty = toNumberOrNull(data[i][4]);
    const evidence = String(effectiveEvidence[i] || "").trim();
    const status = normalizeText(data[i][6]);
    const remark = String(data[i][7] || "Lainnya").trim();
    const info = String(data[i][8] || "").trim();

    if (!item) continue;
    result.totalEntries++;
    result.remarkSummary[remark] = (result.remarkSummary[remark] || 0) + 1;

    const isMissingEvidence = (evidence === "");
    const isStatusIssue = (status !== "" && status !== "CLEAR");

    if (isMissingEvidence || isStatusIssue) {
      const reason = [];
      if (isStatusIssue) reason.push("Indicator: " + status);
      if (isMissingEvidence) reason.push("Evidence foto kosong");
      if (info) reason.push("Ket: " + info);

      result.issues.push({
        date: day,
        kategori: kategori,
        item: item,
        uom: uom,
        qty: qty !== null ? qty : "-",
        remark: remark,
        status: status || "KOSONG",
        issue: reason.join(" | ")
      });
    }
  }
  return result;
}

/**
 * ============================================================================
 * 3. VARIANCE - USAGE (dengan estimasi kerugian Rupiah)
 * ============================================================================
 */
function analyzeVarianceUsage(ss, startDay, endDay, priceMap) {
  const sheet = getSheetCaseInsensitive(ss, "Variance - Usage");
  const result = { summaryItems: [], grandTotalLossRp: 0, grandOveruseRp: 0, grandUnderuseRp: 0 };
  if (!sheet) return result;

  const data = sheet.getDataRange().getValues();
  const itemMap = {};
  let currentCategory = "";

  for (let r = 2; r < data.length; r++) {
    const sku = normalizeText(data[r][0]);
    const itemName = String(data[r][1] || "").trim();
    const uom = String(data[r][2] || "").trim();

    if (sku === "SKU") { currentCategory = itemName; continue; }
    if (!itemName) continue;

    const priceInfo = lookupItemPrice(itemName, currentCategory, priceMap || {});

    for (let d = startDay; d <= endDay; d++) {
      const sysCol = 4 + (d - 1) * 5;
      const actCol = 5 + (d - 1) * 5;
      const selisihCol = 6 + (d - 1) * 5;
      const lampCol = 8 + (d - 1) * 5;

      if (lampCol >= data[r].length) break;

      const sys = toNumberOrNull(data[r][sysCol]);
      const act = toNumberOrNull(data[r][actCol]);
      const selisih = toNumberOrNull(data[r][selisihCol]);
      const lamp = String(data[r][lampCol] || "").trim();

      if (sys === 0 || selisih === null) continue;

      if (lamp.indexOf("🔴") > -1) {
        const key = currentCategory + "||" + itemName;
        if (!itemMap[key]) {
          itemMap[key] = {
            category: currentCategory,
            item: itemName,
            uom: uom,
            redDays: [],
            totalVariance: 0,
            totalLossRp: 0,
            overuseRp: 0,
            underuseRp: 0,
            priceFound: !!priceInfo,
            priceLabel: priceInfo ? (formatRupiah(priceInfo.price) + "/" + priceInfo.rawUom) : "Harga COGS tidak ditemukan",
            uomWarning: ""
          };
        }

        const absSel = Math.abs(selisih);
        let dayLossRp = 0;
        if (priceInfo) {
          const conv = convertQtyToPriceUom(absSel, uom, priceInfo.uom, itemName);
          if (conv.ok) dayLossRp = Math.round(conv.qty * priceInfo.price);
          else itemMap[key].uomWarning = "UOM (" + uom + " vs " + priceInfo.rawUom + ")";
        }

        const isOveruse = (act !== null && sys !== null) ? (act > sys) : (selisih > 0);
        if (isOveruse) {
          itemMap[key].overuseRp += dayLossRp;
          result.grandOveruseRp += dayLossRp;
        } else {
          itemMap[key].underuseRp += dayLossRp;
          result.grandUnderuseRp += dayLossRp;
        }

        itemMap[key].redDays.push(d);
        itemMap[key].totalVariance += selisih;
        itemMap[key].totalLossRp += dayLossRp;
        result.grandTotalLossRp += dayLossRp;
      }
    }
  }

  result.summaryItems = Object.keys(itemMap).map(function(k) { return itemMap[k]; }).sort(function(a, b) {
    if (b.redDays.length !== a.redDays.length) return b.redDays.length - a.redDays.length;
    return b.totalLossRp - a.totalLossRp;
  });
  return result;
}

/**
 * ============================================================================
 * 4. PENYUSUTAN
 * ============================================================================
 */
function analyzePenyusutan(ss, startDay, endDay) {
  const sheet = getSheetCaseInsensitive(ss, "Penyusutan");
  const result = { summaryItems: [] };
  if (!sheet) return result;

  const data = sheet.getDataRange().getValues();
  const itemMap = {};

  for (let r = 2; r < data.length; r++) {
    const itemName = String(data[r][1] || "").trim();
    const uom = String(data[r][2] || "").trim();
    if (!itemName || normalizeText(itemName) === "BUAH POTONG") continue;

    for (let d = startDay; d <= endDay; d++) {
      const varQtyCol = 6 + (d - 1) * 5;
      const varPctCol = 7 + (d - 1) * 5;
      const lampCol = 8 + (d - 1) * 5;

      if (lampCol >= data[r].length) break;

      const varQty = toNumberOrNull(data[r][varQtyCol]);
      const varPct = toNumberOrNull(data[r][varPctCol]);
      const lamp = String(data[r][lampCol] || "").trim();
      const isRed = lamp.indexOf("🔴") > -1;

      // Abaikan indikasi barang baru datang (🔴 tapi Qty & % = 0)
      if (isRed && varQty === 0 && varPct === 0) continue;

      if (isRed && varQty !== null) {
        if (!itemMap[itemName]) {
          itemMap[itemName] = { item: itemName, uom: uom, redDays: [], totalShrinkageQty: 0 };
        }
        itemMap[itemName].redDays.push(d);
        itemMap[itemName].totalShrinkageQty += varQty;
      }
    }
  }

  result.summaryItems = Object.keys(itemMap).map(function(k) { return itemMap[k]; })
    .sort(function(a, b) { return b.redDays.length - a.redDays.length; });
  return result;
}

/**
 * ============================================================================
 * 5. KITCHEN SUPPLIES - SO
 * ============================================================================
 */
function analyzeKitchenSupplies(ss, startDay, endDay) {
  const sheet = getSheetCaseInsensitive(ss, "Kitchen Supplies - SO");
  const result = { issues: [] };
  if (!sheet) return result;

  const data = sheet.getDataRange().getValues();
  for (let r = 3; r < data.length; r++) {
    const itemName = String(data[r][1] || "").trim();
    const uom = String(data[r][2] || "").trim();
    if (!itemName || normalizeText(itemName) === "KITCHEN SUPPLIES") continue;

    for (let d = startDay; d <= endDay; d++) {
      const endStockCol = 7 + (d - 1) * 3;
      const usageCol = 8 + (d - 1) * 3;

      if (usageCol >= data[r].length) break;

      const endStock = toNumberOrNull(data[r][endStockCol]);
      const usage = toNumberOrNull(data[r][usageCol]);

      if (usage !== null && usage < 0) {
        result.issues.push({
          date: d, item: itemName, uom: uom,
          endStock: endStock !== null ? endStock : "-",
          usage: usage,
          issue: "Minus Usage (" + usage + " " + uom + ") - Indikasi kesalahan input SO / In"
        });
      } else if (endStock !== null && endStock < 0) {
        result.issues.push({
          date: d, item: itemName, uom: uom,
          endStock: endStock,
          usage: usage !== null ? usage : "-",
          issue: "Ending Stock Minus (" + endStock + " " + uom + ")"
        });
      }
    }
  }
  return result;
}

/**
 * ============================================================================
 * 6. FINDING (CLEAR - ADJUSTMENT & NOT CLEAR - NO FOLLOW UP)
 * ============================================================================
 */
// Baca file finding bulan terpilih sekali, simpan baris yang relevan di cache (5 menit)
// Baris yang diambil: (CLEAR + ADJUSTMENT) dan (NOT CLEAR + NO FOLLOW UP)
function getFindingRows_(year, monthIdx) {
  const ff = resolveFindingFile_(year, monthIdx);
  const cache = CacheService.getScriptCache();
  const key = "FD2_" + ff.id;

  const hit = cache.get(key);
  if (hit) {
    try { return JSON.parse(hit); } catch (e) {}
  }

  const masterSs = SpreadsheetApp.openById(ff.id);
  const out = { rows: [], notes: [] };

  CONFIG.FINDING_SHEETS.forEach(function(sheetName) {
    const sheet = getSheetCaseInsensitive(masterSs, sheetName);
    if (!sheet) { out.notes.push("Sheet '" + sheetName + "' tidak ditemukan."); return; }

    const data = sheet.getDataRange().getValues();
    if (data.length < 2) return;
    const headers = data[0];

    const idxDate = findHeaderIndex(headers, "DATA DATE");
    const idxDue = findHeaderIndex(headers, "DUE DATE");
    const idxStore = findHeaderIndex(headers, "STORE");
    const idxKlasifikasi = findHeaderIndex(headers, "KLASIFIKASI");
    const idxSheet = findHeaderIndex(headers, "FINDING SHEET");
    const idxItem = findHeaderIndex(headers, "ITEM");
    const idxStatus = findHeaderIndex(headers, "STATUS");
    const idxFollowUp = findHeaderIndex(headers, "FOLLOW UP");

    if (idxStore === -1 || idxStatus === -1) {
      out.notes.push("Kolom STORE/STATUS tidak ditemukan di sheet '" + sheetName + "'.");
      return;
    }

    for (let i = 1; i < data.length; i++) {
      const rowStatus = normalizeText(data[i][idxStatus]);
      const rowFollowUp = idxFollowUp !== -1 ? normalizeText(data[i][idxFollowUp]) : "";

      const isAdjustment = (rowStatus === "CLEAR" && rowFollowUp === "ADJUSTMENT");
      const isNotClear = (rowStatus === "NOT CLEAR" && rowFollowUp === "NO FOLLOW UP");
      if (!isAdjustment && !isNotClear) continue;

      out.rows.push({
        store: norm_(data[i][idxStore]),
        date: idxDate !== -1 ? (extractDayNumber(data[i][idxDate]) || String(data[i][idxDate] || "-")) : "-",
        dueDate: idxDue !== -1 ? (extractDayNumber(data[i][idxDue]) || String(data[i][idxDue] || "-")) : "-",
        sheet: idxSheet !== -1 ? (normalizeText(data[i][idxSheet]) || "LAINNYA") : "LAINNYA",
        klasifikasi: idxKlasifikasi !== -1 ? (normalizeText(data[i][idxKlasifikasi]) || "-") : "-",
        item: idxItem !== -1 ? (String(data[i][idxItem] || "").trim() || "-") : "-",
        status: rowStatus,
        followUp: rowFollowUp,
        type: isAdjustment ? "ADJUSTMENT" : "NOT_CLEAR"
      });
    }
  });

  try { cache.put(key, JSON.stringify(out), 300); } catch (e) {}
  return out;
}

function countBy_(arr, keyFn) {
  const m = {};
  arr.forEach(function(x) {
    const k = keyFn(x);
    m[k] = (m[k] || 0) + 1;
  });
  return Object.keys(m).map(function(k) { return { name: k, count: m[k] }; })
    .sort(function(a, b) { return b.count - a.count || (a.name < b.name ? -1 : 1); });
}

// Temuan finding untuk 1 store: dicocokkan lewat kolom STORE, dikelompokkan per Finding Sheet,
// lalu dihitung per Klasifikasi dan per Item.
function getStoreFindings(storeName, year, monthIdx, startDay, endDay) {
  const result = { storeName: storeName, startDay: startDay, endDay: endDay, items: [], sheets: [], adjustment: 0, notClear: 0, note: "" };

  let pack;
  try {
    pack = getFindingRows_(year, monthIdx);
  } catch (e) {
    result.note = "Gagal membuka file Finding: " + e.message;
    return result;
  }

  const target = norm_(storeName);
  // Hanya temuan milik store ini dengan DATA DATE di dalam rentang periode
  let noDate = 0;
  const mine = pack.rows.filter(function(r) {
    if (r.store !== target) return false;
    if (typeof r.date !== "number") { noDate++; return false; }
    return r.date >= startDay && r.date <= endDay;
  });

  mine.forEach(function(r) {
    if (r.type === "ADJUSTMENT") result.adjustment++; else result.notClear++;
    result.items.push({
      date: r.date, dueDate: r.dueDate, sheet: r.sheet,
      klasifikasi: r.klasifikasi, item: r.item, status: r.status, followUp: r.followUp
    });
  });

  const bySheet = {};
  mine.forEach(function(r) {
    if (!bySheet[r.sheet]) bySheet[r.sheet] = [];
    bySheet[r.sheet].push(r);
  });

  result.sheets = Object.keys(bySheet).map(function(sn) {
    const rows = bySheet[sn];
    return {
      sheet: sn,
      total: rows.length,
      adjustment: rows.filter(function(r) { return r.type === "ADJUSTMENT"; }).length,
      notClear: rows.filter(function(r) { return r.type === "NOT_CLEAR"; }).length,
      klasifikasi: countBy_(rows, function(r) { return r.klasifikasi; }),
      items: countBy_(rows, function(r) { return r.item; })
    };
  }).sort(function(a, b) { return b.total - a.total; });

  result.note = pack.notes.join(" ") + (noDate > 0 ? (pack.notes.length ? " " : "") + noDate + " temuan tanpa DATA DATE valid tidak dihitung." : "");
  return result;
}

/**
 * ============================================================================
 * 7. PENYUSUN SECTION STATEMENT (dirakit ulang di browser sesuai filter)
 * ============================================================================
 */
function buildSections_(ctx) {
  const sections = {};

  // --- In, TITO (hanya ADJUST BY CC & NOT CLEAR)
  (function() {
    const L = [];
    const t = ctx.inTito;
    if (t.issues.length === 0) {
      L.push("   - Seluruh transaksi IN dan TITO (" + t.totalTx + " transaksi) berstatus CLEAR (tidak ditemukan indikator ADJUST BY CC maupun NOT CLEAR).");
    } else {
      L.push("   - Dari " + t.totalTx + " transaksi, ditemukan " + t.issues.length + " transaksi dengan indikator ADJUST BY CC / NOT CLEAR:");
      t.issues.slice(0, 6).forEach(function(it) {
        L.push("     • Tgl " + it.date + " | " + it.kategori + " - " + it.item + " (" + it.qty + " " + it.uom + ") -> " + it.issue);
      });
      if (t.issues.length > 6) L.push("     • ...dan " + (t.issues.length - 6) + " transaksi lainnya.");
      if (t.estimatedLoss > 0) L.push("   - Estimasi nilai persediaan terdampak (ADJUST BY CC / NOT CLEAR): " + formatRupiah(t.estimatedLoss) + ".");
    }
    sections.inTito = { title: "Verifikasi Mutasi & Penerimaan Barang (In, TITO)", lines: L };
  })();

  // --- Waste
  (function() {
    const L = [];
    const w = ctx.waste;
    if (w.totalEntries === 0) {
      L.push("   - Tidak terdapat pencatatan waste pada periode ini.");
    } else if (w.issues.length === 0) {
      L.push("   - Tercatat " + w.totalEntries + " entri waste dan seluruhnya telah dilengkapi evidence valid serta berstatus CLEAR.");
    } else {
      L.push("   - Dari " + w.totalEntries + " entri waste, terdapat " + w.issues.length + " item yang memerlukan penyesuaian / belum valid:");
      w.issues.slice(0, 5).forEach(function(x) {
        L.push("     • Tgl " + x.date + " | " + x.item + " (" + x.qty + " " + x.uom + ", " + x.remark + ") -> " + x.issue);
      });
      if (w.issues.length > 5) L.push("     • ...dan " + (w.issues.length - 5) + " entri lainnya.");
    }
    sections.waste = { title: "Pengendalian Waste (Waste Management)", lines: L };
  })();

  // --- Variance
  (function() {
    const L = [];
    const v = ctx.variance;
    if (v.summaryItems.length === 0) {
      L.push("   - Pemakaian bahan baku aktual terhadap standar berada dalam batas toleransi (tidak ada indikator 🔴).");
    } else {
      L.push("   - Terdapat " + v.summaryItems.length + " item bahan baku dengan deviasi di luar toleransi (Indicator Lamp 🔴) dengan estimasi total kerugian/selisih sistem sebesar " +
        formatRupiah(v.grandTotalLossRp) + " (Lebih Pakai: " + formatRupiah(v.grandOveruseRp) + " | Selisih Sistem: " + formatRupiah(v.grandUnderuseRp) + "):");
      v.summaryItems.slice(0, 8).forEach(function(x) {
        const rpTxt = x.priceFound ? (" | Kerugian: " + formatRupiah(x.totalLossRp)) : "";
        L.push("     • " + x.item + " [" + x.category + "]: Muncul 🔴 " + x.redDays.length + "x (Tgl: " + x.redDays.join(", ") + "), akumulasi selisih " + x.totalVariance.toFixed(2) + " " + x.uom + rpTxt + ".");
      });
      if (v.summaryItems.length > 8) L.push("     • ...dan " + (v.summaryItems.length - 8) + " item lainnya.");
    }
    sections.variance = { title: "Efisiensi Pemakaian Bahan Baku (Variance Usage)", lines: L };
  })();

  // --- Penyusutan
  (function() {
    const L = [];
    const p = ctx.penyusutan;
    if (p.summaryItems.length === 0) {
      L.push("   - Tingkat penyusutan proses potong berada dalam standar rendemen yang ditetapkan.");
    } else {
      L.push("   - Terdapat " + p.summaryItems.length + " item buah potong dengan penyusutan melebihi batas toleransi (🔴):");
      p.summaryItems.slice(0, 5).forEach(function(x) {
        L.push("     • " + x.item + ": Muncul 🔴 sebanyak " + x.redDays.length + "x (Tgl: " + x.redDays.join(", ") + "), total selisih susut " + x.totalShrinkageQty.toFixed(2) + " " + x.uom + ".");
      });
      if (p.summaryItems.length > 5) L.push("     • ...dan " + (p.summaryItems.length - 5) + " item lainnya.");
    }
    sections.penyusutan = { title: "Monitoring Penyusutan Bahan Baku (Shrinkage)", lines: L };
  })();

  // --- Kitchen Supplies
  (function() {
    const L = [];
    const k = ctx.kitchen;
    if (k.issues.length === 0) {
      L.push("   - Pencatatan penggunaan dan ending stock Kitchen Supplies terpantau wajar tanpa anomali minus.");
    } else {
      L.push("   - Ditemukan " + k.issues.length + " anomali pencatatan Kitchen Supplies:");
      k.issues.slice(0, 5).forEach(function(x) {
        L.push("     • Tgl " + x.date + " | " + x.item + " -> " + x.issue);
      });
      if (k.issues.length > 5) L.push("     • ...dan " + (k.issues.length - 5) + " anomali lainnya.");
    }
    sections.kitchen = { title: "Pengendalian Perlengkapan Operasional (Kitchen Supplies - SO)", lines: L };
  })();

  // --- Finding (dikelompokkan per Finding Sheet > Klasifikasi > Item)
  (function() {
    const L = [];
    const f = ctx.openFindings;
    if (f.note) L.push("   - Catatan Sistem: " + f.note);
    if (f.items.length === 0) {
      if (!f.note) L.push("   - Store " + f.storeName + " tidak memiliki temuan finding berstatus CLEAR - ADJUSTMENT maupun NOT CLEAR - NO FOLLOW UP pada periode Data Date Tgl " + f.startDay + " s.d. " + f.endDay + ".");
    } else {
      L.push("   - Store " + f.storeName + " terdapat " + f.items.length + " temuan finding pada periode Data Date Tgl " + f.startDay + " s.d. " + f.endDay + " (CLEAR - ADJUSTMENT: " + f.adjustment +
             " | NOT CLEAR - NO FOLLOW UP: " + f.notClear + "), yaitu:");
      f.sheets.forEach(function(s) {
        L.push("   - Di sheet " + s.sheet + " terdapat " + s.total + " temuan (CLEAR - ADJUSTMENT: " + s.adjustment +
               " | NOT CLEAR - NO FOLLOW UP: " + s.notClear + "):");
        L.push("     • Klasifikasi (" + s.klasifikasi.length + "): " + s.klasifikasi.map(function(k) {
          return k.name + " (" + k.count + " temuan)";
        }).join(", ") + ".");
        const shown = s.items.slice(0, 8).map(function(it) { return it.name + " (" + it.count + "x)"; });
        const rest = s.items.length - 8;
        L.push("     • Item (" + s.items.length + "): " + shown.join(", ") + (rest > 0 ? ", dan " + rest + " item lainnya" : "") + ".");
      });
    }
    sections.finding = { title: "STATUS REKAP FINDING", lines: L };
  })();

  // --- Root cause (hanya muncul jika aspek terkait dipilih & ada temuan)
  const rca = {
    points: [
      {
        keys: ["inTito", "kitchen"],
        hasIssue: ctx.inTito.issues.length > 0 || ctx.kitchen.issues.length > 0,
        text: "- Aspek Administrasi & Mutasi: Adanya transaksi penerimaan barang (In, TITO) dengan indikator ADJUST BY CC atau NOT CLEAR, serta ketidakakuratan Stock Opname harian, menyebabkan distorsi saldo sistem (sistem minus/surplus semu) dan berisiko menimbulkan kerugian selisih barang terhadap Surat Jalan."
      },
      {
        keys: ["variance", "penyusutan"],
        hasIssue: ctx.variance.summaryItems.length > 0 || ctx.penyusutan.summaryItems.length > 0,
        text: "- Aspek Operasional & Produksi: Tingginya frekuensi Variance Usage dan Penyusutan (🔴) mengindikasikan ketidakdisiplinan takaran resep (over-portioning), proses trimming/potong buah yang tidak sesuai standar rendemen, atau potensi kehilangan stok yang tidak tercatat."
      },
      {
        keys: ["waste"],
        hasIssue: ctx.waste.issues.length > 0,
        text: "- Aspek Pengendalian Waste: Pencatatan waste tanpa bukti foto valid atau dengan status penyesuaian menghambat validasi beban kerusakan produk."
      }
    ],
    finance: "- Dampak Finansial: Jika penyimpangan di atas tidak segera dikoreksi, selisih stok akan terakumulasi menjadi pembengkakan beban pokok penjualan (COGS Overrun) dan menggerus margin keuntungan store (Margin Erosion).",
    none: "- Tidak ditemukan indikasi kebocoran biaya yang signifikan pada aspek yang dipilih. Kedisiplinan pencatatan harian perlu dipertahankan."
  };

  const rekom = [
    { keys: ["finding"], text: "Store Manager wajib menyelesaikan seluruh tunggakan finding (NOT CLEAR - NO FOLLOW UP) beserta lampiran evidence yang valid sebelum melewati batas Due Date, serta mencegah pengulangan temuan yang telah diselesaikan melalui ADJUSTMENT." },
    { keys: ["inTito"], text: "Melakukan verifikasi ulang kesesuaian fisik vs Surat Jalan pada setiap transaksi In, TITO yang berstatus ADJUST BY CC maupun NOT CLEAR agar segera terselesaikan." },
    { keys: ["waste"], text: "Memastikan setiap pencatatan waste dilengkapi foto evidence yang valid dan status CLEAR sebelum akhir hari operasional." },
    { keys: ["variance", "penyusutan"], text: "Memperketat pengawasan takaran saji (recipe compliance) dan proses pemotongan buah pada item dengan indikator 🔴 berulang." },
    { keys: ["kitchen"], text: "Memperbaiki input Stock Opname dan penerimaan Kitchen Supplies agar tidak terjadi usage atau ending stock minus." }
  ];

  return { sections: sections, rca: rca, rekom: rekom };
}

/**
 * ============================================================================
 * EXPORT PDF (HTML -> PDF di server). Word dibuat langsung di browser.
 * ============================================================================
 */
function exportPdf(html, fileName) {
  const safe = String(fileName || "Statement").replace(/[^\w\-]+/g, "_").substring(0, 80);
  const blob = Utilities.newBlob(html, "text/html", safe + ".html").getAs("application/pdf");
  return { name: safe + ".pdf", base64: Utilities.base64Encode(blob.getBytes()) };
}

/**
 * ============================================================================
 * HELPER
 * ============================================================================
 */
// Nilai kolom dengan merge cell dibaca sekali, lalu diisi ke bawah
function getExpandedColumnValues(sheet, colIndex1Based, numRows) {
  if (numRows <= 0) return [];
  const range = sheet.getRange(1, colIndex1Based, numRows, 1);
  const values = range.getValues().map(function(row) { return row[0]; });
  const merges = range.getMergedRanges();

  for (let m = 0; m < merges.length; m++) {
    const merge = merges[m];
    const startRow = merge.getRow() - 1;
    const endRow = Math.min(startRow + merge.getNumRows(), numRows);
    const topValue = (merge.getColumn() === colIndex1Based)
      ? values[startRow]
      : sheet.getRange(merge.getRow(), merge.getColumn()).getValue();
    for (let r = startRow; r < endRow; r++) values[r] = topValue;
  }
  return values;
}

function getSheetCaseInsensitive(spreadsheet, name) {
  const sheets = spreadsheet.getSheets();
  const target = name.toLowerCase();
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].getName().toLowerCase() === target) return sheets[i];
  }
  return null;
}

function findHeaderIndex(headers, targetName) {
  const target = targetName.replace(/\s+/g, ' ').trim().toUpperCase();
  for (let i = 0; i < headers.length; i++) {
    const h = String(headers[i] || "").replace(/\s+/g, ' ').trim().toUpperCase();
    if (h === target) return i;
  }
  return -1;
}

function extractDayNumber(val) {
  if (val instanceof Date && !isNaN(val)) return val.getDate();
  const num = parseInt(String(val || "").trim(), 10);
  return isNaN(num) ? null : num;
}

function normalizeText(value) {
  return String(value === null || value === undefined ? "" : value).trim().replace(/\s+/g, " ").toUpperCase();
}

function toNumberOrNull(value) {
  if (value === "" || value === null || value === undefined) return null;
  if (typeof value === "number") return isFinite(value) ? value : null;
  const parsed = Number(String(value).replace(",", ".").trim());
  return isFinite(parsed) ? parsed : null;
}

/**
 * ============================================================================
 * HELPER HARGA COGS & KONVERSI SATUAN (SHEET IN, TITO KOLOM J, K, L)
 * ============================================================================
 */
function buildPriceMapFromInTito(dataInTito) {
  const map = {};
  if (!dataInTito || dataInTito.length < 2) return map;

  for (let r = 1; r < dataInTito.length; r++) {
    const rawName = String(dataInTito[r][9] || "").trim(); // Kolom J: COGS
    const price = toNumberOrNull(dataInTito[r][10]);       // Kolom K: PRICE
    const rawUom = String(dataInTito[r][11] || "").trim(); // Kolom L: UOM.1

    if (!rawName || price === null || price <= 0) continue;

    map[normalizeItemPriceKey(rawName)] = {
      name: rawName,
      price: price,
      uom: normalizeText(rawUom),
      rawUom: rawUom || "-"
    };
  }
  return map;
}

function lookupItemPrice(itemName, category, priceMap) {
  const baseKey = normalizeItemPriceKey(itemName);
  const catUpper = normalizeText(category);

  if (catUpper.indexOf("BUAH POTONG") > -1) {
    const potongKey = normalizeItemPriceKey(itemName + " POTONG");
    if (priceMap[potongKey]) return priceMap[potongKey];
  }
  if (priceMap[baseKey]) return priceMap[baseKey];

  const keys = Object.keys(priceMap);
  for (let i = 0; i < keys.length; i++) {
    if (catUpper.indexOf("BUAH POTONG") > -1 && keys[i] === baseKey + " POTONG") return priceMap[keys[i]];
    if (keys[i].indexOf(baseKey) === 0 || baseKey.indexOf(keys[i]) === 0) return priceMap[keys[i]];
  }
  return null;
}

function convertQtyToPriceUom(qty, usageUomRaw, priceUomRaw, itemName) {
  const uFrom = normalizeText(usageUomRaw);
  const uTo = normalizeText(priceUomRaw);
  const key = normalizeItemPriceKey(itemName);

  if (!uTo || uFrom === uTo) return { ok: true, qty: qty };

  // Rendemen Tebu: 1 Kg Tebu = 0,4815 Liter Air Tebu
  if (key.indexOf("TEBU") > -1) {
    if ((uFrom === "LITER" || uFrom === "L") && uTo === "KG") return { ok: true, qty: qty / 0.4815 };
    if (uFrom === "ML" && uTo === "KG") return { ok: true, qty: (qty / 1000) / 0.4815 };
    if (uFrom === "KG" && (uTo === "LITER" || uTo === "L")) return { ok: true, qty: qty * 0.4815 };
  }

  // Berat: Gram <-> Kg
  if ((uFrom === "GRAM" || uFrom === "GR") && uTo === "KG") return { ok: true, qty: qty / 1000 };
  if (uFrom === "KG" && (uTo === "GRAM" || uTo === "GR")) return { ok: true, qty: qty * 1000 };

  // Volume: Ml <-> Liter
  if (uFrom === "ML" && (uTo === "LITER" || uTo === "L")) return { ok: true, qty: qty / 1000 };
  if ((uFrom === "LITER" || uFrom === "L") && uTo === "ML") return { ok: true, qty: qty * 1000 };

  // Isi per 1 Pack (Pcs)
  const packSizesPcs = {
    "PISANG": 40, "KULIT KEBAB": 20, "TAHU WALIK": 18, "ROTI": 17, "BAKSO": 50,
    "CIRENG": 20, "COMBRO PEDAS": 12, "OTAK OTAK": 10, "PEMPEK": 10
  };
  // Berat per 1 Pack (Gram)
  const packSizesGram = { "SINGKONG": 700, "KENTANG GORENG": 2000, "DAGING KELAPA": 500 };

  if (uTo === "PACK") {
    if (uFrom === "PCS") {
      for (let k in packSizesPcs) {
        if (key.indexOf(k) > -1) return { ok: true, qty: qty / packSizesPcs[k] };
      }
    }
    if (uFrom === "GRAM" || uFrom === "GR" || uFrom === "KG") {
      const qtyInGram = (uFrom === "KG") ? (qty * 1000) : qty;
      for (let k2 in packSizesGram) {
        if (key.indexOf(k2) > -1) return { ok: true, qty: qtyInGram / packSizesGram[k2] };
      }
    }
  }

  return { ok: false, qty: qty };
}

function normalizeItemPriceKey(str) {
  return String(str || "")
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function formatRupiah(num) {
  const n = Math.round(Number(num) || 0);
  return "Rp " + n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}