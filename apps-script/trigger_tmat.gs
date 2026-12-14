const GITHUB_OWNER = 'rssyid';
const GITHUB_REPO = 'tmat-monitor';
const WORKFLOW_FILE = 'daily-tmat.yml';
const GITHUB_REF = 'main';

const REGION_PT_MAP = {
  Riau: ['THIP', 'JJP'],
  Kalbar: ['BAS', 'GAN', 'NJP', 'PANP', 'PLD', 'PTW', 'SAM', 'SUM'],
};

const ALL_PTS = ['THIP', 'JJP', 'GAN', 'PTW', 'BAS', 'NJP', 'PANP', 'PLD', 'SAM', 'SUM'];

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

function _getTelegramToken() {
  const token = (_getScriptProps().getProperty('TELEGRAM_BOT_TOKEN') || '').trim();
  if (!token) {
    throw new Error('Properti skrip TELEGRAM_BOT_TOKEN belum diisi di Project Settings.');
  }
  return token;
}

function _getAllowedChatIds() {
  const raw = (_getScriptProps().getProperty('TELEGRAM_CHAT_ID') || '').trim();
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map(function (item) {
      return item.trim();
    })
    .filter(function (item) {
      return item.length > 0;
    });
}

function _isAuthorizedChat(chatId) {
  const allowed = _getAllowedChatIds();
  return allowed.indexOf(String(chatId)) !== -1;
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

function _sendTelegramMessage(chatId, text, replyMarkup) {
  const payload = {
    chat_id: chatId,
    text: text,
    disable_web_page_preview: true,
  };
  if (replyMarkup) {
    payload.reply_markup = replyMarkup;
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

function _buildBackToMenuMarkup() {
  return {
    inline_keyboard: [[{ text: '< Buka menu lagi', callback_data: 'menu:home' }]],
  };
}

function _buildHomeMenu() {
  return {
    text: 'Menu pantauan TMAT Netra360\nPilih aksi yang ingin Anda jalankan:',
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Cek kondisi terakhir per PT >', callback_data: 'menu:regions' }],
        [{ text: 'Cek semua PT dan Excel (Telegram)', callback_data: 'run:all' }],
        [{ text: 'Kirim lengkap (Email dan Telegram)', callback_data: 'run:all_email' }],
        [{ text: 'Panduan perintah', callback_data: 'menu:help' }],
      ],
    },
  };
}

function _buildRegionsMenu() {
  const riauCount = REGION_PT_MAP.Riau.length;
  const kalbarCount = REGION_PT_MAP.Kalbar.length;
  return {
    text: 'Pilih wilayah untuk mengambil kondisi terakhir per PT:',
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Riau (' + riauCount + ' PT) >', callback_data: 'menu:region:Riau' },
          { text: 'Kalbar (' + kalbarCount + ' PT) >', callback_data: 'menu:region:Kalbar' },
        ],
        [{ text: 'Lihat semua 10 PT sekaligus >', callback_data: 'menu:pt_all' }],
        [{ text: '< Kembali ke menu utama', callback_data: 'menu:home' }],
      ],
    },
  };
}

function _buildRegionPtMenu(regionName) {
  const pts = REGION_PT_MAP[regionName] || [];
  const rows = _chunkButtons(pts, 3, 'run:pt:');
  rows.push([
    { text: '< Kembali ke wilayah', callback_data: 'menu:regions' },
    { text: 'Menu utama', callback_data: 'menu:home' },
  ]);
  return {
    text:
      'Wilayah ' +
      regionName +
      '\nPilih PT untuk mengambil kondisi terakhir. Pesan hasil siap langsung diteruskan ke WhatsApp PIC.',
    reply_markup: {
      inline_keyboard: rows,
    },
  };
}

