const GITHUB_OWNER = 'rssyid';
const GITHUB_REPO = 'tmat-monitor';
const WORKFLOW_FILE = 'daily-tmat.yml';
const GITHUB_REF = 'main';

const REGION_PT_MAP = {
  Riau: ['THIP', 'JJP'],
  Kalbar: ['BAS', 'GAN', 'NJP', 'PANP', 'PLD', 'PTW', 'SAM', 'SUM'],
};

const ALL_PTS = ['THIP', 'JJP', 'GAN', 'PTW', 'BAS', 'NJP', 'PANP', 'PLD', 'SAM', 'SUM'];

const SHORT_MONTHS_ID = [
  '',
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const SHEET_LATEST_STATIONS = 'latest_stations';
const SHEET_LATEST_PT_MESSAGES = 'latest_pt_messages';
const SHEET_HISTORY_RUNS = 'history_runs';
const SHEET_HISTORY_STATIONS = 'history_stations';
const SHEET_LATEST_AVAIL_STATIONS = 'latest_avail_7d_stations';
const SHEET_LATEST_AVAIL_MESSAGES = 'latest_avail_7d_messages';

const HEADERS_LATEST_STATIONS = [
  'checked_at_wib',
  'station_name',
  'imei',
  'region',
  'pt',
  'estate',
  'block',
  'status',
  'change_label',
  'last_timestamp_wib',
  'last_timestamp_str',
  'age_hours',
  'duration_text',
  'last_value_cm',
  'source_window',
];

const HEADERS_LATEST_PT_MESSAGES = [
  'checked_at_wib',
  'checked_at_label',
  'key',
  'region',
  'total',
  'aktif',
  'terlambat',
  'tidak_kirim',
  'message_text',
];

const HEADERS_HISTORY_RUNS = [
  'checked_at_wib',
  'trigger_source',
  'total',
  'aktif',
  'terlambat',
  'tidak_kirim',
  'problem_pts',
  'problem_stations',
];

const HEADERS_HISTORY_STATIONS = [
  'checked_at_wib',
  'station_name',
  'imei',
  'region',
  'pt',
  'estate',
  'block',
  'status',
  'change_label',
  'last_timestamp_wib',
  'last_value_cm',
  'duration_text',
];

const HEADERS_LATEST_AVAIL_STATIONS = [
  'checked_at_wib',
  'period_label',
  'station_name',
  'imei',
  'region',
  'pt',
  'estate',
  'block',
  'received_hours',
  'expected_hours',
  'missing_hours',
  'availability_pct',
  'day_1',
  'day_2',
  'day_3',
  'day_4',
  'day_5',
  'day_6',
  'day_7',
];

const HEADERS_LATEST_AVAIL_MESSAGES = [
  'checked_at_wib',
  'checked_at_label',
  'period_label',
  'key',
  'region',
  'total',
  'incomplete_count',
  'availability_pct',
  'message_text',
];

function _getScriptProps() {
  return PropertiesService.getScriptProperties();
}

function _dispatchWorkflow(inputs) {
  const token = _getScriptProps().getProperty('GITHUB_PAT');
  if (!token) {
    throw new Error('Properti skrip GITHUB_PAT belum diisi di Project Settings.');
  }

  const url =
    'https://api.github.com/repos/' +
    GITHUB_OWNER +
    '/' +
    GITHUB_REPO +
    '/actions/workflows/' +
    WORKFLOW_FILE +
    '/dispatches';

  const options = {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Google-Apps-Script-TMAT-Scheduler',
    },
    payload: JSON.stringify({
      ref: GITHUB_REF,
      inputs: inputs,
    }),
  };

  let lastError = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = UrlFetchApp.fetch(url, options);
      const code = response.getResponseCode();
      if (code === 204) {
        Logger.log('Workflow berhasil dipicu (percobaan ' + attempt + ').');
        return;
      }
      lastError = 'HTTP ' + code + ': ' + response.getContentText();
    } catch (err) {
      lastError = String(err);
    }
    Logger.log('Percobaan ' + attempt + ' gagal: ' + lastError);
    if (attempt < 3) {
      Utilities.sleep(10000);
    }
  }

  throw new Error('Gagal memicu GitHub Actions setelah 3 percobaan: ' + lastError);
}

function triggerDailyTmatReport() {
  try {
    _dispatchWorkflow({
      dry_run: false,
      enforce_daily_guard: true,
      skip_email: false,
      skip_telegram: false,
      filter_pt: '',
      send_telegram_excel: true,
      progress_target: '',
    });
  } catch (err) {
    const recipient = Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail();
    if (recipient) {
      MailApp.sendEmail({
        to: recipient,
        subject: '[Peringatan] Pemicu Google Apps Script TMAT gagal',
        body:
          'Google Apps Script gagal memicu workflow GitHub Actions pada ' +
          new Date().toString() +
          '.\n\nRincian error:\n' +
          err.message +
          '\n\nJalankan manual di:\nhttps://github.com/' +
          GITHUB_OWNER +
          '/' +
          GITHUB_REPO +
          '/actions/workflows/' +
          WORKFLOW_FILE,
      });
    }
    throw err;
  }
}

function testTriggerConnection() {
  _dispatchWorkflow({
    dry_run: true,
    enforce_daily_guard: false,
    skip_email: true,
    skip_telegram: true,
    filter_pt: '',
    send_telegram_excel: false,
    progress_target: '',
  });
  Logger.log('Uji koneksi selesai. Cek tab Actions di GitHub untuk memastikan run baru muncul.');
}

function setupDailyTrigger() {
  const existing = ScriptApp.getProjectTriggers();
  for (let i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === 'triggerDailyTmatReport') {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }

  ScriptApp.newTrigger('triggerDailyTmatReport')
    .timeBased()
    .inTimezone('Asia/Jakarta')
    .atHour(6)
    .nearMinute(15)
    .everyDays(1)
    .create();

  ScriptApp.newTrigger('triggerDailyTmatReport')
    .timeBased()
    .inTimezone('Asia/Jakarta')
    .atHour(6)
    .nearMinute(45)
    .everyDays(1)
    .create();

  const active = ScriptApp.getProjectTriggers();
  Logger.log('Total trigger aktif sekarang: ' + active.length);
}

function _ensureTab(ss, sheetName, headers) {
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function _getDatabaseSpreadsheet() {
  const spreadsheetId = (_getScriptProps().getProperty('SPREADSHEET_ID') || '').trim();
  if (!spreadsheetId) {
    return null;
  }
  return SpreadsheetApp.openById(spreadsheetId);
}

function setupSheetsDatabase() {
  const props = _getScriptProps();
  let spreadsheetId = (props.getProperty('SPREADSHEET_ID') || '').trim();
  let ss;

  if (spreadsheetId) {
    ss = SpreadsheetApp.openById(spreadsheetId);
  } else {
    ss = SpreadsheetApp.create('Database Pantauan TMAT Netra360');
    spreadsheetId = ss.getId();
    props.setProperty('SPREADSHEET_ID', spreadsheetId);
  }

  _ensureTab(ss, SHEET_LATEST_STATIONS, HEADERS_LATEST_STATIONS);
  _ensureTab(ss, SHEET_LATEST_PT_MESSAGES, HEADERS_LATEST_PT_MESSAGES);
  _ensureTab(ss, SHEET_HISTORY_RUNS, HEADERS_HISTORY_RUNS);
  _ensureTab(ss, SHEET_HISTORY_STATIONS, HEADERS_HISTORY_STATIONS);
  _ensureTab(ss, SHEET_LATEST_AVAIL_STATIONS, HEADERS_LATEST_AVAIL_STATIONS);
  _ensureTab(ss, SHEET_LATEST_AVAIL_MESSAGES, HEADERS_LATEST_AVAIL_MESSAGES);

  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() <= 1) {
    ss.deleteSheet(defaultSheet);
  }

  let ingestSecret = (props.getProperty('GAS_INGEST_SECRET') || '').trim();
  if (!ingestSecret) {
    ingestSecret = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('GAS_INGEST_SECRET', ingestSecret);
  }

  Logger.log('Database Google Sheets 6 tab siap dipakai: ' + ss.getUrl());
  Logger.log(
    'Properti SPREADSHEET_ID dan GAS_INGEST_SECRET sudah tersimpan di Project Settings > Script Properties.'
  );
}

