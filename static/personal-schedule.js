"use strict";

const malaysiaClock = new Intl.DateTimeFormat("en-GB", {
  timeZone:"Asia/Kuala_Lumpur",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
});
const scheduleDateLabel = new Intl.DateTimeFormat("ms-MY", {timeZone:"UTC",day:"numeric",month:"long"});
const personalDayNames = ["Isn","Sel","Rab","Kha","Jum","Sab","Ahd"];
const scheduleDayMs = 86400000;

function personalScheduleModel(info) {
  const days = [...info.days].sort((a,b) => a.day-b.day).map(item => ({day:item.day,lessons:[]}));
  info.lessons.forEach((lesson,index) => {
    days.find(item => item.day === lesson.day)?.lessons.push({lesson,index});
  });
  for (const day of days) day.lessons.sort((a,b) => a.lesson.start-b.lesson.start);
  const parts = Object.fromEntries(malaysiaClock.formatToParts(new Date()).map(part => [part.type,part.value]));
  const dayStamp = state.demo ? Date.UTC(2026,11,7) : Date.UTC(+parts.year,+parts.month-1,+parts.day);
  const today = (new Date(dayStamp).getUTCDay()+6)%7;
  const todayLessons = days.find(item => item.day === today)?.lessons || [];
  const demoLesson = todayLessons[1]?.lesson || todayLessons[0]?.lesson;
  const minuteNow = state.demo ? (demoLesson ? demoLesson.start+Math.floor((demoLesson.end-demoLesson.start)/2) : 0) : +parts.hour*60 + +parts.minute;
  const nextDay = days.find(item => item.day >= today) || days[0];
  const weekStart = dayStamp + ((nextDay && nextDay.day < today ? 7 : 0)-today)*scheduleDayMs;
  for (const day of days) day.date = new Date(weekStart + day.day*scheduleDayMs);
  const current = todayLessons.find(({lesson}) => lesson.start <= minuteNow && minuteNow < lesson.end);
  const next = todayLessons.find(({lesson}) => lesson.start > minuteNow);
  return {days,dayStamp,today,minuteNow,nextDay,current,next,hasLessonsToday:todayLessons.length > 0};
}

function personalNow(model) {
  const {current,next,minuteNow,hasLessonsToday} = model;
  const item = current || next;
  const kicker = current ? "Sekarang" : next ? "Seterusnya" : "Hari ini";
  const label = hasLessonsToday ? "Selesai untuk hari ini" : "Tiada kelas hari ini";
  const startsOrEnds = item ? (current ? "Tamat " + clock(item.lesson.end) : "Mula " + clock(item.lesson.start)) : "";
  return '<div class="personal-now-kicker"><span>' + kicker + '</span><time data-personal-clock>' + clock(minuteNow) + '</time></div>' +
    '<h2>' + esc(item?.lesson.subject || label) + '</h2>' + (item ? '<p>' + esc(item.lesson.group) +
    (item.lesson.room ? ' · ' + esc(item.lesson.room) : '') + '</p><div class="personal-now-footer"><span>' + startsOrEnds + '</span>' +
    button("Ke waktu kini <span aria-hidden=\"true\">↓</span>","teacher-personal:now","personal-jump") + '</div>' : "");
}

function personalPanelKey(model) {
  return model.current ? "current-" + model.current.index : model.next ? "next-" + model.next.index : "done";
}

