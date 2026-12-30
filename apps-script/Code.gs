/**
 * Backend cho app "Chi tiêu nhà mình" — chạy trên Google Apps Script, lưu vào chính Google Sheet.
 * Tab "Items"  : các khoản chi theo tháng (cột details = JSON các dòng chi tiết [{name, amount, paid, note, due}]).
 *                Dòng có id "kid-YYYY-MM" là tiền để dành cho con của tháng đó, nhập ở mục Cho con của app
 * Tab "Income" : các khoản thu theo tháng (tên, số tiền, ngày nhận — trống = tiền có sẵn)
 * Tab "Types"  : loại khoản chi (tên, số tiền, hạn mặc định) — dropdown khi thêm khoản + "Tạo từ mẫu"
 * Tab "Months" : tên các danh sách riêng (khoá "c-xxxx", không theo tháng — VD "Mặc định"); khoản chi/thu
 *                của danh sách lưu như một tháng. Tháng thật (YYYY-MM) không đặt tên riêng.
 * Tab "Requests": đề xuất chi — một người tạo, người kia duyệt. Duyệt xong thêm 1 dòng chi tiết vào khoản đích
 *                (target "i:<id khoản>" hoặc "t:<tên loại chi>" → tự tạo khoản trong tháng nếu chưa có)
 * Tab "Settings": cài đặt của tab Để dành: goal (% thu nhập), fund (tiền đang có trong quỹ dự phòng), "save:<tên khoản>" = 1 / 0 (là để dành / là chi)
 * Tab "Advice" : góp ý của AI, mỗi tháng một ô, người dùng dán vào từ app
 *
 * Triển khai: Extensions → Apps Script → dán file này → Deploy → New deployment → Web app
 *   Execute as: Me · Who has access: Anyone
 *
 * PIN KHÔNG nằm trong code: Project Settings (⚙️) → Script properties → thêm PIN = <mã của bạn>.
 * Nhờ vậy file này push lên GitHub public cũng không lộ PIN.
 */

const ITEM_H = ['id', 'month', 'order', 'name', 'amount', 'status', 'note', 'updatedAt', 'updatedBy', 'due', 'details'];
const INC_H = ['month', 'name', 'amount', 'updatedAt', 'updatedBy', 'day'];
const TYPE_H = ['order', 'name', 'amount', 'due', 'updatedAt', 'updatedBy'];
const MONTH_H = ['month', 'name', 'updatedAt', 'updatedBy'];
const REQ_H = ['id', 'month', 'name', 'amount', 'due', 'note', 'target', 'targetName', 'status', 'by', 'reason', 'createdAt', 'updatedAt', 'updatedBy', 'itemId'];
const CFG_H = ['key', 'value', 'updatedAt', 'updatedBy'];
const ADV_H = ['month', 'text', 'updatedAt', 'updatedBy'];
const MAX_FAILS = 10, LOCK_SEC = 900;

// doGet/doPost chỉ chạy khi có request tới URL /exec. Bấm ▶ Run trong editor thì e = undefined.
function doGet(e) {
  return handle_((e && e.parameter) || {});
}

function doPost(e) {
  let p = {};
  try { p = JSON.parse(e.postData.contents); } catch (_) {}
  return handle_(p);
}

// Chọn hàm này rồi bấm ▶ Run để kiểm tra cấu hình: tạo sẵn các tab và báo PIN đã đặt chưa (xem Execution log).
function setup() {
  sheet_('Items', ITEM_H);
  sheet_('Income', INC_H);
  sheet_('Types', TYPE_H);
  sheet_('Months', MONTH_H);
  sheet_('Requests', REQ_H);
  sheet_('Settings', CFG_H);
  sheet_('Advice', ADV_H);
  bump_();
  const pin = PropertiesService.getScriptProperties().getProperty('PIN');
  Logger.log(pin ? '✅ Đã tạo tab Items/Income/Types/Months/Requests/Settings/Advice. PIN đã đặt (' + pin.length + ' ký tự).'
                 : '⚠️ Đã tạo tab, nhưng CHƯA đặt PIN: Project Settings → Script properties → thêm PIN.');
}

