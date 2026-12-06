"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const content = $("#content");
const modal = $("#modal");
const sidebar = $("#sidebar");
const menu = $("#menu");
const workspace = $(".workspace");
const drawerBackdrop = $("#drawer-backdrop");
const mobileLayout = matchMedia("(max-width:690px)");
const dayNames = ["Isnin", "Selasa", "Rabu", "Khamis", "Jumaat", "Sabtu", "Ahad"];
const templates = {hijau: "Klasik Sekolah", garis: "Studio Minimal", senja: "Senja Tropika"};
const pages = {
  overview: ["Ringkasan", "grid"], setup: ["Jana jadual dengan AI", "spark"], school: ["Profil dan carian sekolah", "school"],
  records: ["Guru, kelas dan subjek", "records"], plan: ["Waktu dan agihan", "clock"],
  "my-teacher": ["Jadual Saya", "calendar"], teacher: ["Jadual guru", "person"], timetable: ["Jadual waktu", "calendar"],
  studio: ["Studio cetak", "print"], assistant: ["Pembantu AI", "spark"]
};
const demoPortraits = new Map([
  ["Cikgu Hana", "demo-hana.webp"], ["Cikgu Zaki", "demo-zaki.webp"],
  ["Cikgu Aina", "demo-aina.webp"], ["Cikgu Haris", "demo-haris.webp"]
]);
const iconPaths = {
  grid:"M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  spark:"m12 3 2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6z",
  school:"m2 10 10-7 10 7 M5 9v12h14V9 M10 21v-6h4v6",
  records:"M4 4h16v16H4z M8 9h8 M8 14h8",
  clock:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 6v6l4 2",
  person:"M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4 21v-2a8 6 0 0 1 16 0v2",
  calendar:"M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18 M7 14h3 M14 14h3",
  print:"M7 8V3h10v5 M7 17H3V9h18v8h-4 M7 14h10v7H7z",
  download:"M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5",
  book:"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  copy:"M8 8h12v12H8z M16 4H4v12",
  camera:"M3 7h4l2-3h6l2 3h4v13H3z M15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z",
  photo:"M3 4h18v16H3z M3 16l5-5 4 4 4-5 5 6 M16 8h.01",
  login:"M14 3h6v18h-6 M3 12h12 m-5-5 5 5-5 5",
  logout:"M10 3H4v18h6 M9 12h12 m-5-5 5 5-5 5",
  down:"m6 9 6 6 6-6",
  next:"m9 6 6 6-6 6"
};
function icon(name) {
  return '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + iconPaths[name] + '"/></svg>';
}
const state = {page: "overview", space: null, demo: false, group: "", template: "hijau", tab: "teachers",
  discovery: null, findingStatus: "", generationStatus: null, curriculumResult: null, curriculumStatus: ""};
const qs = new URLSearchParams(location.hash.slice(1));
let invite = qs.get("jemputan") || "";
let teacherInvite = qs.get("guru") || "";
const sharedToken = qs.get("jadual");
const publicView = /\/kongsi\/?$/.test(location.pathname) || sharedToken !== null;
if (invite || teacherInvite) history.replaceState(null, "", location.pathname);
window.addEventListener("hashchange", () => {
  const hash = new URLSearchParams(location.hash.slice(1));
  if (["guru","jemputan","jadual"].some(key => hash.has(key))) location.reload();
});
let toastTimer;
let installPrompt;
let teacherRequest = 0;
const demoCacheName = "jadualcikgu-demo-data";

function esc(value = "") {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
}

function url(path) {
  const target = new URL(path, new URL(location.pathname.replace(/\/kongsi\/?$/, "/"), location.origin));
  return target.pathname + target.search;
}

async function api(path, method = "GET", body, headers = {}) {
  const options = {method, credentials: "same-origin", cache: "no-store", headers};
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const endpoint = url("./api/" + path);
  const response = await fetch(endpoint, options);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw Object.assign(new Error(error.detail || "Permintaan gagal. Semak sambungan internet."), {status: response.status});
  }
  if (path === "demo" && method === "GET" && "caches" in window) {
    await caches.open(demoCacheName).then(cache => cache.put(endpoint,response.clone())).catch(() => {});
  }
  return response.json();
}

function message(text, error = false) {
  clearTimeout(toastTimer);
  const banner = $("#notification");
  banner.textContent = text;
  banner.dataset.error = error;
  banner.hidden = false;
  toastTimer = setTimeout(() => { banner.hidden = true; }, 5500);
}

async function action(button, task, alert = button && modal.contains(button) ? $("[data-dialog-error]",modal) : null) {
  if (alert) {
    alert.hidden = true;
    alert.textContent = "";
  }
  if (button) button.disabled = true;
  try {
    await task();
  } catch (error) {
    if (error.status === 401 && state.me) {
      await load(false);
      $("#access-heading").focus();
      message("Sesi telah tamat. Log masuk semula untuk meneruskan.", true);
    } else if (error.status === 403 && await refreshTeacherAccess().catch(() => false)) {
      return;
    } else if (alert?.isConnected) {
      alert.textContent = error.message;
      alert.hidden = false;
      alert.focus();
    } else {
      message(error.message, true);
    }
  } finally {
    if (button) button.disabled = false;
  }
}

async function load(preferPrivate = true) {
  teacherRequest += 1;
  const prior = state.me;
  state.me = preferPrivate ? await api("me").catch(error => {
    if (error.status !== 401 && navigator.onLine) throw error;
    return null;
  }) : null;
  if (prior && (prior.email !== state.me?.email || prior.role !== state.me?.role)) {
    state.teacherId = null;
    state.teacherDay = null;
    state.personalScheduleView = null;
    state.classAgendaDay = null;
    state.discovery = null;
    state.lookup = null;
    state.findingStatus = "";
    state.generationStatus = null;
    state.curriculumResult = null;
    state.curriculumQuery = null;
    state.curriculumStatus = "";
    state.curriculumGroup = "";
    state.setupStep = "";
    state.staffLookup = null;
  }
  state.demo = preferPrivate && !state.me && new URLSearchParams(location.search).get("demo") === "1";
  state.teacher = null;
  if (!state.me && !state.demo) {
    state.space = null;
    state.page = "overview";
    showAccess(invite ? "register" : "signin");
    return;
  }
  if (state.me && new URLSearchParams(location.search).has("demo")) history.replaceState(null, "", url("./"));
  document.body.classList.remove("access-view");
  $(".topbar").hidden = false;
  sidebar.hidden = false;
  setDrawer(false);
  if (state.me?.role === "teacher") {
    state.page = "my-teacher";
    state.space = {email:state.me.email, data:{}};
    await fetchTeacher();
    render();
    return;
  }
  state.space = await api(state.demo ? "demo" : "workspace");
  if (state.staffLookup && (state.staffLookup.school !== state.space.data.school ||
      state.staffLookup.location !== state.space.data.location)) state.staffLookup = null;
  if (state.curriculumQuery && state.curriculumQuery.year !== state.space.data.year) {
    state.curriculumQuery = null;
    state.curriculumResult = null;
    state.curriculumStatus = "";
  }
  if (state.page === "teacher" || state.page === "my-teacher") await fetchTeacher();
  if (!state.space.data.groups.some(g => g.name === state.group)) state.group = state.space.data.groups[0]?.name || "";
  render();
}

async function refreshTeacherAccess() {
  const prior = state.me;
  if (!prior?.teacher_id) return false;
  const current = await api("me").catch(() => null);
  if (state.me !== prior || current?.email !== prior.email || current.role === prior.role) return false;
  if (modal.open) modal.close();
  await load();
  content.focus({preventScroll:true});
  message(state.me?.role === "admin" ? "Akses pentadbir telah diberikan." : "Akses pentadbir telah ditarik balik.");
  return true;
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !modal.open) refreshTeacherAccess().catch(() => {});
});

function switchTo(page) {
  state.page = state.me?.role === "teacher" ? "my-teacher" : page;
  setDrawer(false);
  render();
}

function setDrawer(open, restoreFocus = false) {
  const wasOpen = sidebar.classList.contains("open");
  const active = open && mobileLayout.matches && !sidebar.hidden;
  workspace.inert = active;
  sidebar.inert = sidebar.hidden || (mobileLayout.matches && !active);
  sidebar.classList.toggle("open", active);
  drawerBackdrop.hidden = !active;
  menu.setAttribute("aria-expanded", String(active));
  if (active && !wasOpen) $("#navigation .nav-button")?.focus();
  if (restoreFocus && wasOpen && !active && mobileLayout.matches && !menu.hidden) menu.focus();
}

function button(text, command, variant = "") {
  return '<button type="button" class="button ' + variant + '" data-action="' + command + '">' + text + '</button>';
}

function intro(title, caption, actions = "") {
  return '<div class="intro"><div><h1>' + title + '</h1>' + (caption ? '<p>' + caption + '</p>' : "") +
    '</div><div class="actions">' + actions + '</div></div>';
}

function nav() {
  const personalPages = state.me?.teacher_id ? ["my-teacher"] : [];
  const groups = state.me?.role === "teacher" ? [["Ruang guru", personalPages]] : [["Ruang kerja", ["overview", "setup", "school", "records", "plan"]],
    ["Jadual dan cetakan", [...personalPages, "timetable", "teacher", "studio"]], ["AI", ["assistant"]]];
  $("#navigation").innerHTML = groups.map(([label, items]) =>
    '<p class="nav-group">' + label + '</p>' + items.map(id => '<button type="button" class="nav-button" data-action="go:' +
      id + '"' + (state.page === id ? ' aria-current="page"' : "") + '><span class="nav-symbol" aria-hidden="true">' +
      icon(pages[id][1]) + '</span>' + pages[id][0] + '</button>').join("")).join("");
  $("#breadcrumb").textContent = pages[state.page][0];
  $("#mode").innerHTML = state.demo ? '<div class="demo-mode"><span class="badge">Demo rekaan</span>' +
    '<a class="button account-entry" href="' + esc(url("./")) + '">' + icon("login") + 'Log masuk / daftar</a></div>' :
    '<span class="badge ready">Ruang kerja persendirian</span>';
  const who = state.demo ? "Pelawat" : state.space.email;
  $("#account").innerHTML = '<div class="user"><span class="avatar">' + esc(who.slice(0, 2).toUpperCase()) +
    '</span><div><b>' + (state.demo ? "Mod demo" : state.me?.role === "teacher" ? "Akaun guru" : "Pentadbir sekolah") + '</b><small>' + esc(who) +
    '</small></div></div>' + (state.demo ? "" : button(icon("logout") + "Log keluar", "logout", "secondary account-exit"));
}

function render() {
  if (!state.space) return;
  nav();
  const page = {overview, setup:setupPage, school, records, plan, timetable, teacher:teacherPage, "my-teacher":teacherPage, studio, assistant}[state.page];
  content.innerHTML = page(state.space.data);
}

function clock(minutes) {
  return [Math.floor(minutes / 60), minutes % 60].map(v => String(v).padStart(2, "0")).join(":");
}

function minute(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return 60 * hours + minutes;
}

function slots(data, day) {
  const start = minute(day.start), end = minute(day.end), pause = minute(day.break_start), resume = minute(day.break_end);
  const windows = pause === resume ? [[start, end]] : [[start, pause], [resume, end]];
  const output = [];
  for (const [a, b] of windows) {
    for (let start = a; start + data.period <= b; start += data.period) output.push({start, end:start + data.period});
  }
  return output;
}

function select(name, label, options, selected = "", blank = "", attrs = "") {
  return '<label>' + label + '<select name="' + name + '" ' + attrs + '>' + (blank ? '<option value="">' + blank + '</option>' : "") +
    options.map(option => {
      const [id, text] = Array.isArray(option) ? option : [option, option];
      return '<option value="' + esc(id) + '"' + (String(id) === String(selected) ? " selected" : "") + '>' + esc(text) + '</option>';
    }).join("") + '</select></label>';
}

function input(name, label, value = "", attrs = "") {
  return '<label>' + label + '<input name="' + name + '" value="' + esc(value) + '" ' + attrs + '></label>';
}

const storedRecordPrefix = "record:";

function recordChoice(name, label, values, selected = "", required = true) {
  const match = values.includes(selected) ? selected : values.find(value => normalizeLabel(value) === normalizeLabel(selected));
  const adding = !match && (Boolean(selected) || !values.length);
  const displayed = match ? storedRecordPrefix + match : adding ? "new" : "";
  const options = values.map(value => [storedRecordPrefix + value,value]).concat([["new","Tambah baharu"]]);
  return select(name,label,options,displayed,"Pilih " + label.toLocaleLowerCase("ms-MY"),"data-record-choice" + (required ? " required" : "")) +
    '<div data-new-record' + (adding ? "" : " hidden") + '>' +
    input(name+"-new","Nama " + label.toLocaleLowerCase("ms-MY") + " baharu",adding ? selected : "",
      "maxlength=100" + (required ? " required" : "") + (adding ? "" : " disabled")) + '</div>';
}

function updateRecordChoice(choice) {
  const field = choice.form.elements[choice.name + "-new"];
  const adding = choice.value === "new";
  field.disabled = !adding;
  field.closest("[data-new-record]").hidden = !adding;
}

function selectedRecord(fields, name) {
  const value = String(fields.get(name) || "");
  return value === "new" ? String(fields.get(name + "-new") || "").trim() : value.slice(storedRecordPrefix.length);
}

function agenda(data, edit = false, compact = false, classPicker = "") {
  const lessons = state.space.lessons;
  if (!lessons.length || !state.group) return (classPicker ? '<div class="class-agenda-filters">' + classPicker + '</div>' : '') +
    '<p class="empty-state">Jadual kelas akan dipaparkan selepas penjanaan.</p>';
  const days = [...data.days].sort((a,b) => a.day - b.day);
  const dayName = new Intl.DateTimeFormat("ms-MY",{weekday:"long",timeZone:"Asia/Kuala_Lumpur"}).format(new Date());
  const selected = days.find(day => day.day === state.classAgendaDay) || days.find(day => dayNames[day.day] === dayName) || days[0];
  const picker = '<div class="class-agenda-picker">' + select("class-agenda-day","Hari",days.map(day => [day.day,dayNames[day.day]]),selected?.day) + '</div>';
  const controls = classPicker ? '<div class="class-agenda-filters">' + classPicker + picker + '</div>' : picker;
  return '<div class="class-agenda">' + controls + '<div class="agenda" role="group" aria-label="Jadual mingguan">' + days.map(day => {
    const periods = slots(data, day);
    if (day.break_start < day.break_end) periods.push({start:minute(day.break_start), end:minute(day.break_end), pause:true});
    const rows = periods.sort((a,b) => a.start - b.start).slice(0, compact ? 4 : undefined);
    return '<section class="day" data-class-day="' + day.day + '"' + (day === selected ? ' data-active-day' : '') + '><h3>' + dayNames[day.day] + '</h3>' + rows.map(period => {
      const index = lessons.findIndex(entry => entry.day === day.day && entry.start === period.start &&
        data.assignments[entry.assignment].group === state.group);
      const item = index < 0 ? null : data.assignments[lessons[index].assignment];
      const color = item ? "t" + (data.subjects.indexOf(item.subject) % 5) : "empty";
      const caption = '<small class="slot-time">' + clock(period.start) + '–' + clock(period.end) + '</small><span class="slot-content">' +
        '<span class="slot-subject">' + esc(item?.subject || (period.pause ? "Rehat" : "—")) + '</span>' +
        (!compact && item ? '<small>' + esc(item.teacher) + (item.room ? ' · ' + esc(item.room) : '') + '</small>' : '') + '</span>';
      return edit && item ? '<button type="button" class="slot ' + color + '" data-action="move:' + index +
        '" aria-label="Pindah ' + esc(item.subject) + ' ' + dayNames[day.day] + ' ' + clock(period.start) + '">' + caption + '</button>' :
        '<div class="slot ' + color + '">' + caption + '</div>';
    }).join("") + '</section>';
  }).join("") + '</div></div>';
}

function metric(label, value, caption, symbol, command) {
  return '<button type="button" class="card metric" data-action="' + command + '"><span class="metric-label">' +
    icon(symbol) + label + '</span>' + icon("next") + '<strong>' + value + '</strong><small>' + caption + '</small></button>';
}

function quick(name, caption, page) {
  return '<button type="button" class="quick" data-action="go:' + page + '"><span>' + icon(pages[page][1]) +
    '</span><span><b>' + name + '</b><small>' + caption + '</small></span>' + icon("next") + '</button>';
}

function overview(data) {
  const assigned = state.space.lessons.length;
  const total = data.assignments.reduce((sum,item) => sum + item.count, 0);
  return '<div class="overview-page">' + intro(state.demo ? "Jadual contoh" : "Ringkasan sekolah", esc(data.school) + " · " + data.year,
      '<div class="overview-mobile-action">' + button(assigned ? "Lihat jadual waktu" : "Jana jadual dengan AI",assigned ? "go:timetable" : "go:setup") + '</div>' +
      button(icon("print") + "Studio cetak", "go:studio", "secondary")) +
    '<section class="hero"><div class="hero-text"><div class="eyebrow">Perancangan mingguan</div><h2>Jadual waktu sekolah</h2><p>' +
    (state.demo ? "Terokai jadual contoh dan cuba tiga reka bentuk cetakan A3." :
      "Susun waktu mengajar, semak agihan dan sediakan jadual untuk setiap kelas.") +
    '</p><div class="actions">' + button(assigned ? "Lihat jadual waktu →" : "Jana jadual dengan AI →",
      assigned ? "go:timetable" : "go:setup", "light") +
    '<button type="button" class="ghost" data-action="go:' + (state.demo ? "studio" : "assistant") + '">' +
    (state.demo ? "Cuba studio cetak" : "Pembantu AI") + '</button></div></div><div class="hero-art" aria-hidden="true">' +
    '<div class="orbit"></div><div class="orbit"></div><div class="orbit"></div><div class="mock">' +
    '<i></i>'.repeat(25) + '</div></div></section><div class="grid4">' +
    metric("Guru", data.teachers.length, "Rekod guru", "person", "tab:teachers") +
    metric("Kelas", data.groups.length, "Kelas aktif", "school", "tab:groups") +
    metric("Subjek", data.subjects.length, "Dalam ruang kerja", "book", "tab:subjects") +
    metric("Waktu dijadualkan", assigned, "Daripada " + total + " waktu seminggu", "calendar", "go:timetable") +
    '</div><div class="columns"><section class="card overview-preview"><div class="card-head"><div><h2>Jadual kelas</h2><p>' +
    esc(state.group || "Tiada kelas dipilih") + '</p></div>' + button("Lihat semua →", "go:timetable", "secondary") +
    '</div>' + agenda(data, false, true) + '</section><section class="card pad overview-quick"><h2>Akses pantas</h2>' +
    quick("Profil sekolah", "Butiran dan identiti sekolah", "school") + quick("Urus rekod", "Guru, kelas, subjek dan bilik", "records") +
    quick("Cetak jadual A3", "Pratonton dan muat turun PDF", "studio") + '</section></div></div>';
}