function _buildAllPtMenu() {
  const rows = _chunkButtons(ALL_PTS, 3, 'run:pt:');
  rows.push([
    { text: '< Kembali ke wilayah', callback_data: 'menu:regions' },
    { text: 'Menu utama', callback_data: 'menu:home' },
  ]);
  return {
    text: 'Semua perusahaan (10 PT)\nPilih PT untuk mengambil kondisi terakhir:',
    reply_markup: {
      inline_keyboard: rows,
    },
  };
}

function _buildHelpMenu(chatId) {
  const helpText = [
    'Panduan perintah bot TMAT Netra360',
    '',
    'Perintah yang tersedia:',
    '/menu : buka tombol menu pilihan per PT',
    '/cek : ambil laporan semua PT dan Excel ke Telegram',
    '/cek THIP : ambil kondisi terakhir khusus PT THIP',
    '/kirim_semua : kirim laporan ke Email dan Telegram',
    '/bantuan : lihat panduan ini dan Chat ID Anda',
    '',
    'Chat ID Anda: ' + chatId,
  ].join('\n');

  return {
    text: helpText,
    reply_markup: {
      inline_keyboard: [[{ text: '< Kembali ke menu utama', callback_data: 'menu:home' }]],
    },
  };
}

function _dispatchOnDemand(chatId, options) {
  const filterPt = options.filterPt || '';
  const skipEmail = Boolean(options.skipEmail);
  const sendExcel = options.sendExcel !== false;

  try {
    _dispatchWorkflow({
      dry_run: true,
      enforce_daily_guard: false,
      skip_email: skipEmail,
      skip_telegram: false,
      filter_pt: filterPt,
      send_telegram_excel: sendExcel,
    });
  } catch (err) {
    _sendTelegramMessage(
      chatId,
      'Permintaan belum berhasil diteruskan ke GitHub Actions.\n' +
        'Silakan tunggu sebentar lalu coba ulang dari /menu.\n\n' +
        'Catatan teknis: ' +
        err.message,
      _buildBackToMenuMarkup()
    );
  }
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

  if (!_isAuthorizedChat(chatId)) {
    _answerCallbackQuery(callbackId, 'Akun Anda belum terdaftar untuk memakai bot ini.');
    return;
  }

  if (data === 'menu:home') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildHomeMenu();
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'menu:regions') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildRegionsMenu();
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'menu:region:Riau' || data === 'menu:region:Kalbar') {
    const region = data.split(':')[2];
    _answerCallbackQuery(callbackId, '');
    const view = _buildRegionPtMenu(region);
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'menu:pt_all') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildAllPtMenu();
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'menu:help') {
    _answerCallbackQuery(callbackId, '');
    const view = _buildHelpMenu(chatId);
    _editTelegramMessage(chatId, messageId, view.text, view.reply_markup);
    return;
  }

  if (data === 'run:all') {
    _answerCallbackQuery(callbackId, 'Memicu laporan semua PT...');
    _editTelegramMessage(
      chatId,
      messageId,
      'Permintaan diterima. Sistem sedang mengambil data semua PT dari Netra360. Pesan dan file Excel akan masuk sekitar 25 detik lagi.',
      _buildBackToMenuMarkup()
    );
    _dispatchOnDemand(chatId, { filterPt: '', skipEmail: true, sendExcel: true });
    return;
  }

  if (data === 'run:all_email') {
    _answerCallbackQuery(callbackId, 'Memicu kirim ke Email dan Telegram...');
    _editTelegramMessage(
      chatId,
      messageId,
      'Permintaan diterima. Sistem sedang mengambil data semua PT untuk dikirim ke Email dan Telegram sekitar 25 detik lagi.',
      _buildBackToMenuMarkup()
    );
    _dispatchOnDemand(chatId, { filterPt: '', skipEmail: false, sendExcel: true });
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
    _answerCallbackQuery(callbackId, 'Mengambil data PT ' + cleanPt + '...');
    _editTelegramMessage(
      chatId,
      messageId,
      'Permintaan diterima. Sistem sedang mengambil kondisi terakhir PT ' +
        cleanPt +
        ' dari Netra360. Pesan siap teruskan akan masuk sekitar 25 detik lagi.',
      _buildBackToMenuMarkup()
    );
    _dispatchOnDemand(chatId, { filterPt: cleanPt, skipEmail: true, sendExcel: false });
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

  // Mempermudah setup awal saat TELEGRAM_CHAT_ID belum diisi.
  if (_getAllowedChatIds().length === 0) {
    if (cmd === '/start' || cmd === '/id' || cmd === '/bantuan') {
      _sendTelegramMessage(
        chatId,
        'Chat ID Telegram Anda: ' +
          chatId +
          '\n\nSalin angka tersebut ke Script Properties TELEGRAM_CHAT_ID dan GitHub Secret TELEGRAM_CHAT_ID agar bot mengenali Anda.'
      );
    }
    return;
  }

  if (!_isAuthorizedChat(chatId)) {
    Logger.log('Mengabaikan pesan dari chat_id tidak terdaftar: ' + chatId);
    return;
  }

  if (cmd === '/start' || cmd === '/menu') {
    const view = _buildHomeMenu();
    _sendTelegramMessage(chatId, view.text, view.reply_markup);
    return;
  }

  if (cmd === '/bantuan' || cmd === '/help' || cmd === '/id') {
    const view = _buildHelpMenu(chatId);
    _sendTelegramMessage(chatId, view.text, view.reply_markup);
    return;
  }

  if (cmd === '/cek' || cmd === '/laporan') {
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
      _sendTelegramMessage(
        chatId,
        'Permintaan diterima. Sistem sedang mengambil kondisi terakhir PT ' +
          cleanPt +
          ' dari Netra360. Pesan akan masuk sekitar 25 detik lagi.',
        _buildBackToMenuMarkup()
      );
      _dispatchOnDemand(chatId, { filterPt: cleanPt, skipEmail: true, sendExcel: false });
      return;
    }

    _sendTelegramMessage(
      chatId,
      'Permintaan diterima. Sistem sedang mengambil data semua PT dari Netra360. Pesan dan file Excel akan masuk sekitar 25 detik lagi.',
      _buildBackToMenuMarkup()
    );
    _dispatchOnDemand(chatId, { filterPt: '', skipEmail: true, sendExcel: true });
    return;
  }

  if (cmd === '/kirim_semua') {
    _sendTelegramMessage(
      chatId,
      'Permintaan diterima. Sistem sedang mengambil data semua PT untuk dikirim ke Email dan Telegram sekitar 25 detik lagi.',
      _buildBackToMenuMarkup()
    );
    _dispatchOnDemand(chatId, { filterPt: '', skipEmail: false, sendExcel: true });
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

function doGet() {
  return HtmlService.createHtmlOutput('OK');
}

function doPost(e) {
  try {
    const expectedSecret = (_getScriptProps().getProperty('TELEGRAM_WEBHOOK_SECRET') || '').trim();
    const receivedSecret = (e && e.parameter && e.parameter.secret) || '';
    if (!expectedSecret || receivedSecret !== expectedSecret) {
      Logger.log('Permintaan webhook ditolak karena parameter secret tidak cocok.');
      return HtmlService.createHtmlOutput('OK');
    }

    const rawBody = e && e.postData && e.postData.contents;
    if (!rawBody) {
      return HtmlService.createHtmlOutput('OK');
    }

    const update = JSON.parse(rawBody);
    if (_isDuplicateUpdate(update.update_id)) {
      Logger.log('Melewati update_id duplikat: ' + update.update_id);
      return HtmlService.createHtmlOutput('OK');
    }

    if (update.callback_query) {
      _handleCallbackQuery(update.callback_query);
    } else if (update.message && update.message.text) {
      _handleTextMessage(update.message);
    }
  } catch (err) {
    Logger.log('Error pada doPost webhook: ' + err);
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
      { command: 'menu', description: 'Buka menu tombol pantauan TMAT' },
      { command: 'cek', description: 'Ambil laporan TMAT terbaru ke Telegram' },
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