function _overwriteSheetRows(sheet, headers, rowValues, refreshHeaders) {
  const existingRows = sheet.getLastRow();
  const existingCols = Math.max(sheet.getLastColumn(), headers.length);
  if (existingRows >= 2) {
    sheet.getRange(2, 1, existingRows - 1, existingCols).clearContent();
  }
  if (existingRows === 0 || refreshHeaders) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  if (rowValues.length > 0) {
    sheet.getRange(2, 1, rowValues.length, headers.length).setValues(rowValues);
  }
}

function _formatShortDateHeaderId(dateIso) {
  const parts = String(dateIso || '').split('-');
  if (parts.length !== 3) {
    return String(dateIso || '');
  }
  const monthIdx = parseInt(parts[1], 10);
  const dayNum = parseInt(parts[2], 10);
  const monthLabel = SHORT_MONTHS_ID[monthIdx] || parts[1];
  return String(dayNum) + ' ' + monthLabel;
}

function _handleIngestPayload(payload) {
  const lock = LockService.getScriptLock();
  const hasLock = lock.tryLock(15000);
  if (!hasLock) {
    return { ok: false, error: 'Database sedang sibuk; coba ulang beberapa detik lagi.' };
  }

  try {
    const ss = _getDatabaseSpreadsheet();
    if (!ss) {
      return {
        ok: false,
        error: 'SPREADSHEET_ID belum diset. Jalankan setupSheetsDatabase terlebih dahulu.',
      };
    }

    const checkedAtWib = String(payload.checked_at_wib || '');
    const checkedAtLabel = String(payload.checked_at_label || '');
    const triggerSource = String(payload.trigger_source || 'github_actions');
    const counts = payload.counts || {};
    const stations = Array.isArray(payload.stations) ? payload.stations : [];
    const ptMessages = Array.isArray(payload.pt_messages) ? payload.pt_messages : [];
    const summaryMessage = String(payload.summary_message || '');

    const latestStationSheet = _ensureTab(ss, SHEET_LATEST_STATIONS, HEADERS_LATEST_STATIONS);
    const latestStationRows = stations.map(function (st) {
      return [
        checkedAtWib,
        st.station_name || '',
        String(st.imei || ''),
        st.region || '',
        st.pt || '',
        st.estate || '',
        st.block || '',
        st.status || '',
        st.change_label || '',
        st.last_timestamp_wib || '',
        st.last_timestamp_str || '',
        st.age_hours === '' || st.age_hours === null || st.age_hours === undefined ? '' : st.age_hours,
        st.duration_text || '',
        st.last_value_cm === '' || st.last_value_cm === null || st.last_value_cm === undefined
          ? ''
          : st.last_value_cm,
        st.source_window || '',
      ];
    });
    _overwriteSheetRows(latestStationSheet, HEADERS_LATEST_STATIONS, latestStationRows, false);

    const latestPtSheet = _ensureTab(ss, SHEET_LATEST_PT_MESSAGES, HEADERS_LATEST_PT_MESSAGES);
    const ptRows = [
      [
        checkedAtWib,
        checkedAtLabel,
        'SUMMARY',
        'Semua wilayah',
        counts.total || 0,
        counts.aktif || 0,
        counts.terlambat || 0,
        counts.tidak_kirim || 0,
        summaryMessage,
      ],
    ];
    for (let i = 0; i < ptMessages.length; i++) {
      const item = ptMessages[i];
      ptRows.push([
        checkedAtWib,
        checkedAtLabel,
        String(item.pt || '').toUpperCase(),
        item.region || '',
        item.total || 0,
        item.aktif || 0,
        item.terlambat || 0,
        item.tidak_kirim || 0,
        item.message_text || '',
      ]);
    }
    _overwriteSheetRows(latestPtSheet, HEADERS_LATEST_PT_MESSAGES, ptRows, false);

    const historyRunsSheet = _ensureTab(ss, SHEET_HISTORY_RUNS, HEADERS_HISTORY_RUNS);
    const problemPtsStr = Array.isArray(payload.problem_pts) ? payload.problem_pts.join(', ') : '';
    const problemStationsStr = Array.isArray(payload.problem_stations)
      ? payload.problem_stations.join(', ')
      : '';
    historyRunsSheet.appendRow([
      checkedAtWib,
      triggerSource,
      counts.total || 0,
      counts.aktif || 0,
      counts.terlambat || 0,
      counts.tidak_kirim || 0,
      problemPtsStr,
      problemStationsStr,
    ]);

    const historyStationsSheet = _ensureTab(ss, SHEET_HISTORY_STATIONS, HEADERS_HISTORY_STATIONS);
    const historyRows = stations.map(function (st) {
      return [
        checkedAtWib,
        st.station_name || '',
        String(st.imei || ''),
        st.region || '',
        st.pt || '',
        st.estate || '',
        st.block || '',
        st.status || '',
        st.change_label || '',
        st.last_timestamp_wib || '',
        st.last_value_cm === '' || st.last_value_cm === null || st.last_value_cm === undefined
          ? ''
          : st.last_value_cm,
        st.duration_text || '',
      ];
    });
    if (historyRows.length > 0) {
      const nextRow = historyStationsSheet.getLastRow() + 1;
      historyStationsSheet
        .getRange(nextRow, 1, historyRows.length, HEADERS_HISTORY_STATIONS.length)
        .setValues(historyRows);
    }

    let savedAvailPts = 0;
    const avail = payload.availability_7d;
    if (avail && typeof avail === 'object') {
      const availPeriod = String(avail.period_label || '');
      const availDates = Array.isArray(avail.dates) ? avail.dates : [];
      const dayHeaders = [];
      for (let dIdx = 0; dIdx < 7; dIdx++) {
        dayHeaders.push(
          dIdx < availDates.length
            ? _formatShortDateHeaderId(availDates[dIdx])
            : 'day_' + (dIdx + 1)
        );
      }
      const availStationHeaders = HEADERS_LATEST_AVAIL_STATIONS.slice(0, 12).concat(dayHeaders);
      const availStations = Array.isArray(avail.stations) ? avail.stations : [];
      const availStationRows = availStations.map(function (st) {
        const dc = Array.isArray(st.daily_counts) ? st.daily_counts : [];
        const padded = [];
        for (let k = 0; k < 7; k++) {
          padded.push(k < dc.length ? dc[k] : 0);
        }
        return [
          checkedAtWib,
          availPeriod,
          st.station_name || '',
          String(st.imei || ''),
          st.region || '',
          st.pt || '',
          st.estate || '',
          st.block || '',
          st.received_hours || 0,
          st.expected_hours || 168,
          st.missing_hours || 0,
          st.availability_pct || 0,
        ].concat(padded);
      });
      const availStationSheet = _ensureTab(
        ss,
        SHEET_LATEST_AVAIL_STATIONS,
        availStationHeaders
      );
      _overwriteSheetRows(availStationSheet, availStationHeaders, availStationRows, true);

      const overall = avail.overall || {};
      const availPtMessages = Array.isArray(avail.pt_messages) ? avail.pt_messages : [];
      let totalIncomplete = 0;
      for (let i = 0; i < availPtMessages.length; i++) {
        totalIncomplete += Number(availPtMessages[i].incomplete_count || 0);
      }
      const availMsgRows = [
        [
          checkedAtWib,
          checkedAtLabel,
          availPeriod,
          'SUMMARY',
          'Semua wilayah',
          overall.total_stations || stations.length,
          totalIncomplete,
          overall.pct || 0,
          String(avail.summary_message || ''),
        ],
      ];
      for (let i = 0; i < availPtMessages.length; i++) {
        const item = availPtMessages[i];
        availMsgRows.push([
          checkedAtWib,
          checkedAtLabel,
          availPeriod,
          String(item.pt || '').toUpperCase(),
          item.region || '',
          item.total || 0,
          item.incomplete_count || 0,
          item.availability_pct || 0,
          item.message_text || '',
        ]);
      }
      const availMsgSheet = _ensureTab(
        ss,
        SHEET_LATEST_AVAIL_MESSAGES,
        HEADERS_LATEST_AVAIL_MESSAGES
      );
      _overwriteSheetRows(availMsgSheet, HEADERS_LATEST_AVAIL_MESSAGES, availMsgRows, false);
      savedAvailPts = availPtMessages.length;
    }

    return {
      ok: true,
      checked_at_wib: checkedAtWib,
      saved_stations: latestStationRows.length,
      saved_pts: ptMessages.length,
      saved_avail_pts: savedAvailPts,
    };
  } finally {
    lock.releaseLock();
  }
}

