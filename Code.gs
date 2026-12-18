/**
 * Arvind's Home Expenses — Google Apps Script backend
 * ----------------------------------------------------
 * Bound to the Google Sheet that holds the data. Deploy as a Web app:
 *   Execute as: Me    ·    Who has access: Anyone
 *
 * Security: every request must carry the secret code stored in
 *   Project Settings → Script Properties → APP_CODE
 * The code is never written in index.html; the app asks for it once.
 *
 * The page calls this with fetch POST, Content-Type: text/plain, body = JSON:
 *   { code, action, ...params }
 * Actions: list, add, edit, delete, months, export
 * Replies are JSON: { ok: true, ... } or { ok: false, code: 'AUTH'|'BAD'|'BUSY'|'SETUP'|'ERROR', error }
 *   AUTH / BAD  = permanent (the app will not retry)
 *   BUSY / ERROR = temporary (the app retries)
 */

const TZ = 'Asia/Kolkata';
const SHEET_NAME = 'Expenses';
const HEADERS = ['id', 'group_id', 'version', 'date', 'amount', 'category', 'detail',
                 'created_at', 'edited', 'edited_at', 'deleted', 'deleted_at'];
// Text for everything except version (integer) and amount (2 decimals),
// so Sheets never turns "2026-12-18" into a date cell.
const FORMATS = ['@', '@', '0', '@', '0.00', '@', '@', '@', '@', '@', '@', '@'];
const COL = {}; HEADERS.forEach((h, i) => COL[h] = i);
const CATEGORIES = ['Groceries', 'Shopping', 'Misc'];
const MAX_FAILS = 20;          // wrong codes allowed per 10 minutes before a short lock-out

/* ======================= entry points ======================= */

function doPost(e) {
  let req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return reply_({ ok: false, code: 'BAD', error: 'Request is not valid JSON.' }); }

  const auth = checkCode_(req.code);
  if (auth) return reply_(auth);

  try {
    switch (req.action) {
      case 'list':   return reply_(list_(req));
      case 'months': return reply_({ ok: true, months: months_(readAll_()) });
      case 'export': return reply_(export_(req));
      case 'add':    return reply_(withLock_(() => add_(req)));
      case 'edit':   return reply_(withLock_(() => edit_(req)));
      case 'delete': return reply_(withLock_(() => delete_(req)));
      case 'ping':   return reply_({ ok: true });
      default:       return reply_({ ok: false, code: 'BAD', error: 'Unknown action: ' + req.action });
    }
  } catch (err) {
    if (err && err.permanent) return reply_({ ok: false, code: 'BAD', error: err.message });
    if (err && err.busy) return reply_({ ok: false, code: 'BUSY', error: 'Server busy, will retry.' });
    console.error(err && err.stack || err);
    return reply_({ ok: false, code: 'ERROR', error: String(err && err.message || err) });
  }
}

// Opening the web app URL in a browser shows this. No data is ever returned by GET.
function doGet() {
  return ContentService.createTextOutput('Home Expenses backend is running. Use the app to view data.');
}

/* ======================= auth ======================= */

function checkCode_(code) {
  const expected = PropertiesService.getScriptProperties().getProperty('APP_CODE');
  if (!expected) return { ok: false, code: 'SETUP', error: 'APP_CODE is not set in Script Properties.' };

  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('fails') || 0);
  if (fails >= MAX_FAILS) return { ok: false, code: 'AUTH', error: 'Too many wrong codes. Try again in 10 minutes.' };

  if (typeof code !== 'string' || !safeEqual_(code, expected)) {
    cache.put('fails', String(fails + 1), 600);
    Utilities.sleep(500);                       // slows down guessing
    return { ok: false, code: 'AUTH', error: 'Wrong code.' };
  }
  return null;
}

function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ======================= sheet helpers ======================= */

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

// Returns [{ row: <sheet row number>, id, group_id, version, date, amount, ... }]
function readAll_() {
  const sh = sheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  const values = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const out = [];
  values.forEach((v, i) => {
    if (!v[COL.id]) return;
    const r = { row: i + 2 };
    HEADERS.forEach((h, j) => r[h] = v[j]);
    r.id = String(r.id);
    r.group_id = String(r.group_id);
    r.version = Number(r.version) || 1;
    r.date = asDate_(r.date);
    r.amount = Number(r.amount) || 0;
    r.category = String(r.category);
    r.detail = String(r.detail || '');
    r.created_at = asTime_(r.created_at);
    r.edited = String(r.edited || 'N').toUpperCase();
    r.deleted = String(r.deleted || 'N').toUpperCase();
    out.push(r);
  });
  return out;
}

// Cells may have been turned into Date objects if someone typed in the sheet by hand.
function asDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return String(v || '').slice(0, 10);
}
function asTime_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, "yyyy-MM-dd'T'HH:mm:ssXXX");
  return String(v || '');
}

const isLive_ = r => r.edited !== 'Y' && r.deleted !== 'Y';
const nowStamp_ = () => Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ssXXX");
const todayIST_ = () => Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
const publicRow_ = r => ({ id: r.id, date: r.date, amount: r.amount, category: r.category,
                           detail: r.detail, created_at: r.created_at });

function appendRow_(values) {
  const sh = sheet_();
  const range = sh.getRange(sh.getLastRow() + 1, 1, 1, HEADERS.length);
  range.setNumberFormats([FORMATS]).setValues([values]);
}

