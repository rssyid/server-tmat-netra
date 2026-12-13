const GITHUB_OWNER = 'rssyid';
const GITHUB_REPO = 'tmat-monitor';
const WORKFLOW_FILE = 'daily-tmat.yml';
const GITHUB_REF = 'main';

function _dispatchWorkflow(inputs) {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_PAT');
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