function handle_(p) {
  try {
    const pin = PropertiesService.getScriptProperties().getProperty('PIN');
    if (!pin) return out_({ ok: false, error: 'Chưa đặt PIN trong Script properties' });
    // Chống dò PIN: sai quá MAX_FAILS lần thì từ chối mọi yêu cầu (kể cả PIN đúng) trong LOCK_SEC giây
    const cache = CacheService.getScriptCache(), fails = Number(cache.get('pinFails')) || 0;
    if (fails >= MAX_FAILS) return out_({ ok: false, error: 'Nhập sai PIN quá nhiều lần, tạm khoá 15 phút' });
    if (String(p.key) !== pin) {
      cache.put('pinFails', String(fails + 1), LOCK_SEC);
      return out_({ ok: false, error: 'Sai mã PIN' });
    }
    if (fails) cache.remove('pinFails');
    if (p.action === 'list') return out_(Object.assign({ ok: true }, cachedList_(p.month)));
    // Chỉ mở tới tháng kế tiếp: đang tháng 12 thì sửa được tháng 1 năm sau, chưa được tạo trước tháng 2, 3…
    const last = monthAdd_(curMonth_(), 1);
    if (/^\d{4}-\d{2}$/.test(String(p.month)) && String(p.month) > last) return out_({ ok: false, error: 'Chỉ tạo được tới tháng ' + Number(last.slice(5)) + '/' + last.slice(0, 4) });

    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const user = String(p.user || '?');
      switch (p.action) {
        // Tiền để dành cho con chỉ đổi qua setKid. Máy còn mở app bản cũ có thể gửi sửa / xoá khoản này: bỏ qua chứ không báo lỗi, kẻo nghẽn các thay đổi khác đang chờ lưu
        case 'save': if (!isKid_(p.item.id)) save_(p.item, user); break;
        case 'delete': if (!isKid_(p.id)) del_(p.id); break;
        case 'setKid': setKid_(p.month, p.amount, p.note, user); break;
        case 'bulkCreate': bulk_(p.month, p.items || [], user); break;
        case 'copyMonth': copy_(p.from, p.month, user); break;
        case 'setIncome': setIncome_(p.month, p.income || [], user); break;
        case 'setTypes': setTypes_(p.types || [], user); break;
        case 'setMonthName': setMonthName_(p.month, p.name, user); break;
        case 'deleteBoard': deleteBoard_(p.month); break;
        case 'reqSave': reqSave_(p.req, user); break;
        case 'reqDelete': reqDelete_(p.id, user); break;
        case 'reqReject': reqReject_(p.id, p.reason, user); break;
        case 'reqApprove': reqApprove_(p.id, user); break;
        case 'reqMove': reqMove_(p.id, p.to, user); break;
        case 'setCfg': setCfg_(p.cfg, user); break;
        case 'setAdvice': setAdvice_(p.month, p.text, user); break;
        default: return out_({ ok: false, error: 'Unknown action' });
      }
      bump_(); // dữ liệu vừa đổi → bỏ bộ nhớ đệm cũ
    } finally {
      lock.releaseLock();
    }
    return out_(Object.assign({ ok: true }, cachedList_(p.month)));
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  }
}

// Bộ nhớ đệm kết quả list theo tháng (10 phút). Mỗi lần ghi đổi "ver" nên dữ liệu cũ tự bị bỏ qua.
// Sửa tay trong Sheet: app thấy sau tối đa 10 phút (hoặc chạy hàm setup để làm mới ngay).
const CACHE_TTL = 600;
function bump_() {
  // Thêm phần ngẫu nhiên: 2 lần ghi trong cùng 1 mili-giây vẫn ra phiên bản khác nhau
  const v = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  CacheService.getScriptCache().put('ver', v, CACHE_TTL);
  return v;
}
function cachedList_(month) {
  const c = CacheService.getScriptCache(), ver = c.get('ver') || bump_(), key = 'list3:' + ver + ':' + month;
  const hit = c.get(key);
  if (hit) return JSON.parse(hit);
  const data = list_(month), str = JSON.stringify(data);
  if (str.length < 95000) c.put(key, str, CACHE_TTL); // giới hạn 100KB / khoá của CacheService
  return data;
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function sheet_(name, headers) {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    // Để dạng text, tránh Sheets tự đổi "2026-10" thành ngày
    s.getRange(1, 1, s.getMaxRows(), headers.length).setNumberFormat('@');
    s.getRange(1, 1, 1, headers.length).setValues([headers]);
    s.setFrozenRows(1);
    s.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#808080').setFontColor('#ffffff');
  } else if (s.getLastColumn() < headers.length) {
    // Sheet cũ thiếu cột mới (VD: khi thêm cột) → bổ sung tiêu đề
    const from = s.getLastColumn() + 1, n = headers.length - from + 1;
    s.getRange(1, from, s.getMaxRows(), n).setNumberFormat('@');
    s.getRange(1, from, 1, n).setValues([headers.slice(from - 1)])
      .setFontWeight('bold').setBackground('#808080').setFontColor('#ffffff');
  }
  return s;
}