function demoHint() {
  return state.demo ? '<div class="status-box demo-hint">Data ini ialah contoh rekaan. ' +
    '<button type="button" class="ghost" data-action="login">Log masuk untuk mengurus sekolah</button></div>' : "";
}

const findingLabels = {school:"Nama sekolah", location:"Lokasi", teachers:"Guru", groups:"Kelas",
  subjects:"Subjek", rooms:"Bilik", assignments:"Agihan mengajar", period:"Tempoh setiap waktu", hours:"Waktu sekolah"};

function findingInput(item, index) {
  if (item.allocation) return input("finding"+index,"Kelas | Subjek | Guru | Waktu | Bilik (pilihan)",
    [item.allocation.group,item.allocation.subject,item.allocation.teacher,item.allocation.count,item.allocation.room]
      .filter(value => value !== "").join(" | "), "maxlength=450");
  if (item.hours) return '<div class="fields">' + Object.entries({start:"Mula",end:"Tamat",break_start:"Mula rehat",break_end:"Tamat rehat"})
    .map(([key,label]) => input(key+index,label,item.hours[key],"type=time")).join("") + '</div>';
  if (item.period) return input("finding"+index,"Minit setiap waktu",item.period,"type=number min=20 max=90");
  return input("finding"+index,"Maklumat untuk disimpan",item.name,"maxlength=100");
}

const formError = '<p class="status-box error" data-form-error role="alert" tabindex="-1" hidden></p>';

function setupResults() {
  const result = state.discovery;
  if (!result) return "";
  const choices = result.findings.map((item, i) => {
    const source = result.sources[item.source - 1];
    return '<div class="setup-finding"><label class="check"><input type="checkbox" name="choice" value="' + i + '">' +
      findingLabels[item.kind] + (item.hours ? ' · ' + dayNames[item.hours.day] : "") + '</label>' + findingInput(item,i) +
      '<details><summary>Lihat petikan sumber</summary><blockquote>' + esc(item.quote) +
      '</blockquote><a href="' + esc(source.url) + '" target="_blank" rel="noopener noreferrer">' + esc(source.title) + ' ↗</a></details></div>';
  }).join("");
  const links = result.sources.map(source => '<li><a href="' + esc(source.url) +
    '" target="_blank" rel="noopener noreferrer">' + esc(source.title) + ' ↗</a><span>' + esc(source.domain) + '</span></li>').join("");
  return (result.notice ? '<p class="status-box">' + esc(result.notice) + '</p>' : "") +
    (choices ? '<form id="setup-review" class="form"><p>Semak petikan, betulkan maklumat jika perlu dan tandakan hanya yang anda sahkan.</p>' +
      '<div class="setup-findings">' + choices + '</div>' + formError + '<div class="actions"><button class="button">Simpan pilihan disahkan</button></div></form>' :
      '<p class="muted">' + (links ? 'Tiada cadangan yang dapat dipadankan dengan petikan sumber. Semak sendiri sumber di bawah.' :
        'Tiada sumber ditemui. Cuba nama penuh dan daerah, atau tekan Simpan maklumat sekolah untuk teruskan.') + '</p>') +
    (links ? '<details class="setup-sources"' + (choices ? "" : " open") + '><summary>Sumber carian (' + result.sources.length +
      ')</summary><ul>' + links + '</ul></details>' : "");
}

const unitLabels = {"minit/minggu":"minit seminggu","jam/minggu":"jam seminggu","waktu/minggu":"waktu seminggu",
  "minit/tahun":"minit setahun","jam/tahun":"jam setahun","waktu/tahun":"waktu setahun"};
function curriculumVariant(programme) {
  if (programme.startsWith("ppki")) return "Cth. Masalah Pembelajaran";
  if (programme === "kafa") return "Cth. Pratahfiz";
  return programme === "kssr" ? "Cth. SK atau SJKC" : "";
}

function curriculumResults(data) {
  const result = state.curriculumResult;
  if (!result) return "";
  const meta = '<p><b>' + esc(result.programme) + '</b> · ' + esc(result.level) + ' · ' + result.year + '</p>';
  const sources = '<details class="setup-sources"' + (result.findings.length ? "" : " open") +
    '><summary>Rujukan rasmi (' + result.sources.length + ')</summary><ul>' + result.sources.map(source =>
      '<li><a href="' + esc(source.url) + '" target="_blank" rel="noopener noreferrer">' +
      esc(source.title) + ' ↗</a><span>' + esc(source.domain) + '</span></li>').join("") + '</ul></details>';
  const notice = result.notice ? '<p class="status-box">' + esc(result.notice) + '</p>' : "";
  if (!result.findings.length) return meta + notice + '<p class="muted">Tiada subjek yang dapat disahkan daripada petikan carian. ' +
    'Semak dokumen rasmi, atau teruskan ke Agihan untuk memasukkan subjek yang sudah diketahui.</p>' + sources;
  const entries = result.findings.map((item,i) => {
    const source = result.sources[item.source - 1];
    return '<div class="setup-finding"><label class="check"><input type="checkbox" name="curr-choice" value="' + i + '">' +
      esc(item.subject) + '</label>' + recordChoice("curr-subject"+i,"Subjek dalam jadual",data.subjects,item.subject,false) +
      (item.unit ? '<p class="setup-allocation"><b>' + item.amount + ' ' + unitLabels[item.unit] +
        '</b></p>' : '<p class="muted">Peruntukan masa belum disahkan.</p>') +
      (item.unit?.endsWith("/minggu") ? '<label class="check"><input type="checkbox" name="weekly" value="' + i +
        '"> Guna sebagai minimum mingguan</label>' : "") +
      '<details><summary>Petikan dan dokumen rasmi</summary><blockquote>' + esc(item.quote) +
      (item.unit_quote && item.unit_quote !== item.quote ? '<div>' + esc(item.unit_quote) + '</div>' : "") +
      '</blockquote><a href="' + esc(source.url) + '" target="_blank" rel="noopener noreferrer">' + esc(source.title) + ' ↗</a></details></div>';
  }).join("");
  return meta + notice + '<form class="form" id="curriculum-review">' +
    '<p class="muted">Tandakan subjek yang terpakai kepada kelas ini. Peruntukan tahunan disimpan sebagai rujukan.</p>' +
    recordChoice("curr-group","Kelas sasaran",data.groups.map(group => group.name),
      data.groups.some(group => group.name === state.curriculumGroup) ? state.curriculumGroup : data.curriculum.at(-1)?.group || "") +
    '<div class="setup-findings">' + entries + '</div>' + formError +
    '<div class="actions"><button class="button">Sahkan silibus untuk kelas</button></div>' +
    '</form>' + sources;
}

function curriculumCard(data) {
  const programmes = state.space.programmes;
  const compiled = data.curriculum;
  const current = state.curriculumQuery || compiled.filter(item => item.year === data.year).at(-1);
  const programme = programmes.find(item => item.key === current?.programme || item.label === current?.programme) || programmes[0];
  return '<div class="setup-stage"><span aria-hidden="true">' + icon("book") + '</span><div><h2 tabindex="-1">Silibus Malaysia</h2>' +
    '<p class="muted">Guna silibus tersimpan atau cari dokumen rasmi untuk kelas lain. Jika sudah tahu subjeknya, teruskan ke Agihan.</p></div></div>' +
    (compiled.length ? '<details class="setup-sources" open><summary>Silibus kelas tersimpan (' + compiled.length + ')</summary>' +
      '<ul class="setup-items">' + compiled.map((item,i) => '<li><div><strong>' + esc(item.group) + ' · ' + esc(item.subject) + '</strong>' +
        '<small>' + esc(item.programme) + ' · ' + esc(item.level) + ' · ' + item.year + '</small>' +
        '<small>' + (item.unit ? item.amount + ' ' + unitLabels[item.unit] + (item.check_weekly ? ' (minimum)' : '') : 'Peruntukan masa belum disahkan') +
        '</small>' + (item.source.kind === "scan" ? '<small>' + esc(item.source.title) + '</small>' :
          '<a href="' + esc(item.source.url) + '" target="_blank" rel="noopener noreferrer">Sumber rasmi</a>') + '</div><div class="actions">' +
        (item.year !== data.year || data.assignments.some(a => a.group === item.group && a.subject === item.subject) ? "" :
          button("Isi agihan", "setup-curriculum:" + i,"secondary")) + button("Buang rujukan", "curr-remove:" + i,"secondary") +
        '</div></li>').join("") + '</ul></details>' : "") +
    '<form id="curriculum-search" class="form"><div class="fields">' +
    select("programme","Program",programmes.map(item => [item.key,item.label]),programme.key) +
    select("level","Tahap",programme.levels,current?.level || programme.levels[0]) +
    input("year","Tahun akademik",data.year,"type=number readonly") +
    input("variant","Jenis sekolah atau aliran (pilihan)",current?.variant,'maxlength=55 placeholder="' + curriculumVariant(programme.key) + '"') +
    '<div data-kafa-state' + (programme.key === "kafa" ? "" : " hidden") + '>' +
    input("state","Negeri KAFA (pilihan)",current?.state,"maxlength=45 placeholder='Cth. Selangor'") + '</div>' +
    '</div><div class="actions"><button class="button">Cari silibus dengan AI</button>' +
    button(icon("camera") + "Imbas silibus","scan:curriculum","secondary") + '</div></form>' +
    '<div id="curriculum-lookup" class="stack" aria-live="polite">' +
    (state.curriculumStatus ? '<p class="muted">' + esc(state.curriculumStatus) + '</p>' : curriculumResults(data)) + '</div>';
}

const setupSteps = {school:"Sekolah", curriculum:"Silibus", allocations:"Agihan", generate:"Jana draf"};

function showSetupStep(step) {
  state.setupStep = step;
  if (state.page !== "setup") switchTo("setup");
  for (const panel of all("[data-setup-panel]",content)) panel.hidden = panel.dataset.setupPanel !== step;
  for (const control of all("#setup-steps button")) {
    if (control.dataset.action === "setup-step:" + step) control.setAttribute("aria-current","step");
    else control.removeAttribute("aria-current");
  }
  $('[data-setup-panel="' + step + '"] h2',content).focus();
}

function setupGaps() {
  const {ready,unassigned_classes:classes,curriculum_gaps:syllabus} = state.space.setup;
  const data = state.space.data;
  if (ready) return '<p class="status-box">Setiap kelas mempunyai agihan. Semak waktu sebelum menjana draf.</p>';
  if (!data.assignments.length && !classes.length) return '<div class="status-box"><strong>Masukkan agihan pertama</strong>' +
    '<p>Isi nama kelas, subjek, guru dan bilangan waktu seminggu. Rekod baharu akan disimpan bersama agihan itu.</p>' +
    button("Isi agihan", "setup-fill", "secondary") + '</div>';
  const items = classes.map((group,i) => '<li><div><strong>' + esc(group) +
    '</strong><small>Tambah agihan untuk kelas ini.</small></div>' + button("Isi agihan", "setup-class:" + i, "secondary") + '</li>').concat(
    syllabus.map((gap,i) => '<li><div><strong>' + esc(gap.group) + ' · ' + esc(gap.subject) + '</strong><small>' +
      gap.provided + ' daripada ' + gap.required + ' waktu seminggu telah diagihkan.</small></div>' +
      (gap.provided ? button("Semak agihan", "go:plan", "secondary") : button("Isi agihan", "setup-gap:" + i, "secondary")) + '</li>'));
  return '<details class="setup-sources"' + (items.length <= 3 ? " open" : "") + '><summary>Maklumat yang perlu dilengkapkan (' + items.length +
    ')</summary><ul class="setup-items">' + items.join("") + '</ul></details>';
}

function setupAllocationForm(data) {
  const lists = {group:data.groups.map(g => g.name), subject:data.subjects, teacher:data.teachers.map(t => t.name)};
  return '<form id="setup-allocation" class="form"><h3>Tambah agihan mengajar</h3>' +
    '<p class="muted">Pilih kelas, subjek dan guru. Jika guru mengajar subjek itu 4 kali seminggu untuk kelas ini, isi 4 pada Waktu seminggu.</p>' +
    '<div class="fields">' +
    [["group","Kelas"],["subject","Subjek"],["teacher","Guru"]].map(([field,label]) =>
      '<div class="record-choice">' + recordChoice(field,label,lists[field]) + '</div>').join("") +
    (data.rooms.length ? select("room","Bilik (pilihan)",data.rooms,"","Bilik kelas biasa") : "") +
    input("count","Waktu seminggu",1,"type=number required min=1 max=50") +
    '</div>' + allocationPreview() + formError + '<div class="actions"><button class="button">Simpan agihan</button>' +
    (data.assignments.length ? button("Edit agihan sedia ada", "go:plan", "secondary") +
      button("Agih guru merentas kelas", "assign-many", "secondary") : "") + '</div></form>';
}

function allocationSuggestionPanel(data) {
  const groups = data.groups;
  const classes = groups.map(group => '<label class="check"><input type="checkbox" name="suggest-group" value="' +
    esc(group.name) + '" checked> ' + esc(group.name) + '</label>').join("");
  return '<section class="allocation-suggestions stack"><div class="setup-stage"><span aria-hidden="true">' + icon("spark") +
    '</span><div><h3>Cadangkan agihan dengan AI</h3><p class="muted">Isi kekosongan menggunakan silibus dan agihan guru yang sudah disimpan.</p></div></div>' +
    (!groups.length || !data.teachers.length ? '<p>Tambah sekurang-kurangnya satu kelas dan seorang guru untuk bermula.</p><div class="actions">' +
      (!groups.length ? button("Buka rekod kelas","tab:groups","secondary") : "") +
      (!data.teachers.length ? button("Buka rekod guru","tab:teachers","secondary") : "") + '</div>' :
      '<form id="allocation-suggestions" class="form"><details class="setup-sources suggestion-classes"' + (groups.length <= 4 ? " open" : "") +
      '><summary>Pilih kelas (' + groups.length + ' dipilih)</summary><label class="check"><input type="checkbox" name="suggest-all-groups" checked> Semua kelas</label>' +
      '<div class="suggestion-class-list">' + classes + '</div></details>' +
      '<div><button class="button" type="submit" value="preview">Cadangkan agihan</button></div>' +
      '<div data-suggestion-results class="stack"></div>' + formError + '</form>') + '</section>';
}

const suggestionResults = new WeakMap();
const pendingSuggestions = new WeakSet();

function suggestionReview(result, teachers) {
  const ready = result.rows.filter(row => row.proposal).length;
  const needs = result.rows.length - ready;
  const suggested = result.rows.map((row,index) => {
    const plan = row.proposal;
    const name = plan && teachers.find(teacher => teacher.id === plan.teacher_id)?.name;
    const missing = [!row.target ? "Berapa waktu seminggu?" : "",
      row.need_teacher ? "Siapa yang mengajar subjek ini?" : ""].filter(Boolean).join(" ");
    const caption = plan ? '<span class="suggestion-pill">+' + plan.count + ' waktu</span> <strong>' + esc(name) + '</strong>' +
      '<small>' + (plan.room ? esc(plan.room) + ' · ' : '') + 'Beban guru jika disimpan: <b data-suggestion-load="' +
      index + '">' + plan.load + '</b> / ' + plan.capacity + ' waktu</small>' :
      '<p class="muted">' + (missing || (result.timed_out ? "Kiraan belum selesai. Cuba pilih lebih sedikit kelas." :
        "Belum muat dalam kapasiti bersama cadangan lain. Semak waktu atau cuba guru lain.")) + '</p>';
    return '<li><div class="suggestion-row-title">' + (plan ? '<label class="check"><input type="checkbox" name="suggest-row" value="' +
      index + '" checked> ' + esc(row.group) + ' · ' + esc(row.subject) + '</label>' :
      '<strong>' + esc(row.group) + ' · ' + esc(row.subject) + '</strong>') + '</div>' +
      '<small>' + row.current + ' waktu telah diagih' + (row.target ? ' daripada sasaran ' + row.target : "") + '</small>' +
      '<div class="suggestion-caption">' + caption + '</div>' +
      '<details class="setup-sources"' + (plan ? "" : " open") + '><summary>Ubah guru atau waktu</summary><div class="fields">' +
      select("suggest-teacher-"+index,"Guru",teachers.map(teacher => [teacher.id,teacher.name]),row.teacher_id || "",
        row.need_teacher ? "Pilih guru" : "Pilih daripada rekod agihan") +
      input("suggest-target-"+index,"Sasaran waktu seminggu",row.target ?? "", "type=number min=1 max=30000") + '</div></details></li>';
  }).join("");
  return '<h3 data-suggestion-heading tabindex="-1">Semak cadangan</h3>' +
    (result.conflicts.length ? '<div class="status-box error"><p>Baiki agihan yang sudah melebihi kapasiti dahulu.</p>' +
      capacityList(result.conflicts) + button("Buka Waktu dan agihan","go:plan","secondary") + '</div>' :
      (result.rows.length ? '<p class="muted">' + ready + ' cadangan sedia disemak' + (needs ? ' · ' + needs + ' perlukan maklumat atau semakan kapasiti' : '') +
        '</p><ul class="suggestion-results">' + suggested + '</ul>' : '<p class="muted">' +
        (result.no_syllabus.length ? "Tiada cadangan untuk pilihan ini." : "Agihan tersimpan sudah meliputi subjek yang boleh disemak.") + '</p>')) +
    (result.no_syllabus.length ? '<div class="status-box"><p>Silibus tahun semasa belum disahkan untuk ' +
      esc(result.no_syllabus.join(", ")) + '.</p>' + button("Buka silibus","setup-step:curriculum","secondary") + '</div>' : "") +
    (result.rows.length ? '<p class="muted" data-suggestion-stale hidden>Maklumat telah berubah. Kira semula sebelum menyimpan.</p>' +
      '<div class="actions"><button class="button secondary" type="submit" value="preview">Kira semula</button>' +
      (ready ? '<button class="button" type="submit" value="confirm">Semak dan simpan pilihan</button>' : "") + '</div>' : "");
}