function _readLatestMessagesMap() {
  try {
    const ss = _getDatabaseSpreadsheet();
    if (!ss) {
      return null;
    }
    const sheet = ss.getSheetByName(SHEET_LATEST_PT_MESSAGES);
    if (!sheet || sheet.getLastRow() < 2) {
      return null;
    }
    const values = sheet.getDataRange().getValues();
    const byKey = {};
    let checkedAtLabel = '';

    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      const key = String(row[2] || '').trim().toUpperCase();
      if (!key) {
        continue;
      }
      if (!checkedAtLabel && row[1]) {
        checkedAtLabel = String(row[1]);
      }
      byKey[key] = {
        checkedAtWib: String(row[0] || ''),
        checkedAtLabel: String(row[1] || ''),
        key: key,
        region: String(row[3] || ''),
        total: row[4],
        aktif: row[5],
        terlambat: row[6],
        tidak_kirim: row[7],
        messageText: String(row[8] || ''),
      };
    }

    if (Object.keys(byKey).length === 0) {
      return null;
    }
    return {
      checkedAtLabel: checkedAtLabel,
      byKey: byKey,
    };
  } catch (err) {
    Logger.log('Gagal membaca cache database status Google Sheets: ' + err);
    return null;
  }
}

function _readLatestAvailabilityMap() {
  try {
    const ss = _getDatabaseSpreadsheet();
    if (!ss) {
      return null;
    }
    const sheet = ss.getSheetByName(SHEET_LATEST_AVAIL_MESSAGES);
    if (!sheet || sheet.getLastRow() < 2) {
      return null;
    }
    const values = sheet.getDataRange().getValues();
    const byKey = {};
    let checkedAtLabel = '';
    let periodLabel = '';

    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      const key = String(row[3] || '').trim().toUpperCase();
      if (!key) {
        continue;
      }
      if (!checkedAtLabel && row[1]) {
        checkedAtLabel = String(row[1]);
      }
      if (!periodLabel && row[2]) {
        periodLabel = String(row[2]);
      }
      byKey[key] = {
        checkedAtWib: String(row[0] || ''),
        checkedAtLabel: String(row[1] || ''),
        periodLabel: String(row[2] || ''),
        key: key,
        region: String(row[4] || ''),
        total: row[5],
        incompleteCount: row[6],
        availabilityPct: row[7],
        messageText: String(row[8] || ''),
      };
    }

    if (Object.keys(byKey).length === 0) {
      return null;
    }
    return {
      checkedAtLabel: checkedAtLabel,
      periodLabel: periodLabel,
      byKey: byKey,
    };
  } catch (err) {
    Logger.log('Gagal membaca cache ketersediaan 7 hari Google Sheets: ' + err);
    return null;
  }
}

const REFRESH_PIN_CACHE_TTL_SEC = 180;
const REFRESH_PIN_MAX_ATTEMPTS = 5;
const REFRESH_PIN_LOCKOUT_SEC = 600;

function _getTelegramToken() {
  const token = (_getScriptProps().getProperty('TELEGRAM_BOT_TOKEN') || '').trim();
  if (!token) {
    throw new Error('Properti skrip TELEGRAM_BOT_TOKEN belum diisi di Project Settings.');
  }
  return token;
}

function _getConfiguredRefreshPin() {
  const pin = (_getScriptProps().getProperty('REFRESH_PIN') || '').trim();
  if (!/^\d{6}$/.test(pin)) {
    return '';
  }
  return pin;
}

function _constantTimeEquals(a, b) {
  const strA = String(a || '');
  const strB = String(b || '');
  if (strA.length !== strB.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < strA.length; i++) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return diff === 0;
}

function _pinPendingKey(chatId) {
  return 'pin_pending_' + String(chatId);
}

function _pinFailKey(chatId) {
  return 'pin_fail_' + String(chatId);
}

function _pinLockKey(chatId) {
  return 'pin_lock_' + String(chatId);
}

function _isPinLockedOut(chatId) {
  return Boolean(CacheService.getScriptCache().get(_pinLockKey(chatId)));
}

function _setPendingPinAction(chatId, action) {
  CacheService.getScriptCache().put(
    _pinPendingKey(chatId),
    JSON.stringify(action),
    REFRESH_PIN_CACHE_TTL_SEC
  );
}

function _getPendingPinAction(chatId) {
  const raw = CacheService.getScriptCache().get(_pinPendingKey(chatId));
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    return null;
  }
}

function _clearPendingPinAction(chatId) {
  CacheService.getScriptCache().remove(_pinPendingKey(chatId));
}

