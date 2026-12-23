'use strict';
/* Grivalle Creator Platform · app.js
   Sem build. Supabase JS v2 via CDN, config em config.js.
   Login: WhatsApp vira email sintetico wa_<digitos>@creators.grivalle.app
   para usar o Auth do Supabase sem pagar SMS. Ver README. */

var CONSENT_TEXT = 'Autorizo a Grivalle a publicar estes vídeos em collab comigo no Instagram da marca.';
var ENVIADOR_URL = 'https://1lmedia.github.io/grivalle-creator-center/enviador/';

var cfg = window.GRIVALLE_CONFIG || {};
var sb = null;
var me = null;        // linha da criadora em creators
var myScore = 0;

function $(id) { return document.getElementById(id); }
function digits(v) { return (v || '').replace(/\D/g, ''); }
/* Numero canonico: sempre com 55 na frente. Ela pode digitar
   "11 99999-9999" ou "55 11 99999-9999", a conta e a mesma. */
function normalizeWa(v) {
  var d = digits(v);
  if (d.length === 10 || d.length === 11) return '55' + d;
  return d;
}
function waEmail(whats) { return 'wa_' + normalizeWa(whats) + '@creators.grivalle.app'; }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function money(v) {
  return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}
function dateBR(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function setStatus(id, text, isErr) {
  var el = $(id);
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('err', !!isErr);
}

function show(view) {
  ['view-setup', 'view-login', 'view-signup', 'view-onboarding', 'view-pending', 'view-home', 'view-enviar',
   'view-amostra', 'view-cursos', 'view-campanhas', 'view-dados'].forEach(function (id) {
    var el = $(id);
    if (el) el.classList.toggle('on', id === view);
  });
  document.querySelectorAll('nav.tabbar button').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-nav') === view.replace('view-', ''));
  });
  window.scrollTo(0, 0);
}

function go(view) {
  show(view);
  if (view === 'view-home') loadHome();
  if (view === 'view-amostra') loadSamples();
  if (view === 'view-cursos') loadCourses();
  if (view === 'view-campanhas') loadCatalog();
  if (view === 'view-dados') fillProfile();
}

/* ============================================================
   Auth
============================================================ */
async function signUp() {
  var name = $('suName').value.trim();
  var whats = normalizeWa($('suWhats').value);
  var tiktok = $('suTiktok').value.trim();
  var pass = $('suPass').value;
  var pass2 = $('suPass2').value;
  if (whats.length < 12) { setStatus('signupStatus', 'Falta seu WhatsApp com DDD. É ele que identifica você.', true); return; }
  if (pass.length < 6) { setStatus('signupStatus', 'Sua senha precisa de pelo menos 6 caracteres.', true); return; }
  if (pass !== pass2) { setStatus('signupStatus', 'As senhas não conferem. Digita a mesma senha nos dois campos.', true); return; }
  var btn = $('signupBtn'); btn.disabled = true;
  setStatus('signupStatus', 'Criando sua conta...');
  var res = await sb.auth.signUp({
    email: waEmail(whats),
    password: pass,
    options: { data: { whatsapp: whats, name: name, tiktok_handle: tiktok } }
  });
  btn.disabled = false;
  if (res.error) { setStatus('signupStatus', friendlyAuthError(res.error), true); return; }
  if (!res.data.session) {
    setStatus('signupStatus', 'Conta criada. Agora toque em Entrar e use seu WhatsApp e sua senha.');
    show('view-login');
    $('loginWhats').value = whats;
    return;
  }
  await afterLogin();
}

async function logIn() {
  var whats = normalizeWa($('loginWhats').value);
  var pass = $('loginPass').value;
  if (whats.length < 12) { setStatus('loginStatus', 'Falta seu WhatsApp com DDD.', true); return; }
  var btn = $('loginBtn'); btn.disabled = true;
  setStatus('loginStatus', 'Entrando...');
  var res = await sb.auth.signInWithPassword({ email: waEmail(whats), password: pass });
  btn.disabled = false;
  if (res.error) { setStatus('loginStatus', 'WhatsApp ou senha não conferem. Confere e tenta de novo.', true); return; }
  setStatus('loginStatus', '');
  await afterLogin();
}

function friendlyAuthError(e) {
  var m = (e && e.message) || '';
  if (m.indexOf('already registered') > -1) return 'Esse WhatsApp já tem conta. Toque em Entrar.';
  if (m.indexOf('Password') > -1) return 'Senha muito curta. Use pelo menos 6 caracteres.';
  return 'Algo deu errado. Confere sua internet e tenta de novo.';
}

async function afterLogin() {
  var userRes = await sb.auth.getUser();
  var user = userRes.data.user;
  if (!user) { show('view-login'); return; }
  var res = await sb.from('creators').select('*').eq('id', user.id).maybeSingle();
  if (res.error) { show('view-login'); setStatus('loginStatus', 'Erro ao carregar seu cadastro. Tenta de novo.', true); return; }
  me = res.data;
  if (!me) {
    // Trigger de cadastro nao rodou (conta antiga). Cria a linha aqui.
    var meta = user.user_metadata || {};
    var ins = await sb.from('creators').insert({
      id: user.id,
      whatsapp: normalizeWa(meta.whatsapp || ''),
      name: meta.name || null,
      tiktok_handle: meta.tiktok_handle || null
    }).select().single();
    if (ins.error) { show('view-login'); setStatus('loginStatus', 'Erro ao criar seu cadastro. Avisa a equipe no WhatsApp.', true); return; }
    me = ins.data;
  }
  if (me.status !== 'ATIVO') {
    // Gate: sem status ATIVO nenhuma tela do app abre.
    // Quem ainda nao fez o onboarding, faz agora. Quem ja fez,
    // ve a tela de aguardando ativacao.
    $('appShell').classList.add('hidden');
    if (!me.onboarding_completed_at) { showOnboarding(); return; }
    showPending();
    return;
  }
  $('appShell').classList.remove('hidden');
  go('view-home');
}

function showPending() {
  var first = (me.name || 'criadora').split(' ')[0];
  $('pendingName').textContent = first;
  // NOVO ve a tela padrao. PAUSADO e PERDIDO veem a linha extra
  // pedindo para falar com a equipe no WhatsApp.
  $('pendingExtra').classList.toggle('hidden', me.status === 'NOVO');
  show('view-pending');
}

async function logOut() {
  await sb.auth.signOut();
  me = null;
  $('appShell').classList.add('hidden');
  show('view-login');
}