function setCells_(rowNum, updates) {           // updates: { edited: 'Y', edited_at: '...' }
  const sh = sheet_();
  Object.keys(updates).forEach(k => {
    sh.getRange(rowNum, COL[k] + 1).setNumberFormat('@').setValue(updates[k]);
  });
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) { const e = new Error('busy'); e.busy = true; throw e; }
  try { const out = fn(); SpreadsheetApp.flush(); return out; }
  finally { lock.releaseLock(); }
}

function bad_(message) { const e = new Error(message); e.permanent = true; return e; }

/* ======================= validation ======================= */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH_RE = /^\d{4}-\d{2}$/;

function clean_(req) {
  const amount = Math.round(Number(req.amount) * 100) / 100;
  const category = String(req.category || '');
  const date = String(req.date || '');
  let detail = String(req.detail || '').trim().slice(0, 60);
  if (!(amount > 0) || amount > 10000000) throw bad_('Amount must be more than 0.');
  if (CATEGORIES.indexOf(category) < 0) throw bad_('Unknown category: ' + category);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date + 'T00:00:00Z'))) throw bad_('Invalid date.');
  // one day of grace for a phone clock a little ahead of India time
  const tomorrow = Utilities.formatDate(new Date(Date.now() + 864e5), TZ, 'yyyy-MM-dd');
  if (date > tomorrow) throw bad_('Date cannot be in the future.');
  if (category === 'Groceries') detail = '';
  if (category === 'Misc' && !detail) throw bad_('Misc expenses need "what is it for".');
  return { amount, category, date, detail };
}

function needId_(v, name) {
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw bad_('Invalid ' + name + '.');
  return v.toLowerCase();
}

/* ======================= actions ======================= */

function list_(req) {
  const month = MONTH_RE.test(req.month || '') ? req.month : todayIST_().slice(0, 7);
  const all = readAll_();
  const live = all.filter(isLive_);
  const rows = live.filter(r => r.date.slice(0, 7) === month).map(publicRow_);
  // suggestion data: recent Shopping / Misc details
  const sugs = live.filter(r => (r.category === 'Shopping' || r.category === 'Misc') && r.detail)
    .sort((a, b) => b.created_at < a.created_at ? -1 : b.created_at > a.created_at ? 1 : 0)
    .slice(0, 1000)
    .map(r => ({ category: r.category, detail: r.detail, created_at: r.created_at }));
  return { ok: true, month, today: todayIST_(), rows, sugs, months: months_(all) };
}

function months_(all) {
  const set = {};
  all.filter(isLive_).forEach(r => { if (r.date) set[r.date.slice(0, 7)] = true; });
  return Object.keys(set).sort().reverse();
}

function export_(req) {
  if (!MONTH_RE.test(req.month || '')) throw bad_('Pick a month.');
  const rows = readAll_().filter(r => isLive_(r) && r.date.slice(0, 7) === req.month)
    .map(publicRow_).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return { ok: true, month: req.month, rows };
}

function add_(req) {
  const id = needId_(req.id, 'id');
  const v = clean_(req);
  const all = readAll_();
  const existing = all.find(r => r.id === id);
  if (existing) return { ok: true, already: true, row: publicRow_(existing) };   // safe retry
  const created = nowStamp_();
  appendRow_([id, id, 1, v.date, v.amount, v.category, v.detail, created, 'N', '', 'N', '']);
  return { ok: true, row: { id, date: v.date, amount: v.amount, category: v.category, detail: v.detail, created_at: created } };
}

function edit_(req) {
  const id = needId_(req.id, 'id');
  const newId = needId_(req.new_id, 'new_id');
  const v = clean_(req);
  const all = readAll_();

  const done = all.find(r => r.id === newId);
  if (done) return { ok: true, already: true, row: publicRow_(done) };          // safe retry

  const old = all.find(r => r.id === id);
  if (!old) throw bad_('That expense no longer exists.');
  if (old.deleted === 'Y') throw bad_('That expense was deleted, so it could not be edited.');
  if (old.edited === 'Y') throw bad_('That expense was already changed elsewhere. Reload and try again.');

  const stamp = nowStamp_();
  const version = all.filter(r => r.group_id === old.group_id)
    .reduce((m, r) => Math.max(m, r.version), old.version) + 1;
  setCells_(old.row, { edited: 'Y', edited_at: stamp });
  appendRow_([newId, old.group_id, version, v.date, v.amount, v.category, v.detail, stamp, 'N', '', 'N', '']);
  return { ok: true, row: { id: newId, date: v.date, amount: v.amount, category: v.category, detail: v.detail, created_at: stamp } };
}

function delete_(req) {
  const id = needId_(req.id, 'id');
  const all = readAll_();
  const row = all.find(r => r.id === id);
  if (!row) throw bad_('That expense no longer exists.');
  if (row.deleted === 'Y') return { ok: true, already: true };                    // safe retry
  if (row.edited === 'Y') throw bad_('That expense was changed elsewhere. Reload and try again.');
  setCells_(row.row, { deleted: 'Y', deleted_at: nowStamp_() });
  return { ok: true };
}

/* ======================= output ======================= */

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ======================= optional: run once from the editor ======================= */

// Select "setup" in the function dropdown and press Run. Creates the Expenses tab with
// headers and sets the script timezone check. Safe to run more than once.
function setup() {
  const sh = sheet_();
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
  sh.setFrozenRows(1);
  const tz = Session.getScriptTimeZone();
  const code = PropertiesService.getScriptProperties().getProperty('APP_CODE');
  Logger.log('Sheet "%s" ready. Script timezone: %s%s. APP_CODE is %s.',
    SHEET_NAME, tz, tz === TZ ? ' (good)' : ' — change it to Asia/Kolkata in Project Settings',
    code ? 'set' : 'NOT set yet');
}