function updateSuggestionForm(form,event) {
  const {name,checked} = event.target;
  if (name === "suggest-all-groups" || name === "suggest-group") {
    const classes = all('[name="suggest-group"]',form);
    const allClasses = form.elements["suggest-all-groups"];
    if (name === "suggest-all-groups") for (const item of classes) item.checked = checked;
    const count = classes.filter(item => item.checked).length;
    allClasses.checked = count === classes.length;
    allClasses.indeterminate = count > 0 && count < classes.length;
    $(".suggestion-classes summary",form).textContent = "Pilih kelas (" + count + " dipilih)";
  }
  const review = suggestionResults.get(form);
  if (!review) return;
  review.stale ||= name !== "suggest-row";
  $("[data-suggestion-stale]",form)?.toggleAttribute("hidden",!review.stale);
  const save = $('button[value="confirm"]',form);
  if (save) save.disabled = review.stale || !$('[name="suggest-row"]:checked',form);
  if (name === "suggest-row") {
    const additions = new Map();
    for (const item of all('[name="suggest-row"]:checked',form)) {
      const plan = review.result.rows[Number(item.value)].proposal;
      additions.set(plan.teacher_id,(additions.get(plan.teacher_id) || 0) + plan.count);
    }
    for (const count of all("[data-suggestion-load]",form)) {
      const plan = review.result.rows[Number(count.dataset.suggestionLoad)].proposal;
      count.textContent = plan.current_load + (additions.get(plan.teacher_id) || 0);
    }
  }
}

async function submitSuggestions(form,fields,mode) {
  const review = suggestionResults.get(form);
  const revision = state.space.revision;
  if (mode === "confirm") {
    if (!review || review.stale || review.revision !== revision) {
      throw new Error("Kira semula dan pilih cadangan yang hendak disimpan.");
    }
    const suggestions = fields.getAll("suggest-row").map(index => {
      const row = review.result.rows[Number(index)];
      return {group:row.group,subject:row.subject,teacher_id:row.proposal.teacher_id,count:row.proposal.count};
    });
    if (!suggestions.length) throw new Error("Pilih cadangan yang hendak disimpan.");
    const result = await api("allocations/confirm","POST",{revision,suggestions});
    await load();
    message(result.saved + " cadangan agihan disimpan.");
    if (state.page === "setup" && state.space.setup.ready) showSetupStep("generate");
    else $('[data-setup-panel="allocations"] h2')?.focus();
    return;
  }
  const groups = fields.getAll("suggest-group");
  if (!groups.length) throw new Error("Pilih sekurang-kurangnya satu kelas.");
  const preferences = (review?.result.rows || []).flatMap((row,index) => {
    if (!groups.includes(row.group)) return [];
    const teacher_id = fields.get("suggest-teacher-"+index) || null;
    const target = Number(fields.get("suggest-target-"+index)) || null;
    return teacher_id || target ? [{group:row.group,subject:row.subject,teacher_id,target}] : [];
  });
  const result = await api("allocations/suggest","POST",{revision,groups,preferences});
  if (!form.isConnected) return;
  if (JSON.stringify([...new FormData(form)]) !== JSON.stringify([...fields])) {
    throw new Error("Pilihan telah berubah. Kira semula untuk menyemaknya.");
  }
  suggestionResults.set(form,{result,revision,stale:false});
  $("[data-suggestion-results]",form).innerHTML = suggestionReview(result,state.space.data.teachers);
  $("[data-suggestion-heading]",form).focus();
}

function staffResults(data) {
  const lookup = state.staffLookup;
  if (!lookup) return "";
  if (lookup.status) return '<p class="status-box">' + esc(lookup.status) + '</p>';
  const {findings,sources,notice} = lookup.result;
  const saved = new Set(data.teachers.map(teacher => normalizeLabel(teacher.name)));
  const choices = findings.map((item,index) => ({item,index})).filter(({item}) => !saved.has(normalizeLabel(item.name)));
  const info = notice ? '<p class="muted">' + esc(notice) + '</p>' : "";
  if (!findings.length) return info + '<p class="status-box">Tiada nama guru yang dapat disahkan daripada carian. ' +
    'Semak nama dan lokasi sekolah, atau tampal senarai daripada sekolah di bawah.</p>';
  if (!choices.length) return info + '<p class="status-box">Semua nama guru yang ditemui sudah ada dalam rekod.</p>';
  return info + '<form id="setup-staff-review" class="form"><div><h3>' + choices.length + ' nama guru untuk disemak</h3>' +
    '<p class="muted">Pilih nama yang masih mengajar di sekolah ini. Buka sumber untuk menyemak setiap nama.</p></div>' +
    '<label class="check"><input type="checkbox" name="select-staff"> Pilih semua nama yang dipaparkan</label>' +
    '<ul class="setup-items staff-results">' + choices.map(({item,index}) => {
      const source = sources[item.source - 1];
      return '<li><div><label class="check"><input type="checkbox" name="staff-choice" value="' + index + '"> ' +
        esc(item.name) + '</label><details class="setup-sources"><summary>Petikan sumber</summary><blockquote>' +
        esc(item.quote) + '</blockquote><a href="' + esc(source.url) + '" target="_blank" rel="noopener noreferrer">' +
        esc(source.domain) + '</a></details></div></li>';
    }).join("") + '</ul><div><button type="submit" class="button" disabled>Simpan guru dipilih</button></div></form>';
}

function setupTeacherSearch(data) {
  return '<section class="setup-staff stack" aria-labelledby="setup-staff-heading"><div><h3 id="setup-staff-heading" tabindex="-1">Senarai guru</h3>' +
    '<p class="muted">' + data.teachers.length + ' guru dalam rekod. AI boleh mencari nama daripada direktori awam sekolah.</p></div>' +
    '<div class="actions">' + button(icon("spark") + "Cari guru dengan AI", "setup-teachers-search", "secondary") +
    button(icon("camera") + "Imbas senarai guru","scan:teachers","secondary") +
    button("Buka rekod guru", "tab:teachers", "secondary") + '</div>' +
    '<div id="staff-lookup" class="stack" aria-live="polite">' + staffResults(data) + '</div>' +
    '<details class="setup-sources"><summary>Tambah nama guru secara pukal</summary>' +
    '<form id="setup-staff-bulk" class="form"><label>Senarai nama guru<textarea name="teachers" rows="5" ' +
    'maxlength="16000" required placeholder="Satu nama pada setiap baris"></textarea></label>' +
    '<div><button class="button secondary">Simpan senarai guru</button></div></form></details></section>';
}

function setupPage(data) {
  const heading = intro("Jana jadual dengan AI", esc(data.school) + " · Tahun akademik " + data.year);
  if (state.demo) return heading + '<section class="card pad stack">' + demoHint() +
    '<h2>Cara panduan berfungsi</h2><ol class="setup-example"><li>Semak maklumat sekolah dan cari silibus Malaysia.</li>' +
    '<li>Isi agihan mengajar dan semak waktu sekolah.</li><li>Jana draf jadual daripada agihan yang disimpan.</li></ol></section>';
  const {ready,weekly_lessons:weeklyLessons} = state.space.setup;
  const savedSyllabus = data.curriculum.filter(item => item.year === data.year).length;
  const current = state.setupStep || (ready ? "generate" : (savedSyllabus || data.teachers.length) ? "allocations" : "school");
  const days = [...data.days].sort((a,b) => a.day - b.day);
  const panel = (id, html) => '<section class="card pad stack" data-setup-panel="' + id + '"' +
    (id === current ? "" : " hidden") + '>' + html + '</section>';
  const next = (step, label) => '<div class="setup-next">' + button(label, "setup-step:" + step, "secondary") + '</div>';
  return heading + '<div class="setup-sections"><nav id="setup-steps" aria-label="Langkah penjanaan jadual">' +
    Object.entries(setupSteps).map(([id,label],i) => '<button type="button" data-action="setup-step:' + id + '"' +
      (id === current ? ' aria-current="step"' : "") + '><span>' + (i + 1) + '</span>' + label + '</button>').join("") + '</nav>' +
    '<p class="setup-saved"><b>Data tersimpan</b> · ' + savedSyllabus + ' subjek silibus · ' +
    data.assignments.length + ' agihan · ' + weeklyLessons + ' waktu seminggu</p>' +
    panel("school", '<div class="setup-stage"><span aria-hidden="true">' + icon("school") + '</span><div><h2 tabindex="-1">Maklumat sekolah</h2>' +
      '<p class="muted">Nama dan tahun diisi daripada profil sekolah. Cari sumber awam dengan AI jika perlu, atau teruskan ke Silibus.</p></div></div>' +
      '<form id="setup-search" class="form"><div class="fields">' +
      input("school","Nama sekolah",state.lookup?.school ?? data.school,"required minlength=3 maxlength=100") +
      input("location","Daerah atau negeri (pilihan)",state.lookup?.location ?? data.location,"maxlength=100") +
      input("year","Tahun akademik",state.lookup?.year ?? data.year,"type=number min=2020 max=2100 required") +
      '</div><div class="actions"><button class="button" value="search">Cari maklumat sekolah dengan AI</button>' +
      '<button type="submit" class="button secondary" value="save">Simpan maklumat sekolah</button></div></form>' +
    '<div id="setup-lookup" class="stack" aria-live="polite">' +
      (state.findingStatus ? '<p class="muted">' + esc(state.findingStatus) + '</p>' : setupResults()) + '</div>' +
      (data.reviewed_sources.length ? '<details class="setup-sources"><summary>Sumber disahkan (' + data.reviewed_sources.length +
        ')</summary><ul>' + data.reviewed_sources.map(source => '<li><a href="' + esc(source.url) +
          '" target="_blank" rel="noopener noreferrer">' + esc(source.title) + '</a></li>').join("") + '</ul></details>' : "") +
      next("curriculum", "Seterusnya · Silibus")) +
    panel("curriculum", curriculumCard(data) + next("allocations", "Seterusnya · Agihan")) +
    panel("allocations", '<div class="setup-stage"><span aria-hidden="true">' + icon("records") + '</span><div><h2 tabindex="-1">Agihan mengajar</h2>' +
      '<p class="muted">Tetapkan guru bagi setiap kelas dan subjek yang akan dimasukkan dalam draf.</p></div></div><div>' +
      button(icon("camera") + "Imbas jadual sedia ada","scan:timetable","secondary") + '</div>' +
      staffingPanel(state.space.staffing) + savedCapacity(data,true,true) + allocationSuggestionPanel(data) + setupTeacherSearch(data) + setupAllocationForm(data) + (data.groups.length ? setupGaps() : "") +
      '<details class="setup-sources"><summary>Tambah agihan secara pukal</summary><form id="setup-bulk" class="form">' +
      '<p class="muted">Tampal baris dari hamparan atau gunakan tanda |. Satu baris untuk satu agihan. Agihan yang sepadan dikemas kini.</p>' +
      '<label>Agihan sekolah<textarea name="rows" rows="5" maxlength="140000" required spellcheck="false" placeholder="Kelas | Subjek | Guru | Waktu seminggu | Bilik (pilihan)"></textarea></label>' +
      allocationPreview() + formError + '<div><button class="button secondary">Simpan agihan pukal</button></div></form></details>' +
      next("generate","Seterusnya · Jana draf")) +
    panel("generate", '<div class="setup-stage"><span aria-hidden="true">' + icon("calendar") + '</span><div><h2 tabindex="-1">Jana draf jadual</h2>' +
      '<p class="muted">Semak waktu sekolah dan maklumat yang perlu dilengkapkan sebelum menjana.</p></div></div>' +
      staffingPanel(state.space.staffing) + savedCapacity(data,true,true) + setupGaps() + '<div class="setup-hours"><div class="split"><b>Waktu sekolah · ' + data.period + ' minit setiap waktu</b>' +
      button("Ubah waktu", "hours", "secondary") + '</div><ul>' + days.map(day =>
        '<li><strong>' + dayNames[day.day] + '</strong><span>' + day.start + '–' + day.end + '</span><small>' +
        (day.break_start === day.break_end ? 'Tiada rehat' : 'Rehat ' + day.break_start + '–' + day.break_end) + '</small></li>').join("") + '</ul></div>' +
      (data.assignments.length ? '<form id="setup-generate" class="form">' +
        (ready ? "" : '<p class="status-box">Draf awal menggunakan ' + data.assignments.length +
          ' agihan tersimpan. Lengkapkan perkara di atas untuk memasukkan kelas atau subjek yang masih kurang.</p>') +
        '<label class="check"><input type="checkbox" name="confirmed" required> Saya telah menyemak waktu sekolah dan agihan untuk draf ini.</label>' +
        '<div><button class="button">' + (ready ? "Jana draf jadual" : "Jana draf awal") + '</button></div></form>' :
        (data.groups.length ? '<div>' + button("Buka borang agihan", "setup-fill") + '</div>' : "")) +
      (state.space.lessons.length ? '<div>' + button("Buka draf tersimpan", "go:timetable", "secondary") + '</div>' : "") +
      '<div id="setup-generation" class="stack" aria-live="polite">' + setupGenerationFeedback(state.generationStatus) + '</div>') +
    '</div>';
}

function setupGenerationFeedback(result, showStaffing = false) {
  if (!result) return "";
  return (showStaffing ? staffingPanel(result.staffing) : "") + '<div class="status-box error stack"><strong>' + esc(result.message) + '</strong>' +
    (result.reasons || []).map(reason => '<div>' + esc(reason) + '</div>').join("") +
    '<div class="actions">' + button("Ubah waktu", "hours", "secondary") +
    button("Semak agihan", "go:plan", "secondary") + '</div></div>';
}

function fillSetupAllocation({group = "", subject = "", teacher = "", required = 1} = {}) {
  showSetupStep("allocations");
  const form = $("#setup-allocation");
  if (group || subject || teacher) {
    for (const [name,value] of [["group",group],["subject",subject],["teacher",teacher]]) {
      const choice = form.elements[name];
      const hasRecords = [...choice.options].some(option => option.value.startsWith(storedRecordPrefix));
      choice.value = value ? storedRecordPrefix + value : hasRecords ? "" : "new";
      updateRecordChoice(choice);
    }
    form.elements.count.value = Math.min(50,required);
  }
  const name = !group ? "group" : !subject ? "subject" : teacher ? "count" : "teacher";
  refreshAllocationPreview(form);
  (form.elements[name].value === "new" ? form.elements[name+"-new"] : form.elements[name]).focus();
}

function normalizeLabel(value) {
  return value.trim().normalize("NFKC").toLocaleLowerCase("ms-MY").replace(/\s+/g," ");
}

function listRecord(items, label, makeRecord) {
  const found = items.find(item => (item.name || item) === label) ||
    items.find(item => normalizeLabel(item.name || item) === normalizeLabel(label));
  if (found) return found.name || found;
  items.push(makeRecord(label));
  return label;
}

function newTeacher(name) {
  return {name,id:crypto.randomUUID().replaceAll("-","")};
}

function addTeachers(data, names) {
  const before = data.teachers.length;
  for (const name of names) listRecord(data.teachers,name,newTeacher);
  const added = data.teachers.length - before;
  if (!added) throw new Error("Semua nama ini sudah ada dalam rekod.");
  if (data.teachers.length > 150) throw new Error("Ruang kerja menyokong sehingga 150 guru. Kurangkan bilangan nama yang dipilih.");
  return added;
}

function allocationInput(line, row) {
  const parts = line.split(line.includes("\t") ? "\t" : "|").map(value => value.trim());
  const [group,subject,teacher,periods,room = ""] = parts;
  if (parts.length < 4 || parts.length > 5 || !group || !subject || !teacher || !/^\d+$/.test(periods) ||
    Number(periods) < 1 || Number(periods) > 50 || [group,subject,teacher,room].some(name => name.length > 100)) {
    throw new Error("Baris " + row + " perlu mengandungi kelas, subjek, guru dan 1–50 waktu seminggu. Bilik ialah pilihan.");
  }
  return {group,subject,teacher,count:Number(periods),room};
}

function sameAllocation(left,right) {
  return left.group === right.group && left.subject === right.subject && left.teacher === right.teacher && left.room === right.room;
}

function mergeAllocation(data, item) {
  const group = listRecord(data.groups,item.group,name => ({name}));
  const teacher = listRecord(data.teachers,item.teacher,newTeacher);
  const subject = listRecord(data.subjects,item.subject,name => name);
  const room = item.room ? listRecord(data.rooms,item.room,name => name) : "";
  const assignment = {group,teacher,subject,room,count:item.count};
  const prior = data.assignments.find(value => sameAllocation(value,assignment));
  if (prior) {
    prior.count = item.count;
    return prior;
  }
  data.assignments.push(assignment);
  return assignment;
}

const assistedAllocationForms = new Set(["setup-allocation","assignment-form","cross-class-form","setup-bulk"]);
const allocationPreviews = new WeakMap();
const allocationPreviewTimers = new WeakMap();
const capacityFields = [["Kelas","group"],["Guru","teacher"],["Bilik","room"]];

function capacityRows(assignments, affected = assignments) {
  const {school,teachers} = state.space.capacity;
  const rows = new Map();
  for (const item of affected) {
    for (const [kind,field] of capacityFields) {
      const name = item[field];
      if (!name) continue;
      const key = JSON.stringify([kind,name]);
      rows.set(key,{kind,name,total:0,available:kind === "Guru" && Object.hasOwn(teachers,name) ? teachers[name] : school});
    }
  }
  for (const item of assignments) {
    for (const [kind,field] of capacityFields) {
      const row = rows.get(JSON.stringify([kind,item[field]]));
      if (row) row.total += item.count;
    }
  }
  return [...rows.values()].map(row => ({...row,excess:Math.max(0,row.total-row.available)}));
}

