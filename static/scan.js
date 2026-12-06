"use strict";

const scanTitles = {teachers:"Imbas senarai guru",curriculum:"Imbas silibus",timetable:"Imbas jadual sedia ada"};

function openDocumentScan(kind) {
  const tip = {teachers:"Ambil gambar senarai yang menunjukkan nama guru.",
    curriculum:"Pastikan tajuk lajur, nama subjek, angka dan unit masa kelihatan.",
    timetable:"Pilih gambar untuk satu kelas dan pastikan tajuk hari serta petak jadual kelihatan."}[kind];
  dialog(scanTitles[kind], '<form class="form" id="document-scan" data-kind="' + kind + '"><p>' + tip + '</p>' +
    '<div class="scan-choices"><label class="button secondary">' + icon("camera") + 'Ambil gambar<input type="file" name="scan-camera" accept="image/*" capture="environment"></label>' +
    '<label class="button secondary">' + icon("photo") + 'Pilih dari galeri<input type="file" name="scan-gallery" accept="image/*"></label></div>' +
    '<p id="scan-file-status" class="muted" role="status">Imbasan bermula selepas gambar dipilih.</p>' +
    '<div class="actions" data-scan-retry hidden><button class="button secondary">Cuba semula</button></div></form>');
}

async function encodeDocumentPhoto(file) {
  if (file.size > 25_000_000) throw new Error("Pilih gambar di bawah 25 MB.");
  const objectURL = URL.createObjectURL(file);
  const picture = new Image();
  try {
    await new Promise((resolve,reject) => {
      picture.onload = resolve;
      picture.onerror = reject;
      picture.src = objectURL;
    });
  } catch {
    throw new Error("Format gambar ini tidak dapat dibuka pada peranti anda. Cuba gambar JPG, PNG, WebP atau tangkap layar.");
  } finally {
    URL.revokeObjectURL(objectURL);
  }
  const canvas = document.createElement("canvas");
  const ratio = Math.min(1,1950/Math.max(picture.naturalWidth,picture.naturalHeight));
  canvas.width = Math.max(1,Math.round(picture.naturalWidth*ratio));
  canvas.height = Math.max(1,Math.round(picture.naturalHeight*ratio));
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(picture,0,0,canvas.width,canvas.height);
  for (const quality of [.9,.8,.7,.6,.5]) {
    const encoded = canvas.toDataURL("image/jpeg",quality).split(",")[1];
    if (encoded && encoded.length <= 1333332) return encoded;
  }
  throw new Error("Gambar masih terlalu besar. Cuba potong bahagian yang hendak diimbas.");
}

function scanRow(kind, row, index) {
  const data = state.space.data;
  const field = (name,label,value = "",attributes = "maxlength=100") => input("scan-"+name+"-"+index,label,value,attributes);
  const record = (name,label,values,value) => '<div class="record-choice">' +
    recordChoice("scan-"+name+"-"+index,label,values,value,false) + '</div>';
  let controls;
  if (kind === "teachers") {
    controls = field("name","Nama guru",row.name);
  } else {
    controls = record("subject","Subjek",data.subjects,row.subject);
    if (kind === "curriculum") {
      controls += field("amount","Peruntukan",row.amount ?? "","type=number step=any") +
        select("scan-unit-"+index,"Unit masa",Object.entries(unitLabels),row.unit,"Unit belum diketahui") +
        '<label class="check"><input type="checkbox" name="scan-minimum" value="' + index + '"> Semak sebagai minimum mingguan</label>';
    } else {
      controls += record("teacher","Guru",data.teachers.map(teacher=>teacher.name),row.teacher) +
        field("count","Waktu seminggu",row.count,"type=number step=any") +
        field("room","Bilik (pilihan)",row.room);
    }
  }
  return '<li class="scan-row"><label class="check"><input type="checkbox" name="scan-choice" value="' +
    index + '"> Pilih baris ' + (index+1) + '</label><div class="fields">' + controls + '</div>' +
    (row.snippet ? '<small class="muted">Dibaca: ' + esc(row.snippet) + '</small>' : "") + '</li>';
}