function _verifyRefreshPin(chatId, candidatePin) {
  const expectedPin = _getConfiguredRefreshPin();
  if (!expectedPin) {
    return { ok: false, reason: 'not_configured' };
  }

  const cache = CacheService.getScriptCache();
  const lockKey = _pinLockKey(chatId);
  if (cache.get(lockKey)) {
    return { ok: false, reason: 'locked', remainingAttempts: 0 };
  }

  const failKey = _pinFailKey(chatId);
  if (_constantTimeEquals(String(candidatePin || '').trim(), expectedPin)) {
    cache.remove(failKey);
    return { ok: true, reason: 'ok' };
  }

  const prevFails = parseInt(cache.get(failKey) || '0', 10) || 0;
  const nextFails = prevFails + 1;
  if (nextFails >= REFRESH_PIN_MAX_ATTEMPTS) {
    cache.put(lockKey, '1', REFRESH_PIN_LOCKOUT_SEC);
    cache.remove(failKey);
    return { ok: false, reason: 'locked', lockedNow: true, remainingAttempts: 0 };
  }

  cache.put(failKey, String(nextFails), REFRESH_PIN_LOCKOUT_SEC);
  return {
    ok: false,
    reason: 'invalid',
    remainingAttempts: REFRESH_PIN_MAX_ATTEMPTS - nextFails,
  };
}

function _buildPinErrorText(verifyResult) {
  if (verifyResult.reason === 'not_configured') {
    return (
      'Fitur Segarkan data belum aktif karena properti skrip REFRESH_PIN (6 digit) belum diisi atau belum valid di Project Settings.'
    );
  }
  if (verifyResult.reason === 'locked') {
    return (
      'Terlalu banyak percobaan PIN yang salah. Akses segarkan untuk akun Anda dikunci sementara selama 10 menit.'
    );
  }
  return 'Kode PIN salah. Sisa percobaan: ' + verifyResult.remainingAttempts + ' kali.';
}

function _callTelegramApi(method, payload) {
  const token = _getTelegramToken();
  const url = 'https://api.telegram.org/bot' + token + '/' + method;
  const response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    payload: JSON.stringify(payload),
  });
  const code = response.getResponseCode();
  const text = response.getContentText();
  if (code !== 200) {
    Logger.log('Telegram API ' + method + ' mengembalikan HTTP ' + code + ': ' + text);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    return { ok: false, status: code };
  }
}

function _escapeTelegramHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function _formatWhatsappCopyBoxHtml(titleLabel, rawText) {
  return (
    '<b>' +
    _escapeTelegramHtml(titleLabel) +
    '</b> (ketuk Salin lalu tempel ke WhatsApp)\n' +
    '<pre><code class="language-WhatsApp">' +
    _escapeTelegramHtml(rawText) +
    '</code></pre>'
  );
}

function _formatSummaryHtml(rawText) {
  const str = String(rawText || '');
  const nlIdx = str.indexOf('\n');
  if (nlIdx === -1) {
    return '<b>' + _escapeTelegramHtml(str) + '</b>';
  }
  return (
    '<b>' +
    _escapeTelegramHtml(str.slice(0, nlIdx)) +
    '</b>\n' +
    _escapeTelegramHtml(str.slice(nlIdx + 1))
  );
}

function _sendTelegramMessage(chatId, text, replyMarkup, parseMode) {
  const payload = {
    chat_id: chatId,
    text: text,
    disable_web_page_preview: true,
  };
  if (replyMarkup) {
    payload.reply_markup = replyMarkup;
  }
  if (parseMode) {
    payload.parse_mode = parseMode;
  }
  return _callTelegramApi('sendMessage', payload);
}

function _editTelegramMessage(chatId, messageId, text, replyMarkup) {
  const payload = {
    chat_id: chatId,
    message_id: messageId,
    text: text,
    disable_web_page_preview: true,
  };
  if (replyMarkup) {
    payload.reply_markup = replyMarkup;
  }
  return _callTelegramApi('editMessageText', payload);
}

function _answerCallbackQuery(callbackQueryId, text) {
  const payload = {
    callback_query_id: callbackQueryId,
  };
  if (text) {
    payload.text = text;
  }
  return _callTelegramApi('answerCallbackQuery', payload);
}

function _sendTelegramChatAction(chatId, action) {
  return _callTelegramApi('sendChatAction', {
    chat_id: chatId,
    action: action || 'typing',
  });
}

function _buildProgressStep1Text(detail) {
  return (
    'Memperbarui data TMAT Netra360\n' +
    '[██░░░░░░░░] 20%\n' +
    'Tahap 1 dari 5: ' +
    detail
  );
}

function _chunkButtons(items, columns, prefix) {
  const rows = [];
  for (let i = 0; i < items.length; i += columns) {
    const slice = items.slice(i, i + columns);
    rows.push(
      slice.map(function (label) {
        return {
          text: label,
          callback_data: prefix + label,
        };
      })
    );
  }
  return rows;
}

function _buildPinCancelMarkup() {
  return {
    inline_keyboard: [[{ text: 'Batal', callback_data: 'pin:cancel' }]],
  };
}

function _buildPinPromptText(label) {
  return (
    'Verifikasi PIN diperlukan\n' +
    'Tindakan: ' +
    label +
    '\n\n' +
    'Kirim kode PIN 6 digit Anda dalam 3 menit untuk melanjutkan, atau ketuk Batal.'
  );
}

function _buildBackToMenuMarkup() {
  return {
    inline_keyboard: [[{ text: '< Menu utama', callback_data: 'menu:home' }]],
  };
}

function _buildRefreshOfferMarkup() {
  return {
    inline_keyboard: [
      [{ text: 'Segarkan data dari Netra360 (~25 dtk)', callback_data: 'menu:refresh' }],
      [{ text: '< Menu utama', callback_data: 'menu:home' }],
    ],
  };
}

function _buildHomeMenu() {
  const dbMap = _readLatestMessagesMap();
  const statusLine =
    dbMap && dbMap.checkedAtLabel
      ? 'Data terakhir: ' + dbMap.checkedAtLabel
      : 'Database belum terisi. Pilih Segarkan data untuk pengisian awal.';

  return {
    text: 'Pantauan TMAT Netra360\n' + statusLine + '\n\nPilih jenis laporan:',
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Status alat per PT (Instan) >', callback_data: 'menu:status:regions' }],
        [{ text: 'Ketersediaan 7 hari per PT (Instan) >', callback_data: 'menu:avail:regions' }],
        [{ text: 'Ringkasan semua PT (Instan) >', callback_data: 'menu:summary' }],
        [{ text: 'Segarkan data dari Netra360 (~25 dtk) >', callback_data: 'menu:refresh' }],
        [{ text: 'Panduan perintah', callback_data: 'menu:help' }],
      ],
    },
  };
}

function _buildRegionsMenu(mode) {
  const isAvail = mode === 'avail';
  const menuMode = isAvail ? 'avail' : 'status';
  const riauCount = REGION_PT_MAP.Riau.length;
  const kalbarCount = REGION_PT_MAP.Kalbar.length;
  const title = isAvail
    ? 'Ketersediaan data 7 hari per PT\nPilih wilayah untuk membuka daftar PT:'
    : 'Status alat terakhir per PT\nPilih wilayah untuk membuka daftar PT:';

  return {
    text: title,
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: 'Riau (' + riauCount + ' PT) >',
            callback_data: 'menu:' + menuMode + ':region:Riau',
          },
          {
            text: 'Kalbar (' + kalbarCount + ' PT) >',
            callback_data: 'menu:' + menuMode + ':region:Kalbar',
          },
        ],
        [{ text: 'Semua 10 PT sekaligus >', callback_data: 'menu:' + menuMode + ':pt_all' }],
        [{ text: '< Menu utama', callback_data: 'menu:home' }],
      ],
    },
  };
}