function capacityList(rows) {
  const list = items => '<ul class="capacity-list">' + items.map(row => {
    const guidance = {Kelas:"Semak waktu sekolah atau jumlah agihan kelas.", Guru:"Semak hari guru tidak tersedia atau pilih guru lain.",
      Bilik:"Pilih bilik lain bagi sebahagian agihan."};
    return '<li><div><strong>' + row.kind + ' · ' + esc(row.name) + '</strong>' +
      (row.excess ? '<small>' + guidance[row.kind] + '</small>' : '') + '</div><div><b>' +
      row.total + ' / ' + row.available + ' waktu</b>' +
      (row.excess ? '<small class="capacity-excess">Lebih ' + row.excess + ' waktu</small>' :
        '<small>Baki ' + (row.available-row.total) + ' waktu</small>') + '</div></li>';
  }).join("") + '</ul>';
  return list(rows.slice(0,4)) + (rows.length > 4 ? '<details class="setup-sources"><summary>Lihat ' + (rows.length-4) +
    ' lagi</summary>' + list(rows.slice(4)) + '</details>' : "");
}

function capacityAdviceButton() {
  return state.space.ai ? button(icon("spark") + "Cadangan AI","capacity-advice","secondary") : "";
}

function savedCapacity(data, compact = false, guided = false) {
  if (!state.space.capacity || !data.assignments.length) return "";
  const issues = capacityRows(data.assignments).filter(row => row.excess);
  if (compact && !issues.length) return "";
  return '<section class="capacity-panel stack' + (issues.length ? ' capacity-warning' : '') + '" data-capacity-panel>' +
    '<div><h3>' + (issues.length ? "Agihan melebihi waktu tersedia" : "Kapasiti agihan") + '</h3><p>' +
    (issues.length ? "Semak lebihan ini sebelum menjana jadual." :
      "Tiada lebihan. Setiap kelas mempunyai " + state.space.capacity.school + " waktu tersedia seminggu.") +
    '</p></div>' + (issues.length ? capacityList(issues) + '<div class="actions">' +
      (guided ? button("Semak agihan","go:plan","secondary") : "") +
      button("Ubah waktu sekolah","hours","secondary") + capacityAdviceButton() +
      '</div><div data-capacity-ai class="answer" role="status"></div>' : "") + '</section>';
}

function staffingPanel(review) {
  if (!review || (!review.required_periods && !review.unknown_targets && !review.classes_without_targets)) return "";
  const {minimum_extra_teachers:extra, shortage_periods:shortage, overloaded_teachers:overloaded} = review;
  const subjects = review.unconfirmed_subjects;
  const warning = shortage || overloaded;
  const heading = extra ? "Anggaran minimum: " + extra + " guru tambahan" :
    overloaded ? "Semak agihan guru" : "Semakan kapasiti guru";
  const summary = review.required_periods ? '<p>' + review.required_periods + ' waktu diperlukan · ' +
    review.available_periods + ' waktu tersedia daripada guru berdaftar.</p>' :
    '<p>Isi sasaran waktu mingguan untuk mengira keperluan guru.</p>';
  const detail = shortage ? '<p><strong>Kekurangan ' + shortage + ' waktu mengajar seminggu.</strong> Anggaran menggunakan ' +
    review.school_slots + ' waktu sekolah bagi setiap guru tambahan serta rekod subjek dan hari guru tersedia.</p>' +
    (shortage > Math.max(0, review.required_periods - review.available_periods) ?
      '<p>Waktu yang tersedia tidak sepadan dengan subjek dalam rekod agihan guru.</p>' : '') :
    overloaded ? '<p>' + overloaded + ' guru menerima agihan melebihi waktu tersedia. Semak agihan kepada guru lain yang mengajar subjek sama.</p>' : "";
  return '<section class="capacity-panel stack' + (warning ? ' capacity-warning' : '') + '" data-staffing-panel>' +
    '<div><h3>' + heading + '</h3>' + summary + '</div>' + detail +
    (subjects.length ? '<p>Guru untuk subjek ini belum disahkan: ' + esc(subjects.slice(0,6).join(", ")) +
      (subjects.length > 6 ? ' dan ' + (subjects.length - 6) + ' lagi.' : '.') + '</p>' : '') +
    (review.unknown_targets ? '<p>' + review.unknown_targets + ' agihan subjek masih tiada sasaran mingguan yang disahkan.</p>' : '') +
    (review.classes_without_targets ? '<p>' + review.classes_without_targets + ' kelas masih tiada sasaran waktu atau agihan.</p>' : '') +
    (warning ? '<div>' + button(icon("spark") + "Cadangkan gabung kelas","staffing-merges","secondary") +
      '</div><div class="stack" data-staffing-results role="status"></div>' : '') + '</section>';
}

async function showStaffingMerges(trigger) {
  const output = $("[data-staffing-results]",trigger.closest("[data-staffing-panel]"));
  output.textContent = "Menyemak kelas yang boleh berkongsi waktu…";
  try {
    const result = await api("allocations/merges","POST",{revision:state.space.revision});
    output.innerHTML = result.merges.length ?
      '<p>Semak setiap pilihan bersama pentadbir, termasuk sukatan, saiz kelas, bilik dan kesesuaian waktu.</p>' +
      '<ul class="capacity-list staffing-merge-list">' + result.merges.map(option => {
        const extra = Math.ceil(option.shortage_after / result.school_slots);
        return '<li><div><strong>' + esc(option.groups.join(" + ")) + ' · ' + esc(option.subject) + '</strong><small>' +
        (option.same_level ? "Program dan tahap silibus sepadan." : "Guru dan subjek sama. Sahkan tahap silibus.") +
        (option.teacher ? " Guru dalam agihan: " + esc(option.teacher) + "." : "") + '</small></div><div><b>Jimat sehingga ' +
        option.saved_periods + ' waktu</b>' + (result.shortage_periods ? '<small>Anggaran baki: ' +
        option.shortage_after + ' waktu · ' + extra + ' guru tambahan</small>' : '') + '</div></li>';
      }).join("") + '</ul>' :
      '<p>Tiada padanan yang dapat mengurangkan kekurangan berdasarkan rekod ini. Semak silibus, agihan subjek dan waktu guru.</p>';
  } catch (error) {
    output.textContent = "";
    throw error;
  }
}

function allocationQuickFixes(form, data, affected, issues) {
  if (affected.length !== 1 || !["setup-allocation","assignment-form"].includes(form.id)) return "";
  const item = affected[0];
  const excess = Math.max(...issues.map(row => row.excess));
  const fit = item.count - excess;
  const minimum = state.space.setup.weekly_minima?.find(row => row.group === item.group && row.subject === item.subject);
  const currentForSubject = data.assignments.filter(row => row.group === item.group && row.subject === item.subject)
    .reduce((sum,row) => sum + row.count,0);
  let options = "";
  if (fit > 0 && (!minimum || currentForSubject - excess >= minimum.required)) {
    options = button("Guna " + fit + " waktu","capacity-fit:" + fit,"secondary");
  } else if (minimum && currentForSubject - excess < minimum.required) {
    options = '<small class="muted">Semak minimum silibus sebelum mengurangkan waktu subjek ini.</small>';
  }
  if (issues.every(row => row.kind === "Guru")) {
    const existing = form.id === "setup-allocation" ? state.space.data.assignments.findIndex(row => sameAllocation(row,item)) : -1;
    if (existing >= 0) {
      return options + button("Edit agihan untuk tukar guru","assignment:" + existing,"secondary");
    }
    const teacherLoad = new Map(capacityRows(data.assignments).filter(row => row.kind === "Guru").map(row => [row.name,row.total]));
    const candidate = state.space.data.teachers.find(teacher => teacher.name !== item.teacher &&
      state.space.capacity.teachers[teacher.name] - (teacherLoad.get(teacher.name) || 0) >= item.count &&
      !data.assignments.some(row => sameAllocation(row,{...item,teacher:teacher.name})));
    if (candidate) {
      options += button("Pilih " + esc(candidate.name),"capacity-teacher:" + state.space.data.teachers.indexOf(candidate),"secondary") +
        '<small class="muted">Guru ini ada baki waktu. Semak kesesuaian dengan subjek.</small>';
    }
  }
  return options;
}

function refreshAllocationPreview(form) {
  const panel = $("[data-allocation-preview]",form);
  if (!panel || !state.space?.capacity) return;
  const data = structuredClone(state.space.data);
  let affected;
  try {
    affected = prepareAllocations(form,new FormData(form),data);
  } catch {
    panel.hidden = true;
    panel.innerHTML = "";
    allocationPreviews.delete(form);
    return;
  }
  const rows = capacityRows(data.assignments,affected);
  const issues = rows.filter(row => row.excess);
  panel.classList.toggle("capacity-warning",Boolean(issues.length));
  panel.innerHTML = '<div><h3>' + (issues.length ? "Agihan melebihi waktu tersedia" : "Semakan kapasiti") +
    '</h3><p>Jumlah agihan / waktu tersedia seminggu</p></div>' + capacityList(issues.length ? issues : rows) +
    (issues.length ? '<div class="actions">' + allocationQuickFixes(form,data,affected,issues) +
      capacityAdviceButton() + '</div><div data-capacity-ai class="answer" role="status"></div>' : "");
  allocationPreviews.set(form,{assignments:data.assignments,focus:issues.slice(0,8).map(row => [row.kind,row.name])});
  panel.hidden = false;
}

function allocationPreview() {
  return '<section class="capacity-panel stack" data-capacity-panel data-allocation-preview aria-live="polite" hidden></section>';
}

async function getCapacityAdvice(trigger) {
  const panel = trigger.closest("[data-capacity-panel]");
  const output = $("[data-capacity-ai]",panel);
  const scenario = allocationPreviews.get(trigger.form) || {assignments:state.space.data.assignments};
  output.textContent = "AI sedang menyemak kiraan waktu…";
  try {
    const result = await api("allocations/advice","POST",{revision:state.space.revision,...scenario});
    if (output.isConnected) output.textContent = result.answer;
  } catch (error) {
    if (output.isConnected) output.textContent = error.message + " Cadangan dalam semakan kapasiti masih boleh digunakan.";
    if (error.status === 401) throw error;
  }
}

function prepareAllocations(form, fields, data) {
  switch (form.id) {
    case "setup-allocation": {
      const [group,subject,teacher] = ["group","subject","teacher"].map(name => selectedRecord(fields,name));
      const count = Number(fields.get("count"));
      if (!group || !subject || !teacher || !Number.isInteger(count) || count < 1 || count > 50) {
        throw new Error("Isi kelas, subjek, guru dan 1–50 waktu seminggu.");
      }
      return [mergeAllocation(data,{group,subject,teacher,count,room:fields.get("room") || ""})];
    }
    case "assignment-form": {
      const index = Number(form.dataset.index);
      const item = {...Object.fromEntries(fields),count:Number(fields.get("count"))};
      if (!item.teacher || !Number.isInteger(item.count) || item.count < 1 || item.count > 50) {
        throw new Error("Pilih guru dan isi 1–50 waktu seminggu.");
      }
      if (index < 0) data.assignments.push(item);
      else data.assignments[index] = item;
      return [item];
    }
    case "cross-class-form": {
      const teacher = String(fields.get("teacher") || "");
      if (!teacher) throw new Error("Pilih guru untuk agihan ini.");
      const seen = new Set();
      const affected = [];
      all(".cross-class-row",form).forEach((row,index) => {
        const group = $('[name="group"]',row).value;
        const subject = $('[name="subject"]',row).value;
        const room = $('[name="room"]',row).value;
        if (!group && !subject && !room) return;
        if (!group || !subject) throw new Error("Pilih kelas dan subjek pada baris " + (index + 1) + ".");
        const count = Number($('[name="count"]',row).value);
        if (!Number.isInteger(count) || count < 1 || count > 50) throw new Error("Bilangan waktu pada baris " + (index + 1) + " mestilah antara 1 dan 50.");
        const key = JSON.stringify([group,subject,room]);
        if (seen.has(key)) throw new Error("Agihan pada baris " + (index + 1) + " berulang. Gabungkan jumlah waktunya.");
        seen.add(key);
        affected.push(mergeAllocation(data,{group,teacher,subject,room,count}));
      });
      if (!affected.length) throw new Error("Masukkan sekurang-kurangnya satu agihan kelas.");
      return affected;
    }
    case "setup-bulk": {
      const lines = String(fields.get("rows")).split(/\r?\n/);
      const seen = new Set();
      const affected = lines.flatMap((line,index) => {
        if (!line.trim() || /^\s*kelas\s*[|\t]\s*subjek\s*[|\t]\s*guru\s*[|\t]/i.test(line)) return [];
        const entry = mergeAllocation(data,allocationInput(line,index + 1));
        if (seen.has(entry)) throw new Error("Agihan pada baris " + (index + 1) + " berulang. Gabungkan jumlah waktunya.");
        seen.add(entry);
        return [entry];
      });
      if (!affected.length) throw new Error("Masukkan sekurang-kurangnya satu baris agihan.");
      return affected;
    }
  }
}

function applyFindings(data, fields) {
  const selections = fields.getAll("choice").map(Number);
  if (!selections.length) throw new Error("Tandakan sekurang-kurangnya satu cadangan yang disahkan.");
  const sources = new Map((data.reviewed_sources || []).map(source => [source.url,source]));
  const singular = new Set();
  const allocations = new Set();
  const findings = state.discovery.findings;
  const order = [...selections].sort((a,b) => Number(findings[a].kind === "assignments") - Number(findings[b].kind === "assignments"));
  for (const index of order) {
    const item = findings[index];
    const value = String(fields.get("finding"+index) || "").trim();
    if (!value && item.kind !== "hours") throw new Error("Isi maklumat bagi setiap cadangan yang telah ditanda.");
    const source = state.discovery.sources[item.source - 1];
    if (["school","location","period","hours"].includes(item.kind)) {
      const key = item.hours ? "day"+item.hours.day : item.kind;
      if (singular.has(key)) throw new Error("Pilih satu cadangan sahaja bagi maklumat atau hari yang sama.");
      singular.add(key);
      if (item.kind === "school") data.source = source.url;
      if (item.kind === "hours") {
        const day = item.hours.day;
        const hours = {day};
        for (const field of ["start","end","break_start","break_end"]) hours[field] = String(fields.get(field+index) || "");
        data.days = [...data.days.filter(entry => entry.day !== day),hours];
      } else {
        data[item.kind] = item.kind === "period" ? Number(value) : value;
      }
    } else if (item.kind === "assignments") {
      const allocation = mergeAllocation(data,allocationInput(value,index + 1));
      if (allocations.has(allocation)) throw new Error("Agihan yang sama dipilih lebih daripada sekali. Pilih satu cadangan bagi setiap agihan.");
      allocations.add(allocation);
    } else {
      listRecord(data[item.kind],value,name => item.kind === "teachers" ?
        newTeacher(name) : item.kind === "groups" ? ({name}) : name);
    }
    sources.delete(source.url);
    sources.set(source.url,{title:source.title,url:source.url});
  }
  data.reviewed_sources = [...sources.values()].slice(-50);
}

function applyCurriculum(data, fields) {
  const result = state.curriculumResult;
  const selected = fields.getAll("curr-choice").map(Number);
  const weekly = new Set(fields.getAll("weekly").map(Number));
  const groupLabel = selectedRecord(fields,"curr-group");
  if (!selected.length || !groupLabel) throw new Error("Masukkan kelas dan tandakan subjek yang telah disahkan.");
  if (result.year !== data.year) throw new Error("Tahun silibus mesti sepadan dengan tahun akademik dalam profil sekolah (" + data.year + ").");
  const group = listRecord(data.groups,groupLabel,name => ({name}));
  const entries = new Map((data.curriculum || []).map(record => [JSON.stringify([record.group,record.subject]),record]));
  const subjects = new Set();
  for (const i of selected) {
    const suggestion = result.findings[i];
    const edited = selectedRecord(fields,"curr-subject"+i);
    if (!edited) throw new Error("Masukkan nama bagi setiap subjek yang ditanda.");
    const subject = listRecord(data.subjects,edited,name => name);
    if (subjects.has(subject)) throw new Error("Subjek " + subject + " dipilih lebih daripada sekali untuk kelas ini.");
    subjects.add(subject);
    const source = result.sources[suggestion.source - 1];
    entries.set(JSON.stringify([group,subject]),{group,subject,programme:result.programme,level:result.level,year:result.year,
      source:{title:source.title,url:source.url},amount:suggestion.amount,unit:suggestion.unit,
      check_weekly:weekly.has(i) && Boolean(suggestion.unit?.endsWith("/minggu"))});
  }
  data.curriculum = [...entries.values()];
  state.curriculumGroup = group;
}

function school(data) {
  const locked = state.demo ? " disabled" : "";
  return intro("Profil sekolah", "Semak maklumat sekolah dan tetapkan penjenamaan cetakan.") +
    '<div class="columns"><section class="card pad stack">' + demoHint() + '<h2>Butiran sekolah</h2>' +
    '<form class="form" id="school-form"><div class="fields">' +
    input("school", "Nama sekolah", data.school, "maxlength=100 required" + locked) +
    input("location", "Bandar atau negeri", data.location, "maxlength=100" + locked) +
    input("year", "Tahun akademik", data.year, "type=number min=2020 max=2100 required" + locked) +
    input("color", "Warna sekolah", data.color, "type=color" + locked) +
    '</div>' + input("source", "Pautan sumber yang telah disemak", data.source, "type=url maxlength=1000" + locked) +
    (state.demo ? "" : '<label class="check"><input type="checkbox" name="context"' + (data.ai_context ? " checked" : "") +
      '> Saya membenarkan pembantu AI menggunakan jumlah agregat sekolah apabila saya bertanya.</label><div class="actions">' +
      '<button class="button">Simpan profil</button></div>') + '</form>' +
    (!state.demo ? '<form class="form" id="logo-form"><h3>Lambang sekolah</h3>' +
      (state.space.logo ? '<img class="logo-preview" src="./api/logo" alt="Lambang sekolah">' : "") +
      '<label>Fail PNG, JPG atau WebP hingga 1 MB<input type="file" name="logo" accept="image/png,image/jpeg,image/webp" required></label>' +
      '<div class="actions"><button class="button secondary">Muat naik lambang</button></div></form>' : "") + '</section>' +
    '<section class="card pad stack"><h2>Carian sekolah</h2><p class="muted">Cari sumber awam. Buka dan semak kesepadanan sebelum memilih pautan.</p>' +
    (!state.demo ? '<form class="form" id="search-form">' + input("school", "Nama carian", data.school, "minlength=3 maxlength=95 required") +
      input("location", "Lokasi (pilihan)", data.location, "maxlength=90") + '<div class="actions"><button class="button">Cari sumber</button></div></form>' +
      '<div id="search-results" class="results" role="status"></div>' : '<p class="muted">Carian langsung tersedia untuk akaun sekolah.</p>') + '</section></div>';
}