// Ghi thêm dòng mới. KHÔNG dùng appendRow: nó bỏ qua định dạng text và tự đổi "2026-10" thành ngày.
function append_(s, rows) {
  if (!rows.length) return;
  const r = s.getRange(s.getLastRow() + 1, 1, rows.length, rows[0].length);
  r.setNumberFormat('@');
  r.setValues(rows.map(row => row.map(v => v === undefined || v === null ? '' : String(v))));
}

function rows_(s, headers) {
  const v = s.getDataRange().getValues();
  const tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  const out = [];
  for (let i = 1; i < v.length; i++) {
    const o = { _row: i + 1 };
    headers.forEach((h, j) => {
      let x = v[i][j];
      // Ô đã lỡ bị Sheets đổi thành ngày → trả về dạng chuỗi như lúc ghi
      if (x instanceof Date) x = h === 'month' ? Utilities.formatDate(x, tz, 'yyyy-MM') : x.toISOString();
      o[h] = x;
    });
    out.push(o);
  }
  return out;
}

function clean_(o) {
  return {
    id: String(o.id), month: String(o.month), order: Number(o.order) || 0, name: String(o.name),
    amount: Number(o.amount) || 0, status: String(o.status || 'none'), note: String(o.note || ''),
    updatedAt: String(o.updatedAt || ''), updatedBy: String(o.updatedBy || ''),
    due: Number(o.due) || '', // hạn nộp: ngày trong tháng (1–31)
    details: details_(o.details),
  };
}

// Chi tiết của một khoản: mảng [{name, amount, paid, note, due}]; trong Sheet lưu dạng chuỗi JSON
function details_(v) {
  let a = v;
  if (!Array.isArray(a)) { try { a = JSON.parse(v || '[]'); } catch (_) { a = []; } }
  if (!Array.isArray(a)) return [];
  return a.map(x => ({ name: String((x && x.name) || '').trim(), amount: Number(x && x.amount) || 0, paid: !!(x && x.paid), note: String((x && x.note) || '').trim(), due: Number(x && x.due) || '' }))
    .filter(x => x.name || x.amount);
}

function itemRow_(o) {
  return ITEM_H.map(h => h === 'details' ? JSON.stringify(o.details || []) : o[h]);
}

function list_(month) {
  const items = rows_(sheet_('Items', ITEM_H), ITEM_H);
  const inc = rows_(sheet_('Income', INC_H), INC_H);
  const monthNames = {};
  // Chỉ danh sách riêng có tên; tên cũ từng đặt cho tháng thật thì bỏ qua
  rows_(sheet_('Months', MONTH_H), MONTH_H).forEach(r => { if (String(r.name) && /^c-/.test(String(r.month))) monthNames[String(r.month)] = String(r.name); });
  const months = Array.from(new Set(items.map(r => String(r.month)).concat(inc.map(r => String(r.month)), Object.keys(monthNames)))).sort();
  const incOf = m => inc.filter(r => String(r.month) === m).map(r => ({ name: String(r.name), amount: Number(r.amount) || 0, day: Number(r.day) || '' }));
  const prev = Array.from(new Set(inc.map(r => String(r.month)))).filter(m => m < month).sort().pop();
  const types = rows_(sheet_('Types', TYPE_H), TYPE_H).sort((a, b) => Number(a.order) - Number(b.order))
    .map(r => ({ name: String(r.name), amount: Number(r.amount) || 0, due: Number(r.due) || '' }));
  return {
    months: months,
    monthNames: monthNames,
    types: types,
    income: incOf(month),
    lastIncome: prev ? incOf(prev) : [],
    items: items.filter(r => String(r.month) === month).map(clean_).sort((a, b) => a.order - b.order),
    requests: rows_(sheet_('Requests', REQ_H), REQ_H).filter(r => String(r.month) === month).map(cleanReq_)
      .sort((a, b) => a.createdAt < b.createdAt ? -1 : 1),
    cfg: cfg_(),
    advice: advice_(month),
    hist: hist_(items, inc, month),
    kid: kid_(items),
  };
}