function _buildRegionPtMenu(mode, regionName) {
  const isAvail = mode === 'avail';
  const menuMode = isAvail ? 'avail' : 'status';
  const pts = REGION_PT_MAP[regionName] || [];
  const rows = _chunkButtons(pts, 3, 'db:' + menuMode + ':pt:');
  rows.push([
    { text: '< Wilayah', callback_data: 'menu:' + menuMode + ':regions' },
    { text: 'Menu utama', callback_data: 'menu:home' },
  ]);
  const subtitle = isAvail
    ? 'Ketuk PT untuk langsung menerima laporan ketersediaan 7 hari dalam kotak salin (~1 detik):'
    : 'Ketuk PT untuk langsung menerima status alat terakhir dalam kotak salin (~1 detik):';

  return {
    text: 'Wilayah ' + regionName + '\n' + subtitle,
    reply_markup: {
      inline_keyboard: rows,
    },
  };
}

function _buildAllPtMenu(mode) {
  const isAvail = mode === 'avail';
  const menuMode = isAvail ? 'avail' : 'status';
  const rows = _chunkButtons(ALL_PTS, 3, 'db:' + menuMode + ':pt:');
  rows.push([
    { text: '< Wilayah', callback_data: 'menu:' + menuMode + ':regions' },
    { text: 'Menu utama', callback_data: 'menu:home' },
  ]);
  const subtitle = isAvail
    ? 'Ketuk PT untuk langsung menerima laporan ketersediaan 7 hari (~1 detik):'
    : 'Ketuk PT untuk langsung menerima status alat terakhir (~1 detik):';

  return {
    text: 'Semua perusahaan (10 PT)\n' + subtitle,
    reply_markup: {
      inline_keyboard: rows,
    },
  };
}

function _buildSummaryMenu() {
  return {
    text: 'Ringkasan semua PT dari database\nPilih jenis ringkasan:',
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Ringkasan status alat', callback_data: 'db:summary:status' }],
        [{ text: 'Ringkasan ketersediaan 7 hari', callback_data: 'db:summary:avail' }],
        [{ text: '< Menu utama', callback_data: 'menu:home' }],
      ],
    },
  };
}

function _buildRefreshMenu() {
  return {
    text: 'Segarkan data langsung dari Netra360\nPilih tindakan yang ingin dijalankan (~25 detik, memerlukan PIN 6 digit):',
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Segarkan database dan Telegram', callback_data: 'run:all' }],
        [{ text: 'Segarkan database saja (tanpa kirim pesan)', callback_data: 'run:sync_only' }],
        [{ text: 'Kirim lengkap ke Email dan Telegram', callback_data: 'run:all_email' }],
        [{ text: '< Menu utama', callback_data: 'menu:home' }],
      ],
    },
  };
}

function _buildHelpMenu(chatId) {
  const helpText = [
    'Panduan perintah bot TMAT Netra360',
    '',
    'Perintah instan (membaca database Google Sheets):',
    '/menu : buka menu utama',
    '/cek : ringkasan status alat semua PT',
    '/cek THIP : status alat terakhir PT THIP',
    '/data7 : ringkasan ketersediaan 7 hari semua PT',
    '/data7 THIP : ketersediaan data 7 hari PT THIP',
    '',
    'Perintah tarik data baru dari Netra360 (~25 detik, perlu PIN 6 digit):',
    '/segarkan : perbarui database dan kirim laporan Telegram',
    '/segarkan THIP : tarik data terbaru khusus PT THIP',
    '/kirim_semua : perbarui database serta kirim ke Email dan Telegram',
    '/batal : batalkan input PIN yang sedang berlangsung',
    '/bantuan : lihat panduan ini dan Chat ID Anda',
    '',
    'Chat ID Anda: ' + chatId,
  ].join('\n');

  return {
    text: helpText,
    reply_markup: {
      inline_keyboard: [[{ text: '< Menu utama', callback_data: 'menu:home' }]],
    },
  };
}

function _replyInstantSummary(chatId) {
  const dbMap = _readLatestMessagesMap();
  if (!dbMap || !dbMap.byKey.SUMMARY || !dbMap.byKey.SUMMARY.messageText) {
    _sendTelegramMessage(
      chatId,
      'Data ringkasan belum tersedia di database.\nPilih Segarkan data untuk mengambil data pertama dari Netra360.',
      _buildRefreshOfferMarkup()
    );
    return;
  }
  _sendTelegramMessage(
    chatId,
    _formatSummaryHtml(dbMap.byKey.SUMMARY.messageText),
    null,
    'HTML'
  );
}

function _replyInstantPt(chatId, cleanPt) {
  const dbMap = _readLatestMessagesMap();
  if (!dbMap) {
    _sendTelegramMessage(
      chatId,
      'Database belum memiliki data TMAT.\nPilih Segarkan data untuk mengambil data pertama dari Netra360.',
      _buildRefreshOfferMarkup()
    );
    return;
  }

  const entry = dbMap.byKey[cleanPt];
  if (!entry || !entry.messageText) {
    const availablePts = Object.keys(dbMap.byKey).filter(function (k) {
      return k !== 'SUMMARY';
    });
    _sendTelegramMessage(
      chatId,
      'Kode PT "' +
        cleanPt +
        '" belum ditemukan di database.\n\nKode PT yang tersedia:\n' +
        availablePts.sort().join(', '),
      _buildRefreshOfferMarkup()
    );
    return;
  }

  _sendTelegramMessage(
    chatId,
    _formatWhatsappCopyBoxHtml('PT ' + cleanPt, entry.messageText),
    null,
    'HTML'
  );
}

function _replyInstantAvailabilitySummary(chatId) {
  const availMap = _readLatestAvailabilityMap();
  if (!availMap || !availMap.byKey.SUMMARY || !availMap.byKey.SUMMARY.messageText) {
    _sendTelegramMessage(
      chatId,
      'Data ketersediaan 7 hari belum tersedia di database.\nJalankan Segarkan data sekali untuk mengisi data 7 hari dari Netra360.',
      _buildRefreshOfferMarkup()
    );
    return;
  }
  _sendTelegramMessage(
    chatId,
    _formatSummaryHtml(availMap.byKey.SUMMARY.messageText),
    null,
    'HTML'
  );
}

function _replyInstantAvailabilityPt(chatId, cleanPt) {
  const availMap = _readLatestAvailabilityMap();
  if (!availMap) {
    _sendTelegramMessage(
      chatId,
      'Data ketersediaan 7 hari belum tersedia di database.\nJalankan Segarkan data sekali untuk mengisi data 7 hari dari Netra360.',
      _buildRefreshOfferMarkup()
    );
    return;
  }

  const entry = availMap.byKey[cleanPt];
  if (!entry || !entry.messageText) {
    const availablePts = Object.keys(availMap.byKey).filter(function (k) {
      return k !== 'SUMMARY';
    });
    _sendTelegramMessage(
      chatId,
      'Kode PT "' +
        cleanPt +
        '" belum ditemukan pada data 7 hari.\n\nKode PT yang tersedia:\n' +
        availablePts.sort().join(', '),
      _buildRefreshOfferMarkup()
    );
    return;
  }

  _sendTelegramMessage(
    chatId,
    _formatWhatsappCopyBoxHtml('PT ' + cleanPt + ' · Ketersediaan 7 hari', entry.messageText),
    null,
    'HTML'
  );
}