const recordLabels = {teachers:"Guru", groups:"Kelas", subjects:"Subjek", rooms:"Bilik"};
function records(data) {
  const tab = state.tab;
  const items = data[tab];
  const counts = new Map();
  if (tab === "teachers") {
    for (const item of data.assignments) counts.set(item.teacher,(counts.get(item.teacher) || 0) + item.count);
  }
  return intro("Rekod sekolah", "", state.demo ? "" : button("Tambah " + recordLabels[tab].toLowerCase(), "edit-record:-1")) + demoHint() +
    '<section class="card pad stack"><div class="actions record-tabs" role="group" aria-label="Jenis rekod">' + Object.entries(recordLabels).map(([key,label]) =>
      '<button type="button" class="button ' + (key === tab ? "" : "secondary") + '" aria-pressed="' + (key === tab) +
      '" data-action="tab:' + key + '">' + label + '</button>').join("") + '</div>' +
    (items.length ? '<div class="scroll"><table class="list-table record-table"><thead><tr><th>Nama</th><th>Butiran</th><th></th></tr></thead><tbody>' +
      items.map((item,index) => '<tr><td><div class="record-name">' + (state.demo && tab === "teachers" ? demoTeacherPortrait(item.name) : "") +
        '<b>' + esc(item.name || item) + '</b></div></td><td>' +
        esc(tab === "teachers" ? item.days_off.map(d => dayNames[d]).join(", ") || "Tersedia mengikut waktu sekolah" :
          tab === "groups" ? item.mentor || "Guru kelas belum diisi" : "—") +
        (tab === "teachers" ? '<small class="record-periods">' + (counts.has(item.name) ?
          counts.get(item.name) + ' waktu diagihkan seminggu' : 'Waktu mengajar belum diagihkan') + '</small>' : '') +
        '</td><td class="actions">' + (!state.demo ? button("Edit", "edit-record:" + index, "secondary") +
          button("Buang", "remove-record:" + index, "secondary") : tab === "teachers" ?
          button("Lihat jadual", "demo-teacher:" + index, "secondary") : "") + '</td></tr>').join("") +
      '</tbody></table></div>' : '<p class="muted">Tiada rekod lagi.</p>') + '</section>';
}

function plan(data) {
  const teacherRowColors = new Map(data.teachers.map((teacher, index) => {
    const hue = ((208 + index * 137.508) % 360).toFixed(1);
    const lightness = 91 - 3 * (Math.floor(index / 12) % 3);
    return [teacher.name, '--teacher-hue:' + hue + ';--teacher-lightness:' + lightness + '%'];
  }));
  return intro("Waktu dan agihan", "Tetapkan hari sekolah, waktu rehat dan bilangan waktu mengajar setiap minggu.") + demoHint() +
    '<div class="stack"><section class="card pad stack"><div class="split"><h2>Waktu sekolah</h2>' +
    (!state.demo ? button("Ubah waktu", "hours", "secondary") : "") + '</div><p class="muted">' + data.period +
    ' minit setiap waktu</p><div class="scroll"><table class="list-table"><thead><tr><th>Hari</th><th>Mula</th><th>Rehat</th><th>Tamat</th></tr></thead><tbody>' +
    data.days.map(d => '<tr><td>' + dayNames[d.day] + '</td><td>' + d.start + '</td><td>' + d.break_start + '–' + d.break_end +
      '</td><td>' + d.end + '</td></tr>').join("") + '</tbody></table></div></section>' +
    '<section class="card pad stack"><div class="split plan-allocation-head"><h2>Agihan mengajar</h2><div class="actions">' +
    (!state.demo ? button("Cadangkan agihan dengan AI", "setup-step:allocations", "secondary") +
      button("Agih guru merentas kelas", "assign-many", "secondary") + button("Tambah agihan", "assignment:-1") : "") +
    '</div></div><p class="muted">Untuk memberi waktu kepada guru, tambah agihan bagi satu kelas dan satu subjek.</p>' +
    staffingPanel(state.space.staffing) + savedCapacity(data) + (data.assignments.length ?
      '<div class="scroll"><table class="list-table assignment-table"><thead><tr><th>Kelas</th><th>Subjek</th><th>Guru</th><th>Bilik</th><th>Waktu seminggu</th><th></th></tr></thead><tbody>' +
      data.assignments.map((a,index) => '<tr style="' + (teacherRowColors.get(a.teacher) || "") + '"><td>' +
        esc(a.group) + '</td><td>' + esc(a.subject) + '</td><td>' + esc(a.teacher) + '</td><td>' +
        esc(a.room || "—") + '</td><td>' + a.count + '</td><td class="actions">' + (!state.demo ?
          button("Edit", "assignment:" + index, "secondary") + button("Buang", "remove-assignment:" + index, "secondary") : "") + '</td></tr>').join("") +
      '</tbody></table></div>' : '<p class="muted">Tiada agihan lagi.</p>') + '</section></div>';
}

function groupSelect(data) {
  return data.groups.length ? select("active-group", "Kelas", data.groups.map(g => g.name), state.group) : "";
}

function timetable(data) {
  const draft = state.space.lessons.length > 0;
  const incomplete = !state.demo && draft && !state.space.setup.ready;
  const count = state.space.lessons.filter(lesson => data.assignments[lesson.assignment].group === state.group).length;
  const print = state.demo || draft ? button(icon("print") + "Studio cetak", "go:studio", "secondary timetable-print") : "";
  const adminTools = state.demo ? "" : '<div class="timetable-actions"><div class="actions">' +
    button(draft ? "Jana semula" : "Jana jadual", "generate", draft ? "secondary" : "") +
    (draft ? button("Terbitkan versi", "publish") : "") + '</div>' +
    '<details class="timetable-tools"><summary>Pilihan' + icon("down") + '</summary><div class="timetable-tool-list">' +
    button(icon("spark") + "Panduan AI", "go:setup", "secondary") +
    button(icon("person") + "Guru ganti (MC)", "relief", "secondary") + '</div></details></div>';
  return '<header class="schedule-title"><h1>Jadual waktu</h1>' + print + '</header>' +
    demoHint() + '<div class="stack timetable-page"><div id="generation" class="stack" role="status"></div>' +
    (incomplete ? '<div class="status-box actions"><span>Draf awal menggunakan agihan yang tersedia.</span>' +
      button("Lengkapkan agihan", "setup-step:allocations", "secondary") + '</div>' : "") +
    adminTools + '<section class="card timetable-card"><header class="timetable-card-head">' +
    '<h2>Jadual mingguan</h2><p>' + (draft ? count + " waktu dijadualkan untuk kelas ini" : "Tiada draf") + '</p></header>' +
    agenda(data, !state.demo, false, groupSelect(data)) + '</section>' +
    (!state.demo && draft ? '<p class="muted">Tekan slot subjek untuk memindahkan waktu.</p>' : "") +
    (!state.demo && state.space.versions.length ? '<section class="card pad stack"><h2>Versi diterbitkan</h2>' +
      state.space.versions.map(v => '<button type="button" class="ghost" data-action="version:' + v.number +
        '">Versi ' + v.number + ' · ' + esc(new Intl.DateTimeFormat("ms-MY",{dateStyle:"medium",timeZone:"Asia/Kuala_Lumpur"}).format(v.created*1000)) +
        ' · Eksport A3</button>').join("") + '</section>' : "") + '</div>';
}

function reliefDialog(selected = "") {
  const teachers = [...state.space.data.teachers].sort((a,b) => a.name.localeCompare(b.name,"ms"));
  if (!teachers.length) {
    dialog("Cadangkan guru ganti", '<p>Tambah rekod guru untuk menyemak waktu ganti.</p>' +
      button("Buka rekod guru","tab:teachers","secondary"));
    return;
  }
  const parts = new Intl.DateTimeFormat("en-CA",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:"Asia/Kuala_Lumpur"})
    .formatToParts(new Date());
  const today = ["year","month","day"].map(key => parts.find(part => part.type === key).value).join("-");
  dialog("Cadangkan guru ganti", '<p>Pilih tarikh dan semua guru yang tidak hadir pada hari tersebut.</p>' +
    '<form id="relief-form" class="form">' + input("day","Tarikh",today,"type=date required") +
    '<fieldset class="stack"><legend>Guru tidak hadir (MC)</legend>' +
    (teachers.length > 8 ? input("relief-search","Cari nama guru","","type=search autocomplete=off") : "") +
    '<div class="relief-teachers">' + teachers.map(teacher =>
      '<label class="check"><input type="checkbox" name="absent" value="' + esc(teacher.id) + '"' +
      (teacher.id === selected ? ' checked' : '') + '> ' + esc(teacher.name) + '</label>').join("") + '</div></fieldset>' +
    '<div><button class="button">' + icon("spark") + 'Cari guru ganti</button></div>' +
    '<div class="stack" data-relief-results role="status"></div></form>');
  $('[name="day"]',modal).focus();
}

async function previewRelief(form, fields) {
  const absent = fields.getAll("absent");
  if (!absent.length) throw new Error("Pilih sekurang-kurangnya seorang guru yang tidak hadir.");
  const day = fields.get("day");
  const output = $("[data-relief-results]",form);
  output.textContent = "Menyemak guru yang lapang…";
  const stillSelected = () => {
    const latest = new FormData(form);
    return modal.open && form.isConnected && latest.get("day") === day && latest.getAll("absent").join() === absent.join();
  };
  try {
    const result = await api("timetable/relief","POST",{revision:state.space.revision,day,absent});
    if (!stillSelected()) return;
    if (result.status === "no_schedule") {
      output.innerHTML = '<p class="status-box">Jana draf jadual dahulu untuk menyemak guru ganti.</p>';
      return;
    }
    const at = new Date(result.day + "T00:00:00+08:00");
    const formatted = new Intl.DateTimeFormat("ms-MY",{dateStyle:"full",timeZone:"Asia/Kuala_Lumpur"}).format(at);
    const source = result.version ? "Jadual terbitan versi " + result.version : "Draf jadual tersimpan";
    const heading = '<p class="muted">' + esc(formatted) + ' · ' + source + '</p>';
    if (result.status !== "ready") {
      output.innerHTML = heading + '<p class="status-box">' + (result.status === "no_school" ?
        "Tiada waktu persekolahan pada hari ini." : "Guru yang dipilih tiada waktu mengajar pada tarikh ini.") + '</p>';
      return;
    }
    const count = result.slots.filter(slot => slot.replacement).length;
    output.innerHTML = heading + '<p><strong>' + count + ' daripada ' + result.slots.length +
      ' waktu ada cadangan guru ganti.</strong></p><ul class="capacity-list relief-list">' + result.slots.map(slot =>
      '<li><div><strong>' + clock(slot.start) + '–' + clock(slot.end) + ' · ' + esc(slot.group) + '</strong><small>' +
      esc(slot.subject) + (slot.room ? ' · ' + esc(slot.room) : '') + '</small><small>Guru asal: ' + esc(slot.absent) +
      '</small></div><div>' + (slot.replacement ? '<strong>' + esc(slot.replacement.teacher) + '</strong><small>' +
        (slot.replacement.same_subject ? "Lapang · mengajar subjek ini" : "Lapang · semak kesesuaian subjek") +
        '</small>' : '<strong class="capacity-excess">Tiada guru lapang</strong>') + '</div></li>').join("") + '</ul>' +
      '<p class="muted">Sahkan cadangan dengan guru berkenaan, termasuk tugas di luar jadual.</p>';
  } catch (error) {
    if (stillSelected()) {
      output.textContent = "";
      throw error;
    }
  }
}

function pdfLink(version, group = state.group) {
  const params = new URLSearchParams({group, template:state.template});
  if (version) params.set("version", version);
  return "./api/" + (state.demo ? "demo" : "timetable") + ".pdf?" + params.toString();
}

function studio(data) {
  const group = data.groups.find(g => g.name === state.group);
  const style = state.template;
  const color = data.color;
  const parts = [1,3,5].map(i => parseInt(color.slice(i,i+2),16));
  const ink = parts[0]*.2126 + parts[1]*.7152 + parts[2]*.0722 > 132 ? "#172b28" : "#ffffff";
  const meta = group ? [["Guru kelas",group.mentor],["Ketua kelas",group.leader],["Penolong",group.assistant],...Object.entries(group.fields)] : [];
  const download = state.space.lessons.length && group ? '<a class="button" aria-label="Muat turun PDF A3" href="' +
    esc(pdfLink()) + '">' + icon("download") + 'PDF A3</a>' : "";
  return '<header class="schedule-title"><h1>Studio cetak</h1>' + download + '</header>' +
    '<div class="studio-grid"><aside class="card pad stack studio-templates"><h2 id="studio-template-heading">Templat cetakan</h2>' +
    '<div class="tiles" role="radiogroup" aria-labelledby="studio-template-heading">' +
    Object.entries(templates).map(([id,label]) => '<label class="tile"><input type="radio" name="template" value="' + id + '"' +
      (style === id ? " checked" : "") + '> ' + label + '</label>').join("") + '</div>' +
    (!state.demo && group ? button("Edit maklumat kelas", "studio-group", "secondary") : "") + '</aside>' +
    '<section class="card studio-preview theme-' + style + '"><div class="preview-banner" style="--school:' + color + ';--school-ink:' + ink +
    '">' + (state.space.logo ? '<img src="./api/logo" alt="Lambang sekolah">' : "") + '<div><small>' + esc(data.school) + ' / ' + data.year +
    '</small><h2>Jadual Waktu' + (group ? " · " + esc(group.name) : "") + '</h2></div></div>' +
    agenda(data, false, false, groupSelect(data)) + '<div class="class-meta">' +
    meta.filter(([,value]) => value).map(([label,value]) => '<span><b>' + esc(label) + '</b> ' + esc(value) + '</span>').join("") +
    '</div></section></div>';
}

function assistant(data) {
  return intro("Pembantu AI", "") +
    '<section class="card pad stack">' + (state.demo ? '<p>Pembantu AI tersedia selepas log masuk.</p>' :
      (state.space.ai ? '<p class="muted">' + (data.ai_context ? "Jumlah agregat ruang kerja disertakan apabila anda bertanya." :
        "Konteks ruang kerja dimatikan. Pembantu menjawab menggunakan soalan anda.") + ' Elakkan memasukkan nama murid atau butiran peribadi.</p>' +
        '<form id="ask-form" class="form"><label>Soalan<textarea name="question" rows="4" required minlength="3" maxlength="850" ' +
        'placeholder="Bagaimana saya boleh mengagihkan subjek supaya lebih seimbang?"></textarea></label><div class="actions">' +
        '<button class="button">Tanya AI →</button></div></form><div id="answer" class="answer" aria-live="polite"></div>' :
        '<div class="status-box">Pembantu AI belum dikonfigurasi.</div>')) + '</section>';
}

function dialog(title, html) {
  modal.innerHTML = '<button type="button" class="x" data-action="close" aria-label="Tutup">×</button><h2 id="dialog-heading">' + title +
    '</h2><p class="status-box error" data-dialog-error role="alert" tabindex="-1" hidden></p>' + html;
  modal.setAttribute("aria-labelledby", "dialog-heading");
  if (!modal.open) modal.showModal();
  const form = $("form",modal);
  if (form && assistedAllocationForms.has(form.id)) refreshAllocationPreview(form);
}

function showAccess(mode, focus = false) {
  const register = mode === "register";
  const activation = mode === "teacher";
  const title = activation ? "Aktifkan akaun guru" : register ? "Daftar ruang kerja" : "Log masuk";
  const caption = activation ? "Gunakan alamat e-mel yang menerima jemputan daripada pentadbir sekolah." :
    register ? "Gunakan jemputan pentadbir untuk mewujudkan ruang kerja sekolah." : "Akses jadual dan ruang kerja sekolah anda.";
  if (modal.open) modal.close();
  document.body.classList.add("access-view");
  sidebar.hidden = true;
  $(".topbar").hidden = true;
  setDrawer(false);
  content.innerHTML = '<div class="access-shell"><div class="brand access-brand">' +
    '<img src="' + esc(url("./icon-192.png")) + '" alt="" width="46" height="46"><b>JadualCikgu AI</b></div>' +
    '<section class="card access-card"><h1 id="access-heading" tabindex="-1">' + title + '</h1><p class="access-caption">' + caption + '</p>' +
    (navigator.onLine ? "" : '<p class="status-box access-offline">Anda di luar talian. Sambung ke internet untuk log masuk.</p>') +
    '<form class="form access-form" id="' + (activation ? "teacher-register" : "auth-form") + '" data-register="' + register + '">' +
    (register ? input("school","Nama sekolah","", 'required maxlength=100 autocomplete=organization') +
      input("code","Kod jemputan",invite,'required minlength=43 maxlength=43 autocomplete=off autocapitalize=none spellcheck=false') : "") +
    (activation && !teacherInvite ? input("invitation","Pautan atau kod jemputan","",
      'required maxlength=300 autocomplete=off autocapitalize=none spellcheck=false') : "") +
    input("email",activation ? "E-mel guru" : "E-mel","","type=email required maxlength=160 autocomplete=username inputmode=email autocapitalize=none spellcheck=false") +
    '<div class="access-password"><label for="access-password">Kata laluan</label><div class="access-password-control">' +
    '<input id="access-password" name="password" type="password" required maxlength="128" autocomplete="' +
    (register || activation ? 'new-password" minlength="12" aria-describedby="password-help"' : 'current-password"') +
    '><button type="button" class="ghost" data-action="toggle-password" aria-controls="access-password" aria-pressed="false">Tunjuk</button></div>' +
    (register || activation ? '<small id="password-help">Sekurang-kurangnya 12 aksara.</small>' : "") + '</div>' +
    '<p class="status-box error" data-access-error role="alert" hidden></p><button class="button access-submit">' +
    (activation ? "Aktifkan akaun" : register ? "Daftar dan buka ruang kerja" : "Log masuk") + '</button></form>' +
    (mode === "signin" ? '<div class="access-options"><div><p><b>Guru baharu?</b> Buka pautan jemputan daripada pentadbir sekolah.</p>' +
      button("Aktifkan akaun guru", "activate", "secondary") + '</div><div>' +
      button("Daftar sekolah dengan jemputan", "register", "secondary") + '</div></div>' :
      '<div class="access-options">' + (activation && teacherInvite ?
        button("Guna kod jemputan lain", "replace-invitation", "secondary") : "") +
      button("Kembali ke log masuk", "signin", "secondary") + '</div>') + '</section>' +
    '<div class="access-demo"><a href="' + esc(url("./")) + '?demo=1">Cuba demo</a><span>Jadual contoh dengan data rekaan.</span></div></div>';
  if (focus) $("#access-heading").focus();
}