function reviewDocumentScan(kind, result, image) {
  const data = state.space.data;
  const classChoice = data.groups.length === 1 ? data.groups[0].name : "";
  const programmes = state.space.programmes;
  const programme = programmes.find(item=>item.key===state.curriculumQuery?.programme) || programmes[0];
  const list = result.rows.length ? result.rows : [{}];
  dialog("Semak imbasan", '<form id="document-review" class="form" data-kind="' + kind + '">' +
    '<p>' + (kind === "timetable" ? "Semak bilangan sesi, subjek dan guru sebelum simpan sebagai agihan. Jana draf untuk susun hari dan masa." :
      "Betulkan bacaan jika perlu dan tandakan baris yang mahu disimpan.") + '</p>' +
    (result.rows.length === 0 ? '<p class="status-box">Tiada baris dapat dipadankan. Semak teks bacaan atau cuba gambar yang lebih jelas.</p>' : "") +
    (result.truncated ? '<p class="status-box">100 baris pertama dipaparkan. Imbas gambar yang dipotong untuk bahagian selebihnya.</p>' : "") +
    (kind !== "teachers" ? '<div class="fields"><div class="record-choice">' +
      recordChoice("scan-group","Kelas sasaran",data.groups.map(group=>group.name),classChoice) + '</div>' +
      (kind === "curriculum" ? select("scan-programme","Program",programmes.map(item=>[item.key,item.label]),programme.key) +
       select("scan-level","Tahap",programme.levels) : "") + '</div>' : "") +
    '<details class="setup-sources"><summary>Lihat gambar dan teks bacaan</summary>' +
    '<img class="scan-preview" src="data:image/jpeg;base64,' + esc(image) + '" alt="Gambar yang diimbas">' +
    '<label>Teks bacaan<textarea rows="6" dir="auto" readonly>' + esc(result.text) + '</textarea></label></details>' +
    '<div class="actions">' + button("Pilih semua baris","scan-select","secondary") +
    button("Tambah baris","scan-add","secondary") + '</div>' +
    '<ul class="scan-rows">' + list.map((row,index)=>scanRow(kind,row,index)).join("") + '</ul>' +
    (kind === "teachers" ? "" : '<label class="check"><input type="checkbox" name="scan-replace"> Kemas kini rekod ' +
      (kind === "curriculum" ? "silibus" : "agihan") + ' yang sepadan dengan baris dipilih</label>') +
    '<div class="actions"><button class="button">Simpan baris dipilih</button>' +
    button("Imbas gambar lain","scan:"+kind,"secondary") + '</div></form>');
  modal.scrollTop = 0;
  const heading = $("#dialog-heading",modal);
  heading.tabIndex = -1;
  heading.focus({preventScroll:true});
}

async function readDocumentUpload(form, fields) {
  if (form.dataset.reading) return;
  const file = [fields.get("scan-camera"),fields.get("scan-gallery")].find(item=>item?.size);
  if (!file) throw new Error("Ambil gambar atau pilih gambar dari galeri dahulu.");
  const status = $("#scan-file-status",form);
  const retry = $("[data-scan-retry]",form);
  const pickers = all('input[type="file"]',form);
  form.dataset.reading = "true";
  retry.hidden = true;
  for (const picker of pickers) picker.disabled = true;
  status.textContent = "Sedang membaca gambar…";
  try {
    const image = await encodeDocumentPhoto(file);
    const kind = form.dataset.kind;
    const result = await api("setup/scan","POST",{kind,image});
    if (form.isConnected && modal.open) reviewDocumentScan(kind,result,image);
  } catch (error) {
    retry.hidden = false;
    throw error;
  } finally {
    delete form.dataset.reading;
    for (const picker of pickers) picker.disabled = false;
    status.textContent = file.name;
  }
}