function _dispatchOnDemand(chatId, options) {
  const filterPt = options.filterPt || '';
  const skipEmail = Boolean(options.skipEmail);
  const skipTelegram = Boolean(options.skipTelegram);
  const sendExcel = options.sendExcel !== false;
  const progressMessageId = options.progressMessageId || '';
  const progressTarget = progressMessageId
    ? String(chatId) + ':' + String(progressMessageId)
    : '';

  try {
    _dispatchWorkflow({
      dry_run: true,
      enforce_daily_guard: false,
      skip_email: skipEmail,
      skip_telegram: skipTelegram,
      filter_pt: filterPt,
      send_telegram_excel: sendExcel,
      progress_target: progressTarget,
    });
  } catch (err) {
    const failText =
      'Pembaruan data TMAT belum berhasil\n' +
      '[██░░░░░░░░] Berhenti di tahap 1 dari 5\n' +
      'Permintaan belum berhasil diteruskan ke GitHub Actions. Tunggu sebentar lalu coba ulang dari /menu.\n\n' +
      'Catatan teknis: ' +
      err.message;
    if (progressMessageId) {
      _editTelegramMessage(chatId, progressMessageId, failText, _buildBackToMenuMarkup());
    } else {
      _sendTelegramMessage(chatId, failText, _buildBackToMenuMarkup());
    }
  }
}

function _executePendingRefreshAction(chatId, action, existingMessageId) {
  const progressText = _buildProgressStep1Text(action.progressLabel || 'Menjalankan server GitHub Actions...');
  let progressMsgId = existingMessageId || '';
  if (progressMsgId) {
    _editTelegramMessage(chatId, progressMsgId, progressText);
  } else {
    const sent = _sendTelegramMessage(chatId, progressText);
    progressMsgId = (sent && sent.result && sent.result.message_id) || '';
  }
  _sendTelegramChatAction(chatId, 'typing');
  _dispatchOnDemand(chatId, {
    filterPt: action.filterPt || '',
    skipEmail: Boolean(action.skipEmail),
    skipTelegram: Boolean(action.skipTelegram),
    sendExcel: action.sendExcel !== false,
    progressMessageId: progressMsgId,
  });
}

function _requestPinOrReject(chatId, action, callbackContext) {
  if (!_getConfiguredRefreshPin()) {
    const errText = _buildPinErrorText({ reason: 'not_configured' });
    if (callbackContext) {
      _answerCallbackQuery(callbackContext.callbackId, 'PIN segarkan belum dikonfigurasi.');
      _editTelegramMessage(chatId, callbackContext.messageId, errText, _buildBackToMenuMarkup());
    } else {
      _sendTelegramMessage(chatId, errText, _buildBackToMenuMarkup());
    }
    return;
  }

  if (_isPinLockedOut(chatId)) {
    const lockText = _buildPinErrorText({ reason: 'locked' });
    if (callbackContext) {
      _answerCallbackQuery(callbackContext.callbackId, 'Akses PIN terkunci sementara.');
      _editTelegramMessage(chatId, callbackContext.messageId, lockText, _buildBackToMenuMarkup());
    } else {
      _sendTelegramMessage(chatId, lockText, _buildBackToMenuMarkup());
    }
    return;
  }

  _setPendingPinAction(chatId, action);
  const promptText = _buildPinPromptText(action.label);
  if (callbackContext) {
    _answerCallbackQuery(callbackContext.callbackId, 'Masukkan kode PIN 6 digit');
    _editTelegramMessage(chatId, callbackContext.messageId, promptText, _buildPinCancelMarkup());
  } else {
    _sendTelegramMessage(chatId, promptText, _buildPinCancelMarkup());
  }
}

function _parseRefreshCommandArgs(tokens) {
  let pinCandidate = '';
  const ptTokens = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = String(tokens[i] || '').trim();
    if (!tok) {
      continue;
    }
    if (/^\d{6}$/.test(tok) && !pinCandidate) {
      pinCandidate = tok;
      continue;
    }
    if (/^\d+$/.test(tok)) {
      return { invalidPinFormat: true, pinCandidate: '', cleanPt: '' };
    }
    ptTokens.push(tok);
  }
  const rawPt = ptTokens.join(' ').trim();
  const cleanPt = rawPt ? rawPt.replace(/[^A-Za-z0-9]/g, '').toUpperCase() : '';
  return {
    invalidPinFormat: false,
    invalidPtFormat: Boolean(rawPt && !cleanPt),
    pinCandidate: pinCandidate,
    cleanPt: cleanPt,
  };
}

function _handleCallbackQuery(callbackQuery) {
  const callbackId = callbackQuery.id;
  const msg = callbackQuery.message || {};
  const chatId = msg.chat && msg.chat.id;
  const messageId = msg.message_id;
  const data = String(callbackQuery.data || '');

  if (!chatId || !messageId) {
    _answerCallbackQuery(callbackId, '');
    return;
  }

  if (data === 'pin:cancel') {
    _clearPendingPinAction(chatId);
    _answerCallbackQuery(callbackId, 'Dibatalkan.');
    const view = _buildHomeMenu();
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data.indexOf('run:') !== 0) {
    _clearPendingPinAction(chatId);
  }

  if (data === 'menu:home') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildHomeMenu();
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'menu:summary') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildSummaryMenu();
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'menu:refresh') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildRefreshMenu();
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'menu:help') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildHelpMenu(chatId);
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  // Submenu wilayah dan PT (mode status atau ketersediaan 7 hari, termasuk alias lama).
  if (data === 'menu:regions' || data === 'menu:status:regions') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildRegionsMenu('status');
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'menu:avail:regions') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildRegionsMenu('avail');
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (
    data === 'menu:region:Riau' ||
    data === 'menu:region:Kalbar' ||
    data === 'menu:status:region:Riau' ||
    data === 'menu:status:region:Kalbar'
  ) {
    const region = data.split(':').slice(-1)[0];
    _answerCallbackQuery(callbackId, '');
    const view = _buildRegionPtMenu('status', region);
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'menu:avail:region:Riau' || data === 'menu:avail:region:Kalbar') {
    const region = data.split(':').slice(-1)[0];
    _answerCallbackQuery(callbackId, '');
    const view = _buildRegionPtMenu('avail', region);
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'menu:pt_all' || data === 'menu:status:pt_all') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildAllPtMenu('status');
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'menu:avail:pt_all') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildAllPtMenu('avail');
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'db:summary' || data === 'db:summary:status') {
    _answerCallbackQuery(callbackId, 'Membuka ringkasan status...');
    _replyInstantSummary(chatId);
    return;
  }

  if (data === 'db:summary:avail') {
    _answerCallbackQuery(callbackId, 'Membuka ringkasan 7 hari...');
    _replyInstantAvailabilitySummary(chatId);
    return;
  }

  if (data.indexOf('db:pt:') === 0 || data.indexOf('db:status:pt:') === 0) {
    const prefix = data.indexOf('db:status:pt:') === 0 ? 'db:status:pt:' : 'db:pt:';
    const cleanPt = data
      .slice(prefix.length)
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase();
    if (!cleanPt) {
      _answerCallbackQuery(callbackId, 'Kode PT tidak valid.');
      return;
    }
    _answerCallbackQuery(callbackId, 'Membuka status PT ' + cleanPt + '...');
    _replyInstantPt(chatId, cleanPt);
    return;
  }

  if (data.indexOf('db:avail:pt:') === 0) {
    const cleanPt = data
      .slice('db:avail:pt:'.length)
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase();
    if (!cleanPt) {
      _answerCallbackQuery(callbackId, 'Kode PT tidak valid.');
      return;
    }
    _answerCallbackQuery(callbackId, 'Membuka data 7 hari PT ' + cleanPt + '...');
    _replyInstantAvailabilityPt(chatId, cleanPt);
    return;
  }

  if (data === 'run:all') {
    _requestPinOrReject(
      chatId,
      {
        filterPt: '',
        skipEmail: true,
        skipTelegram: false,
        sendExcel: true,
        label: 'Segarkan database dan Telegram',
        progressLabel: 'Menjalankan server GitHub Actions...',
      },
      { callbackId: callbackId, messageId: messageId }
    );
    return;
  }

  if (data === 'run:sync_only') {
    _requestPinOrReject(
      chatId,
      {
        filterPt: '',
        skipEmail: true,
        skipTelegram: true,
        sendExcel: false,
        label: 'Segarkan database saja (tanpa kirim pesan)',
        progressLabel: 'Menjalankan server GitHub Actions untuk menyegarkan database...',
      },
      { callbackId: callbackId, messageId: messageId }
    );
    return;
  }

  if (data === 'run:all_email') {
    _requestPinOrReject(
      chatId,
      {
        filterPt: '',
        skipEmail: false,
        skipTelegram: false,
        sendExcel: true,
        label: 'Kirim lengkap ke Email dan Telegram',
        progressLabel: 'Menjalankan server GitHub Actions untuk Email dan Telegram...',
      },
      { callbackId: callbackId, messageId: messageId }
    );
    return;
  }

  if (data.indexOf('run:pt:') === 0) {
    const cleanPt = data
      .slice('run:pt:'.length)
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase();
    if (!cleanPt) {
      _answerCallbackQuery(callbackId, 'Kode PT tidak valid.');
      return;
    }
    _requestPinOrReject(
      chatId,
      {
        filterPt: cleanPt,
        skipEmail: true,
        skipTelegram: false,
        sendExcel: false,
        label: 'Segarkan data PT ' + cleanPt,
        progressLabel: 'Menjalankan server GitHub Actions untuk PT ' + cleanPt + '...',
      },
      { callbackId: callbackId, messageId: messageId }
    );
    return;
  }

  _answerCallbackQuery(callbackId, '');
}