function personalAgenda(model,view) {
  const {days,dayStamp,current} = model;
  const selected = days.find(item => item.day === view?.day) || model.nextDay;
  const week = view?.week === true;
  const heading = week ? scheduleDateLabel.formatRange(days[0].date,days.at(-1).date) :
    dayNames[selected.day] + ", " + scheduleDateLabel.format(selected.date);
  const mode = (label,command,pressed) => '<button type="button" aria-pressed="' + pressed +
    '" data-action="teacher-personal:' + command + '">' + label + '</button>';
  const dayButtons = week ? "" : '<div class="personal-days" role="group" aria-label="Pilih hari">' + days.map(item =>
    '<button type="button" data-action="teacher-personal:' + item.day + '" aria-pressed="' + (selected.day === item.day) + '"' +
    ' aria-label="' + esc(dayNames[item.day] + ", " + scheduleDateLabel.format(item.date)) + '"' +
    (item.date.getTime() === dayStamp ? ' aria-current="date"' : '') + '><span>' + personalDayNames[item.day] + '</span><strong>' +
    item.date.getUTCDate() + '</strong></button>').join("") + '</div>';
  const rows = week ? days.map(item => '<button type="button" class="personal-week-row" data-action="teacher-personal:' + item.day + '">' +
    '<strong>' + dayNames[item.day] + '</strong><span>' + (item.lessons.length ? item.lessons.length + ' waktu · mula ' +
      clock(item.lessons[0].lesson.start) : 'Tiada waktu mengajar') + '</span><span aria-hidden="true">›</span></button>').join("") :
    selected.lessons.map(({lesson,index}) => '<button type="button" class="personal-slot" data-action="teacher-slot:' + index + '"' +
      ' data-personal-slot="' + index + '"' + (current?.index === index ? ' data-current' : '') + '><span class="personal-slot-time"><strong>' +
      clock(lesson.start) + '</strong><span>' + clock(lesson.end) + '</span></span><span class="personal-slot-description">' +
      '<small class="personal-slot-live"' + (current?.index === index ? '' : ' hidden') + '>Sedang berlangsung</small><strong>' + esc(lesson.subject) +
      '</strong><span>' + esc(lesson.group) + (lesson.room ? ' · ' + esc(lesson.room) : '') + '</span></span><span class="personal-slot-action">' +
      (lesson.note ? 'Lihat nota' : 'Butiran') + ' <b aria-hidden="true">›</b></span></button>').join("");
  return '<div class="personal-agenda-head"><h2>' + esc(heading) + '</h2><div class="personal-modes" role="group" aria-label="Jenis paparan">' +
    mode("Hari","day",!week) + mode("Minggu","week",week) + '</div></div>' + dayButtons +
    (rows || '<p class="empty-state">Tiada waktu mengajar pada hari ini.</p>');
}

function personalSchedule(info, model = personalScheduleModel(info)) {
  if (info.version == null || !model.days.length) {
    return '<section class="card pad"><h2>Jadual mingguan</h2><p class="muted">Slot mengajar akan dipaparkan selepas jadual diterbitkan.</p></section>';
  }
  const profile = info.teacher.id || info.teacher.name;
  const view = state.personalScheduleView?.profile === profile ? state.personalScheduleView : null;
  return '<section class="personal-schedule" data-stamp="' + model.dayStamp + '"><section class="personal-now" aria-label="Status kelas hari ini" data-signal="' +
    personalPanelKey(model) + '">' + personalNow(model) + '</section><section class="personal-agenda" aria-label="Jadual mengajar">' +
    personalAgenda(model,view) + '</section></section>';
}

function changePersonalSchedule(arg) {
  const panel = $(".personal-schedule",content);
  if (!panel) return;
  const info = state.teacher;
  const model = personalScheduleModel(info);
  const profile = info.teacher.id || info.teacher.name;
  const previous = state.personalScheduleView?.profile === profile ? state.personalScheduleView.day : null;
  const view = {profile,week:arg === "week",day:previous};
  if (arg === "now") view.day = model.today;
  else if (/^[0-6]$/.test(arg)) view.day = Number(arg);
  state.personalScheduleView = view;
  panel.outerHTML = personalSchedule(info,model);
  const item = model.current || model.next;
  const action = arg === "now" && item ? "teacher-slot:" + item.index : "teacher-personal:" + (arg === "now" ? "day" : arg);
  const target = $('[data-action="' + action + '"]',content);
  target?.focus({preventScroll:true});
  if (arg === "now") target?.scrollIntoView({block:"nearest"});
}

function refreshPersonalSchedule() {
  const panel = $(".personal-schedule",content);
  if (!panel || !state.teacher || state.demo || document.hidden) return;
  const model = personalScheduleModel(state.teacher);
  if (panel.dataset.stamp !== String(model.dayStamp)) {
    panel.outerHTML = personalSchedule(state.teacher,model);
    return;
  }
  const status = $(".personal-now",panel);
  const key = personalPanelKey(model);
  if (status.dataset.signal !== key) {
    status.dataset.signal = key;
    status.innerHTML = personalNow(model);
  } else {
    $("[data-personal-clock]",status).textContent = clock(model.minuteNow);
  }
  for (const row of all("[data-personal-slot]",panel)) {
    const active = Number(row.dataset.personalSlot) === model.current?.index;
    row.toggleAttribute("data-current",active);
    $(".personal-slot-live",row).hidden = !active;
  }
}

window.addEventListener("load", () => {
  setInterval(refreshPersonalSchedule,15000);
  document.addEventListener("visibilitychange",refreshPersonalSchedule);
}, {once:true});