/* ============================================================
   Inicio
============================================================ */
async function loadHome() {
  if (!me) return;
  renderAvatars();
  loadProgress();
  loadStreak();
  loadDailyLoop();
  var first = (me.name || 'criadora').split(' ')[0];
  $('homeHello').textContent = 'Oi, ' + first + '!';

  var now = new Date();
  var monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);

  var scoreRes = await sb.from('creator_score').select('score').eq('creator_id', me.id).maybeSingle();
  myScore = scoreRes.data ? Number(scoreRes.data.score) : 0;
  $('stScore').textContent = myScore;

  var salesRes = await sb.from('sales_daily').select('gmv, units').eq('creator_id', me.id).gte('sale_date', monthStart);
  var gmv = 0, units = 0;
  (salesRes.data || []).forEach(function (r) { gmv += Number(r.gmv || 0); units += Number(r.units || 0); });
  $('stSales').textContent = money(gmv);
  $('stUnits').textContent = units;

  var lastRes = await sb.from('submissions').select('created_at')
    .eq('creator_id', me.id).eq('kind', 'LINK')
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  $('stLastPost').textContent = lastRes.data ? dateBR(lastRes.data.created_at) : 'Ainda nada';

  // Proxima missao: primeiro passo que falta, nessa ordem.
  var mission = null;
  if (!me.ship_city || !me.ship_cep) {
    mission = { text: 'Complete seu endereço em Meus Dados. É ele que a gente usa para mandar sua amostra.', view: 'view-dados', btn: 'Completar meus dados' };
  } else {
    var smRes = await sb.from('sample_requests').select('id').eq('creator_id', me.id).limit(1);
    if (!smRes.data || !smRes.data.length) {
      mission = { text: 'Peça sua amostra para começar a gravar com o produto na mão.', view: 'view-amostra', btn: 'Pedir minha amostra' };
    } else if (!lastRes.data) {
      mission = { text: 'Grave seu primeiro vídeo, poste e mande o link aqui em Enviar.', view: 'view-enviar', btn: 'Enviar meu link' };
    } else {
      var prRes = await sb.from('lesson_progress').select('lesson_id').eq('creator_id', me.id);
      var lsRes = await sb.from('lessons').select('id');
      var done = (prRes.data || []).length, total = (lsRes.data || []).length;
      if (total > 0 && done < total) {
        mission = { text: 'Continue suas aulas em Cursos. Falta pouco para fechar tudo.', view: 'view-cursos', btn: 'Ver minhas aulas' };
      } else {
        mission = { text: 'Tudo em dia. Continue postando e mandando seus links por aqui.', view: 'view-enviar', btn: 'Enviar links de hoje' };
      }
    }
  }
  $('missionText').textContent = mission.text;
  var mb = $('missionBtn');
  mb.textContent = mission.btn;
  mb.onclick = function () { go(mission.view); };
}

/* ============================================================
   Enviar · links em massa (mesma logica do Enviador)
============================================================ */
var parsedLinks = [];

function extractLinks(text) {
  var found = (text || '').match(/https?:\/\/[^\s,;]+|(?:tiktok\.com|instagram\.com|shopee\.[a-z.]+|youtube\.com|youtu\.be)\/[^\s,;]*/gi) || [];
  var seen = {}, out = [];
  found.forEach(function (u) {
    u = u.replace(/[).\]]+$/, '');
    if (u.indexOf('http') !== 0) u = 'https://' + u;
    var key = u.toLowerCase();
    if (!seen[key]) { seen[key] = true; out.push(u); }
  });
  return out;
}

function platformOf(u) {
  if (u.indexOf('tiktok.com') > -1) return 'TikTok';
  if (u.indexOf('shopee') > -1) return 'Shopee';
  if (u.indexOf('instagram.com') > -1) return 'Instagram';
  if (u.indexOf('youtu') > -1) return 'YouTube';
  return 'Link';
}

function renderLinkPreview() {
  var box = $('linkPreview');
  var count = $('linkCount');
  box.innerHTML = '';
  count.textContent = parsedLinks.length
    ? parsedLinks.length + (parsedLinks.length === 1 ? ' link pronto pra enviar' : ' links prontos pra enviar')
    : '';
  parsedLinks.forEach(function (u, i) {
    var row = document.createElement('div');
    row.className = 'linkRow';
    row.innerHTML = '<span class="plat"></span><span class="url"></span><button type="button" class="x">×</button>';
    row.querySelector('.plat').textContent = platformOf(u);
    row.querySelector('.url').textContent = u;
    row.querySelector('.x').addEventListener('click', function () {
      parsedLinks.splice(i, 1);
      $('bulkLinks').value = parsedLinks.join('\n');
      renderLinkPreview();
    });
    box.appendChild(row);
  });
}

async function sendLinks() {
  parsedLinks = extractLinks($('bulkLinks').value);
  renderLinkPreview();
  if (!parsedLinks.length) { setStatus('statusLinks', 'Cola pelo menos um link ali em cima.', true); return; }
  var product = $('bulkProduct').value;
  var consentAt = $('consentLinks').checked ? new Date().toISOString() : null;
  var rows = parsedLinks.map(function (u) {
    return {
      creator_id: me.id, kind: 'LINK', product: product,
      post_url: u, platform: platformOf(u), collab_consent_at: consentAt
    };
  });
  var btn = $('sendLinksBtn'); btn.disabled = true;
  setStatus('statusLinks', 'Enviando seus links...');
  var res = await sb.from('submissions').insert(rows);
  btn.disabled = false;
  if (res.error) { setStatus('statusLinks', 'Algo deu errado no envio. Tenta de novo.', true); return; }
  setStatus('statusLinks', '');
  var ul = $('sentLinksList'); ul.innerHTML = '';
  parsedLinks.forEach(function (l) { var li = document.createElement('li'); li.textContent = l; ul.appendChild(li); });
  $('okLinks').style.display = 'block';
  $('bulkLinks').value = ''; parsedLinks = []; renderLinkPreview();
}

async function sendVideo() {
  var driveUrl = $('videoDriveUrl').value.trim();
  if (!driveUrl) { setStatus('statusVideo', 'Cola o link do Drive do seu vídeo, ou envia o arquivo pela Central de Envios.', true); return; }
  var consentAt = $('consentVideo').checked ? new Date().toISOString() : null;
  var btn = $('sendVideoBtn'); btn.disabled = true;
  var res = await sb.from('submissions').insert({
    creator_id: me.id, kind: 'VIDEO', product: $('videoProduct').value,
    drive_url: driveUrl, collab_consent_at: consentAt
  });
  btn.disabled = false;
  if (res.error) { setStatus('statusVideo', 'Algo deu errado. Tenta de novo.', true); return; }
  setStatus('statusVideo', '');
  $('okVideo').style.display = 'block';
  $('videoDriveUrl').value = '';
}

/* ============================================================
   Amostra
============================================================ */
var SAMPLE_STATUS = {
  PENDING: ['Aguardando aprovação', 'gold'],
  APPROVED: ['Aprovada', 'blue'],
  REJECTED: ['Não aprovada', 'red'],
  SHIPPED: ['Enviada', 'blue'],
  DELIVERED: ['Entregue', 'green']
};
var PRODUCT_NAME = { MAGM7: 'MAG M7', CREATINA: 'Creatina Skin' };