function invitationCode(value) {
  const candidate = String(value || "").trim();
  if (/^[A-Za-z0-9_-]{43}$/.test(candidate)) return candidate;
  try {
    const code = new URLSearchParams(new URL(candidate).hash.slice(1)).get("guru") || "";
    if (/^[A-Za-z0-9_-]{43}$/.test(code)) return code;
  } catch {
    // A pasted code need not be a URL.
  }
  throw new Error("Masukkan pautan atau kod jemputan guru yang sah.");
}

async function saveData(data, feedback = "Perubahan disimpan.") {
  await api("workspace", "PUT", {data, revision:state.space.revision});
  state.generationStatus = null;
  await load();
  if (modal.open) modal.close();
  message(feedback);
}

async function lookupStaff() {
  const {school,location} = state.space.data;
  const lookup = {school,location,status:"AI sedang mencari senarai guru " + school + "…"};
  state.staffLookup = lookup;
  $("#staff-lookup").innerHTML = staffResults(state.space.data);
  try {
    const result = await api("setup/discover","POST",{school,location,teachers_only:true});
    if (state.staffLookup !== lookup) return;
    lookup.result = result;
    lookup.status = "";
  } catch (error) {
    if (state.staffLookup !== lookup) return;
    lookup.status = error.message + " Anda boleh tampal senarai nama guru di bawah.";
    if (error.status === 401) throw error;
  } finally {
    if (state.staffLookup === lookup && $("#staff-lookup")) {
      $("#staff-lookup").innerHTML = staffResults(state.space.data);
    }
  }
}

function recordDialog(index) {
  const tab = state.tab;
  const item = state.space.data[tab][index] || {};
  let extra = "";
  if (tab === "teachers") {
    extra = '<fieldset><legend>Hari guru tidak tersedia</legend><div class="fields">' +
      dayNames.map((day,i) => '<label class="check"><input type="checkbox" name="off" value="' + i + '"' +
        (item.days_off?.includes(i) ? " checked" : "") + '> ' + day + '</label>').join("") + '</div></fieldset>';
  }
  if (tab === "groups") {
    const fields = Object.entries(item.fields || {});
    const mentors = state.space.data.teachers.map(teacher => teacher.name);
    if (item.mentor && !mentors.includes(item.mentor)) mentors.push([item.mentor,item.mentor + " (nama tersimpan)"]);
    extra = '<div class="fields">' + select("mentor", "Guru kelas", mentors, item.mentor, "Belum ditetapkan") +
      input("leader", "Ketua kelas", item.leader, "maxlength=100") + input("assistant", "Penolong", item.assistant, "maxlength=100") +
      '</div><p class="muted">' + (mentors.length ? "Guru kelas ialah peranan dalam rekod kelas. Tetapkan waktu mengajar di Agihan." :
        "Tambah guru di tab Guru untuk memilih guru kelas.") + '</p>' +
      '<details class="setup-sources"><summary>Medan tambahan (pilihan)</summary><div class="stack">' + [0,1,2,3].map(i => '<div class="fields">' +
        input("label"+i, "Label " + (i+1), fields[i]?.[0], "maxlength=100") +
        input("value"+i, "Butiran " + (i+1), fields[i]?.[1], "maxlength=100") + '</div>').join("") + '</div></details>';
  }
  dialog((index < 0 ? "Tambah " : "Edit ") + recordLabels[tab].toLowerCase(),
    '<form id="record-form" class="form" data-index="' + index + '">' +
    input("name", "Nama", item.name || (typeof item === "string" ? item : ""), "required maxlength=100") + extra +
    '<div class="actions"><button class="button">Simpan rekod</button>' +
    (tab === "groups" ? '<button type="submit" class="button secondary" value="allocate">Simpan dan buka agihan</button>' : "") +
    '</div></form>');
}

const schoolTimeFields = {
  start:["Mula sekolah","07:30"], end:["Tamat sekolah","13:00"],
  break_start:["Mula rehat","10:00"], break_end:["Tamat rehat","10:30"]
};

function readSchoolDay(form, day) {
  const times = Object.fromEntries(Object.keys(schoolTimeFields).map(field =>
    [field, form.elements[field + day].value]));
  const {start, end, break_start, break_end} = times;
  if (Object.values(times).some(value => !value)) {
    throw new Error("Lengkapkan waktu untuk " + dayNames[day] + ".");
  }
  if (!(start < break_start && break_start <= break_end && break_end < end)) {
    throw new Error("Semak turutan waktu sekolah dan rehat untuk " + dayNames[day] + ".");
  }
  return times;
}

function hoursDialog() {
  const {days, period} = state.space.data;
  const configs = new Map(days.map(day => [day.day, day]));
  const first = Math.min(...configs.keys());
  const dayChecks = name => dayNames.map((label, day) =>
    '<label class="check"><input type="checkbox" name="' + name + '" value="' + day + '"' +
    (name === "days" && configs.has(day) ? " checked" : "") + '> ' + label + '</label>').join("");
  dialog("Waktu sekolah", '<form class="form" id="hours-form">' +
    '<fieldset><legend>Hari persekolahan</legend><div class="hours-days">' + dayChecks("days") + '</div></fieldset>' +
    input("period", "Tempoh satu waktu (minit)", period, "type=number required min=20 max=90") +
    '<div id="hours-editor" class="stack">' +
    select("hours-day", "Hari untuk disunting", [...configs.keys()].sort().map(day => [day, dayNames[day]]), first) +
    dayNames.map((_, day) => '<div class="hours-times" data-hours-day="' + day + '"' + (day === first ? "" : " hidden") + '>' +
      Object.entries(schoolTimeFields).map(([field,[label,time]]) =>
        input(field + day, label, configs.get(day)?.[field] || time, "type=time")).join("") + '</div>').join("") +
    '<small class="muted">Untuk hari tanpa rehat, isi waktu mula dan tamat rehat yang sama.</small>' +
    '<fieldset id="hours-copy"><legend>Salin waktu ke hari lain</legend><div class="hours-days">' + dayChecks("copy-hours-to") +
    '</div><button type="button" class="button secondary" id="copy-school-hours" disabled>' + icon("copy") +
    'Salin ke hari dipilih</button></fieldset></div>' +
    '<div id="hours-copy-status" role="status"></div><p class="status-box error" data-hours-error role="alert" hidden></p>' +
    '<div class="actions hours-actions"><button class="button">Simpan waktu</button>' + button("Batal", "close", "secondary") + '</div></form>');

  const form = $("#hours-form");
  const selectedDay = form.elements["hours-day"];
  const copyButton = $("#copy-school-hours", form);
  const targets = all('[name="copy-hours-to"]', form);
  const status = $("#hours-copy-status", form);
  const alert = $("[data-hours-error]", form);
  const activeDays = () => all('[name="days"]:checked', form).map(day => day.value);

  function showDay() {
    const active = activeDays();
    const day = selectedDay.value;
    $("#hours-editor", form).hidden = !active.length;
    for (const panel of all("[data-hours-day]", form)) panel.hidden = panel.dataset.hoursDay !== day;
    for (const target of targets) {
      target.checked = false;
      target.disabled = target.value === day || !active.includes(target.value);
      target.parentElement.hidden = target.disabled;
    }
    $("#hours-copy", form).hidden = active.length < 2;
    copyButton.disabled = true;
    status.textContent = "";
  }

  form.addEventListener("change", event => {
    alert.hidden = true;
    const {name} = event.target;
    if (name === "days") {
      const active = activeDays();
      const current = selectedDay.value;
      selectedDay.replaceChildren(...active.map(day => new Option(dayNames[day], day, false, current === day)));
    }
    if (name === "days" || name === "hours-day") showDay();
    if (name === "copy-hours-to") copyButton.disabled = !targets.some(target => target.checked);
  });
  copyButton.addEventListener("click", () => {
    alert.hidden = true;
    const source = selectedDay.value;
    const selected = targets.filter(target => target.checked);
    try {
      const times = readSchoolDay(form, source);
      for (const target of selected) {
        for (const [field, value] of Object.entries(times)) form.elements[field + target.value].value = value;
      }
      status.textContent = "Waktu " + dayNames[source] + " disalin ke " + selected.map(target => dayNames[target.value]).join(", ") + ".";
    } catch (error) {
      alert.textContent = error.message;
      alert.hidden = false;
    }
  });
  showDay();
}

function assignmentDialog(index) {
  const data = state.space.data;
  if (!(data.groups.length && data.teachers.length && data.subjects.length)) {
    message("Tambah kelas, guru dan subjek sebelum memasukkan agihan.", true);
    return;
  }
  const item = data.assignments[index] || {};
  dialog(index < 0 ? "Tambah agihan" : "Edit agihan",
    '<p class="muted">Waktu seminggu ialah bilangan sesi guru ini mengajar subjek tersebut untuk kelas yang dipilih.</p>' +
    '<form id="assignment-form" class="form" data-index="' + index + '"><div class="fields">' +
    select("group","Kelas",data.groups.map(g => g.name),item.group) +
    select("teacher","Guru",data.teachers.map(t => t.name),item.teacher) + select("subject","Subjek",data.subjects,item.subject) +
    select("room","Bilik (pilihan)",data.rooms,item.room,"Bilik kelas biasa") +
    input("count","Waktu seminggu",item.count || 1,"type=number min=1 max=50 required") + '</div>' +
    allocationPreview() + '<div><button class="button">Simpan agihan</button></div></form>');
}

function crossClassRow(data) {
  const choices = data.groups.map(group => {
    const syllabus = (data.curriculum || []).find(item => item.group === group.name && item.year === data.year);
    return [group.name, group.name + (syllabus ? " · " + syllabus.programme + " " + syllabus.level : "")];
  });
  return '<fieldset class="cross-class-row"><legend>Agihan kelas</legend><div class="fields">' +
    select("group","Kelas",choices,"","Pilih kelas") + select("subject","Subjek",data.subjects,"","Pilih subjek") +
    input("count","Waktu seminggu",1,"type=number min=1 max=50 required") +
    select("room","Bilik (pilihan)",data.rooms,"","Bilik kelas biasa") + '</div><div class="actions">' +
    button("Buang baris", "cross-class-remove","secondary") + '</div></fieldset>';
}

function crossClassDialog() {
  const data = state.space.data;
  if (!(data.groups.length && data.teachers.length && data.subjects.length)) {
    message("Tambah kelas, guru dan subjek sebelum memasukkan agihan.", true);
    return;
  }
  dialog("Agih guru merentas kelas", '<p>Pilih seorang guru dan tambah kelas yang diajarnya. Subjek dan bilangan waktu boleh berbeza bagi setiap kelas.</p>' +
    '<form class="form" id="cross-class-form">' + select("teacher","Guru",data.teachers.map(item => item.name),"","Pilih guru") +
    '<div id="cross-class-rows" class="stack">' + crossClassRow(data) + crossClassRow(data) + '</div>' +
    '<p class="muted">Baris yang sepadan dengan agihan sedia ada mengemas kini jumlah waktunya.</p>' + allocationPreview() + '<div class="actions">' +
    button("Tambah baris", "cross-class-add","secondary") + '<button class="button">Simpan semua agihan</button></div></form>');
}

function moveDialog(index) {
  const data = state.space.data, current = state.space.lessons[index];
  const item = data.assignments[current.assignment];
  const choices = data.days.flatMap(day => slots(data, day).map(slot =>
    [[day.day,slot.start,slot.end].join(","), dayNames[day.day] + " · " + clock(slot.start) + "–" + clock(slot.end)]));
  dialog("Pindah waktu", '<p>' + esc(item.subject) + ' · ' + esc(item.group) +
    '</p><p class="muted">Jika waktu sasaran sudah berisi subjek kelas ini, kedua-dua waktu akan ditukar.</p>' +
    '<form class="form" id="move-form" data-index="' + index + '">' +
    select("destination","Waktu baharu",choices,[current.day,current.start,current.end].join(",")) +
    '<div><button class="button">Semak dan simpan</button></div></form>');
}

function requestDelete(text, name, index) {
  dialog("Buang rekod?", '<p>' + text + '</p><div class="actions">' +
    button("Buang", "delete-" + name + ":" + index) + button("Batal", "close", "secondary") + '</div>');
}

function listResponse(value) {
  const region = $("#search-results");
  if (!region) return;
  const objects = value.sources;
  if (!objects.length) {
    region.textContent = "Tiada sumber ditemui. Cuba nama penuh dan lokasi sekolah.";
    return;
  }
  region.innerHTML = objects.map(source => '<article class="result"><small>' + esc(source.domain) + '</small><a href="' +
    esc(source.url) + '" target="_blank" rel="noopener noreferrer"><b>' + esc(source.title) + ' ↗</b></a><p>' +
    esc(source.description) + '</p><button type="button" class="ghost" data-source="' + esc(source.url) +
    '">Pilih selepas semakan</button></article>').join("");
}