function save_(item, user) {
  const s = sheet_('Items', ITEM_H);
  const all = rows_(s, ITEM_H);
  const now = new Date().toISOString();
  const cur = all.find(r => String(r.id) === String(item.id));

  if (cur) {
    const next = clean_(Object.assign({}, cur, item, { updatedAt: now, updatedBy: user }));
    s.getRange(cur._row, 1, 1, ITEM_H.length).setNumberFormat('@').setValues([itemRow_(next).map(String)]);
  } else {
    const order = Math.max(0, ...all.filter(r => String(r.month) === item.month).map(r => Number(r.order) || 0)) + 1;
    const next = clean_(Object.assign({ order: order, status: 'none' }, item, {
      id: String(item.id || Utilities.getUuid().slice(0, 8)), updatedAt: now, updatedBy: user,
    }));
    append_(s, [itemRow_(next)]);
  }
}

function del_(id) {
  const s = sheet_('Items', ITEM_H);
  const cur = rows_(s, ITEM_H).find(r => String(r.id) === String(id));
  if (cur) s.deleteRow(cur._row);
}

function bulk_(month, items, user) {
  const s = sheet_('Items', ITEM_H);
  if (rows_(s, ITEM_H).some(r => String(r.month) === month && !isKid_(r.id))) throw new Error('Tháng này đã có dữ liệu');
  const now = new Date().toISOString();
  append_(s, items.map((it, i) => {
    const o = clean_({ id: Utilities.getUuid().slice(0, 8), month: month, order: i + 1, name: it.name,
      amount: it.amount, status: 'none', note: it.note || '', due: it.due, updatedAt: now, updatedBy: user,
      details: details_(it.details).map(d => Object.assign(d, { paid: false })) }); // tháng mới: chi tiết về chưa trả
    return itemRow_(o);
  }));
}