function fillSampleForm() {
  if (!me) return;
  $('smName').value = me.ship_name || me.name || '';
  $('smCep').value = me.ship_cep || '';
  $('smStreet').value = me.ship_street || '';
  $('smNumber').value = me.ship_number || '';
  $('smComplement').value = me.ship_complement || '';
  $('smDistrict').value = me.ship_district || '';
  $('smCity').value = me.ship_city || '';
  $('smState').value = me.ship_state || '';
}

async function requestSample() {
  var btn = $('sampleBtn'); btn.disabled = true;
  setStatus('sampleStatus', 'Enviando seu pedido...');
  var res = await sb.rpc('request_sample', {
    p_product: $('smProduct').value,
    p_kind: $('smKind').value,
    p_recipient_name: $('smName').value.trim() || null,
    p_cep: $('smCep').value.trim() || null,
    p_street: $('smStreet').value.trim() || null,
    p_number: $('smNumber').value.trim() || null,
    p_complement: $('smComplement').value.trim() || null,
    p_district: $('smDistrict').value.trim() || null,
    p_city: $('smCity').value.trim() || null,
    p_state: $('smState').value.trim() || null
  });
  btn.disabled = false;
  if (res.error) {
    // A funcao do banco devolve a regra em portugues na mensagem.
    setStatus('sampleStatus', res.error.message || 'Não deu para pedir agora.', true);
    return;
  }
  setStatus('sampleStatus', 'Pedido enviado. A equipe vai aprovar e você acompanha por aqui.');
  loadSamples();
}

async function loadSamples() {
  if (!me) return;
  fillSampleForm();
  var res = await sb.from('sample_requests').select('*')
    .eq('creator_id', me.id).order('created_at', { ascending: false });
  var box = $('sampleList');
  box.innerHTML = '';
  if (!res.data || !res.data.length) {
    box.innerHTML = '<div class="card"><p>Você ainda não pediu nenhuma amostra.</p></div>';
    return;
  }
  res.data.forEach(function (r) {
    var st = SAMPLE_STATUS[r.status] || [r.status, 'gray'];
    var card = document.createElement('div');
    card.className = 'card';
    var track = r.tracking_code ? '<p>Código de rastreio: <span class="mono">' + esc(r.tracking_code) + '</span></p>' : '';
    var kind = r.kind === 'COLLAB' ? 'Collab do Instagram' : 'Amostra de vendas';
    card.innerHTML =
      '<div class="row"><div class="grow"><h3>' + esc(PRODUCT_NAME[r.product] || r.product) + '</h3>' +
      '<p>' + esc(kind) + ' · pedido em ' + dateBR(r.created_at) + '</p></div>' +
      '<span class="badge ' + st[1] + '">' + esc(st[0]) + '</span></div>' + track;
    box.appendChild(card);
  });
}

/* ============================================================
   Cursos
============================================================ */
async function loadCourses() {
  var box = $('courseList');
  box.innerHTML = '';
  var coursesRes = await sb.from('courses').select('*').eq('active', true).order('position');
  var lessonsRes = await sb.from('lessons').select('*').order('position');
  var progRes = await sb.from('lesson_progress').select('lesson_id').eq('creator_id', me.id);
  var done = {};
  (progRes.data || []).forEach(function (p) { done[p.lesson_id] = true; });
  var lessons = lessonsRes.data || [];

  if (!coursesRes.data || !coursesRes.data.length) {
    box.innerHTML = '<div class="card"><p>Nenhum curso por aqui ainda. Já já tem novidade.</p></div>';
    return;
  }
  coursesRes.data.forEach(function (course) {
    var mine = lessons.filter(function (l) { return l.course_id === course.id; });
    var doneCount = mine.filter(function (l) { return done[l.id]; }).length;
    var pct = mine.length ? Math.round((doneCount / mine.length) * 100) : 0;
    var card = document.createElement('div');
    card.className = 'card';
    var html = '<h3>' + esc(course.title) + '</h3>';
    if (course.description) html += '<p>' + esc(course.description) + '</p>';
    html += '<div class="progress"><div style="width:' + pct + '%"></div></div>';
    html += '<p class="hint">' + doneCount + ' de ' + mine.length + ' aulas feitas</p>';
    card.innerHTML = html;
    mine.forEach(function (lesson) {
      var row = document.createElement('div');
      row.className = 'lesson';
      var video = lesson.video_url ? ' <a href="' + esc(lesson.video_url) + '" target="_blank" rel="noopener" style="color:#35d07f;font-weight:700;">Assistir</a>' : '';
      row.innerHTML =
        '<input type="checkbox"' + (done[lesson.id] ? ' checked' : '') + '>' +
        '<div class="grow"><div class="lt">' + esc(lesson.title) + video + '</div>' +
        (lesson.description ? '<div class="ld">' + esc(lesson.description) + '</div>' : '') +
        (lesson.points ? '<div class="ld">Vale ' + lesson.points + ' pontos</div>' : '') + '</div>';
      row.querySelector('input').addEventListener('change', async function () {
        if (this.checked) {
          await sb.from('lesson_progress').insert({ creator_id: me.id, lesson_id: lesson.id });
        } else {
          await sb.from('lesson_progress').delete().eq('creator_id', me.id).eq('lesson_id', lesson.id);
        }
        loadCourses();
      });
      card.appendChild(row);
    });
    box.appendChild(card);
  });
}

/* ============================================================
   Campanhas e produtos
============================================================ */
async function loadCatalog() {
  var campRes = await sb.from('campaigns').select('*, products(name)').eq('active', true)
    .order('created_at', { ascending: false });
  var cbox = $('campaignList');
  cbox.innerHTML = '';
  if (!campRes.data || !campRes.data.length) {
    cbox.innerHTML = '<div class="card"><p>Nenhuma campanha ativa agora.</p></div>';
  } else {
    campRes.data.forEach(function (c) {
      var card = document.createElement('div');
      card.className = 'card';
      var comm = c.commission_percent ? '<span class="badge gold">' + Number(c.commission_percent) + '% de comissão</span>' : '';
      var prod = c.products && c.products.name ? '<p>' + esc(c.products.name) + '</p>' : '';
      card.innerHTML = '<div class="row"><div class="grow"><h3>' + esc(c.name) + '</h3>' + prod + '</div>' + comm + '</div>' +
        (c.description ? '<p>' + esc(c.description) + '</p>' : '');
      cbox.appendChild(card);
    });
  }

  var prodRes = await sb.from('products').select('*').eq('active', true).order('code');
  var pbox = $('productList');
  pbox.innerHTML = '';
  (prodRes.data || []).forEach(function (p) {
    var card = document.createElement('div');
    card.className = 'card';
    var comm = [];
    if (p.commission_tiktok_percent) comm.push('TikTok Shop: ' + Number(p.commission_tiktok_percent) + '%');
    if (p.commission_shopee_percent) comm.push('Shopee: ' + Number(p.commission_shopee_percent) + '%');
    var link = p.official_page ? '<p><a href="' + esc(p.official_page) + '" target="_blank" rel="noopener" style="color:#35d07f;font-weight:700;">Página oficial do produto</a></p>' : '';
    card.innerHTML = '<h3>' + esc(p.name) + '</h3>' +
      (p.description ? '<p>' + esc(p.description) + '</p>' : '') +
      (p.usage ? '<p>Como usar: ' + esc(p.usage) + '</p>' : '') +
      (comm.length ? '<p>' + esc(comm.join(' · ')) + '</p>' : '') + link;
    pbox.appendChild(card);
  });
}