async function submit(form, trigger) {
  const fields = new FormData(form);
  if (form.id === "document-scan") return readDocumentUpload(form,fields);
  if (form.id === "document-review") return saveDocumentReview(form,fields);
  if (form.id === "relief-form") {
    await previewRelief(form,fields);
    return;
  }
  if (form.id === "allocation-suggestions") {
    if (pendingSuggestions.has(form)) return;
    pendingSuggestions.add(form);
    try {
      await submitSuggestions(form,fields,trigger?.value);
    } finally {
      pendingSuggestions.delete(form);
    }
    return;
  }
  const formValues = Object.fromEntries(fields);
  const data = structuredClone(state.space?.data || {});
  if (await teacherSubmit(form, fields)) return;
  if (assistedAllocationForms.has(form.id)) {
    const affected = prepareAllocations(form,fields,data);
    const count = affected.length;
    const feedback = form.id === "cross-class-form" ? "Agihan guru untuk " + count + " baris disimpan." :
      form.id === "assignment-form" ? "Agihan disimpan." : "Agihan sekolah telah disimpan.";
    await saveData(data,feedback);
    $("#setup-allocation [name=group]")?.focus();
    return;
  }
  switch (form.id) {
    case "auth-form": {
      const registering = form.dataset.register === "true";
      await api(registering ? "register" : "login", "POST", formValues);
      invite = "";
      await load();
      switchTo(registering ? "setup" : "overview");
      content.focus();
      return;
    }
    case "setup-search": {
      const lookup = {school:String(fields.get("school")).trim(),location:String(fields.get("location")).trim(),year:Number(fields.get("year"))};
      if (lookup.school.length < 3) throw new Error("Masukkan nama sekolah yang lengkap.");
      if (trigger?.value === "save") {
        Object.assign(data, lookup);
        await saveData(data,"Maklumat sekolah disimpan.");
        state.lookup = null;
        state.discovery = null;
        state.findingStatus = "";
        render();
        showSetupStep("school");
        return;
      }
      const owner = state.me.email;
      state.lookup = lookup;
      state.discovery = null;
      state.findingStatus = "AI sedang mencari sumber awam dan menyemak petikan…";
      $("#setup-lookup").textContent = state.findingStatus;
      try {
        const result = await api("setup/discover","POST",{school:lookup.school,location:lookup.location});
        if (state.me?.email !== owner || state.lookup !== lookup) return;
        state.discovery = result;
        state.findingStatus = "";
        if ($("#setup-lookup")) $("#setup-lookup").innerHTML = setupResults();
      } catch (error) {
        if (state.me?.email !== owner || state.lookup !== lookup) return;
        state.findingStatus = error.message;
        if ($("#setup-lookup")) $("#setup-lookup").textContent = error.message + " Anda masih boleh simpan maklumat sekolah dan teruskan.";
        throw error;
      }
      return;
    }
    case "setup-review":
      applyFindings(data, fields);
      await saveData(data,"Pilihan yang disahkan telah disimpan.");
      state.lookup = null;
      state.discovery = null;
      render();
      showSetupStep("school");
      return;
    case "curriculum-search": {
      const query = {...formValues,year:Number(formValues.year),state:formValues.programme === "kafa" ? formValues.state : ""};
      const owner = state.me.email;
      state.curriculumQuery = query;
      state.curriculumResult = null;
      state.curriculumStatus = "AI sedang mencari dokumen rasmi dan menyemak petikan silibus…";
      $("#curriculum-lookup").textContent = state.curriculumStatus;
      try {
        const result = await api("setup/curriculum","POST",query);
        if (state.me?.email !== owner || state.curriculumQuery !== query) return;
        state.curriculumResult = result;
        state.curriculumStatus = "";
        if ($("#curriculum-lookup")) $("#curriculum-lookup").innerHTML = curriculumResults(state.space.data);
      } catch (error) {
        if (state.me?.email !== owner || state.curriculumQuery !== query) return;
        state.curriculumStatus = error.message;
        if ($("#curriculum-lookup")) $("#curriculum-lookup").textContent = error.message + " Anda masih boleh isi agihan secara manual.";
        throw error;
      }
      return;
    }
    case "curriculum-review":
      applyCurriculum(data,fields);
      await saveData(data,"Silibus untuk kelas telah disahkan.");
      showSetupStep("curriculum");
      return;
    case "setup-staff-review": {
      const selected = fields.getAll("staff-choice").map(index => state.staffLookup.result.findings[Number(index)]);
      if (!selected.length) throw new Error("Pilih sekurang-kurangnya seorang guru.");
      const added = addTeachers(data,selected.map(item => item.name));
      const sources = new Map(data.reviewed_sources.map(source => [source.url,source]));
      for (const item of selected) {
        const {domain,url} = state.staffLookup.result.sources[item.source - 1];
        sources.delete(url);
        sources.set(url,{title:("Senarai guru · " + domain).slice(0,200),url});
      }
      data.reviewed_sources = [...sources.values()].slice(-50);
      await saveData(data, added + " nama guru disimpan.");
      $("#setup-staff-heading")?.focus();
      return;
    }
    case "setup-staff-bulk": {
      const names = String(fields.get("teachers")).split(/\r?\n/).map(name => name.trim()).filter(Boolean);
      if (!names.length || names.some(name => name.length > 100)) {
        throw new Error("Isi satu nama guru pada setiap baris, sehingga 100 aksara bagi setiap nama.");
      }
      const added = addTeachers(data,names);
      await saveData(data, added + " nama guru disimpan.");
      $("#setup-staff-heading")?.focus();
      return;
    }
    case "setup-generate": {
      if (fields.get("confirmed") !== "on") throw new Error("Sahkan agihan dan waktu sekolah dahulu.");
      await generateSchedule(true, !state.space.setup.ready);
      return;
    }
    case "school-form":
      Object.assign(data, formValues, {year:Number(fields.get("year")), ai_context:fields.get("context") === "on"});
      delete data.context;
      await saveData(data);
      return;
    case "logo-form": {
      const file = fields.get("logo");
      if (!file?.size || file.size > 1_000_000) throw new Error("Pilih imej di bawah 1 MB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const chunks = [];
      for (let i=0; i<bytes.length; i+=16384) chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
      await api("logo", "POST", {image:btoa(chunks.join("")), revision:state.space.revision});
      await load();
      message("Lambang sekolah disimpan.");
      return;
    }
    case "record-form": {
      const index = Number(form.dataset.index), tab = state.tab, name = String(fields.get("name")).trim();
      let record = name;
      if (tab === "teachers") record = {id:data.teachers[index]?.id || crypto.randomUUID().replaceAll("-", ""),name,days_off:fields.getAll("off").map(Number)};
      if (tab === "groups") {
        const extras = Object.fromEntries([0,1,2,3].map(i => [fields.get("label"+i).trim(),fields.get("value"+i).trim()]).filter(([key]) => key));
        record = {name,mentor:fields.get("mentor"),leader:fields.get("leader"),assistant:fields.get("assistant"),fields:extras};
      }
      if (index < 0) data[tab].push(record);
      else {
        const prior = data[tab][index];
        const field = {teachers:"teacher",groups:"group",subjects:"subject",rooms:"room"}[tab];
        for (const assign of data.assignments) if (assign[field] === (prior.name || prior)) assign[field] = name;
        if (field === "group" || field === "subject") {
          for (const item of data.curriculum || []) if (item[field] === (prior.name || prior)) item[field] = name;
        }
        data[tab][index] = record;
      }
      await saveData(data);
      if (tab === "groups" && trigger?.value === "allocate") fillSetupAllocation({group:name});
      return;
    }
    case "hours-form": {
      const days = fields.getAll("days");
      if (!days.length) throw new Error("Pilih sekurang-kurangnya satu hari persekolahan.");
      data.period = Number(fields.get("period"));
      data.days = days.map(day => {
        try {
          return {day:Number(day), ...readSchoolDay(form, day)};
        } catch (error) {
          const picker = form.elements["hours-day"];
          picker.value = day;
          picker.dispatchEvent(new Event("change"));
          picker.focus();
          throw error;
        }
      });
      await saveData(data, "Waktu sekolah disimpan.");
      return;
    }
    case "search-form":
      $("#search-results").textContent = "Mencari sumber awam…";
      try {
        const result = await api("discover","POST",formValues);
        listResponse(result);
      } catch (error) {
        if ($("#search-results")) $("#search-results").textContent = error.message;
        throw error;
      }
      return;
    case "ask-form": {
      const answer = $("#answer");
      answer.textContent = "AI sedang menyediakan jawapan…";
      try {
        const result = await api("assistant","POST",{question:fields.get("question")});
        answer.textContent = result.answer;
      } catch (error) {
        answer.textContent = error.message;
        throw error;
      }
      return;
    }
    case "move-form": {
      const lessons = structuredClone(state.space.lessons);
      const index = Number(form.dataset.index), selected = lessons[index];
      const [day,start,end] = fields.get("destination").split(",").map(Number);
      if (selected.day === day && selected.start === start) {
        modal.close();
        return;
      }
      const swap = lessons.find(entry => entry.day === day && entry.start === start &&
        data.assignments[entry.assignment].group === data.assignments[selected.assignment].group);
      if (swap) Object.assign(swap, {day:selected.day,start:selected.start,end:selected.end});
      Object.assign(selected, {day,start,end});
      await api("draft","PUT",{lessons,revision:state.space.revision});
      await load();
      modal.close();
      message("Waktu disimpan.");
      return;
    }
  }
}

async function generateSchedule(guided = false, partial = false) {
  const status = $(guided ? "#setup-generation" : "#generation");
  status.innerHTML = '<div class="status-box">Menjana draf jadual…</div>';
  const payload = {revision:state.space.revision};
  if (guided) Object.assign(payload, {confirmed:true, allow_partial:partial});
  try {
    const result = await api(guided ? "setup/generate" : "generate","POST",payload);
    if (result.status !== "ready") {
      if (guided) state.generationStatus = result;
      status.innerHTML = setupGenerationFeedback(result,!guided);
    } else {
      state.generationStatus = null;
      await load();
      if (guided) switchTo("timetable");
      message(partial ? "Draf awal dijana daripada agihan yang disimpan." : "Draf dijana. Semak jadual sebelum diterbitkan.");
    }
  } catch (error) {
    status.textContent = error.message;
    throw error;
  }
}

document.addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target;
  const alert = $("[data-access-error], [data-hours-error], [data-form-error]", form) ||
    (modal.contains(form) ? $("[data-dialog-error]",modal) : null);
  action(event.submitter, () => submit(form, event.submitter), alert);
});

document.addEventListener("input", event => {
  const form = event.target.form;
  if (form?.id === "relief-form") {
    if (event.target.name === "relief-search") {
      const query = normalizeLabel(event.target.value);
      for (const choice of all('[name="absent"]',form)) {
        const label = choice.closest("label");
        label.hidden = !choice.checked && !normalizeLabel(label.textContent).includes(query);
      }
    } else {
      $("[data-relief-results]",form).textContent = "";
    }
    return;
  }
  if (!form || !assistedAllocationForms.has(form.id) || event.target.matches("select")) return;
  if (form.id === "setup-bulk") {
    const panel = $("[data-allocation-preview]",form);
    panel.hidden = true;
    panel.innerHTML = "";
    allocationPreviews.delete(form);
    clearTimeout(allocationPreviewTimers.get(form));
    allocationPreviewTimers.set(form,setTimeout(() => {
      if (form.isConnected) refreshAllocationPreview(form);
    },200));
  } else {
    refreshAllocationPreview(form);
  }
});

document.addEventListener("change", event => {
  const form = event.target.form;
  if (form?.id === "allocation-suggestions") updateSuggestionForm(form,event);
  if (event.target.name === "archive-group") {
    const archive = event.target.closest("[data-archive-version]");
    $("a",archive).href = pdfLink(archive.dataset.archiveVersion,event.target.value);
  }
  if (event.target.matches("[data-record-choice]")) updateRecordChoice(event.target);
  if (form && assistedAllocationForms.has(form.id) && event.target.matches("select")) refreshAllocationPreview(form);
  if (form?.id === "setup-staff-review") {
    const choices = all('[name="staff-choice"]',form);
    const selectAll = form.elements["select-staff"];
    if (event.target === selectAll) {
      for (const choice of choices) choice.checked = selectAll.checked;
    }
    const count = choices.filter(choice => choice.checked).length;
    selectAll.checked = count === choices.length;
    selectAll.indeterminate = count > 0 && count < choices.length;
    $('button[type="submit"]',form).disabled = count === 0;
  }
  if (event.target.name === "active-group") {
    state.group = event.target.value;
    render();
    $('[name="active-group"]')?.focus();
  }
  if (event.target.name === "class-agenda-day") {
    state.classAgendaDay = Number(event.target.value);
    for (const day of all("[data-class-day]",event.target.closest(".class-agenda"))) {
      day.toggleAttribute("data-active-day",day.dataset.classDay === event.target.value);
    }
  }
  if (event.target.name === "template") {
    state.template = event.target.value;
    render();
    $('input[name="template"]:checked')?.focus();
  }
  if (event.target.name === "programme" && event.target.form?.id === "curriculum-search") {
    const programme = state.space.programmes.find(item => item.key === event.target.value);
    const levels = event.target.form.elements.level;
    levels.replaceChildren(...programme.levels.map(level => new Option(level,level)));
    event.target.form.elements.variant.placeholder = curriculumVariant(programme.key);
    event.target.form.querySelector("[data-kafa-state]").hidden = programme.key !== "kafa";
  }
});

document.addEventListener("click", event => {
  const timetableTools = $(".timetable-tools[open]",content);
  const timetableAction = event.target.closest(".timetable-tool-list button");
  if (timetableTools && (timetableAction || !timetableTools.contains(event.target))) {
    timetableTools.open = false;
    if (timetableAction) $("summary",timetableTools).focus({preventScroll:true});
  }
  const source = event.target.closest("[data-source]");
  if (source) {
    const field = $('#school-form [name="source"]');
    field.value = source.dataset.source;
    field.focus();
    message("Sumber dipilih. Simpan profil untuk mengesahkan pilihan.");
    return;
  }
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const [command,arg] = target.dataset.action.split(":");
  action(target, async () => {
    if (await teacherAction(command, arg)) return;
    switch (command) {
      case "go": {
        const currentPage = state.page;
        if ((arg === "teacher" || arg === "my-teacher") && (!await fetchTeacher(undefined,arg) || state.page !== currentPage)) return;
        switchTo(arg);
        content.focus({preventScroll:true});
        return;
      }
      case "demo-teacher": {
        const currentPage = state.page;
        const teacher = state.demo && state.space.data.teachers[Number(arg)];
        if (teacher && await fetchTeacher(teacher.id || teacher.name,"teacher") && state.page === currentPage) {
          switchTo("teacher");
          content.focus({preventScroll:true});
        }
        return;
      }
      case "tab":
        state.tab = arg;
        switchTo("records");
        content.querySelector('[data-action="tab:' + arg + '"]').focus();
        return;
      case "close": modal.close(); return;
      case "scan": openDocumentScan(arg); return;
      case "scan-select": {
        const rows = all('[name="scan-choice"]',target.form);
        const checked = rows.some(item=>!item.checked);
        for (const item of rows) item.checked = checked;
        target.textContent = checked ? "Nyahpilih semua baris" : "Pilih semua baris";
        return;
      }
      case "scan-add": {
        const list = $(".scan-rows",target.form);
        if (list.children.length >= 100) throw new Error("Simpan baris yang telah disemak dahulu sebelum mengimbas bahagian seterusnya.");
        list.insertAdjacentHTML("beforeend",scanRow(target.form.dataset.kind,{},list.children.length));
        $("input",list.lastElementChild).focus();
        return;
      }
      case "register": showAccess("register", true); return;
      case "signin": showAccess("signin", true); return;
      case "activate": showAccess("teacher", true); return;
      case "replace-invitation": teacherInvite = ""; showAccess("teacher", true); return;
      case "login": location.assign(url("./")); return;
      case "logout":
        await api("logout","POST",{});
        history.replaceState(null, "", url("./"));
        await load(false);
        $("#access-heading").focus();
        return;
      case "toggle-password": {
        const field = $("#access-password");
        const visible = field.type === "password";
        field.type = visible ? "text" : "password";
        target.setAttribute("aria-pressed", String(visible));
        target.textContent = visible ? "Sembunyi" : "Tunjuk";
        return;
      }
      case "edit-record": recordDialog(Number(arg)); return;
      case "remove-record": {
        const data = state.space.data;
        const mentor = state.tab === "teachers" && data.groups.some(group => group.mentor === data.teachers[Number(arg)].name);
        requestDelete("Agihan yang merujuk kepada rekod ini perlu dibuang dahulu." +
          (mentor ? " Pilihan Guru kelas untuk guru ini akan dikosongkan." : ""), "record", arg);
        return;
      }
      case "delete-record": {
        const data = structuredClone(state.space.data);
        data[state.tab].splice(Number(arg),1);
        await saveData(data);
        return;
      }
      case "hours": hoursDialog(); return;
      case "capacity-advice": await getCapacityAdvice(target); return;
      case "staffing-merges": await showStaffingMerges(target); return;
      case "capacity-fit": {
        const form = target.form;
        form.elements.count.value = arg;
        refreshAllocationPreview(form);
        form.elements.count.focus();
        return;
      }
      case "capacity-teacher": {
        const form = target.form;
        const teacher = form.elements.teacher;
        const name = state.space.data.teachers[Number(arg)].name;
        teacher.value = form.id === "setup-allocation" ? storedRecordPrefix + name : name;
        if (form.id === "setup-allocation") updateRecordChoice(teacher);
        refreshAllocationPreview(form);
        teacher.focus();
        return;
      }
      case "setup-step": showSetupStep(arg); return;
      case "setup-teachers-search": await lookupStaff(); return;
      case "setup-fill": fillSetupAllocation(); return;
      case "allocate-teacher": fillSetupAllocation({teacher:state.teacher.teacher.name}); return;
      case "setup-class": fillSetupAllocation({group:state.space.setup.unassigned_classes[Number(arg)]}); return;
      case "setup-gap": fillSetupAllocation(state.space.setup.curriculum_gaps[Number(arg)]); return;
      case "setup-curriculum": {
        const item = state.space.data.curriculum[Number(arg)];
        const gap = state.space.setup.curriculum_gaps.find(gap => gap.group === item.group && gap.subject === item.subject);
        fillSetupAllocation(gap || item);
        return;
      }
      case "assignment": assignmentDialog(Number(arg)); return;
      case "assign-many": crossClassDialog(); return;
      case "cross-class-add": {
        const rows = $("#cross-class-rows");
        if (rows.children.length >= 30) throw new Error("Simpan 30 baris ini sebelum menambah agihan lain.");
        rows.insertAdjacentHTML("beforeend",crossClassRow(state.space.data));
        refreshAllocationPreview(target.form);
        $('[name="group"]',rows.lastElementChild).focus();
        return;
      }
      case "cross-class-remove": {
        const row = target.closest(".cross-class-row");
        if ($("#cross-class-rows").children.length === 1) throw new Error("Kekalkan sekurang-kurangnya satu baris agihan.");
        row.remove();
        refreshAllocationPreview($("#cross-class-form"));
        return;
      }
      case "remove-assignment": requestDelete("Agihan ini akan dikeluarkan daripada penjanaan seterusnya.", "assignment", arg); return;
      case "delete-assignment": {
        const data = structuredClone(state.space.data);
        data.assignments.splice(Number(arg),1);
        await saveData(data);
        return;
      }
      case "curr-remove":
        requestDelete("Rujukan silibus ini akan dikeluarkan daripada semakan kelas.", "curriculum", arg);
        return;
      case "delete-curriculum": {
        const data = structuredClone(state.space.data);
        data.curriculum.splice(Number(arg),1);
        await saveData(data,"Rujukan silibus dibuang.");
        return;
      }
      case "relief": reliefDialog(); return;
      case "relief-teacher": reliefDialog(state.teacher?.teacher.id); return;
      case "generate": await generateSchedule(); return;
      case "move": moveDialog(Number(arg)); return;
      case "publish":
        dialog("Terbitkan jadual?", '<p>' + (state.space.setup.ready ? "Simpan salinan tetap jadual dan butiran kelas sebagai versi rasmi." :
          "Versi ini hanya merangkumi agihan yang dimasukkan dalam draf. Masih ada kelas atau subjek yang perlu dilengkapkan.") + '</p><div class="actions">' +
          button("Sahkan terbitan", "confirm-publish") + button("Batal", "close", "secondary") + '</div>');
        return;
      case "confirm-publish": {
        const result = await api("publish","POST",{revision:state.space.revision});
        await load();
        modal.close();
        message("Versi " + result.number + " diterbitkan.");
        return;
      }
      case "version": {
        const {groups} = await api("timetable/versions/" + arg);
        const group = groups.includes(state.group) ? state.group : groups[0];
        dialog("Eksport versi " + esc(arg), '<div class="stack" data-archive-version="' + esc(arg) + '">' +
          select("archive-group","Kelas dalam versi ini",groups,group) +
          '<div><a class="button" href="' + esc(pdfLink(arg,group)) + '">↓ Muat turun PDF A3</a></div></div>');
        return;
      }
      case "studio-group": state.tab = "groups"; recordDialog(state.space.data.groups.findIndex(g => g.name === state.group)); return;
    }
  });
});

menu.addEventListener("click", () => setDrawer(true));
$("#close-menu").addEventListener("click", () => setDrawer(false,true));
drawerBackdrop.addEventListener("click", () => setDrawer(false,true));
mobileLayout.addEventListener("change", () => setDrawer(false));
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const tools = $(".timetable-tools[open]",content);
  if (tools && tools.contains(document.activeElement)) {
    tools.open = false;
    $("summary",tools).focus();
  } else if (sidebar.classList.contains("open")) setDrawer(false,true);
});

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  $("#install").hidden = false;
});
$("#install").addEventListener("click", async () => {
  if (installPrompt) await installPrompt.prompt();
  installPrompt = null;
  $("#install").hidden = true;
});
if ("serviceWorker" in navigator) navigator.serviceWorker.register(url("./sw.js")).catch(() => {});
function teacherPath(path, id) {
  return id ? path + "?teacher_id=" + encodeURIComponent(id) : path;
}

function teacherEditTarget(id) {
  return state.page === "teacher" && state.me?.role === "admin" ? id : undefined;
}

async function fetchTeacher(id, page = state.page) {
  const request = ++teacherRequest;
  const space = state.space;
  const data = space.data;
  const personal = page === "my-teacher" || state.me?.role === "teacher";
  let info, selected;
  try {
    if (personal) {
      info = await api("teacher");
    } else {
      const target = id || state.teacherId || state.me?.teacher_id;
      const teacher = data.teachers.find(t => (t.id || t.name) === target) || data.teachers[0];
      selected = teacher?.id || teacher?.name;
      if (teacher && state.demo) {
        const lessons = space.lessons.map(l => ({...l,...data.assignments[l.assignment]})).filter(l => l.teacher === teacher.name);
        info = {...data,teacher,lessons,version:1};
      } else if (teacher) {
        info = await api(teacherPath("teacher",selected));
      }
    }
  } catch (error) {
    if (request !== teacherRequest || space !== state.space) return false;
    const picker = $('[name="active-teacher"]');
    if (picker && state.teacherId) picker.value = state.teacherId;
    throw error;
  }
  if (request !== teacherRequest || space !== state.space) return false;
  if (!personal) state.teacherId = selected;
  state.teacher = info || null;
  return true;
}