// Tháng hiện tại theo múi giờ của Sheet, dạng YYYY-MM
function curMonth_() {
  return Utilities.formatDate(new Date(), SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM');
}
function monthAdd_(m, n) {
  const t = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + n;
  return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0');
}

// Sao chép sang tháng / danh sách trống: chỉ chép từ danh sách riêng (VD "Mặc định"), không chép từ tháng trước
function copy_(from, month, user) {
  if (!/^c-/.test(String(from))) throw new Error('Chỉ sao chép được từ danh sách riêng');
  const src = rows_(sheet_('Items', ITEM_H), ITEM_H)
    .filter(r => String(r.month) === from)
    .sort((a, b) => a.order - b.order);
  if (!src.length) throw new Error('Danh sách này chưa có khoản nào');
  bulk_(month, src, user);
  // Chép luôn thu nhập nếu tháng mới chưa nhập
  const inc = rows_(sheet_('Income', INC_H), INC_H);
  if (!inc.some(r => String(r.month) === month)) {
    setIncome_(month, inc.filter(r => String(r.month) === from), user);
  }
}

// Thay toàn bộ danh sách thu nhập của tháng
function setIncome_(month, list, user) {
  const s = sheet_('Income', INC_H);
  const now = new Date().toISOString();
  rows_(s, INC_H).filter(r => String(r.month) === month).map(r => r._row)
    .sort((a, b) => b - a).forEach(r => s.deleteRow(r));
  append_(s, list.map(x => ({ name: String(x.name || '').trim(), amount: Number(x.amount) || 0, day: Number(x.day) || '' }))
    .filter(x => x.name).map(x => [month, x.name, x.amount, now, user, x.day]));
}

// Thay toàn bộ danh sách loại khoản chi (không theo tháng)
function setTypes_(list, user) {
  const s = sheet_('Types', TYPE_H);
  const n = s.getLastRow();
  if (n > 1) s.getRange(2, 1, n - 1, TYPE_H.length).clearContent();
  const now = new Date().toISOString();
  append_(s, list.map(x => ({ name: String(x.name || '').trim(), amount: Number(x.amount) || 0, due: Number(x.due) || '' }))
    .filter(x => x.name).map((x, i) => [i + 1, x.name, x.amount, x.due, now, user]));
}

// Đặt tên cho danh sách riêng (tạo mới / đổi tên). Tháng thật không đặt tên được
function setMonthName_(month, name, user) {
  if (!/^c-/.test(String(month))) throw new Error('Chỉ đặt tên được cho danh sách riêng');
  const s = sheet_('Months', MONTH_H);
  const cur = rows_(s, MONTH_H).find(r => String(r.month) === month);
  name = String(name || '').trim().slice(0, 30);
  if (!name) { if (cur) s.deleteRow(cur._row); return; }
  const row = [month, name, new Date().toISOString(), user];
  if (cur) s.getRange(cur._row, 1, 1, MONTH_H.length).setNumberFormat('@').setValues([row]);
  else append_(s, [row]);
}

// Xoá một danh sách riêng (khoá "c-..."): xoá khoản chi, thu nhập và tên của nó. Không áp dụng cho tháng thật.
function deleteBoard_(month) {
  if (!/^c-/.test(String(month))) throw new Error('Chỉ xoá được danh sách riêng');
  [['Items', ITEM_H], ['Income', INC_H], ['Months', MONTH_H]].forEach(([name, h]) => {
    const s = sheet_(name, h);
    rows_(s, h).filter(r => String(r.month) === month).map(r => r._row)
      .sort((a, b) => b - a).forEach(r => s.deleteRow(r));
  });
}

/* ============ Để dành ============
 * App tự tính và chấm đạt / không đạt; ở đây chỉ lưu cài đặt, góp ý của AI và gom số các tháng trước.
 */
// Đọc tab có thể chưa có (chỉ tạo khi ghi lần đầu)
function read_(name, headers) {
  const s = SpreadsheetApp.getActive().getSheetByName(name);
  return s ? rows_(s, headers) : [];
}
// Ghi đè dòng có khoá (cột đầu) trùng, chưa có thì thêm dòng
function upsert_(name, headers, rows) {
  const s = sheet_(name, headers), all = rows_(s, headers), add = [];
  rows.forEach(row => {
    const cur = all.find(r => String(r[headers[0]]) === row[0]);
    if (cur) s.getRange(cur._row, 1, 1, headers.length).setNumberFormat('@').setValues([row.map(String)]);
    else add.push(row);
  });
  append_(s, add);
}
function cfg_() {
  const o = { save: {} };
  read_('Settings', CFG_H).forEach(r => {
    const k = String(r.key), v = Number(r.value) || 0;
    if (k.indexOf('save:') === 0) o.save[k.slice(5)] = v ? 1 : 0;
    else if (k === 'goal') o.goal = v;
    else if (k === 'fund') { o.fund = v; o.fundAt = String(r.updatedAt); }
  });
  return o;
}
function setCfg_(cfg, user) {
  const now = new Date().toISOString();
  upsert_('Settings', CFG_H, Object.keys(cfg || {}).map(k => {
    if (!/^(goal|fund|save:[\s\S]+)$/.test(k)) throw new Error('Cài đặt không hợp lệ');
    return [k, Number(cfg[k]) || 0, now, user];
  }));
}
function advice_(month) {
  const r = read_('Advice', ADV_H).find(x => String(x.month) === String(month));
  return r && String(r.text) ? { text: String(r.text), by: String(r.updatedBy), at: String(r.updatedAt) } : null;
}
// Bỏ dấu "=" ở đầu để Sheets không hiểu nhầm thành công thức
function setAdvice_(month, text, user) {
  if (!/^\d{4}-\d{2}$/.test(String(month))) throw new Error('Góp ý chỉ lưu theo tháng');
  upsert_('Advice', ADV_H, [[String(month), String(text || '').replace(/^[=\s]+/, '').slice(0, 5000), new Date().toISOString(), user]]);
}
// 5 tháng gần nhất trước tháng đang xem: khoản thu [tên, tiền], khoản chi [tên, tiền, còn chưa trả], bỏ khoản Hoãn.
// Số tiền tính như amtOf / remainOf trong index.html
function hist_(items, inc, month) {
  if (/^c-/.test(String(month))) return [];
  const ms = Array.from(new Set(items.concat(inc).map(r => String(r.month)))).filter(m => /^\d{4}-\d{2}$/.test(m) && m < month).sort().slice(-5);
  return ms.map(m => ({
    m: m,
    inc: inc.filter(r => String(r.month) === m).map(r => [String(r.name), Number(r.amount) || 0]),
    items: items.filter(r => String(r.month) === m && String(r.status) !== 'skip').map(clean_).sort((a, b) => a.order - b.order).map(i => {
      const sum = f => i.details.reduce((n, d) => f(d) ? n + d.amount : n, 0), all = sum(() => true), amt = Math.max(i.amount, all);
      return [i.name, amt, all > 0 ? amt - sum(d => d.paid) : i.status === 'paid' ? 0 : amt];
    }),
  }));
}

/* ============ Để dành cho con ============
 * Mỗi tháng một dòng trong tab Items (id "kid-YYYY-MM", trạng thái đã trả) nên Khoản chi, Tổng quan, Để dành tự tính luôn.
 */
const KID = 'Để dành cho con';
function isKid_(id) { return /^kid-/.test(String(id)); }
// Mọi tháng của mọi năm, cũ → mới
function kid_(items) {
  return items.filter(r => isKid_(r.id) && Number(r.amount) > 0)
    .map(r => ({ m: String(r.month), amount: Number(r.amount), note: String(r.note || '') })).sort((a, b) => a.m < b.m ? -1 : 1);
}
// Số tiền 0 = xoá. App chỉ cho sửa tháng hiện tại; ở đây vẫn nhận tháng đã qua vì máy mất mạng cuối tháng có thể gửi lên trễ
function setKid_(month, amount, note, user) {
  month = String(month);
  if (!/^\d{4}-\d{2}$/.test(month) || month > curMonth_()) throw new Error('Tiền để dành cho con chỉ nhập được cho tháng hiện tại');
  const id = 'kid-' + month, n = Number(amount) || 0;
  if (n > 0) save_({ id: id, month: month, name: KID, amount: n, status: 'paid', note: String(note || '').trim().slice(0, 200) }, user);
  else del_(id);
}

/* ============ Đề xuất chi ============
 * status: pending (chờ duyệt, cả hai người sửa được, chỉ người tạo xoá được) · approved, rejected: khoá hẳn (bị từ chối thì tạo đề xuất mới)
 * Người tạo (by) không tự duyệt / từ chối đề xuất của mình.
 * Hết tháng: đề xuất của tháng đó khoá; đơn còn chờ duyệt chỉ chuyển được sang tháng này / tháng tới (reqMove_).
 */
function reqOpen_(month) {
  month = String(month);
  if (/^c-/.test(month)) return; // danh sách riêng không theo tháng
  if (month < curMonth_()) throw new Error('Tháng đã qua, đề xuất đã khoá');
}
function cleanReq_(o) {
  return {
    id: String(o.id), month: String(o.month), name: String(o.name || '').trim(), amount: Number(o.amount) || 0,
    due: Number(o.due) || '', note: String(o.note || '').trim(), target: String(o.target || ''), targetName: String(o.targetName || ''),
    status: ['pending', 'approved', 'rejected'].indexOf(String(o.status)) >= 0 ? String(o.status) : 'pending',
    by: String(o.by || ''), reason: String(o.reason || ''), createdAt: String(o.createdAt || ''),
    updatedAt: String(o.updatedAt || ''), updatedBy: String(o.updatedBy || ''), itemId: String(o.itemId || ''),
  };
}
function reqFind_(id) {
  const s = sheet_('Requests', REQ_H), cur = rows_(s, REQ_H).find(r => String(r.id) === String(id));
  if (!cur) throw new Error('Không tìm thấy đề xuất');
  return { s: s, row: cur._row, r: cleanReq_(cur) };
}
function reqWrite_(s, row, r) {
  s.getRange(row, 1, 1, REQ_H.length).setNumberFormat('@').setValues([REQ_H.map(h => String(r[h] === undefined ? '' : r[h]))]);
}

// Tạo mới hoặc sửa (cả hai người đều sửa được khi còn chờ duyệt; người tạo giữ nguyên)
function reqSave_(req, user) {
  req = req || {};
  const now = new Date().toISOString();
  const f = { name: String(req.name || '').trim(), amount: Number(req.amount) || 0, due: Number(req.due) || '', note: String(req.note || '').trim(),
    target: String(req.target || ''), targetName: String(req.targetName || '').trim() };
  if (!f.name) throw new Error('Nhập tên đề xuất');
  if (!/^[it]:/.test(f.target) || !f.targetName) throw new Error('Chọn khoản chi');
  const s = sheet_('Requests', REQ_H), cur = req.id && rows_(s, REQ_H).find(r => String(r.id) === String(req.id));
  if (cur) {
    const r = cleanReq_(cur);
    reqOpen_(r.month);
    if (r.status !== 'pending') throw new Error(r.status === 'approved' ? 'Đề xuất đã duyệt, không sửa được' : 'Đề xuất bị từ chối, không sửa được — tạo đề xuất mới');
    reqWrite_(s, cur._row, Object.assign(r, f, { updatedAt: now, updatedBy: user }));
  } else {
    reqOpen_(req.month);
    const r = cleanReq_(Object.assign({}, f, { id: String(req.id || Utilities.getUuid().slice(0, 8)), month: String(req.month),
      status: 'pending', by: user, createdAt: now, updatedAt: now, updatedBy: user }));
    append_(s, [REQ_H.map(h => r[h])]);
  }
}
function reqDelete_(id, user) {
  const x = reqFind_(id);
  reqOpen_(x.r.month);
  if (x.r.by !== user) throw new Error('Chỉ người tạo được xoá đề xuất');
  if (x.r.status !== 'pending') throw new Error('Đề xuất đã được xử lý, không xoá được');
  x.s.deleteRow(x.row);
}
function reqReject_(id, reason, user) {
  const x = reqFind_(id);
  reqOpen_(x.r.month);
  if (x.r.by === user) throw new Error('Không tự từ chối đề xuất của mình');
  if (x.r.status !== 'pending') throw new Error('Đề xuất đã được xử lý');
  reqWrite_(x.s, x.row, Object.assign(x.r, { status: 'rejected', reason: String(reason || '').trim().slice(0, 200),
    updatedAt: new Date().toISOString(), updatedBy: user }));
}
// Chuyển đơn chờ duyệt (kể cả của tháng đã qua) sang tháng này hoặc tháng tới; cả hai người đều chuyển được
function reqMove_(id, to, user) {
  const x = reqFind_(id), r = x.r, cur = curMonth_();
  to = String(to);
  if (r.status !== 'pending') throw new Error('Đề xuất đã được xử lý');
  if (/^c-/.test(r.month)) throw new Error('Đề xuất trong danh sách riêng không chuyển tháng được');
  if (to !== cur && to !== monthAdd_(cur, 1)) throw new Error('Chỉ chuyển được sang tháng này hoặc tháng tới');
  // Khoản đích thuộc tháng cũ: ghi lại tên hiện tại để tháng mới tìm khoản cùng tên
  const it = r.target.slice(0, 2) === 'i:' && rows_(sheet_('Items', ITEM_H), ITEM_H).find(i => String(i.id) === r.target.slice(2));
  reqWrite_(x.s, x.row, Object.assign(r, { month: to, targetName: it ? String(it.name) : r.targetName, updatedAt: new Date().toISOString(), updatedBy: user }));
}
// Duyệt: thêm 1 dòng chi tiết (chưa trả) vào khoản đích; khoản chưa có trong tháng → tạo theo loại chi
function reqApprove_(id, user) {
  const x = reqFind_(id), r = x.r;
  reqOpen_(r.month);
  if (r.by === user) throw new Error('Không tự duyệt đề xuất của mình');
  if (r.status !== 'pending') throw new Error('Đề xuất đã được xử lý');
  const items = rows_(sheet_('Items', ITEM_H), ITEM_H).filter(i => String(i.month) === r.month && !isKid_(i.id));
  const tid = r.target.slice(0, 2) === 'i:' ? r.target.slice(2) : '';
  const it = (tid && items.find(i => String(i.id) === tid)) || items.find(i => String(i.name) === r.targetName);
  const d = { name: r.name, amount: r.amount, paid: false, note: r.note, due: r.due };
  let itemId;
  if (it) {
    const c = clean_(it);
    itemId = c.id;
    save_({ id: c.id, details: c.details.concat([d]) }, user);
  } else {
    const t = rows_(sheet_('Types', TYPE_H), TYPE_H).find(y => String(y.name) === r.targetName) || {};
    itemId = Utilities.getUuid().slice(0, 8);
    save_({ id: itemId, month: r.month, name: r.targetName, amount: Number(t.amount) || 0, due: Number(t.due) || '', details: [d] }, user);
  }
  reqWrite_(x.s, x.row, Object.assign(r, { status: 'approved', itemId: itemId, updatedAt: new Date().toISOString(), updatedBy: user }));
}