/* ============================================================
   Meus dados
============================================================ */
function linkVal(links, product, platform) {
  return (links && links[product] && links[product][platform]) || '';
}

function fillProfile() {
  if (!me) return;
  renderAvatars();
  if (myProgress) renderLevel(); else loadProgress();
  $('pfName').value = me.name || '';
  $('pfWhats').value = me.whatsapp || '';
  $('pfTiktok').value = me.tiktok_handle || '';
  $('pfInstagram').value = me.instagram_handle || '';
  $('pfFocusText').textContent = me.product_focus
    ? 'Seu produto principal hoje: ' + (PRODUCT_NAME[me.product_focus] || me.product_focus) + '. Quem define é a equipe Grivalle.'
    : 'Seu produto principal ainda vai ser definido com a equipe Grivalle.';
  $('pfShipName').value = me.ship_name || '';
  $('pfCep').value = me.ship_cep || '';
  $('pfStreet').value = me.ship_street || '';
  $('pfNumber').value = me.ship_number || '';
  $('pfComplement').value = me.ship_complement || '';
  $('pfDistrict').value = me.ship_district || '';
  $('pfCity').value = me.ship_city || '';
  $('pfState').value = me.ship_state || '';
  var links = me.affiliate_links || {};
  $('lkMagTiktok').value = linkVal(links, 'MAGM7', 'tiktok');
  $('lkMagShopee').value = linkVal(links, 'MAGM7', 'shopee');
  $('lkCreaTiktok').value = linkVal(links, 'CREATINA', 'tiktok');
  $('lkCreaShopee').value = linkVal(links, 'CREATINA', 'shopee');
}

async function saveProfile() {
  var links = {
    MAGM7: { tiktok: $('lkMagTiktok').value.trim(), shopee: $('lkMagShopee').value.trim() },
    CREATINA: { tiktok: $('lkCreaTiktok').value.trim(), shopee: $('lkCreaShopee').value.trim() }
  };
  var patch = {
    name: $('pfName').value.trim() || null,
    tiktok_handle: $('pfTiktok').value.trim() || null,
    instagram_handle: $('pfInstagram').value.trim() || null,
    ship_name: $('pfShipName').value.trim() || null,
    ship_cep: $('pfCep').value.trim() || null,
    ship_street: $('pfStreet').value.trim() || null,
    ship_number: $('pfNumber').value.trim() || null,
    ship_complement: $('pfComplement').value.trim() || null,
    ship_district: $('pfDistrict').value.trim() || null,
    ship_city: $('pfCity').value.trim() || null,
    ship_state: $('pfState').value.trim() || null,
    affiliate_links: links
  };
  var btn = $('profileBtn'); btn.disabled = true;
  var res = await sb.from('creators').update(patch).eq('id', me.id).select().single();
  btn.disabled = false;
  if (res.error) { setStatus('profileStatus', 'Não salvou. Tenta de novo.', true); return; }
  me = res.data;
  setStatus('profileStatus', 'Salvo! Seus dados estão atualizados.');
}

/* ============================================================
   Foto de perfil (bucket avatars, pasta = id da criadora)
============================================================ */
function renderAvatars() {
  if (!me) return;
  var initial = (me.name || 'G').trim().charAt(0).toUpperCase() || 'G';
  [['pfAvatar', 'pfAvatarFallback'], ['homeAvatar', 'homeAvatarFallback'], ['obAvatar', 'obAvatarFallback']].forEach(function (pair) {
    var img = $(pair[0]), fb = $(pair[1]);
    if (!img || !fb) return;
    fb.textContent = initial;
    if (me.avatar_url) {
      img.src = me.avatar_url;
      img.classList.remove('hidden');
      fb.classList.add('hidden');
    } else {
      img.classList.add('hidden');
      fb.classList.remove('hidden');
    }
  });
}

async function uploadAvatar(file, statusId) {
  statusId = statusId || 'avatarStatus';
  if (!file) return;
  if (file.type.indexOf('image/') !== 0) { setStatus(statusId, 'Escolhe uma imagem (foto), tá?', true); return; }
  if (file.size > 5 * 1024 * 1024) { setStatus(statusId, 'Foto muito grande. Usa uma de até 5 MB.', true); return; }
  var ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  var path = me.id + '/avatar.' + ext;
  setStatus(statusId, 'Enviando sua foto...');
  var up = await sb.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type });
  if (up.error) { setStatus(statusId, 'Não enviou. Tenta de novo.', true); return; }
  var pub = sb.storage.from('avatars').getPublicUrl(path);
  var url = pub.data.publicUrl + '?v=' + Date.now();
  var res = await sb.from('creators').update({ avatar_url: url }).eq('id', me.id).select().single();
  if (res.error) { setStatus(statusId, 'A foto subiu, mas não salvou no perfil. Avisa a equipe.', true); return; }
  me = res.data;
  renderAvatars();
  setStatus(statusId, 'Pronto! Sua foto nova já está no ar.');
}

/* ============================================================
   Onboarding: qualificacao de quem ainda nao e afiliada
============================================================ */
var obSel = { sold: null, gmv: null, style: null, channel: null };

function showOnboarding() {
  renderAvatars();
  show('view-onboarding');
}

function wireChips() {
  document.querySelectorAll('#view-onboarding .chips').forEach(function (group) {
    var q = group.getAttribute('data-q');
    group.querySelectorAll('.chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        group.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('on'); });
        chip.classList.add('on');
        obSel[q] = chip.getAttribute('data-v');
        if (q === 'sold') {
          var showGmv = obSel.sold === 'SIM';
          $('obGmvWrap').classList.toggle('hidden', !showGmv);
          obSel.gmv = showGmv ? obSel.gmv : 'NUNCA';
          if (showGmv && obSel.gmv === 'NUNCA') obSel.gmv = null;
        }
      });
    });
  });
}