function demoTeacherPortrait(name) {
  const asset = demoPortraits.get(name);
  return asset ? '<img class="demo-portrait" alt="" src="' + esc(url("./" + asset)) + '">' : "";
}

function teacherHeader(info, shared = false) {
  const name = info.teacher.name;
  const initials = name.trim().split(/\s+/).slice(0,2).map(s => Array.from(s)[0]).join("");
  const target = teacherEditTarget(info.teacher.id);
  const photoPath = url("./api/" + teacherPath("teacher/photo",target)) + (target ? "&" : "?") + "v=" + (state.photoVersion || 0);
  const photo = !shared && info.photo ? '<img alt="" src="' + esc(photoPath) + '">' :
    (state.demo && !shared ? demoTeacherPortrait(name) : "") || esc(initials);
  return '<header class="teacher-identity"><div class="teacher-portrait" aria-hidden="true">' + photo +
    '</div><div><div class="eyebrow">' + (state.page === "my-teacher" ? "Jadual Saya" : "Jadual mengajar") + '</div><h1>' + esc(name) + '</h1><p>' +
    esc(info.school) + ' · ' + esc(info.year) + '</p></div></header>';
}

function teacherSchedule(info) {
  const days = info.days.map(d => typeof d === "number" ? d : d.day).sort((a,b) => a-b);
  const version = info.version == null ? "Menunggu terbitan sekolah" : state.demo && !publicView ? "Jadual contoh" : "Versi " + info.version;
  const total = info.lessons.length;
  const weekday = new Intl.DateTimeFormat("en-US", {weekday:"short", timeZone:"Asia/Kuala_Lumpur"}).format(new Date());
  const today = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].indexOf(weekday);
  const showToday = !state.demo || publicView;
  const profile = info.teacher.id || info.teacher.name;
  const selection = state.teacherDay;
  const selected = selection?.profile === profile && selection.page === state.page && days.includes(Number(selection.day)) ? selection.day : "";
  const heading = '<div><h2>Jadual mingguan</h2><p>' + esc(version) +
    (total ? ' · ' + total + ' waktu mengajar' : '') + '</p></div>';
  if (info.version == null || !total) {
    const empty = info.version == null ? "Slot mengajar akan dipaparkan selepas jadual diterbitkan." : "Guru ini belum mempunyai slot dalam jadual terbitan.";
    return '<section class="card teacher-week"><div class="card-head">' + heading + '</div><p class="empty-state">' + empty + '</p></section>';
  }
  const filter = '<label class="teacher-day-filter">Paparan hari<select data-teacher-day-filter><option value="">Semua hari</option>' +
    days.map(d => '<option value="' + d + '"' + (String(d) === selected ? ' selected' : '') + '>' + esc(dayNames[d]) +
      (showToday && d === today ? ' (hari ini)' : '') + '</option>').join("") + '</select></label>';
  const indexed = info.lessons.map((lesson,index) => ({lesson,index}));
  return '<section class="card teacher-week"><div class="card-head">' + heading + filter + '</div>' + days.map(d => {
    const lessons = indexed.filter(({lesson}) => lesson.day === d).sort((a,b) => a.lesson.start-b.lesson.start);
    const rows = lessons.map(({lesson,index}) => '<button type="button" class="teacher-lesson" data-action="teacher-slot:' + index + '">' +
      '<span class="lesson-time">' + esc(clock(lesson.start)) + '–' + esc(clock(lesson.end)) + '</span><span class="lesson-description"><strong>' +
      esc(lesson.subject) + '</strong><small>' + esc(lesson.group) + (lesson.room ? ' · ' + esc(lesson.room) : '') +
      '</small></span><span class="lesson-indicator">' + (lesson.note ? 'Lihat nota' : 'Butiran') + ' <b aria-hidden="true">›</b></span></button>').join("");
    return '<section class="teacher-day" data-teacher-day="' + d + '"' + (selected && selected !== String(d) ? ' hidden' : '') + '><h3>' + esc(dayNames[d]) +
      (showToday && d === today ? '<small>Hari ini</small>' : '') + '</h3><div>' + (rows || '<p class="teacher-free">Tiada waktu mengajar</p>') + '</div></section>';
  }).join("") + '</section>';
}

document.addEventListener("change", event => {
  if (!event.target.matches("[data-teacher-day-filter]")) return;
  const selected = event.target.value;
  const teacher = state.teacher.teacher;
  state.teacherDay = {profile:teacher.id || teacher.name,page:state.page,day:selected};
  event.target.closest(".teacher-week").querySelectorAll("[data-teacher-day]").forEach(day => {
    day.hidden = selected !== "" && day.dataset.teacherDay !== selected;
  });
});

function teacherAllocationSummary(info, admin) {
  const allocated = info.allocated_periods;
  const note = !allocated ? (admin ? "Tetapkan waktu dengan memilih guru ini dalam agihan kelas dan subjek." :
    "Waktu anda akan dipaparkan di sini selepas pentadbir menyimpan agihan.") :
    (info.version == null || allocated !== info.lessons.length) ? (admin ?
      "Jana draf dan terbitkan jadual untuk memasukkan agihan semasa ke dalam jadual guru." :
      "Slot mengajar akan dikemas kini selepas pentadbir menerbitkan jadual.") : "";
  return '<section class="card pad stack teacher-allocation"><h2>Waktu mengajar seminggu</h2><div class="teacher-allocation-totals">' +
    '<div><small>Agihan semasa</small><strong>' + (allocated ? allocated + " waktu" : "Belum diagihkan") + '</strong></div>' +
    '<div><small>Jadual terbitan</small><strong>' + (info.version == null ? "Belum diterbitkan" :
      info.lessons.length ? info.lessons.length + " waktu" : "Tiada slot") + '</strong></div></div>' +
    (note ? '<p class="muted">' + note + '</p>' : "") +
    (admin ? '<div class="actions">' + button("Agih waktu guru ini","allocate-teacher") +
      button("Semak guru ganti","relief-teacher","secondary") +
      (allocated ? button("Buka jadual waktu","go:timetable","secondary") : "") + '</div>' : "") + '</section>';
}

function teacherAccountSettings(info) {
  if (state.me?.role !== "admin") return "";
  const heading = '<section class="card pad stack"><h2>Akses akaun guru</h2>';
  if (!info.account) return heading + '<p class="muted">Guru perlu aktifkan akaun melalui jemputan dahulu.</p>' +
    '<div>' + button("Jemput guru", "teacher-invite", "secondary") + '</div></section>';
  if (!state.me.can_manage_access) return "";
  const label = info.admin_access ? "Pentadbir sekolah" : "Guru";
  return heading + '<div class="actions"><span class="badge' + (info.admin_access ? ' ready' : '') + '">' + label + '</span>' +
    button(info.admin_access ? "Tarik balik akses pentadbir" : "Beri akses pentadbir", "teacher-admin-access", "secondary") +
    '</div></section>';
}

function teacherPage(data) {
  const info = state.teacher;
  const schoolView = state.page === "teacher";
  const personal = !schoolView || state.demo;
  const picker = schoolView && data.teachers.length ? '<div class="teacher-picker">' +
    select("active-teacher", "Pilih guru", data.teachers.map(t => [t.id || t.name,t.name]),state.teacherId) + '</div>' : "";
  if (!info) return intro("Jadual guru", "Tambah rekod guru untuk menyediakan profil dan jadual mengajar.") +
    (!state.demo ? button("Buka rekod guru", "go:records") : "");
  const controls = state.demo ? '' : '<aside class="stack teacher-settings"><section class="card pad stack"><h2>Foto profil</h2><p class="muted">Foto dipaparkan dalam ruang guru sahaja.</p>' +
    '<form class="form" id="teacher-photo"><label>Pilih imej (hingga 1 MB)<input type="file" name="photo" accept="image/png,image/jpeg,image/webp" required></label><div class="actions"><button class="button secondary">Simpan foto</button>' +
    (info.photo ? button("Buang foto", "teacher-remove-photo", "secondary") : '') + '</div></form></section>' +
    '<section class="card pad stack"><h2>Kongsi jadual</h2><p class="muted">Sesiapa yang mempunyai pautan boleh melihat jadual terbitan terkini guru ini selama 30 hari.</p><div class="actions">' +
    (info.share ? button("Ganti pautan", "teacher-replace", "secondary") + button("Batalkan pautan", "teacher-revoke", "secondary") :
      (info.lessons.length ? button("Cipta pautan", "teacher-create") : '<p class="muted">Terbitkan jadual yang mengandungi waktu mengajar guru ini untuk berkongsi.</p>')) + '</div></section></aside>';
  const totals = !state.demo && Number.isInteger(info.allocated_periods) ? teacherAllocationSummary(info,schoolView) : "";
  const schedule = personal ? personalSchedule(info) : teacherSchedule(info);
  const main = schoolView ? teacherAccountSettings(info) + totals + schedule : schedule + totals;
  return '<div' + (personal ? ' class="personal-teacher-page"' : '') + '>' + picker + teacherHeader(info) +
    '<div class="' + (controls ? 'teacher-layout' : '') + '"><div class="stack">' + main + '</div>' + controls + '</div></div>';
}

function showTeacherLink(token, sharing, expiry) {
  const link = new URL(url(sharing ? "./kongsi/" : "./"), location.origin);
  link.hash = new URLSearchParams({[sharing ? "jadual" : "guru"]:token}).toString();
  const until = expiry ? new Intl.DateTimeFormat("ms-MY", {dateStyle:"long", timeZone:"Asia/Kuala_Lumpur"}).format(Number(expiry)*1000) : "";
  dialog(sharing ? "Pautan jadual guru" : "Pautan jemputan guru",
    '<p>' + (sharing ? 'Kongsi pautan baca sahaja ini dengan penerima.' : 'Hantar pautan sekali guna ini kepada guru yang dijemput.') +
    (until ? ' Sah hingga ' + esc(until) + '.' : '') + '</p><label>Pautan<input id="teacher-link" readonly value="' +
    esc(link.href) + '"></label><div class="actions">' + button("Salin pautan", "teacher-copy") + button("Tutup", "close", "secondary") + '</div>');
}

async function teacherAction(command, arg) {
  if (!command.startsWith("teacher-")) return false;
  const id = state.teacher?.teacher.id;
  const target = teacherEditTarget(id);
  switch (command) {
    case "teacher-personal":
      changePersonalSchedule(arg);
      break;
    case "teacher-slot": {
      const info = state.teacher;
      const index = Number(arg);
      const lesson = info.lessons[index];
      if (!lesson) return true;
      const details = '<dl class="lesson-details">' +
        [["Hari",dayNames[lesson.day]],["Waktu",clock(lesson.start) + "–" + clock(lesson.end)],["Kelas",lesson.group],["Bilik",lesson.room || "Belum ditetapkan"]]
        .map(([label,value]) => '<div><dt>' + label + '</dt><dd>' + esc(value) + '</dd></div>').join("") + '</dl>';
      const editable = !publicView && !state.demo;
      dialog(esc(lesson.subject), details + (editable ?
        '<form class="form" id="teacher-note" data-index="' + index + '" data-version="' + Number(info.version) + '" data-teacher="' + esc(info.teacher.id) + '">' +
        '<label>Nota untuk murid<textarea name="note" rows="5" maxlength="1500" aria-describedby="note-help">' + esc(lesson.note || "") +
        '</textarea></label><p class="muted" id="note-help">Selepas disimpan, nota boleh dibaca oleh sesiapa yang mempunyai pautan jadual aktif. Kosongkan nota dan simpan untuk memadamkannya.</p>' +
        '<div class="actions"><button class="button">Simpan nota</button>' + button("Tutup", "close", "secondary") + '</div></form>' :
        '<section class="lesson-note"><h3>Nota untuk murid</h3><p>' + esc(lesson.note || "Tiada nota daripada guru untuk waktu ini.") + '</p></section>' +
        button("Tutup", "close", "secondary")));
      break;
    }
    case "teacher-remove-photo":
      dialog("Buang foto profil?", '<div class="actions">' + button("Buang foto", "teacher-confirm-remove") + button("Kembali", "close", "secondary") + '</div>');
      break;
    case "teacher-confirm-remove":
      await api(teacherPath("teacher/photo",target), "DELETE");
      await fetchTeacher(id);
      render();
      modal.close();
      message("Foto profil dibuang.");
      break;
    case "teacher-copy": {
      const field = $("#teacher-link");
      field.select();
      try { await navigator.clipboard.writeText(field.value); message("Pautan disalin."); }
      catch { message("Pautan dipilih. Gunakan fungsi salin pada peranti anda."); }
      break;
    }
    case "teacher-replace":
    case "teacher-revoke": {
      const replace = command === "teacher-replace";
      dialog(replace ? "Ganti pautan jadual?" : "Batalkan pautan jadual?", '<p>Penerima tidak lagi boleh membuka pautan semasa.</p><div class="actions">' +
        button(replace ? "Ganti pautan" : "Batalkan pautan", replace ? "teacher-create" : "teacher-delete") + button("Kembali", "close", "secondary") + '</div>');
      break;
    }
    case "teacher-create": {
      const result = await api("teacher/share", "POST", target ? {teacher_id:target} : {});
      await fetchTeacher(id);
      render();
      showTeacherLink(result.token, true, result.expiry);
      break;
    }
    case "teacher-delete":
      await api(teacherPath("teacher/share",target), "DELETE");
      await fetchTeacher(id);
      render();
      modal.close();
      message("Pautan jadual dibatalkan.");
      break;
    case "teacher-invite":
      dialog("Jemput " + esc(state.teacher.teacher.name), '<form id="teacher-invitation" class="form">' +
        input("email","E-mel guru","","type=email required maxlength=160") + '<div><button class="button">Cipta jemputan</button></div></form>');
      break;
    case "teacher-admin-access": {
      const enabled = !state.teacher.admin_access;
      const name = '<strong>' + esc(state.teacher.teacher.name) + '</strong>';
      const title = enabled ? "Beri akses pentadbir" : "Tarik balik akses pentadbir";
      const description = enabled ? " boleh mengurus rekod sekolah, menjana dan menerbitkan jadual dengan akaun sedia ada." :
        " akan kembali ke akses guru dan masih boleh mengurus jadual, nota dan foto sendiri.";
      dialog(title, '<form class="form" id="teacher-admin-access" data-teacher="' + esc(id) + '" data-enabled="' + enabled + '">' +
        '<p>' + name + description + '</p><div class="actions"><button class="button">' + title + '</button>' +
        button("Batal", "close", "secondary") + '</div></form>');
      break;
    }
  }
  return true;
}

async function teacherSubmit(form, fields) {
  const id = state.teacher?.teacher.id;
  switch (form.id) {
    case "teacher-note": {
      const lesson = state.teacher.lessons[Number(form.dataset.index)];
      await api(teacherPath("teacher/note",teacherEditTarget(form.dataset.teacher)), "PUT", {
        version:Number(form.dataset.version), day:lesson.day, start:lesson.start, note:String(fields.get("note")).trim()
      });
      await fetchTeacher(form.dataset.teacher);
      render();
      modal.close();
      message("Nota untuk murid disimpan.");
      break;
    }
    case "teacher-register":
      await api("teacher/register", "POST", {code:teacherInvite || invitationCode(fields.get("invitation")),
        email:fields.get("email"), password:fields.get("password")});
      teacherInvite = "";
      await load();
      content.focus();
      break;
    case "teacher-invitation": {
      const result = await api("teacher/invite", "POST", {teacher_id:id,email:fields.get("email")});
      showTeacherLink(result.token, false, result.expiry);
      break;
    }
    case "teacher-admin-access": {
      const enabled = form.dataset.enabled === "true";
      await api("teacher/admin-access", "PUT", {teacher_id:form.dataset.teacher,enabled});
      if (await fetchTeacher(form.dataset.teacher)) render();
      modal.close();
      $('[data-action="teacher-admin-access"]')?.focus({preventScroll:true});
      message(enabled ? "Akses pentadbir diberikan kepada guru." : "Akses pentadbir guru ditarik balik.");
      break;
    }
    case "teacher-photo": {
      const file = fields.get("photo");
      if (!file?.size || file.size > 1000000) throw new Error("Pilih imej hingga 1 MB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const chunks = [];
      for (let i=0; i<bytes.length; i+=16384) chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
      await api(teacherPath("teacher/photo",teacherEditTarget(id)), "PUT", {image:btoa(chunks.join(""))});
      state.photoVersion = Date.now();
      await fetchTeacher(id);
      render();
      message("Foto profil disimpan.");
      break;
    }
    default: return false;
  }
  return true;
}

document.addEventListener("change", event => {
  if (event.target.name === "active-teacher") action(null, async () => {
    if (!await fetchTeacher(event.target.value) || state.page !== "teacher") return;
    render();
    $('[name="active-teacher"]')?.focus();
  });
});

async function start() {
  if (publicView) {
    document.body.classList.remove("access-view");
    document.body.classList.add("public-view");
    $(".topbar").hidden = false;
    menu.hidden = true;
    $(".breadcrumb span").textContent = "JadualCikgu";
    $("#breadcrumb").textContent = "Jadual guru";
    $("#mode").innerHTML = '<span class="badge">Paparan dikongsi</span>';
    try {
      if (!sharedToken) throw new Error();
      const info = await api("shared", "GET", undefined, {"X-Jadual-Share":sharedToken});
      state.teacher = info;
      content.innerHTML = teacherHeader(info, true) + teacherSchedule(info);
    } catch {
      content.innerHTML = '<section class="card pad"><h1>Jadual tidak dapat dibuka</h1><p>Semak sambungan dan pautan anda. Jika pautan telah tamat atau dibatalkan, minta pautan baharu daripada guru.</p></section>';
    }
    return;
  }
  if (teacherInvite) {
    showAccess("teacher");
    return;
  }
  await load();
}
start().catch(() => {
  showAccess(invite ? "register" : "signin");
  message("Ruang kerja tidak dapat dimuatkan. Semak sambungan internet dan cuba lagi.", true);
});