function _handleTextMessage(message) {
  const chatId = message.chat && message.chat.id;
  const rawText = String(message.text || '').trim();
  if (!chatId || !rawText) {
    return;
  }

  const parts = rawText.split(/\s+/);
  const cmd = parts[0].split('@')[0].toLowerCase();
  const arg = parts.slice(1).join(' ').trim();

  if (cmd === '/batal' || cmd === '/cancel') {
    _clearPendingPinAction(chatId);
    _sendTelegramMessage(chatId, 'Permintaan dibatalkan.', _buildBackToMenuMarkup());
    return;
  }

  if (cmd === '/start' || cmd === '/menu') {
    _clearPendingPinAction(chatId);
    const view = _buildHomeMenu();
    _sendTelegramMessage(chatId, view.text, view.reply_markup);
    return;
  }

  if (cmd === '/bantuan' || cmd === '/help' || cmd === '/id') {
    _clearPendingPinAction(chatId);
    const view = _buildHelpMenu(chatId);
    _sendTelegramMessage(chatId, view.text, view.reply_markup);
    return;
  }

  if (cmd === '/cek' || cmd === '/laporan') {
    _clearPendingPinAction(chatId);
    if (arg) {
      const cleanPt = arg.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (!cleanPt) {
        _sendTelegramMessage(
          chatId,
          'Kode PT belum terbaca. Contoh penulisan yang benar: /cek THIP, atau buka /menu.',
          _buildBackToMenuMarkup()
        );
        return;
      }
      _replyInstantPt(chatId, cleanPt);
      return;
    }

    _replyInstantSummary(chatId);
    return;
  }

  if (cmd === '/data7' || cmd === '/ketersediaan') {
    _clearPendingPinAction(chatId);
    if (arg) {
      const cleanPt = arg.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (!cleanPt) {
        _sendTelegramMessage(
          chatId,
          'Kode PT belum terbaca. Contoh penulisan yang benar: /data7 THIP, atau buka /menu.',
          _buildBackToMenuMarkup()
        );
        return;
      }
      _replyInstantAvailabilityPt(chatId, cleanPt);
      return;
    }

    _replyInstantAvailabilitySummary(chatId);
    return;
  }

  if (cmd === '/segarkan' || cmd === '/refresh') {
    const parsedArgs = _parseRefreshCommandArgs(parts.slice(1));
    if (parsedArgs.invalidPinFormat) {
      _sendTelegramMessage(
        chatId,
        'Kode PIN harus berupa 6 digit angka. Contoh: /segarkan atau /segarkan THIP lalu ketik PIN 6 digit.',
        _buildBackToMenuMarkup()
      );
      return;
    }
    if (parsedArgs.invalidPtFormat) {
      _sendTelegramMessage(
        chatId,
        'Kode PT belum terbaca. Contoh penulisan yang benar: /segarkan THIP, atau /segarkan saja.',
        _buildBackToMenuMarkup()
      );
      return;
    }

    const action = parsedArgs.cleanPt
      ? {
          filterPt: parsedArgs.cleanPt,
          skipEmail: true,
          skipTelegram: false,
          sendExcel: false,
          label: 'Segarkan data PT ' + parsedArgs.cleanPt,
          progressLabel: 'Menjalankan server GitHub Actions untuk PT ' + parsedArgs.cleanPt + '...',
        }
      : {
          filterPt: '',
          skipEmail: true,
          skipTelegram: false,
          sendExcel: true,
          label: 'Segarkan database dan Telegram',
          progressLabel: 'Menjalankan server GitHub Actions...',
        };

    if (parsedArgs.pinCandidate) {
      const verify = _verifyRefreshPin(chatId, parsedArgs.pinCandidate);
      if (!verify.ok) {
        _sendTelegramMessage(chatId, _buildPinErrorText(verify), _buildBackToMenuMarkup());
        return;
      }
      _clearPendingPinAction(chatId);
      _executePendingRefreshAction(chatId, action, null);
      return;
    }

    _requestPinOrReject(chatId, action, null);
    return;
  }

  if (cmd === '/kirim_semua') {
    const parsedEmailArgs = _parseRefreshCommandArgs(parts.slice(1));
    if (parsedEmailArgs.invalidPinFormat) {
      _sendTelegramMessage(
        chatId,
        'Kode PIN harus berupa 6 digit angka. Contoh: /kirim_semua lalu ketik PIN 6 digit.',
        _buildBackToMenuMarkup()
      );
      return;
    }

    const emailAction = {
      filterPt: '',
      skipEmail: false,
      skipTelegram: false,
      sendExcel: true,
      label: 'Kirim lengkap ke Email dan Telegram',
      progressLabel: 'Menjalankan server GitHub Actions untuk Email dan Telegram...',
    };

    if (parsedEmailArgs.pinCandidate) {
      const verifyEmail = _verifyRefreshPin(chatId, parsedEmailArgs.pinCandidate);
      if (!verifyEmail.ok) {
        _sendTelegramMessage(chatId, _buildPinErrorText(verifyEmail), _buildBackToMenuMarkup());
        return;
      }
      _clearPendingPinAction(chatId);
      _executePendingRefreshAction(chatId, emailAction, null);
      return;
    }

    _requestPinOrReject(chatId, emailAction, null);
    return;
  }

  const pendingAction = _getPendingPinAction(chatId);
  if (pendingAction) {
    if (/^\d{6}$/.test(rawText)) {
      const pinCheck = _verifyRefreshPin(chatId, rawText);
      if (pinCheck.ok) {
        _clearPendingPinAction(chatId);
        _executePendingRefreshAction(chatId, pendingAction, null);
        return;
      }
      if (pinCheck.reason === 'invalid') {
        _setPendingPinAction(chatId, pendingAction);
        _sendTelegramMessage(
          chatId,
          _buildPinErrorText(pinCheck) + '\n\nKetik 6 digit PIN yang benar atau ketuk Batal.',
          _buildPinCancelMarkup()
        );
        return;
      }
      _clearPendingPinAction(chatId);
      _sendTelegramMessage(chatId, _buildPinErrorText(pinCheck), _buildBackToMenuMarkup());
      return;
    }

    _sendTelegramMessage(
      chatId,
      'Menunggu PIN 6 digit angka untuk "' +
        pendingAction.label +
        '".\n\nKetik 6 digit angka PIN atau ketuk Batal.',
      _buildPinCancelMarkup()
    );
    return;
  }

  const fallbackView = _buildHomeMenu();
  _sendTelegramMessage(chatId, fallbackView.text, fallbackView.reply_markup);
}