async function submitOnboarding() {
  if (!obSel.sold) { setStatus('obStatus', 'Responde se você já vendeu online, tá?', true); return; }
  if (obSel.sold === 'SIM' && !obSel.gmv) { setStatus('obStatus', 'Conta pra gente quanto você já vendeu no total.', true); return; }
  if (!obSel.style) { setStatus('obStatus', 'Escolhe como você prefere gravar seus vídeos.', true); return; }
  if (!obSel.channel) { setStatus('obStatus', 'Conta como você conheceu a Grivalle.', true); return; }
  var btn = $('obSubmitBtn'); btn.disabled = true;
  setStatus('obStatus', 'Enviando...');
  var res = await sb.from('creators').update({
    sold_online: obSel.sold === 'SIM',
    gmv_range: obSel.gmv,
    content_style: obSel.style,
    discovery_channel: obSel.channel,
    onboarding_completed_at: new Date().toISOString()
  }).eq('id', me.id).select().single();
  btn.disabled = false;
  if (res.error) { setStatus('obStatus', 'Não enviou. Confere sua internet e tenta de novo.', true); return; }
  me = res.data;
  setStatus('obStatus', '');
  showPending();
}

/* ============================================================
   Niveis por GMV aprovado (espelha a view creator_progress)
============================================================ */
var LEVELS = [
  { n: 'Semente', t: 10000, c: '#B08968' },
  { n: 'Broto', t: 25000, c: '#AED581' },
  { n: 'Muda', t: 50000, c: '#66BB6A' },
  { n: 'Raiz', t: 100000, c: '#8D6E63' },
  { n: 'Folha', t: 250000, c: '#2ECC71' },
  { n: 'Flor', t: 500000, c: '#EC407A' },
  { n: 'Cipó', t: 1000000, c: '#9575CD' },
  { n: 'Arbusto', t: 2000000, c: '#26A69A' },
  { n: 'Árvore', t: 5000000, c: '#43A047' },
  { n: 'Bosque', t: 10000000, c: '#00695C' },
  { n: 'Floresta', t: 20000000, c: '#2E7D32' },
  { n: 'Mata', t: 30000000, c: '#FF9800' },
  { n: 'Selva', t: 40000000, c: '#689F38' },
  { n: 'Sequoia', t: 60000000, c: '#C9A227' },
  { n: 'Floresta Ancestral', t: 80000000, c: '#FFD700' },
  { n: 'Força da Natureza', t: 100000000, c: '#FFD700' }
];
var myProgress = null;

/* ============================================================
   Molduras de nivel: SVG gerado por codigo.
   A silhueta cresce com o nivel: broto, raizes, copa, halo.
   Foto sempre livre no meio (raio 44), ornamento fora do anel.
============================================================ */
var FR = { g1: '#2E7D32', g2: '#57B25E', g3: '#8FD07A', wood: '#8D6E63', woodD: '#5D4037', gold: '#C9A227', goldL: '#FFD700' };

function frLeaf(a, dist, s, fill) {
  return '<g transform="translate(60 60) rotate(' + a + ') translate(0 ' + (-dist) + ') scale(' + s + ')">' +
    '<path d="M0,0 C6,-3 9,-9 0,-18 C-9,-9 -6,-3 0,0 Z" fill="' + fill + '"/>' +
    '<path d="M0,-3 L0,-14" stroke="rgba(0,0,0,.28)" stroke-width="1.1" fill="none"/></g>';
}
function frPetal(a, dist, s, fill) {
  return '<g transform="translate(60 60) rotate(' + a + ') translate(0 ' + (-dist) + ') scale(' + s + ')">' +
    '<path d="M0,0 C8,-2 11,-8 0,-15 C-11,-8 -8,-2 0,0 Z" fill="' + fill + '"/></g>';
}
function frArc(from, to, step, dist, s, fills) {
  var out = '', i = 0;
  for (var a = from; a <= to; a += step, i++) out += frLeaf(a, dist, s, fills[i % fills.length]);
  return out;
}
function frRing(r, w, stroke) {
  return '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="' + stroke + '" stroke-width="' + w + '"/>';
}
function frPath(d, stroke, w) {
  return '<path d="' + d + '" fill="none" stroke="' + stroke + '" stroke-width="' + (w || 2.4) + '" stroke-linecap="round"/>';
}
function frRoots(w) {
  return frPath('M42,97 q-9,4 -11,12', FR.wood, w) +
         frPath('M60,103 q0,6 -3,10', FR.wood, w) +
         frPath('M78,97 q9,4 11,12', FR.wood, w);
}
function frTendrils(long) {
  var d1 = long ? 'M13,78 q-9,-20 4,-36' : 'M13,74 q-7,-15 3,-26';
  var d2 = long ? 'M107,78 q9,-20 -4,-36' : 'M107,74 q7,-15 -3,-26';
  return frPath(d1, FR.g2, 2.2) + frPath(d2, FR.g2, 2.2) +
         frLeaf(-96, 50, .55, FR.g2) + frLeaf(96, 50, .55, FR.g1);
}
function frSparkles() {
  return '<path d="M60,0 l2,5 5,2 -5,2 -2,5 -2,-5 -5,-2 5,-2 Z" fill="' + FR.goldL + '"/>' +
         '<circle cx="14" cy="26" r="1.8" fill="#FFE9A8"/><circle cx="106" cy="26" r="1.8" fill="#FFE9A8"/>' +
         '<circle cx="104" cy="88" r="1.5" fill="#FFE9A8"/><circle cx="16" cy="88" r="1.5" fill="#FFE9A8"/>';
}
function frRays() {
  var out = '<g opacity=".65"><animateTransform attributeName="transform" type="rotate" from="0 60 60" to="360 60 60" dur="48s" repeatCount="indefinite"/>';
  for (var a = 0; a < 360; a += 15) {
    out += '<line x1="60" y1="1" x2="60" y2="8" stroke="' + FR.goldL + '" stroke-width="2.4" stroke-linecap="round" transform="rotate(' + a + ' 60 60)"/>';
  }
  return out + '</g>';
}
function frCanopy(step, s, fills, dist) {
  return frArc(-180, 180 - step, step, dist || 48, s, fills);
}