function saveScannedCurriculum(data, fields, rows, group, replace) {
  const programme = state.space.programmes.find(item=>item.key===fields.get("scan-programme"));
  const level = fields.get("scan-level");
  if (!programme?.levels.includes(level)) throw new Error("Pilih program dan tahap silibus.");
  const minima = new Set(fields.getAll("scan-minimum"));
  const entries = new Map(data.curriculum.map(item=>[JSON.stringify([item.group,item.subject]),item]));
  const seen = new Set();
  for (const index of rows) {
    const label = selectedRecord(fields,"scan-subject-"+index);
    const amount = Number(fields.get("scan-amount-"+index)) || null;
    const unit = fields.get("scan-unit-"+index) || null;
    if (!label) throw new Error("Isi nama subjek pada baris " + (Number(index)+1) + ".");
    if (amount !== null && (!Number.isInteger(amount) || amount < 1 || amount > 10000)) {
      throw new Error("Peruntukan " + label + " mesti antara 1 hingga 10,000.");
    }
    if (Boolean(amount) !== Boolean(unit)) throw new Error("Isi kedua-dua jumlah dan unit masa untuk " + label + ", atau kosongkan kedua-duanya.");
    if (minima.has(index) && !unit?.endsWith("/minggu")) throw new Error("Minimum mingguan memerlukan unit mingguan untuk " + label + ".");
    const subject = listRecord(data.subjects,label,name=>name);
    const key = JSON.stringify([group,subject]);
    if (seen.has(key)) throw new Error("Subjek " + subject + " dipilih lebih daripada sekali.");
    if (entries.has(key) && !replace) throw new Error("Silibus " + subject + " sudah tersimpan. Pilih kemas kini untuk menggantikannya.");
    seen.add(key);
    entries.set(key,{group,subject,programme:programme.label,level,year:data.year,amount,unit,
      source:{kind:"scan",title:"Imbasan dokumen sekolah"},check_weekly:minima.has(index)});
  }
  data.curriculum = [...entries.values()];
}

function saveScannedAllocations(data, fields, rows, group, replace) {
  const keyFor = item => JSON.stringify([item.group,item.subject,item.teacher,item.room]);
  const prior = new Map(data.assignments.map(item=>[keyFor(item),item.count]));
  const seen = new Set();
  const affected = [];
  for (const index of rows) {
    const subject = selectedRecord(fields,"scan-subject-"+index);
    const teacher = selectedRecord(fields,"scan-teacher-"+index);
    const room = String(fields.get("scan-room-"+index) || "").trim();
    const count = Number(fields.get("scan-count-"+index));
    if (!subject || !teacher || !Number.isInteger(count) || count < 1 || count > 50) {
      throw new Error("Isi subjek, guru dan 1 hingga 50 waktu bagi baris " + (Number(index)+1) + ".");
    }
    const added = mergeAllocation(data,{group,subject,teacher,count,room});
    const key = keyFor(added);
    if (seen.has(key)) throw new Error("Agihan " + subject + " bagi " + teacher + " muncul lebih daripada sekali. Gabungkan jumlah waktunya.");
    if (prior.has(key) && prior.get(key) !== count && !replace) {
      throw new Error("Agihan " + subject + " bagi " + teacher + " sudah tersimpan. Pilih kemas kini untuk menggantikan jumlah waktu.");
    }
    seen.add(key);
    affected.push(added);
  }
  const excess = capacityRows(data.assignments,affected).find(item=>item.excess);
  if (excess) throw new Error(excess.kind + " " + excess.name + " melebihi kapasiti sebanyak " + excess.excess + " waktu. Laraskan agihan sebelum simpan.");
}

async function saveDocumentReview(form, fields) {
  const rows = fields.getAll("scan-choice");
  if (!rows.length) throw new Error("Pilih sekurang-kurangnya satu baris selepas semakan.");
  const kind = form.dataset.kind;
  const data = structuredClone(state.space.data);
  if (kind === "teachers") {
    const names = rows.map(index=>String(fields.get("scan-name-"+index) || "").trim());
    if (names.some(name=>!name)) throw new Error("Isi nama bagi setiap guru yang dipilih.");
    const added = addTeachers(data,names);
    await saveData(data,added + " nama guru disimpan daripada imbasan.");
    return;
  }
  const label = selectedRecord(fields,"scan-group");
  if (!label) throw new Error("Pilih atau tambah kelas sasaran.");
  const group = listRecord(data.groups,label,name=>({name}));
  const replace = fields.has("scan-replace");
  if (kind === "curriculum") saveScannedCurriculum(data,fields,rows,group,replace);
  else saveScannedAllocations(data,fields,rows,group,replace);
  await saveData(data,rows.length + (kind === "curriculum" ? " subjek silibus disimpan daripada imbasan." : " agihan disimpan daripada imbasan."));
}

document.addEventListener("change",event=>{
  const target = event.target;
  const form = target.form;
  if (form?.id === "document-scan" && target.type === "file" && target.files.length) {
    form.elements[target.name === "scan-camera" ? "scan-gallery" : "scan-camera"].value = "";
    form.requestSubmit();
  }
  if (form?.id === "document-review" && target.name === "scan-programme") {
    const programme = state.space.programmes.find(item=>item.key===target.value);
    form.elements["scan-level"].replaceChildren(...programme.levels.map(level=>new Option(level,level)));
  }
});