function _isDuplicateUpdate(updateId) {
  if (updateId === undefined || updateId === null) {
    return false;
  }

  const key = 'tg_upd_' + String(updateId);
  const cache = CacheService.getScriptCache();
  if (cache.get(key)) {
    return true;
  }

  const lock = LockService.getScriptLock();
  const hasLock = lock.tryLock(3000);
  try {
    if (cache.get(key)) {
      return true;
    }

    const props = _getScriptProps();
    const rawList = props.getProperty('PROCESSED_UPDATE_IDS') || '';
    const seen = rawList ? rawList.split(',').filter(Boolean) : [];
    const strId = String(updateId);
    if (seen.indexOf(strId) !== -1) {
      cache.put(key, '1', 21600);
      return true;
    }

    cache.put(key, '1', 21600);
    seen.push(strId);
    const trimmed = seen.slice(-50);
    props.setProperty('PROCESSED_UPDATE_IDS', trimmed.join(','));
    return false;
  } finally {
    if (hasLock) {
      lock.releaseLock();
    }
  }
}

function _jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function doGet() {
  return HtmlService.createHtmlOutput('OK');
}

function doPost(e) {
  const rawBody = e && e.postData && e.postData.contents;
  let parsed = null;
  if (rawBody) {
    try {
      parsed = JSON.parse(rawBody);
    } catch (err) {
      Logger.log('Gagal membaca JSON pada doPost: ' + err);
    }
  }

  if (parsed && parsed.action === 'ingest_tmat') {
    const expectedIngestSecret = (_getScriptProps().getProperty('GAS_INGEST_SECRET') || '').trim();
    const receivedIngestSecret = String(parsed.secret || '').trim();
    if (!expectedIngestSecret || receivedIngestSecret !== expectedIngestSecret) {
      Logger.log('Permintaan ingest_tmat ditolak karena secret tidak cocok.');
      return _jsonResponse({ ok: false, error: 'Unauthorized' });
    }
    try {
      return _jsonResponse(_handleIngestPayload(parsed));
    } catch (err) {
      Logger.log('Error saat menulis database Google Sheets: ' + err);
      return _jsonResponse({ ok: false, error: String(err) });
    }
  }

  try {
    const expectedSecret = (_getScriptProps().getProperty('TELEGRAM_WEBHOOK_SECRET') || '').trim();
    const receivedSecret = (e && e.parameter && e.parameter.secret) || '';
    if (!expectedSecret || receivedSecret !== expectedSecret) {
      Logger.log('Permintaan webhook Telegram ditolak karena parameter secret tidak cocok.');
      return HtmlService.createHtmlOutput('OK');
    }

    if (!parsed) {
      return HtmlService.createHtmlOutput('OK');
    }

    if (_isDuplicateUpdate(parsed.update_id)) {
      Logger.log('Melewati update_id duplikat: ' + parsed.update_id);
      return HtmlService.createHtmlOutput('OK');
    }

    if (parsed.callback_query) {
      _handleCallbackQuery(parsed.callback_query);
    } else if (parsed.message && parsed.message.text) {
      _handleTextMessage(parsed.message);
    }
  } catch (err) {
    Logger.log('Error pada doPost webhook Telegram: ' + err);
  }
  return HtmlService.createHtmlOutput('OK');
}

function setupTelegramWebhook() {
  const props = _getScriptProps();
  const webAppUrl = (props.getProperty('WEB_APP_URL') || '').trim();
  if (!webAppUrl) {
    throw new Error('Properti skrip WEB_APP_URL belum diisi di Project Settings.');
  }
  if (webAppUrl.slice(-4) === '/dev') {
    throw new Error(
      'Gunakan URL Web App produksi berakhiran /exec dari menu Deploy, bukan URL uji coba /dev.'
    );
  }

  let secret = (props.getProperty('TELEGRAM_WEBHOOK_SECRET') || '').trim();
  if (!secret) {
    secret = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('TELEGRAM_WEBHOOK_SECRET', secret);
  }

  const separator = webAppUrl.indexOf('?') === -1 ? '?' : '&';
  const webhookUrl = webAppUrl + separator + 'secret=' + encodeURIComponent(secret);

  const hookRes = _callTelegramApi('setWebhook', {
    url: webhookUrl,
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: true,
  });
  Logger.log('Hasil setWebhook ok=' + Boolean(hookRes && hookRes.ok));

  const cmdRes = _callTelegramApi('setMyCommands', {
    commands: [
      { command: 'menu', description: 'Buka menu utama pantauan TMAT' },
      { command: 'cek', description: 'Status alat terakhir dari database' },
      { command: 'data7', description: 'Ketersediaan data 7 hari dari database' },
      { command: 'segarkan', description: 'Tarik data baru dari Netra360 (~25 dtk)' },
      { command: 'kirim_semua', description: 'Kirim laporan ke Email dan Telegram' },
      { command: 'bantuan', description: 'Lihat panduan perintah bot' },
    ],
  });
  Logger.log('Hasil setMyCommands ok=' + Boolean(cmdRes && cmdRes.ok));
}

function checkTelegramWebhookStatus() {
  const info = _callTelegramApi('getWebhookInfo', {});
  const result = (info && info.result) || {};
  Logger.log(
    JSON.stringify({
      ok: Boolean(info && info.ok),
      pending_update_count: result.pending_update_count || 0,
      last_error_message: result.last_error_message || '',
      has_custom_certificate: Boolean(result.has_custom_certificate),
    })
  );
}

function removeTelegramWebhook() {
  const res = _callTelegramApi('deleteWebhook', { drop_pending_updates: false });
  Logger.log('Hasil deleteWebhook ok=' + Boolean(res && res.ok));
}