function frameSVG(lvl) {
  if (lvl <= 0) return '<svg viewBox="0 0 120 120">' + frRing(47.5, 2.5, '#3a443a') + '</svg>';
  var C = LEVELS[lvl - 1].c;
  var inner = '';
  if (lvl === 1) {
    inner = frRing(47.5, 3, C) + frLeaf(-16, 48, .7, FR.g2) + frLeaf(16, 48, .7, FR.g1) +
            frPath('M60,105 q0,5 -2,8', FR.wood, 2);
  } else if (lvl === 2) {
    inner = frRing(47.5, 3, C) + frArc(-24, 24, 24, 48, .8, [FR.g2, FR.g3, FR.g1]) +
            frLeaf(-150, 48, .6, FR.g1) + frLeaf(150, 48, .6, FR.g2);
  } else if (lvl === 3) {
    inner = frRing(47.5, 3.5, C) + frArc(-45, 45, 15, 48, .8, [FR.g1, FR.g2, FR.g3]) +
            frLeaf(-100, 48, .55, FR.g2) + frLeaf(100, 48, .55, FR.g2);
  } else if (lvl === 4) {
    inner = frRing(47.5, 4, C) + frArc(-30, 30, 15, 48, .8, [FR.g2, FR.g1]) + frRoots(2.6);
  } else if (lvl === 5) {
    inner = frRing(47.5, 3.5, C) + frArc(-80, 80, 16, 48, .85, [FR.g1, FR.g2, FR.g3]) +
            frLeaf(-140, 48, .6, FR.g1) + frLeaf(140, 48, .6, FR.g1);
  } else if (lvl === 6) {
    inner = frRing(47.5, 3.5, C);
    for (var a = -60; a <= 60; a += 20) inner += frPetal(a, 48, .95, a % 40 === 0 ? '#F48FB1' : '#EC407A');
    inner += frLeaf(-140, 48, .6, FR.g2) + frLeaf(180, 48, .6, FR.g1) + frLeaf(140, 48, .6, FR.g2);
  } else if (lvl === 7) {
    inner = frRing(47.5, 3.5, C) + frArc(-50, 50, 25, 48, .7, [FR.g2, FR.g1]) + frTendrils(false);
  } else if (lvl === 8) {
    inner = frRing(47.5, 4, C) + frCanopy(24, .8, [FR.g1, FR.g2]) + frArc(-168, 168, 24, 43, .5, [FR.g1]);
  } else if (lvl === 9) {
    inner = frRing(47.5, 4, C) + frArc(-85, 85, 14, 48, .9, [FR.g1, FR.g2, FR.g3]) +
            frArc(-70, 70, 18, 54, .65, [FR.g2, FR.g3]) + frRoots(2.6);
  } else if (lvl === 10) {
    inner = frRing(53, 1.5, C) + frRing(47.5, 3, C) + frCanopy(20, .85, [FR.g1, FR.g2, FR.g3]) + frRoots(2.6);
  } else if (lvl === 11) {
    inner = frRing(53, 1.5, C) + frRing(47.5, 3, C) + frCanopy(18, .9, [FR.g1, FR.g2]) +
            frArc(-160, 160, 20, 54, .6, [FR.g2, FR.g3]) + frRoots(2.8);
  } else if (lvl === 12) {
    inner = frRing(47.5, 4, C) + frCanopy(15, .9, [FR.g1, FR.g2, FR.g3]) + frRoots(3) +
            '<circle cx="24" cy="34" r="2.2" fill="#FFB74D"/><circle cx="97" cy="30" r="2.2" fill="#FFB74D"/><circle cx="60" cy="10" r="2.2" fill="#FFB74D"/>';
  } else if (lvl === 13) {
    inner = frRing(47.5, 4.5, C) + frCanopy(13, .95, [FR.g1, FR.g2, FR.g3, FR.g2]) + frTendrils(true) + frRoots(3);
  } else if (lvl === 14) {
    inner = frRing(48, 7, FR.woodD) + frRing(48, 2, FR.wood) +
            frArc(-90, 90, 13, 50, .95, [FR.g1, FR.g2, FR.g3]) + frRoots(3.4) +
            '<circle cx="60" cy="111" r="3" fill="' + FR.gold + '"/>';
  } else if (lvl === 15) {
    inner = frRing(54, 1.5, FR.gold) + frRing(47.5, 3, FR.goldL) +
            frCanopy(14, .95, [FR.g1, FR.g2, FR.gold, FR.g3]) + frRoots(3) + frSparkles();
  } else {
    inner = frRays() + frRing(54, 1.5, FR.gold) + frRing(47.5, 3.5, FR.goldL) +
            frCanopy(12, 1, [FR.g1, FR.g2, FR.gold, FR.g3]) + frRoots(3.2) + frSparkles();
  }
  return '<svg viewBox="0 0 120 120">' + inner + '</svg>';
}

function renderFrames() {
  var lvl = myProgress ? Number(myProgress.level || 0) : 0;
  var svg = frameSVG(lvl);
  if ($('homeFrameSvg')) $('homeFrameSvg').innerHTML = svg;
  if ($('pfFrameSvg')) $('pfFrameSvg').innerHTML = svg;
  if ($('homeFrame')) $('homeFrame').classList.toggle('lvlMax', lvl >= 16);
  if ($('pfFrame')) $('pfFrame').classList.toggle('lvlMax', lvl >= 16);
}

async function loadProgress() {
  if (!me) return;
  var res = await sb.from('creator_progress').select('*').eq('creator_id', me.id).maybeSingle();
  if (res.data) { myProgress = res.data; renderLevel(); }
}

function levelColor(lvl) {
  if (lvl <= 0) return '#2c362c';
  return LEVELS[lvl - 1].c;
}

function renderLevel() {
  var p = myProgress;
  if (!p) return;
  var lvl = Number(p.level || 0);
  var color = levelColor(lvl);
  var fillColor = lvl === 0 ? LEVELS[0].c : color;
  var nameText = lvl === 0 ? 'Sem nível ainda' : LEVELS[lvl - 1].n;
  var gmvText = 'GMV aprovado total: ' + money(p.total_gmv);
  var badgeText = 'Nível ' + lvl;
  var pct = Math.max(0, Math.min(100, Number(p.progress_pct || 0)));
  var nextText = lvl >= 16
    ? 'Você chegou no nível máximo. Força da Natureza.'
    : 'Faltam ' + money(p.gmv_to_next) + ' para o próximo nível';

  renderFrames();
  [['lvlName', 'lvlGmv', 'lvlBadge', 'lvlBarFill', 'lvlNext'],
   ['pfLvlName', 'pfLvlGmv', 'pfLvlBadge', 'pfLvlBarFill', 'pfLvlNext']].forEach(function (ids) {
    if (!$(ids[0])) return;
    $(ids[0]).textContent = nameText;
    $(ids[1]).textContent = gmvText;
    $(ids[2]).textContent = badgeText;
    $(ids[2]).style.background = lvl === 0 ? '' : color;
    $(ids[2]).style.color = lvl === 0 ? '' : '#0a0c0a';
    $(ids[3]).style.width = pct + '%';
    $(ids[3]).style.background = fillColor;
    $(ids[4]).textContent = nextText;
  });

}

