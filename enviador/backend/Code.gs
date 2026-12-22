/**
 * Enviador de Criativos Grivalle - backend (Google Apps Script)
 * Zero AI in the loop: this script receives the video, files it in Drive,
 * and writes ONE line per submission to the uploads_log sheet.
 * Muse later reads only those lines and updates the Grivalle CRM with
 * drive_link + social_link.
 */

var CONFIG = {
  ROOT_FOLDER_ID: '1wvf1PlDrABeAY82DVzjWc89yJ41wM6QR', // Enviador de Criativos Grivalle
  SHEET_ID: '1fa330Ajlv0CSNHbPpW8UCuius4IdOhrEJhd10qOdko0', // uploads_log - Enviador de Criativos
  SHEET_TAB: 'Sheet1',
  MAX_FILE_MB: 45 // Apps Script in-memory assembly limit; page warns the creator
};

function doGet(e) {
  var t = HtmlService.createTemplateFromFile('Index');
  t.creatorCode = (e && e.parameter && e.parameter.c) ? String(e.parameter.c) : '';
  return t.evaluate()
    .setTitle('Enviador de Criativos Grivalle')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function detectPlatform(url) {
  if (!url) return 'RAW';
  if (url.indexOf('tiktok.com') > -1) return 'TikTok';
  if (url.indexOf('shopee') > -1) return 'Shopee';
  if (url.indexOf('instagram.com') > -1) return 'Instagram';
  if (url.indexOf('youtube.com') > -1 || url.indexOf('youtu.be') > -1) return 'YouTube';
  return 'Outro';
}

function monthFolder_() {
  var root = DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID);
  var name = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM');
  var it = root.getFoldersByName(name);
  return it.hasNext() ? it.next() : root.createFolder(name);
}

function startUpload(meta) {
  if (!meta || !meta.fileName) throw new Error('Arquivo invalido.');
  // COMPULSORY: WhatsApp is the creator ID. No number, no submission.
  if (!meta.whatsapp || String(meta.whatsapp).replace(/\D/g, '').length < 10) {
    throw new Error('WhatsApp obrigatorio: informe seu numero com DDD.');
  }
  if (meta.fileSize > CONFIG.MAX_FILE_MB * 1024 * 1024) {
    throw new Error('Video maior que ' + CONFIG.MAX_FILE_MB + ' MB. Exporte em qualidade menor e tente de novo.');
  }
  var id = meta.uploadId || Utilities.getUuid();
  var props = PropertiesService.getScriptProperties();
  props.setProperty('up_' + id, JSON.stringify(meta));
  return id;
}

function uploadChunk(uploadId, index, base64Data) {
  var folder = DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID);
  var tmpName = '_tmp_' + uploadId + '_' + ('0000' + index).slice(-4);
  var bytes = Utilities.base64Decode(base64Data);
  folder.createFile(Utilities.newBlob(bytes, 'application/octet-stream', tmpName));
  return true;
}

function finishUpload(uploadId) {
  var props = PropertiesService.getScriptProperties();
  var meta = JSON.parse(props.getProperty('up_' + uploadId) || '{}');
  var root = DriveApp.getFolderById(CONFIG.ROOT_FOLDER_ID);

  // Collect chunks in order
  var chunks = [];
  var files = root.getFiles();
  while (files.hasNext()) {
    var f = files.next();
    if (f.getName().indexOf('_tmp_' + uploadId + '_') === 0) chunks.push(f);
  }
  chunks.sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; });
  if (!chunks.length) throw new Error('Nenhum pedaco do video foi recebido.');

  var all = [];
  chunks.forEach(function (f) {
    var b = f.getBlob().getBytes();
    for (var i = 0; i < b.length; i++) all.push(b[i]);
  });

  var safeName = (meta.fileName || 'video.mp4').replace(/[^\w.\-]+/g, '_');
  var wid = (meta.whatsapp || '').replace(/\D/g, '');
  var prefix = (wid ? wid + '_' : '') +
    (meta.handle ? meta.handle.replace('@', '') + '_' : '') +
    (meta.product || '').replace(/\s+/g, '') + '_';
  var finalName = prefix + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd') + '_' + safeName;

  var folder = monthFolder_();
  var file = folder.createFile(Utilities.newBlob(all, meta.mimeType || 'video/mp4', finalName));

  chunks.forEach(function (f) { f.setTrashed(true); });
  props.deleteProperty('up_' + uploadId);

  var driveLink = file.getUrl();
  var platform = detectPlatform(meta.socialLink);
  var sheet = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(CONFIG.SHEET_TAB);
  sheet.appendRow([
    new Date().toISOString(),
    (meta.whatsapp || '').replace(/\D/g, ''),
    meta.creatorName || '',
    meta.product || '',
    platform,
    meta.socialLink || '',
    file.getId(),
    driveLink,
    finalName,
    'NEW'
  ]);

  return { driveLink: driveLink, fileName: finalName, platform: platform };
}

// HTTP API for the GitHub Pages version of the page (fetch, form-encoded).
// Apps Script sends no CORS headers, so the page calls this with mode:'no-cors'
// and treats a completed sequence as sent; the log sheet is the source of truth.
function doPost(e) {
  var p = (e && e.parameter) || {};
  var out;
  try {
    if (p.action === 'start') out = { ok: true, uploadId: startUpload(JSON.parse(p.meta)) };
    else if (p.action === 'chunk') { uploadChunk(p.uploadId, Number(p.index), p.data); out = { ok: true }; }
    else if (p.action === 'finish') out = { ok: true, result: finishUpload(p.uploadId) };
    else out = { ok: false, error: 'unknown action' };
  } catch (err) { out = { ok: false, error: String(err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