/* ============================================================
   Ofensiva (streak): le da view streak_status
============================================================ */
async function loadStreak() {
  if (!me) return;
  var res = await sb.from('streak_status').select('*').eq('creator_id', me.id).maybeSingle();
  var s = res.data || { current_streak: 0, freezes_left: 4, status: 'NONE' };
  var n = Number(s.current_streak || 0);
  if ($('streakNum')) $('streakNum').textContent = n;
  if ($('streakWord')) $('streakWord').textContent = n === 1 ? 'dia de ofensiva' : 'dias de ofensiva';
  if ($('streakFlame')) $('streakFlame').classList.toggle('off', n === 0);
  var msgs = {
    POSTED_TODAY: 'Você já postou hoje. A chama está acesa.',
    AT_RISK: 'Você postou ontem. Poste hoje para a chama não apagar.',
    FROZEN: 'Um congelamento manteve sua chama acesa. Poste hoje para seguir firme.',
    BROKEN: 'Sua chama apagou. Poste hoje para começar de novo.',
    NONE: 'Poste 1 vídeo ou link hoje para acender a chama.'
  };
  if ($('streakMsg')) $('streakMsg').textContent = msgs[s.status] || msgs.NONE;
  var f = Number(s.freezes_left == null ? 4 : s.freezes_left);
  if ($('streakFreezes')) $('streakFreezes').innerHTML = '<span class="frzDot"></span> ' + f + (f === 1 ? ' congelamento disponível' : ' congelamentos disponíveis') + ' · você ganha +4 a cada 30 dias e eles acumulam';
}

/* ============================================================
   Loop diario: plano de hoje + ideia do dia + desempenho
   O dia aqui e o mesmo da ofensiva (fecha as 02:00).
============================================================ */
function streakDayStr() {
  var parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  var o = {};
  parts.forEach(function (p) { o[p.type] = p.value; });
  var d = new Date(Date.UTC(+o.year, +o.month - 1, +o.day));
  if (+o.hour < 2) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
function streakDayOf(isoTs) {
  var parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(isoTs));
  var o = {};
  parts.forEach(function (p) { o[p.type] = p.value; });
  var d = new Date(Date.UTC(+o.year, +o.month - 1, +o.day));
  if (+o.hour < 2) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
function dayNumber() {
  return Math.floor(Date.parse(streakDayStr() + 'T00:00:00Z') / 86400000);
}

var ideasAll = [], ideaOffset = 0, ideaSaves = {}, planDoneSet = {};

function currentIdea() {
  if (!ideasAll.length) return null;
  var idx = ((dayNumber() + ideaOffset) % ideasAll.length + ideasAll.length) % ideasAll.length;
  return ideasAll[idx];
}

async function loadIdea() {
  if (!me) return;
  var res = await sb.from('content_ideas').select('*').order('sort', { ascending: true }).order('created_at', { ascending: true });
  ideasAll = res.data || [];
  var sv = await sb.from('idea_saves').select('*').eq('creator_id', me.id);
  ideaSaves = {};
  (sv.data || []).forEach(function (s) { ideaSaves[s.idea_id] = s; });
  renderIdea();
}

function renderIdea() {
  var idea = currentIdea();
  if (!idea) {
    if ($('ideaTitle')) $('ideaTitle').textContent = 'Nenhuma ideia nova hoje. Aproveita para repetir a que mais vendeu.';
    if ($('ideaHook')) $('ideaHook').style.display = 'none';
    return;
  }
  var save = ideaSaves[idea.id];
  var state = save ? save.state : null;
  $('ideaProduct').textContent = idea.product === 'MAGM7' ? 'Magnésio 7 em 1' : 'Creatina Skin 7 em 1';
  $('ideaTitle').textContent = idea.title;
  $('ideaAngle').textContent = idea.angle;
  $('ideaHook').style.display = '';
  $('ideaHook').textContent = 'Hook: "' + idea.hook + '"';
  $('ideaScript').textContent = idea.script;
  $('ideaCta').textContent = 'Fechamento: ' + idea.cta;
  if (idea.example_url) { $('ideaExample').href = idea.example_url; $('ideaExample').classList.remove('hidden'); }
  else $('ideaExample').classList.add('hidden');
  $('btnIdeaSave').textContent = state === 'SAVED' || state === 'MAKING' || state === 'DONE' ? 'Salva ✓' : 'Salvar ideia';
  $('btnIdeaMake').textContent = state === 'MAKING' ? 'Fazendo essa ✓ (desmarcar)' : (state === 'DONE' ? 'Você já fez essa ✓' : 'Vou fazer essa');
  $('ideaState').textContent = state === 'MAKING' ? 'Poste o link hoje e ela conta no seu plano.' :
    state === 'DONE' ? 'Ideia feita. Boa.' :
    state === 'SAVED' ? 'Você salvou essa ideia.' : '';
  $('btnIdeaSave').onclick = function () { toggleIdeaSave(idea, state); };
  $('btnIdeaMake').onclick = function () { toggleIdeaMake(idea, state); };
  $('btnIdeaNext').onclick = function () { ideaOffset++; renderIdea(); };
}

async function setIdeaState(idea, state) {
  if (!state) {
    await sb.from('idea_saves').delete().eq('creator_id', me.id).eq('idea_id', idea.id);
    delete ideaSaves[idea.id];
  } else {
    var row = { creator_id: me.id, idea_id: idea.id, state: state, updated_at: new Date().toISOString() };
    var res = await sb.from('idea_saves').upsert(row, { onConflict: 'creator_id,idea_id' }).select().single();
    if (res.data) ideaSaves[idea.id] = res.data;
  }
  renderIdea();
  loadPlan();
}

async function toggleIdeaSave(idea, state) {
  if (state === 'SAVED') await setIdeaState(idea, null);
  else if (!state) await setIdeaState(idea, 'SAVED');
}

async function toggleIdeaMake(idea, state) {
  if (state === 'DONE') return;
  if (state === 'MAKING') { await setIdeaState(idea, 'SAVED'); await setDaily('IDEA_HOOK', false); }
  else { await setIdeaState(idea, 'MAKING'); await setDaily('IDEA_HOOK', true); }
}

async function setDaily(key, done) {
  var today = streakDayStr();
  if (done) {
    await sb.from('daily_actions').upsert({ creator_id: me.id, action_date: today, action_key: key }, { onConflict: 'creator_id,action_date,action_key' });
    planDoneSet[key] = true;
  } else {
    await sb.from('daily_actions').delete().eq('creator_id', me.id).eq('action_date', today).eq('action_key', key);
    delete planDoneSet[key];
  }
}

async function loadPlan() {
  if (!me) return;
  var today = streakDayStr();
  var res = await sb.from('daily_actions').select('action_key').eq('creator_id', me.id).eq('action_date', today);
  planDoneSet = {};
  (res.data || []).forEach(function (r) { planDoneSet[r.action_key] = true; });

  var cnt = await sb.from('submissions').select('id', { count: 'exact', head: true }).eq('creator_id', me.id);
  var subCount = cnt.count || 0;

  var ideaTouchedToday = Object.keys(ideaSaves).some(function (id) {
    var s = ideaSaves[id];
    return (s.state === 'MAKING' || s.state === 'DONE') && streakDayOf(s.updated_at) === today;
  });
  if (ideaTouchedToday) planDoneSet['IDEA_HOOK'] = true;

  // Se ela postou hoje com uma ideia em andamento, a ideia vira DONE.
  if (planDoneSet['POST_TODAY']) {
    var making = Object.keys(ideaSaves).map(function (id) { return ideaSaves[id]; }).filter(function (s) { return s.state === 'MAKING'; })[0];
    if (making) {
      var idea = ideasAll.filter(function (i) { return i.id === making.idea_id; })[0];
      if (idea) { await setIdeaState(idea, 'DONE'); return; }
    }
  }

  var beginner = subCount < 5;
  var items = [
    { key: 'POST_TODAY', label: 'Postar 1 vídeo ou link', sub: 'Vale pelo Enviar, conta na sua ofensiva', auto: true, nav: 'view-enviar' },
    { key: 'IDEA_HOOK', label: 'Usar a ideia de conteúdo de hoje', sub: 'Ela está logo aqui embaixo, pronta para gravar', auto: false, nav: 'idea' },
    beginner
      ? { key: 'TRAINING', label: 'Assistir 1 aula na Central', sub: 'Aulas curtas, na aba Cursos', auto: true, nav: 'view-cursos' }
      : { key: 'COMMENTS', label: 'Responder os comentários do seu último vídeo', sub: 'Quem responde, vende mais', auto: false, nav: null }
  ];
  var doneCount = items.filter(function (i) { return planDoneSet[i.key]; }).length;
  if ($('planCount')) $('planCount').textContent = doneCount + ' de ' + items.length;
  var box = $('planList');
  if (!box) return;
  box.innerHTML = '';
  items.forEach(function (item) {
    var done = !!planDoneSet[item.key];
    var row = document.createElement('div');
    row.className = 'planRow';
    row.innerHTML = '<button class="planCheck' + (done ? ' done' : '') + '" aria-label="marcar"></button>' +
      '<div class="grow"><div class="planLabel' + (done ? ' done' : '') + '"></div><div class="planSub"></div></div>';
    row.querySelector('.planCheck').textContent = done ? '✓' : '';
    row.querySelector('.planLabel').textContent = item.label;
    row.querySelector('.planSub').textContent = item.sub;
    (function (it, dn) {
      row.querySelector('.planCheck').onclick = function () {
        if (it.auto) { if (!dn && it.nav) go(it.nav); return; }
        setDaily(it.key, !dn).then(loadPlan);
      };
      row.querySelector('.grow').onclick = function () {
        if (it.nav === 'idea') { var el = $('ideaCard'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
        else if (it.nav) go(it.nav);
      };
    })(item, done);
    box.appendChild(row);
  });
}

async function loadPerf() {
  if (!me) return;
  var res = await sb.from('sales_daily').select('sale_date, platform, gmv, units, commission')
    .eq('creator_id', me.id).order('sale_date', { ascending: false }).limit(30);
  var rows = res.data || [];
  var prefix = streakDayStr().slice(0, 7);
  var commission = rows.filter(function (r) { return String(r.sale_date).slice(0, 7) === prefix; })
    .reduce(function (acc, r) { return acc + Number(r.commission || 0); }, 0);
  if ($('perfCommission')) $('perfCommission').textContent = money(commission);
  var box = $('perfRecent');
  if (!box) return;
  box.innerHTML = '';
  if (!rows.length) {
    box.innerHTML = '<p class="hint">Suas vendas aparecem aqui assim que forem importadas.</p>';
    return;
  }
  rows.slice(0, 5).forEach(function (r) {
    var d = String(r.sale_date).split('-');
    var row = document.createElement('div');
    row.className = 'perfRow';
    row.innerHTML = '<span></span><span class="grow"></span><b></b>';
    row.children[0].textContent = d[2] + '/' + d[1];
    row.children[1].textContent = (r.platform === 'TIKTOK' ? 'TikTok' : 'Shopee') + ' · ' + Number(r.units || 0) + ' un';
    row.children[2].textContent = money(r.gmv);
    box.appendChild(row);
  });
}

async function loadDailyLoop() {
  await loadIdea();
  await loadPlan();
  loadPerf();
}

/* ============================================================
   Inicio do app
============================================================ */
function wire() {
  $('loginBtn').addEventListener('click', logIn);
  $('signupBtn').addEventListener('click', signUp);
  $('forgotLink').addEventListener('click', function () {
    $('forgotHint').classList.toggle('hidden');
  });
  $('showLoginPass').addEventListener('change', function () {
    $('loginPass').type = this.checked ? 'text' : 'password';
  });
  $('showSignupPass').addEventListener('change', function () {
    var t = this.checked ? 'text' : 'password';
    $('suPass').type = t; $('suPass2').type = t;
  });
  ['loginWhats', 'loginPass'].forEach(function (id) {
    $(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') logIn(); });
  });
  ['suName', 'suWhats', 'suTiktok', 'suPass', 'suPass2'].forEach(function (id) {
    $(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') signUp(); });
  });
  $('goSignup').addEventListener('click', function () { show('view-signup'); });
  $('goLogin').addEventListener('click', function () { show('view-login'); });
  $('logoutBtn').addEventListener('click', logOut);
  $('pendingLogoutBtn').addEventListener('click', logOut);
  document.querySelectorAll('[data-nav]').forEach(function (el) {
    el.addEventListener('click', function () { go('view-' + el.getAttribute('data-nav')); });
  });
  $('tabLinks').addEventListener('click', function () {
    $('tabLinks').classList.add('on'); $('tabVideos').classList.remove('on');
    $('panelLinks').classList.remove('hidden'); $('panelVideos').classList.add('hidden');
  });
  $('tabVideos').addEventListener('click', function () {
    $('tabVideos').classList.add('on'); $('tabLinks').classList.remove('on');
    $('panelVideos').classList.remove('hidden'); $('panelLinks').classList.add('hidden');
  });
  $('bulkLinks').addEventListener('input', function () {
    parsedLinks = extractLinks(this.value);
    renderLinkPreview();
  });
  $('sendLinksBtn').addEventListener('click', sendLinks);
  $('sendVideoBtn').addEventListener('click', sendVideo);
  $('openEnviadorBtn').addEventListener('click', function () { window.open(ENVIADOR_URL, '_blank'); });
  $('sampleBtn').addEventListener('click', requestSample);
  $('profileBtn').addEventListener('click', saveProfile);
  $('avatarFile').addEventListener('change', function () {
    if (this.files && this.files[0]) uploadAvatar(this.files[0]);
    this.value = '';
  });
  $('obAvatarFile').addEventListener('change', function () {
    if (this.files && this.files[0]) uploadAvatar(this.files[0], 'obAvatarStatus');
    this.value = '';
  });
  $('obSubmitBtn').addEventListener('click', submitOnboarding);
  $('obLogoutBtn').addEventListener('click', logOut);
  wireChips();
}

async function boot() {
  wire();
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || !window.supabase) {
    show('view-setup');
    return;
  }
  sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  var sessionRes = await sb.auth.getSession();
  if (sessionRes.data && sessionRes.data.session) {
    await afterLogin();
  } else {
    show('view-login');
  }
}

document.addEventListener('DOMContentLoaded', boot);
