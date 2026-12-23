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
/* Identificadores da conta (modelo travado):
   WhatsApp = principal e obrigatorio. E-mail = opcional, para
   recuperar a senha e tambem entrar. Username = identidade
   interna da Grivalle, obrigatorio no cadastro novo. */
function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((v || '').trim()); }
function cleanUsername(v) { return (v || '').trim().toLowerCase().replace(/^@+/, ''); }
function validUsername(v) { return /^[a-z0-9][a-z0-9._]{2,19}$/.test(cleanUsername(v)); }
function detectIdentifier(v) {
  var raw = (v || '').trim();
  if (!raw) return { type: 'empty' };
  if (raw.indexOf('@') > -1 && validEmail(raw)) return { type: 'email', value: raw.toLowerCase() };
  var d = digits(raw);
  if (d.length >= 10 && d.length <= 15 && /^[\d\s()+-]+$/.test(raw)) return { type: 'whatsapp', value: normalizeWa(raw) };
  return { type: 'username', value: cleanUsername(raw) };
}
function suggestUsername(name) {
  var parts = (name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  var base = parts.length > 1 ? parts[0] + '.' + parts[parts.length - 1] : (parts[0] || 'criadora');
  if (base.length < 3) base = base + '.grivalle';
  return base.slice(0, 20);
}
function segmentFor(gmv30d, lastPostIso, todayIso) {
  if (Number(gmv30d || 0) > 1000) return 'SELLER';
  if (lastPostIso) {
    var days = (new Date(todayIso) - new Date(lastPostIso)) / 86400000;
    if (days <= 14) return 'POSTER';
  }
  return 'DORMANT';
}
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
  ['view-setup', 'view-login', 'view-signup', 'view-primeiro', 'view-confirmar', 'view-boasvindas', 'view-username',
   'view-onboarding', 'view-pending', 'view-home', 'view-enviar',
   'view-amostra', 'view-cursos', 'view-campanhas', 'view-dados'].forEach(function (id) {
    var el = $(id);
    if (el) el.classList.toggle('on', id === view);
  });
  var tabName = view.replace('view-', '');
  if (tabName === 'amostra') tabName = 'campanhas';
  document.querySelectorAll('nav.tabbar button').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-nav') === tabName);
  });
  window.scrollTo(0, 0);
}

function go(view) {
  show(view);
  if (view === 'view-home') loadHome();
  if (view === 'view-enviar') { loadMyVideos(); loadGmvPick(); }
  if (view === 'view-amostra') loadSamples();
  if (view === 'view-cursos') loadCourses();
  if (view === 'view-campanhas') { loadCatalog(); loadShopeeGuide(); loadCollab(); renderSampleStates(); }
  if (view === 'view-dados') fillProfile();
}

/* ============================================================
   Auth
============================================================ */
async function signUp() {
  var name = $('suName').value.trim();
  var whats = normalizeWa($('suWhats').value);
  var tiktok = $('suTiktok').value.trim();
  var username = $('suUsername') ? cleanUsername($('suUsername').value) : '';
  var email = $('suEmail') ? $('suEmail').value.trim().toLowerCase() : '';
  var pass = $('suPass').value;
  var pass2 = $('suPass2').value;
  if (whats.length < 12) { setStatus('signupStatus', 'Falta seu WhatsApp com DDD. É ele que identifica você.', true); return; }
  if ($('suUsername')) {
    if (!validUsername(username)) { setStatus('signupStatus', 'Escolhe seu @ na Grivalle: de 3 a 20 caracteres, letras minúsculas, números, ponto e underline, sem espaços.', true); return; }
    var ua = await usernameAvailable(username, null);
    if (ua === false) { setStatus('signupStatus', 'Esse @ já está em uso. Escolhe outro, por favor.', true); return; }
  }
  if (email) {
    if (!validEmail(email)) { setStatus('signupStatus', 'Esse e-mail não parece certo. Confere e tenta de novo.', true); return; }
    var ea = await emailAvailable(email, null);
    if (ea === false) { setStatus('signupStatus', 'Esse e-mail já está em outra conta. Usa outro e-mail ou entra com ele.', true); return; }
  }
  if (pass.length < 6) { setStatus('signupStatus', 'Sua senha precisa de pelo menos 6 caracteres.', true); return; }
  if (pass !== pass2) { setStatus('signupStatus', 'As senhas não conferem. Digita a mesma senha nos dois campos.', true); return; }
  var btn = $('signupBtn'); btn.disabled = true;
  setStatus('signupStatus', 'Criando sua conta...');
  var res = await sb.auth.signUp({
    email: waEmail(whats),
    password: pass,
    options: { data: { whatsapp: whats, name: name, tiktok_handle: tiktok, username: username, contact_email: email } }
  });
  btn.disabled = false;
  if (res.error) { setStatus('signupStatus', friendlyAuthError(res.error), true); return; }
  if (!res.data.session) {
    setStatus('signupStatus', 'Conta criada. Agora toque em Entrar e use seu WhatsApp e sua senha.');
    show('view-login');
    if ($('loginId')) $('loginId').value = whats;
    return;
  }
  await afterLogin();
}

/* Disponibilidade de @ e e-mail. Se a migration do piloto ainda
   nao rodou, a funcao nao existe e a checagem nao bloqueia:
   o banco barra duplicado de verdade no indice unico. */
async function usernameAvailable(u, excludeId) {
  try {
    var r = await sb.rpc('username_available', { p_username: cleanUsername(u), p_exclude: excludeId || null });
    if (r.error) return null;
    return r.data === true;
  } catch (e) { return null; }
}
async function emailAvailable(e, excludeId) {
  try {
    var r = await sb.rpc('email_available', { p_email: (e || '').trim().toLowerCase(), p_exclude: excludeId || null });
    if (r.error) return null;
    return r.data === true;
  } catch (e) { return null; }
}

async function logIn() {
  var idf = detectIdentifier($('loginId').value);
  var pass = $('loginPass').value;
  if (idf.type === 'empty') { setStatus('loginStatus', 'Falta seu WhatsApp, seu @ ou seu e-mail.', true); return; }
  var btn = $('loginBtn'); btn.disabled = true;
  setStatus('loginStatus', 'Entrando...');
  var authEmail = null;
  if (idf.type === 'whatsapp') {
    authEmail = waEmail(idf.value);
  } else {
    // Username ou e-mail: resolve para a conta pela busca travada.
    try {
      var lk = await sb.rpc('login_lookup', { p_identifier: idf.value });
      if (!lk.error && lk.data && lk.data.auth_email) authEmail = lk.data.auth_email;
    } catch (e) { /* cai no erro generico abaixo */ }
  }
  var res = authEmail
    ? await sb.auth.signInWithPassword({ email: authEmail, password: pass })
    : { error: { message: 'not found' } };
  btn.disabled = false;
  if (res.error) { setStatus('loginStatus', 'Seus dados ou sua senha não conferem. Confere e tenta de novo.', true); return; }
  setStatus('loginStatus', '');
  await afterLogin();
}

async function requestRecovery() {
  var idf = detectIdentifier($('recId').value || $('loginId').value);
  if (idf.type === 'empty') { setStatus('recStatus', 'Escreve seu WhatsApp, seu @ ou seu e-mail aqui em cima.', true); return; }
  var btn = $('recBtn'); btn.disabled = true;
  setStatus('recStatus', 'Anotando seu pedido...');
  try {
    var r = await sb.rpc('request_password_recovery', { p_identifier: ($('recId').value || $('loginId').value).trim() });
    btn.disabled = false;
    if (r.error) throw r.error;
    if (r.data && r.data.has_email) {
      setStatus('recStatus', 'Pedido anotado. As instruções para criar uma senha nova vão para o seu e-mail.');
    } else {
      setStatus('recStatus', 'Você ainda não tem e-mail salvo aqui. Chama a equipe Grivalle no WhatsApp, no número de sempre, que a gente cria uma senha nova pra você na hora.', true);
    }
  } catch (e) {
    btn.disabled = false;
    setStatus('recStatus', 'Não deu para anotar agora. Chama a equipe Grivalle no WhatsApp, no número de sempre, que a gente resolve na hora.', true);
  }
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
  $('appShell').classList.add('hidden');
  // Criadora importada do piloto: primeiro confirma os dados,
  // depois ve o boas-vindas do segmento dela. Uma vez so.
  if (me.needs_confirmation) { showConfirm(); return; }
  if (me.onboarding_segment && !me.onboarding_done) { showBoasvindas(); return; }
  // Quem ja estava ativa e ainda nao escolheu o @ interno,
  // escolhe agora, num cartao so, sem travar o resto.
  if (!me.username && !window._usernamePromptSeen) { showUsernamePrompt(); return; }
  $('appShell').classList.remove('hidden');
  go('view-home');
}

function showPending() {
  var first = (me.name || 'criadora').split(' ')[0];
  $('pendingName').textContent = first;
  // NOVO ve a tela padrao. PAUSADO e PERDIDO veem a linha extra
  // pedindo para falar com a equipe no WhatsApp.
  $('pendingExtra').classList.toggle('hidden', me.status === 'NOVO');
  var bits = [];
  if (me.sold_online != null) bits.push(me.sold_online ? 'Você já vendeu online.' : 'Você ainda não vendeu online, e tudo bem.');
  var gmvL = { NUNCA: 'ainda não vendeu', ATE_1K: 'até R$ 1 mil', DE_1K_A_10K: 'R$ 1 mil a R$ 10 mil', DE_10K_A_50K: 'R$ 10 mil a R$ 50 mil', MAIS_50K: 'mais de R$ 50 mil' };
  if (me.gmv_range && gmvL[me.gmv_range]) bits.push('Suas vendas até hoje: ' + gmvL[me.gmv_range] + '.');
  var stL = { ROSTO: 'mostrando o rosto', IA: 'com inteligência artificial', OS_DOIS: 'dos dois jeitos' };
  if (me.content_style && stL[me.content_style]) bits.push('Você grava ' + stL[me.content_style] + '.');
  var el = $('pendingSummary');
  if (el) el.textContent = bits.length ? bits.join(' ') : 'Suas respostas estão com a equipe.';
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
  loadVaultCard();
  loadPendency();
  loadNotices();
  loadHomeSample();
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
  var singleCode = parsedLinks.length === 1 ? ($('bulkAdCode').value.trim() || null) : null;
  if ($('bulkAdCode').value.trim() && parsedLinks.length > 1) {
    setStatus('statusLinks', 'Você colou vários links. O código de cada vídeo você coloca depois, em Meus vídeos aqui embaixo.');
  }
  var rows = parsedLinks.map(function (u) {
    return {
      creator_id: me.id, kind: 'LINK', product: product,
      post_url: u, platform: platformOf(u), collab_consent_at: consentAt,
      ad_code: singleCode, collab_text_version: consentAt ? 'V1' : null
    };
  });
  var btn = $('sendLinksBtn'); btn.disabled = true;
  setStatus('statusLinks', 'Enviando seus links...');
  var res = await sb.from('submissions').insert(rows);
  if (res.error && /ad_code|collab_text_version/.test(res.error.message || '')) {
    rows.forEach(function (r) { delete r.ad_code; delete r.collab_text_version; });
    res = await sb.from('submissions').insert(rows);
  }
  if (res.error && (res.error.code === '23505' || /duplicate|unique/.test(res.error.message || ''))) {
    // Lote com link repetido: envia um por um e pula os que ja estavam.
    var sentCount = 0;
    for (var i = 0; i < rows.length; i++) {
      var one = await sb.from('submissions').insert(rows[i]);
      if (!one.error) sentCount++;
    }
    res = { error: sentCount ? null : res.error };
    if (sentCount && sentCount < rows.length) setStatus('statusLinks', 'Alguns links já tinham sido enviados antes. Os novos entraram.');
  }
  btn.disabled = false;
  if (res.error) { setStatus('statusLinks', 'Algo deu errado no envio. Tenta de novo.', true); return; }
  logAppEvent('links_submitted', { count: parsedLinks.length, with_code: singleCode ? 1 : 0 });
  if ($('bulkAdCode')) $('bulkAdCode').value = '';
  loadMyVideos();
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
  var vrow = {
    creator_id: me.id, kind: 'VIDEO', product: $('videoProduct').value,
    drive_url: driveUrl, collab_consent_at: consentAt, collab_text_version: consentAt ? 'V1' : null
  };
  var res = await sb.from('submissions').insert(vrow);
  if (res.error && /collab_text_version/.test(res.error.message || '')) {
    delete vrow.collab_text_version;
    res = await sb.from('submissions').insert(vrow);
  }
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
  if (me && me.needs_confirmation) {
    setStatus('sampleStatus', 'Antes de pedir sua amostra, confirma seus dados na tela inicial, por favor. Leva 1 minutinho.', true);
    showConfirm();
    return;
  }
  var btn = $('sampleBtn'); btn.disabled = true;
  setStatus('sampleStatus', 'Enviando seu pedido...');
  var args = {
    p_product: $('smProduct').value,
    p_kind: $('smKind').value,
    p_recipient_name: $('smName').value.trim() || null,
    p_cep: $('smCep').value.trim() || null,
    p_street: $('smStreet').value.trim() || null,
    p_number: $('smNumber').value.trim() || null,
    p_complement: $('smComplement').value.trim() || null,
    p_district: $('smDistrict').value.trim() || null,
    p_city: $('smCity').value.trim() || null,
    p_state: $('smState').value.trim() || null,
    p_ai_physical_confirmed: $('smAiConfirm') ? $('smAiConfirm').checked : false
  };
  var res = await sb.rpc('request_sample', args);
  if (res.error && /p_ai_physical_confirmed|function .* does not exist|schema cache/i.test(res.error.message || '')) {
    delete args.p_ai_physical_confirmed;
    res = await sb.rpc('request_sample', args);
  }
  if (!res.error) logAppEvent('sample_requested', { product: args.p_product, kind: args.p_kind });
  btn.disabled = false;
  if (res.error) {
    // A funcao do banco devolve a regra em portugues na mensagem.
    setStatus('sampleStatus', res.error.message || 'Não deu para pedir agora.', true);
    return;
  }
  setStatus('sampleStatus', 'Pedido enviado. A equipe vai aprovar e você acompanha por aqui.');
  loadSamples();
}

var TRACK_STEPS = ['PENDING', 'APPROVED', 'SHIPPED', 'DELIVERED'];
var TRACK_LABELS = { PENDING: 'Pedida', APPROVED: 'Aprovada', SHIPPED: 'Enviada', DELIVERED: 'Entregue' };
function trackerHTML(status) {
  if (status === 'REJECTED') return '<p class="hint">Este pedido não foi aprovado. Fala com a equipe se tiver dúvida.</p>';
  var idx = TRACK_STEPS.indexOf(status);
  var h = '<div class="tracker">';
  TRACK_STEPS.forEach(function (st, i) {
    h += '<div class="step' + (i <= idx ? ' done' : '') + '"><span class="dot">' + (i <= idx ? '✓' : (i + 1)) + '</span><span class="lb">' + TRACK_LABELS[st] + '</span></div>';
  });
  return h + '</div>';
}

async function loadSamples() {
  if (!me) return;
  if (me.needs_confirmation) {
    setStatus('sampleStatus', 'Antes de pedir sua amostra, confirma seus dados na tela inicial, por favor. Leva 1 minutinho.', true);
  }
  fillSampleForm();
  if ($('smAiWrap')) $('smAiWrap').classList.toggle('hidden', !(me.content_style === 'IA' || me.content_style === 'OS_DOIS'));
  if ($('bulkProduct') && me.product_focus) $('bulkProduct').value = me.product_focus;
  if ($('videoProduct') && me.product_focus) $('videoProduct').value = me.product_focus;
  if ($('smProduct') && me.product_focus) $('smProduct').value = me.product_focus;
  var res = await sb.from('sample_requests').select('*')
    .eq('creator_id', me.id).order('created_at', { ascending: false });
  var box = $('sampleList');
  box.innerHTML = '';
  if (!res.data || !res.data.length) {
    box.innerHTML = '<div class="card"><p>Você ainda não pediu nenhuma amostra.</p></div>';
    return;
  }
  window._mySamples = res.data;
  renderSampleEligibility(res.data);
  res.data.forEach(function (r) {
    var st = SAMPLE_STATUS[r.status] || [r.status, 'gray'];
    var card = document.createElement('div');
    card.className = 'card';
    var track = r.tracking_code ? '<p>Código de rastreio: <span class="mono">' + esc(r.tracking_code) + '</span> <button class="copyBtn" data-copy="' + esc(r.tracking_code) + '">Copiar</button></p>' : '';
    var kind = r.kind === 'COLLAB' ? 'Collab do Instagram' : 'Amostra de vendas';
    card.innerHTML =
      '<div class="row"><div class="grow"><h3>' + esc(PRODUCT_NAME[r.product] || r.product) + '</h3>' +
      '<p>' + esc(kind) + ' · pedido em ' + dateBR(r.created_at) + '</p></div>' +
      '<span class="badge ' + st[1] + '">' + esc(st[0]) + '</span></div>' + trackerHTML(r.status) + track;
    box.appendChild(card);
  });
  box.querySelectorAll('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () { copyText(b.getAttribute('data-copy'), b); });
  });
}

async function renderSampleEligibility(samples) {
  var box = $('sampleEligibility');
  if (!box) return;
  var sales = samples.filter(function (r) { return r.kind === 'SALES_TOOL' && r.status !== 'REJECTED'; });
  var unitsRes = await sb.from('sales_daily').select('units').eq('creator_id', me.id);
  var units = (unitsRes.data || []).reduce(function (a, r) { return a + Number(r.units || 0); }, 0);
  window._myUnits = units;
  var products = {};
  sales.forEach(function (r) { products[r.product] = true; });
  var used = Object.keys(products).length;
  var formIds = ['smProduct', 'smKind', 'smName', 'smCep', 'smStreet', 'smNumber', 'smCity', 'smState'];
  if (!sales.length) {
    box.innerHTML = '<div class="card"><h3>Você pode pedir sua amostra</h3><p>Confira seu endereço aqui embaixo e confirma. É rapidinho.</p></div>';
    return;
  }
  var open = sales.filter(function (r) { return r.status !== 'DELIVERED'; })[0] || sales[0];
  if (used >= 1 && units < 10) {
    var other = open.product === 'MAGM7' ? 'Creatina Skin' : 'MAG M7';
    box.innerHTML = '<div class="card"><h3>Sua amostra já está a caminho</h3><p>Você acompanha ela aqui embaixo. A amostra do outro produto (' + other + ') libera depois de 10 vendas.</p>' +
      '<div class="progress"><div style="width:' + Math.min(100, units * 10) + '%"></div></div><p class="hint">' + units + ' de 10 vendas</p></div>';
  } else if (used >= 2) {
    box.innerHTML = '<div class="card"><h3>Suas amostras já foram pedidas</h3><p>Acompanhe os pedidos aqui embaixo.</p></div>';
  } else {
    box.innerHTML = '<div class="card"><h3>Você já vendeu ' + units + ' produtos</h3><p>Já pode pedir a amostra do segundo produto, se quiser.</p></div>';
  }
}

async function renderSampleStates() {
  // Estados por produto aparecem nos cards de Produtos.
  document.querySelectorAll('[data-sample-state]').forEach(function (el) {
    var prod = el.getAttribute('data-sample-state');
    var samples = window._mySamples || [];
    var mine = samples.filter(function (r) { return r.product === prod && r.kind === 'SALES_TOOL' && r.status !== 'REJECTED'; })[0];
    if (mine) {
      var st = SAMPLE_STATUS[mine.status] || [mine.status, 'gray'];
      el.textContent = 'Sua amostra: ' + st[0].toLowerCase() + (mine.tracking_code ? ' · rastreio ' + mine.tracking_code : '');
    } else if (window._myUnits != null && window._myUnits < 10 && (window._mySamples || []).some(function (r) { return r.kind === 'SALES_TOOL' && r.status !== 'REJECTED'; })) {
      el.textContent = 'Libera depois de 10 vendas do primeiro produto (' + (window._myUnits || 0) + ' de 10)';
    } else {
      el.textContent = 'Você pode pedir sua amostra deste produto';
    }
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
  if (!window._mySamples) { var sr = await sb.from('sample_requests').select('*').eq('creator_id', me.id).order('created_at', { ascending: false }); window._mySamples = sr.data || []; }
  var ur = await sb.from('sales_daily').select('units').eq('creator_id', me.id);
  window._myUnits = (ur.data || []).reduce(function (a, r) { return a + Number(r.units || 0); }, 0);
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
    var myLink = linkVal(me.affiliate_links || {}, p.code, 'tiktok') || linkVal(me.affiliate_links || {}, p.code, 'shopee');
    card.innerHTML = '<h3>' + esc(p.name) + '</h3>' +
      (p.description ? '<p>' + esc(p.description) + '</p>' : '') +
      (p.usage ? '<p>Como usar: ' + esc(p.usage) + '</p>' : '') +
      (comm.length ? '<p>' + esc(comm.join(' · ')) + '</p>' : '') + link +
      '<p>' + (myLink ? 'Seu link de afiliada deste produto está salvo. É só usar ele.' : 'Você ainda não salvou seu link de afiliada deste produto. Salva em Meus dados, uma vez só.') + '</p>' +
      '<p data-sample-state="' + esc(p.code) + '"></p>' +
      '<button class="btn ghost small" data-goto-sample="' + esc(p.code) + '">Ver minha amostra</button>';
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
  if ($('pfUsername')) $('pfUsername').value = me.username || '';
  if ($('pfEmail')) $('pfEmail').value = me.contact_email || '';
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
  renderVaultBadges();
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
  var newUsername = $('pfUsername') ? cleanUsername($('pfUsername').value) : (me.username || '');
  var newEmail = $('pfEmail') ? $('pfEmail').value.trim().toLowerCase() : (me.contact_email || '');
  if (newUsername && newUsername !== (me.username || '')) {
    if (!validUsername(newUsername)) { setStatus('pfUserStatus', 'Seu @ precisa de 3 a 20 caracteres: letras minúsculas, números, ponto e underline, sem espaços.', true); return; }
    var ua = await usernameAvailable(newUsername, me.id);
    if (ua === false) { setStatus('pfUserStatus', 'Esse @ já está em uso. Escolhe outro, por favor.', true); return; }
  }
  setStatus('pfUserStatus', '');
  if (newEmail && newEmail !== (me.contact_email || '')) {
    if (!validEmail(newEmail)) { setStatus('pfEmailStatus', 'Esse e-mail não parece certo. Confere e tenta de novo.', true); return; }
    var ea = await emailAvailable(newEmail, me.id);
    if (ea === false) { setStatus('pfEmailStatus', 'Esse e-mail já está em outra conta. Usa outro e-mail.', true); return; }
  }
  setStatus('pfEmailStatus', '');
  var patch = {
    name: $('pfName').value.trim() || null,
    tiktok_handle: $('pfTiktok').value.trim() || null,
    instagram_handle: $('pfInstagram').value.trim() || null,
    username: newUsername || null,
    contact_email: newEmail || null,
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
  if (res.error) {
    var em = (res.error.message || '') + ' ' + (res.error.details || '');
    if (/username/i.test(em)) { setStatus('pfUserStatus', 'Esse @ já está em uso. Escolhe outro, por favor.', true); return; }
    if (/contact_email/i.test(em)) { setStatus('pfEmailStatus', 'Esse e-mail já está em outra conta. Usa outro e-mail.', true); return; }
    setStatus('profileStatus', 'Não salvou. Tenta de novo.', true); return;
  }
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
  $('showLoginPass').addEventListener('change', function () {
    $('loginPass').type = this.checked ? 'text' : 'password';
  });
  $('showSignupPass').addEventListener('change', function () {
    var t = this.checked ? 'text' : 'password';
    $('suPass').type = t; $('suPass2').type = t;
  });
  ['loginId', 'loginPass'].forEach(function (id) {
    $(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') logIn(); });
  });
  ['suName', 'suWhats', 'suTiktok', 'suPass', 'suPass2'].forEach(function (id) {
    $(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') signUp(); });
  });
  $('goSignup').addEventListener('click', function () { show('view-signup'); });
  $('goLogin').addEventListener('click', function () { show('view-login'); });
  // Recuperacao de senha: painel com identificador, caminho do
  // e-mail primeiro, equipe no WhatsApp como reserva.
  if ($('forgotLink')) $('forgotLink').addEventListener('click', function () {
    $('forgotPanel').classList.toggle('hidden');
    if ($('recId') && !$('recId').value) $('recId').value = $('loginId').value;
  });
  if ($('recBtn')) $('recBtn').addEventListener('click', requestRecovery);
  // Primeiro acesso do piloto
  if ($('goPrimeiro')) $('goPrimeiro').addEventListener('click', function () { show('view-primeiro'); restoreFaState(); });
  if ($('goLoginFromFa')) $('goLoginFromFa').addEventListener('click', function () { show('view-login'); });
  if ($('faFindBtn')) $('faFindBtn').addEventListener('click', faFind);
  if ($('faToStep2')) $('faToStep2').addEventListener('click', function () { faShowStep(2); });
  if ($('faEmailBtn')) $('faEmailBtn').addEventListener('click', faEmailNext);
  if ($('faEmailSkip')) $('faEmailSkip').addEventListener('click', function () { faState.email = ''; saveFaState(); faShowStep(3); });
  if ($('faUserBtn')) $('faUserBtn').addEventListener('click', faUserNext);
  if ($('faSuggestBtn')) $('faSuggestBtn').addEventListener('click', function () {
    $('faUsername').value = suggestUsername(faState.name || '');
    faCheckUsername();
  });
  if ($('faUsername')) {
    var faDeb = null;
    $('faUsername').addEventListener('input', function () { clearTimeout(faDeb); faDeb = setTimeout(faCheckUsername, 450); });
  }
  if ($('showFaPass')) $('showFaPass').addEventListener('change', function () {
    var t = this.checked ? 'text' : 'password';
    $('faPass').type = t; $('faPass2').type = t;
  });
  if ($('faCreateBtn')) $('faCreateBtn').addEventListener('click', faCreate);
  if ($('cfLogoutBtn')) $('cfLogoutBtn').addEventListener('click', logOut);
  // Username para quem ja tinha conta
  if ($('unSaveBtn')) $('unSaveBtn').addEventListener('click', unSave);
  if ($('unLaterBtn')) $('unLaterBtn').addEventListener('click', function () {
    window._usernamePromptSeen = true;
    $('appShell').classList.remove('hidden');
    go('view-home');
  });
  if ($('unSuggestBtn')) $('unSuggestBtn').addEventListener('click', function () {
    $('unInput').value = suggestUsername(me ? me.name : '');
    unCheck();
  });
  if ($('unInput')) {
    var unDeb = null;
    $('unInput').addEventListener('input', function () { clearTimeout(unDeb); unDeb = setTimeout(unCheck, 450); });
  }
  if ($('suUsername')) {
    var suDeb = null;
    $('suUsername').addEventListener('input', function () {
      clearTimeout(suDeb);
      suDeb = setTimeout(async function () {
        var u = cleanUsername($('suUsername').value);
        if (!u) { setStatus('suUserStatus', ''); return; }
        if (!validUsername(u)) { setStatus('suUserStatus', 'De 3 a 20 caracteres: letras minúsculas, números, ponto e underline.', true); return; }
        var ok = await usernameAvailable(u, null);
        setStatus('suUserStatus', ok === true ? '@' + u + ' está livre.' : (ok === false ? 'Esse @ já está em uso.' : ''), ok === false);
      }, 450);
    });
  }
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
  document.addEventListener('click', function (e) {
    var g = e.target.closest ? e.target.closest('[data-goto-sample]') : null;
    if (g) { if ($('smProduct')) $('smProduct').value = g.getAttribute('data-goto-sample'); go('view-amostra'); }
  });
  if ($('pendencyBtn')) $('pendencyBtn').addEventListener('click', function () { if (window._pendencyView) go(window._pendencyView); });
  if ($('vaultBtn')) $('vaultBtn').addEventListener('click', function () { go('view-dados'); });
  if ($('collabEntryBtn')) $('collabEntryBtn').addEventListener('click', function () { go('view-campanhas'); setTimeout(function () { var c = $('collabCard'); if (c) c.scrollIntoView({ behavior: 'smooth' }); }, 350); });
  if ($('homeSampleBtn')) $('homeSampleBtn').addEventListener('click', function () { go('view-enviar'); });
  if ($('pfCep')) $('pfCep').addEventListener('blur', function () { cepAutofill(this.value, { street: 'pfStreet', district: 'pfDistrict', city: 'pfCity', state: 'pfState' }); });
  if ($('smCep')) $('smCep').addEventListener('blur', function () { cepAutofill(this.value, { street: 'smStreet', district: 'smDistrict', city: 'smCity', state: 'smState' }); });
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

/* ============================================================
   Modulo WhatsApp Actions: cofre de dados, pendencias, avisos,
   Meus videos, codigo GMV, collab e link da Shopee.
   Tudo gracioso: se a migration nova ainda nao rodou, a tela
   antiga continua funcionando e o recurso novo fica oculto.
============================================================ */
function copyText(t, btn) {
  function done() { if (btn) { var o = btn.textContent; btn.textContent = 'Copiado'; setTimeout(function () { btn.textContent = o; }, 1500); } }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, done);
  else done();
}
async function logAppEvent(key, payload) {
  try { await sb.from('app_events').insert({ creator_id: me.id, event_key: key, payload: payload || {} }); } catch (e) { /* metricas nunca quebram a tela */ }
}
async function cepAutofill(cep, ids) {
  var d = digits(cep);
  if (d.length !== 8) return;
  try {
    var r = await fetch('https://viacep.com.br/ws/' + d + '/json/');
    var j = await r.json();
    if (j.erro) return;
    if (j.logradouro && !$(ids.street).value) $(ids.street).value = j.logradouro;
    if (j.bairro && !$(ids.district).value) $(ids.district).value = j.bairro;
    if (j.localidade) $(ids.city).value = j.localidade;
    if (j.uf) $(ids.state).value = j.uf;
  } catch (e) { /* sem internet: ela digita na mao */ }
}

function vaultItems() {
  var links = me.affiliate_links || {};
  return [
    { ok: !!me.avatar_url, label: 'sua foto', benefit: 'para seu perfil aparecer nas collabs' },
    { ok: !!(me.name && me.tiktok_handle), label: 'nome e TikTok', benefit: 'para a gente te reconhecer' },
    { ok: !!me.instagram_handle, label: 'seu Instagram', benefit: 'para o collab sair no seu perfil' },
    { ok: !!(me.ship_cep && me.ship_street && me.ship_city && me.ship_state), label: 'endereço de entrega', benefit: 'para sua amostra chegar' },
    { ok: !!(linkVal(links, 'MAGM7', 'tiktok') || linkVal(links, 'MAGM7', 'shopee') || linkVal(links, 'CREATINA', 'tiktok') || linkVal(links, 'CREATINA', 'shopee')), label: 'seu link de afiliada', benefit: 'para suas vendas contarem para você' }
  ];
}
function vaultPct() {
  var items = vaultItems();
  var done = items.filter(function (i) { return i.ok; }).length;
  return Math.round((done / items.length) * 100);
}
function loadVaultCard() {
  if (!$('vaultPct')) return;
  var pct = vaultPct();
  $('vaultPct').textContent = pct + '%';
  var fg = $('vaultRingFg');
  if (fg) fg.style.strokeDashoffset = String(119.4 * (1 - pct / 100));
  var missing = vaultItems().filter(function (i) { return !i.ok; })[0];
  $('vaultText').textContent = missing
    ? 'Falta ' + missing.label + ', ' + missing.benefit + '. Preenche uma vez só.'
    : 'Tudo salvo. A gente nunca pede esses dados de novo.';
  $('vaultBtn').textContent = missing ? 'Completar meus dados' : 'Ver meus dados';
}
function renderVaultBadges() {
  var items = vaultItems();
  function setBadge(id, ok) { var b = $(id); if (!b) return; b.textContent = ok ? 'Salvo' : 'Falta'; b.className = 'badge ' + (ok ? '' : 'gray'); }
  setBadge('secProfile', items[1].ok && items[0].ok);
  setBadge('secAddress', items[3].ok);
  setBadge('secLinks', items[4].ok);
}

var mySubmissions = [];
async function loadMyVideos() {
  var box = $('myVideosList');
  if (!box || !me) return;
  var res = await sb.from('submissions').select('*').eq('creator_id', me.id).order('created_at', { ascending: false }).limit(60);
  mySubmissions = res.data || [];
  box.innerHTML = '';
  if (!mySubmissions.length) { box.innerHTML = '<div class="card"><p>Você ainda não enviou nenhum vídeo. Postou hoje? Cola o link aqui em cima.</p></div>'; return; }
  mySubmissions.forEach(function (r) { box.appendChild(videoRowEl(r)); });
}
function videoRowEl(r) {
  var div = document.createElement('div');
  div.className = 'videoRow';
  var url = r.post_url || r.drive_url || '';
  var codePart;
  if (r.ad_code) {
    codePart = '<p class="hint" style="margin-top:6px;">Código de autorização: <b>' + esc(r.ad_code) + '</b> · recebido ✓</p>';
  } else if (r.kind === 'LINK') {
    codePart = '<div class="codeIn"><input type="text" placeholder="Cola o código de autorização deste vídeo"><button type="button">Salvar código</button></div><div class="status"></div>';
  } else {
    codePart = '<p class="hint" style="margin-top:6px;">Vídeo de arquivo, sem código.</p>';
  }
  div.innerHTML = '<div class="row"><div class="grow"><b>' + esc(PRODUCT_NAME[r.product] || r.product) + '</b> <span class="hint">' + esc(r.platform || '') + ' · ' + dateBR(r.created_at) + ' · recebido ✓</span></div>' +
    (r.ad_code ? '<span class="badge">Com código</span>' : (r.kind === 'LINK' ? '<span class="badge gold">Falta o código</span>' : '')) + '</div>' +
    '<div class="url">' + esc(url) + '</div>' + codePart;
  var btn = div.querySelector('.codeIn button');
  if (btn) {
    btn.addEventListener('click', async function () {
      var input = div.querySelector('.codeIn input');
      var st = div.querySelector('.status');
      var ok = await attachCode(r.id, input.value, st);
      if (ok) { r.ad_code = input.value.trim(); var fresh = videoRowEl(r); div.replaceWith(fresh); loadPendency(); loadGmvPick(); }
    });
  }
  return div;
}
async function attachCode(submissionId, code, statusEl) {
  code = (code || '').trim();
  if (code.length < 4) { if (statusEl) { statusEl.textContent = 'Cola o código completo, por favor.'; statusEl.classList.add('err'); } return false; }
  var res = await sb.rpc('attach_ad_code', { p_submission_id: submissionId, p_code: code, p_validity_days: null });
  if (res.error) {
    // Fallback enquanto a migration nova nao roda: update direto.
    var up = await sb.from('submissions').update({ ad_code: code }).eq('id', submissionId);
    if (up.error) { if (statusEl) { statusEl.textContent = 'Não salvou agora. Tenta de novo em um minutinho.'; statusEl.classList.add('err'); } return false; }
  }
  logAppEvent('ad_code_attached', { submission_id: submissionId });
  return true;
}
async function loadGmvPick() {
  var box = $('gmvPickList');
  if (!box || !me) return;
  if (!mySubmissions.length) {
    var res = await sb.from('submissions').select('*').eq('creator_id', me.id).order('created_at', { ascending: false }).limit(60);
    mySubmissions = res.data || [];
  }
  var missing = mySubmissions.filter(function (r) { return r.kind === 'LINK' && !r.ad_code; });
  box.innerHTML = '';
  if (!missing.length) { box.innerHTML = '<p class="hint">Todos os seus vídeos já têm código. Tudo certo por aqui.</p>'; return; }
  missing.slice(0, 10).forEach(function (r) { box.appendChild(videoRowEl(r)); });
}
async function loadPendency() {
  var card = $('pendencyCard');
  if (!card || !me) return;
  var res = await sb.from('submissions').select('id, created_at').eq('creator_id', me.id).eq('kind', 'LINK').is('ad_code', null).order('created_at', { ascending: false }).limit(1);
  var missingCode = res.data && !res.error ? res.data[0] : null;
  // Se a coluna ad_code ainda nao existe, res.error vem e a pendencia some.
  if (missingCode) {
    $('pendencyText').textContent = 'Um vídeo seu está sem o código de autorização. Com o código, ele pode entrar nas campanhas e vender mais. Leva 1 minutinho.';
    window._pendencyView = 'view-enviar';
    card.classList.remove('hidden');
    return;
  }
  var missing = vaultItems().filter(function (i) { return !i.ok; })[0];
  if (missing && vaultPct() < 100) {
    $('pendencyText').textContent = 'Falta ' + missing.label + ', ' + missing.benefit + '. Você preenche uma vez só.';
    window._pendencyView = 'view-dados';
    card.classList.remove('hidden');
    return;
  }
  card.classList.add('hidden');
}
async function loadNotices() {
  var box = $('noticeList');
  if (!box || !me) return;
  var res = await sb.from('notices').select('*').eq('creator_id', me.id).is('read_at', null).order('created_at', { ascending: false }).limit(3);
  box.innerHTML = '';
  if (res.error || !res.data) return;
  res.data.forEach(function (n) {
    var d = document.createElement('div');
    d.className = 'notice';
    d.innerHTML = '<h3></h3><p></p>';
    d.querySelector('h3').textContent = n.title;
    d.querySelector('p').textContent = n.body || '';
    var b = document.createElement('button');
    b.className = 'btn small'; b.textContent = 'Entendi';
    b.addEventListener('click', async function () {
      await sb.from('notices').update({ read_at: new Date().toISOString() }).eq('id', n.id);
      d.remove();
    });
    d.appendChild(b);
    box.appendChild(d);
  });
}
async function loadHomeSample() {
  var card = $('homeSampleCard');
  if (!card || !me) return;
  var res = await sb.from('sample_requests').select('*').eq('creator_id', me.id).neq('status', 'REJECTED').order('created_at', { ascending: false }).limit(1);
  var r = res.data && res.data[0];
  if (!r) { card.classList.add('hidden'); return; }
  card.classList.remove('hidden');
  var st = SAMPLE_STATUS[r.status] || [r.status, 'gray'];
  $('homeSampleBadge').textContent = st[0];
  $('homeSampleTracker').innerHTML = trackerHTML(r.status);
  var hint = '';
  if (r.status === 'PENDING') hint = 'Seu pedido está com a equipe. Assim que aprovar, aparece aqui.';
  else if (r.status === 'APPROVED') hint = 'Aprovada. A gente está preparando o envio.';
  else if (r.status === 'SHIPPED') hint = 'A caminho. O prazo varia com a sua região, pode levar alguns dias.' + (r.tracking_code ? ' Rastreio: ' + r.tracking_code : '');
  else if (r.status === 'DELIVERED') hint = 'Chegou! Grava seu primeiro vídeo com o produto na mão.';
  $('homeSampleHint').textContent = hint;
  $('homeSampleBtn').classList.toggle('hidden', r.status !== 'DELIVERED');
}

/* Collab */
var CONSENT_VERSION = 'V1';
var myCollab = null;
async function loadCollab() {
  var box = $('collabCard');
  if (!box || !me) return;
  var res = await sb.from('collab_consents').select('*').eq('creator_id', me.id).maybeSingle();
  if (res.error) { box.innerHTML = ''; return; }
  myCollab = res.data;
  logAppEvent('collab_card_view', {});
  if (!myCollab) {
    box.innerHTML = '<div class="card"><h3>Collab no Instagram da Grivalle</h3>' +
      '<p>· Seu vídeo postado no Instagram da marca</p><p>· O post entra no seu perfil também, como collab</p>' +
      '<p>· Você recebe uma amostra da collab por isso</p><p>· Seus vídeos de collab podem entrar em campanhas futuras. É uma possibilidade, não uma promessa.</p>' +
      '<div class="consent"><span class="ct">Sua autorização</span><span class="cd">' + esc(CONSENT_TEXT) + '</span>' +
      '<button class="btn" id="collabYesBtn">Autorizo</button></div>' +
      '<p class="hint">Precisa de ajuda? Copia esta mensagem e manda para a equipe no WhatsApp: "Quero ajuda com a collab da plataforma."</p></div>';
    $('collabYesBtn').addEventListener('click', collabConsent);
    return;
  }
  var cl = myCollab.checklist || {};
  function item(ok, label) { return '<div class="checkItem"><span class="okMark">' + (ok ? '✓' : '○') + '</span><span>' + label + '</span></div>'; }
  box.innerHTML = '<div class="card"><h3>Sua collab está ativa</h3>' +
    '<p>Você autorizou em ' + dateBR(myCollab.created_at) + '. Falta só conferir isto aqui:</p>' +
    item(!!me.instagram_handle, 'Seu Instagram: ' + (me.instagram_handle ? esc(me.instagram_handle) : 'falta salvar em Meus dados')) +
    item(!!(linkVal(me.affiliate_links || {}, 'MAGM7', 'shopee') || linkVal(me.affiliate_links || {}, 'CREATINA', 'shopee')), 'Seu link da Shopee salvo') +
    item(!!myCollab.sample_product, 'Sua amostra da collab: ' + (myCollab.sample_product ? esc(PRODUCT_NAME[myCollab.sample_product]) : 'a escolher')) +
    item(!!(me.ship_cep && me.ship_street), 'Endereço de entrega conferido') +
    '<label>Escolha sua amostra da collab</label><select id="collabSampleProduct"><option value="">Escolher...</option><option value="MAGM7">MAG M7</option><option value="CREATINA">Creatina Skin</option></select>' +
    '<button class="btn small" id="collabSampleBtn">Pedir amostra da collab</button><div class="status" id="collabSampleStatus"></div>' +
    '<p class="hint">A amostra da collab é separada e não conta no limite da sua amostra de vendas.</p></div>';
  if (myCollab.sample_product) $('collabSampleProduct').value = myCollab.sample_product;
  $('collabSampleBtn').addEventListener('click', collabSample);
}
async function collabConsent() {
  var res = await sb.from('collab_consents').insert({
    creator_id: me.id, consent_text: CONSENT_TEXT, text_version: CONSENT_VERSION,
    whatsapp: me.whatsapp, instagram_handle: me.instagram_handle || null
  }).select().single();
  if (res.error) { alert('Não salvou agora. Tenta de novo.'); return; }
  myCollab = res.data;
  logAppEvent('collab_consent', { version: CONSENT_VERSION });
  loadCollab();
}
async function collabSample() {
  var prod = $('collabSampleProduct').value;
  if (!prod) { setStatus('collabSampleStatus', 'Escolhe qual produto você quer receber.', true); return; }
  await sb.from('collab_consents').update({ sample_product: prod, checklist: Object.assign({}, myCollab.checklist || {}, { sample_chosen: true }) }).eq('creator_id', me.id);
  var args = {
    p_product: prod, p_kind: 'COLLAB',
    p_recipient_name: me.ship_name || me.name || null, p_cep: me.ship_cep || null,
    p_street: me.ship_street || null, p_number: me.ship_number || null,
    p_complement: me.ship_complement || null, p_district: me.ship_district || null,
    p_city: me.ship_city || null, p_state: me.ship_state || null,
    p_ai_physical_confirmed: true
  };
  var res = await sb.rpc('request_sample', args);
  if (res.error && /p_ai_physical_confirmed/.test(res.error.message || '')) { delete args.p_ai_physical_confirmed; res = await sb.rpc('request_sample', args); }
  if (res.error) { setStatus('collabSampleStatus', res.error.message || 'Não deu agora.', true); return; }
  setStatus('collabSampleStatus', 'Pronto! Sua amostra da collab foi pedida. Acompanha em Produtos, na sua amostra.');
  logAppEvent('collab_sample_requested', { product: prod });
  loadCollab();
}

/* Shopee: fluxo guiado de 3 passos, salvo uma vez por produto */
var SHOPEE_PRODUCT_URL = {
  MAGM7: 'https://shopee.com.br/product/1790794967/58274965430',
  CREATINA: 'https://grivalle.com.br/novacreatina-pink'
};
function validShopeeLink(u) {
  return /^https?:\/\/[^\s]*shopee\.[^\s]+$/i.test((u || '').trim()) && (u || '').length > 24;
}
async function loadShopeeGuide() {
  var box = $('shopeeGuide');
  if (!box || !me) return;
  box.innerHTML = '';
  ['MAGM7', 'CREATINA'].forEach(function (prod) {
    var saved = linkVal(me.affiliate_links || {}, prod, 'shopee');
    var card = document.createElement('div');
    card.className = 'card';
    if (saved) {
      card.innerHTML = '<h3>' + esc(PRODUCT_NAME[prod]) + '</h3><p>Seu link de divulgação da Shopee está salvo. É só usar ele sempre.</p><p class="mono">' + esc(saved) + '</p>';
      box.appendChild(card);
      return;
    }
    card.innerHTML = '<h3>' + esc(PRODUCT_NAME[prod]) + '</h3>' +
      '<div class="guideStep"><span class="n">1</span><div class="grow"><p>Abra a página do produto na Shopee e toque em compartilhar.</p><button class="copyBtn" data-url="' + esc(SHOPEE_PRODUCT_URL[prod]) + '">Copiar link do produto</button></div></div>' +
      '<div class="guideStep"><span class="n">2</span><div class="grow"><p>No app da Shopee, gere o seu <b>link de divulgação</b> desse produto, com a sua conta de afiliada.</p></div></div>' +
      '<div class="guideStep"><span class="n">3</span><div class="grow"><p>Cola seu link aqui. A gente salva uma vez só e nunca pede de novo.</p></div></div>' +
      '<input type="url" placeholder="https://shopee.com.br/..." data-shopee-input="' + prod + '">' +
      '<div class="status" data-shopee-status="' + prod + '"></div>' +
      '<button class="btn small" data-shopee-save="' + prod + '">Salvar meu link</button>';
    box.appendChild(card);
  });
  box.querySelectorAll('[data-url]').forEach(function (b) { b.addEventListener('click', function () { copyText(b.getAttribute('data-url'), b); }); });
  box.querySelectorAll('[data-shopee-save]').forEach(function (b) {
    b.addEventListener('click', async function () {
      var prod = b.getAttribute('data-shopee-save');
      var input = box.querySelector('[data-shopee-input="' + prod + '"]');
      var st = box.querySelector('[data-shopee-status="' + prod + '"]');
      var u = input.value.trim();
      if (!validShopeeLink(u)) {
        st.textContent = 'Esse link não parece o seu link de divulgação da Shopee. Gera ele no app da Shopee, na página do produto, e cola aqui de novo.';
        st.classList.add('err');
        logAppEvent('shopee_link_invalid', { product: prod });
        return;
      }
      var links = JSON.parse(JSON.stringify(me.affiliate_links || {}));
      links[prod] = links[prod] || {};
      links[prod].shopee = u;
      var res = await sb.from('creators').update({ affiliate_links: links }).eq('id', me.id).select().single();
      if (res.error) { st.textContent = 'Não salvou. Tenta de novo.'; st.classList.add('err'); return; }
      me = res.data;
      logAppEvent('shopee_link_saved', { product: prod });
      loadShopeeGuide();
    });
  });
}

/* ============================================================
   Modulo Piloto: primeiro acesso da criadora importada,
   confirmar dados e boas-vindas personalizado por segmento.
   Gracioso: se a migration do piloto ainda nao rodou, as
   buscas falham e o fluxo mostra o caminho do cadastro normal.
============================================================ */
var faState = { step: 1, whatsapp: '', name: '', email: '', username: '', found: null };
function saveFaState() {
  try { sessionStorage.setItem('faState', JSON.stringify({ step: faState.step, whatsapp: faState.whatsapp, name: faState.name, email: faState.email, username: faState.username })); } catch (e) {}
}
function restoreFaState() {
  try {
    var s = JSON.parse(sessionStorage.getItem('faState') || 'null');
    if (s && s.whatsapp) {
      faState = Object.assign(faState, s);
      if ($('faWhats')) $('faWhats').value = faState.whatsapp;
      if ($('faEmail')) $('faEmail').value = faState.email || '';
      if ($('faUsername')) $('faUsername').value = faState.username || '';
    }
  } catch (e) {}
}
function faDots(step) {
  document.querySelectorAll('#faDots span').forEach(function (d, i) {
    d.classList.toggle('on', i === step - 1);
    d.classList.toggle('done', i < step - 1);
  });
}
function faShowStep(n) {
  faState.step = n;
  [1, 2, 3, 4].forEach(function (i) {
    var el = $('faStep' + i);
    if (el) el.classList.toggle('hidden', i !== n);
  });
  faDots(n);
  saveFaState();
  window.scrollTo(0, 0);
}
async function faFind() {
  var whats = normalizeWa($('faWhats').value);
  if (whats.length < 12) { setStatus('faStatus1', 'Falta seu WhatsApp com DDD.', true); return; }
  var btn = $('faFindBtn'); btn.disabled = true;
  setStatus('faStatus1', 'Procurando seu cadastro...');
  $('faFoundCard').classList.add('hidden');
  try {
    var r = await sb.rpc('pilot_lookup', { p_whatsapp: whats, p_email: null });
    btn.disabled = false;
    if (r.error) throw r.error;
    var d = r.data || {};
    if (!d.found) {
      setStatus('faStatus1', 'Não achei cadastro com esse número. Confere o número, ou cria sua conta no cadastro normal que a equipe te ativa.', true);
      return;
    }
    if (d.claimed) {
      setStatus('faStatus1', 'Esse cadastro já foi ativado. É só entrar com seu WhatsApp, seu @ ou seu e-mail e sua senha.', true);
      return;
    }
    faState.whatsapp = whats;
    faState.found = d;
    faState.name = d.first_name || '';
    setStatus('faStatus1', '');
    $('faFoundTitle').textContent = 'Te achei, ' + (d.first_name || 'criadora') + '!';
    var prod = d.product_focus ? (PRODUCT_NAME[d.product_focus] || d.product_focus) : '';
    $('faFoundText').textContent = 'Cadastro de ' + [d.city, d.state].filter(Boolean).join('/') + (prod ? ', produto principal ' + prod : '') + '. Confere se é você e continua.';
    $('faFoundCard').classList.remove('hidden');
    if (d.has_email) {
      $('faEmailHint').textContent = 'A gente já tem um e-mail seu salvo, começando com ' + (d.email_hint || 'seu e-mail') + '. No próximo passo você confirma ele.';
    } else {
      $('faEmailHint').textContent = '';
    }
    saveFaState();
  } catch (e) {
    btn.disabled = false;
    setStatus('faStatus1', 'Não deu para procurar agora. Tenta de novo em um minutinho, ou cria sua conta no cadastro normal.', true);
  }
}
async function faEmailNext() {
  var email = $('faEmail').value.trim().toLowerCase();
  if (!email) { setStatus('faEmailStatus', 'Escreve seu e-mail, ou toca em Pular por enquanto.', true); return; }
  if (!validEmail(email)) { setStatus('faEmailStatus', 'Esse e-mail não parece certo. Confere e tenta de novo.', true); return; }
  var ok = await emailAvailable(email, null);
  if (ok === false) { setStatus('faEmailStatus', 'Esse e-mail já está em outra conta. Usa outro e-mail, ou pula e resolve depois em Meus dados.', true); return; }
  faState.email = email;
  setStatus('faEmailStatus', '');
  faShowStep(3);
}
async function faCheckUsername() {
  var u = cleanUsername($('faUsername').value);
  $('faUsername').value = u;
  if (!u) { setStatus('faUserStatus', ''); return true; }
  if (!validUsername(u)) { setStatus('faUserStatus', 'De 3 a 20 caracteres: letras minúsculas, números, ponto e underline, sem começar com ponto.', true); return false; }
  var ok = await usernameAvailable(u, null);
  if (ok === true) { setStatus('faUserStatus', '@' + u + ' está livre. É seu se você quiser.'); return true; }
  if (ok === false) { setStatus('faUserStatus', 'Esse @ já está em uso. Escolhe outro, por favor.', true); return false; }
  setStatus('faUserStatus', '');
  return true;
}
async function faUserNext() {
  var u = cleanUsername($('faUsername').value);
  if (!validUsername(u)) { setStatus('faUserStatus', 'Escolhe seu @: de 3 a 20 caracteres, letras minúsculas, números, ponto e underline.', true); return; }
  var ok = await faCheckUsername();
  if (!ok) return;
  faState.username = u;
  faShowStep(4);
}
async function faCreate() {
  var pass = $('faPass').value;
  var pass2 = $('faPass2').value;
  if (pass.length < 6) { setStatus('faStatus4', 'Sua senha precisa de pelo menos 6 caracteres.', true); return; }
  if (pass !== pass2) { setStatus('faStatus4', 'As senhas não conferem. Digita a mesma senha nos dois campos.', true); return; }
  var btn = $('faCreateBtn'); btn.disabled = true;
  setStatus('faStatus4', 'Criando sua conta...');
  var res = await sb.auth.signUp({
    email: waEmail(faState.whatsapp),
    password: pass,
    options: { data: { whatsapp: faState.whatsapp, name: faState.name, username: faState.username, contact_email: faState.email } }
  });
  if (res.error) {
    btn.disabled = false;
    if ((res.error.message || '').indexOf('already registered') > -1) {
      setStatus('faStatus4', 'Esse WhatsApp já tem conta. Volta e toca em Entrar.', true);
    } else {
      setStatus('faStatus4', 'Algo deu errado. Confere sua internet e tenta de novo.', true);
    }
    return;
  }
  if (!res.data.session) {
    btn.disabled = false;
    setStatus('faStatus4', 'Conta criada. Agora toca em Entrar e use seu WhatsApp e sua senha. Na entrada a gente junta seu cadastro.');
    show('view-login');
    if ($('loginId')) $('loginId').value = faState.whatsapp;
    return;
  }
  // Garante username e e-mail na linha dela (a trigger pode nao
  // ter lido os metadados) e junta o cadastro importado.
  var userRes = await sb.auth.getUser();
  var uid = userRes.data.user && userRes.data.user.id;
  if (uid) {
    await sb.from('creators').update({ username: faState.username || null, contact_email: faState.email || null }).eq('id', uid);
    try { await sb.rpc('claim_pilot_import', {}); } catch (e) { /* sem a migration, cai no fluxo normal */ }
  }
  try { sessionStorage.removeItem('faState'); } catch (e) {}
  btn.disabled = false;
  setStatus('faStatus4', '');
  await afterLogin();
}

/* ---------- Confirmar dados ---------- */
var cfStep = 0;
var cfData = null;
var cfCorrections = {};
var CF_STEPS = ['address', 'name', 'instagram', 'product'];
function cfDots() {
  document.querySelectorAll('#cfDots span').forEach(function (d, i) {
    d.classList.toggle('on', i === cfStep);
    d.classList.toggle('done', i < cfStep);
  });
}
function addrBlock(m) {
  var lines = [];
  if (m.ship_name) lines.push(esc(m.ship_name));
  var street = [m.ship_street, m.ship_number].filter(Boolean).join(', ');
  if (m.ship_complement) street += ' · ' + m.ship_complement;
  if (street) lines.push(esc(street));
  if (m.ship_district) lines.push(esc(m.ship_district));
  var city = [m.ship_city, m.ship_state].filter(Boolean).join('/');
  if (city) lines.push(esc(city));
  if (m.ship_cep) lines.push('CEP ' + esc(m.ship_cep));
  return lines.length ? '<div class="addrBlock">' + lines.join('<br>') + '</div>' : '<div class="addrBlock">Você ainda não tem endereço salvo.</div>';
}
function cfBtns(extra) {
  return '<div class="cfBtns"><button class="btn" data-cf="ok">Está certo</button><button class="btn ghost" data-cf="fix">Corrigir</button></div>' +
    '<button class="linkBtn" data-cf="later" style="margin-top:10px;">Deixar para depois</button>' + (extra || '');
}
function showConfirm() {
  cfStep = 0;
  cfCorrections = {};
  cfRender();
  show('view-confirmar');
}
function cfRender() {
  cfDots();
  var box = $('cfCard');
  var step = CF_STEPS[cfStep];
  var total = CF_STEPS.length;
  var head = '<p class="hint">Passo ' + (cfStep + 1) + ' de ' + total + '</p>';
  if (step === 'address') {
    box.innerHTML = '<div class="card"><h3>Seu endereço de entrega</h3>' +
      '<p>É para este endereço que sua amostra vai. Confere com calma, é o dado mais importante.</p>' +
      addrBlock(me) + '<div id="cfEdit"></div>' + cfBtns() + '</div>';
  } else if (step === 'name') {
    box.innerHTML = '<div class="card"><h3>Seu nome e seu TikTok</h3>' +
      '<div class="addrBlock">' + esc(me.name || 'Sem nome salvo') + '<br>TikTok: ' + esc(me.tiktok_handle ? '@' + String(me.tiktok_handle).replace(/^@/, '') : 'não salvo') + '</div>' +
      '<div id="cfEdit"></div>' + cfBtns() + '</div>';
  } else if (step === 'instagram') {
    box.innerHTML = '<div class="card"><h3>Seu Instagram</h3>' +
      '<p>É nele que a collab com a Grivalle sai, no seu perfil.</p>' +
      '<div class="addrBlock">' + esc(me.instagram_handle ? '@' + String(me.instagram_handle).replace(/^@/, '') : 'Você ainda não salvou seu Instagram.') + '</div>' +
      '<div id="cfEdit"></div>' + cfBtns() + '</div>';
  } else {
    box.innerHTML = '<div class="card"><h3>Seu produto principal</h3>' +
      '<p>É o produto que você vende e grava hoje.</p>' +
      '<div class="addrBlock">' + esc(me.product_focus ? (PRODUCT_NAME[me.product_focus] || me.product_focus) : 'Ainda vai ser definido com a equipe.') + '</div>' +
      '<div id="cfEdit"></div>' + cfBtns() + '</div>';
  }
  box.querySelector('[data-cf="ok"]').addEventListener('click', function () { cfNext(); });
  box.querySelector('[data-cf="later"]').addEventListener('click', function () { cfNext(); });
  box.querySelector('[data-cf="fix"]').addEventListener('click', cfOpenEdit);
}
function cfOpenEdit() {
  var step = CF_STEPS[cfStep];
  var ed = $('cfEdit');
  if (step === 'address') {
    ed.innerHTML =
      '<label>Nome de quem recebe</label><input id="cfShipName" type="text">' +
      '<label>CEP</label><input id="cfCep" type="text" inputmode="numeric">' +
      '<label>Rua</label><input id="cfStreet" type="text">' +
      '<label>Número</label><input id="cfNumber" type="text">' +
      '<label>Complemento</label><input id="cfComplement" type="text">' +
      '<label>Bairro</label><input id="cfDistrict" type="text">' +
      '<label>Cidade</label><input id="cfCity" type="text">' +
      '<label>Estado (UF)</label><input id="cfState" type="text" maxlength="2">' +
      '<button class="btn" id="cfSaveBtn" style="margin-top:14px;">Salvar e continuar</button>';
    $('cfShipName').value = me.ship_name || '';
    $('cfCep').value = me.ship_cep || '';
    $('cfStreet').value = me.ship_street || '';
    $('cfNumber').value = me.ship_number || '';
    $('cfComplement').value = me.ship_complement || '';
    $('cfDistrict').value = me.ship_district || '';
    $('cfCity').value = me.ship_city || '';
    $('cfState').value = me.ship_state || '';
    $('cfCep').addEventListener('blur', function () { cepAutofill(this.value, { street: 'cfStreet', district: 'cfDistrict', city: 'cfCity', state: 'cfState' }); });
  } else if (step === 'name') {
    ed.innerHTML =
      '<label>Seu nome</label><input id="cfName" type="text">' +
      '<label>Seu @ no TikTok</label><input id="cfTiktok" type="text">' +
      '<button class="btn" id="cfSaveBtn" style="margin-top:14px;">Salvar e continuar</button>';
    $('cfName').value = me.name || '';
    $('cfTiktok').value = me.tiktok_handle || '';
  } else if (step === 'instagram') {
    ed.innerHTML =
      '<label>Seu @ no Instagram</label><input id="cfInstagram" type="text">' +
      '<button class="btn" id="cfSaveBtn" style="margin-top:14px;">Salvar e continuar</button>';
    $('cfInstagram').value = me.instagram_handle || '';
  } else {
    ed.innerHTML =
      '<label>Qual produto você quer como principal?</label>' +
      '<select id="cfProduct"><option value="MAGM7">MAG M7</option><option value="CREATINA">Creatina Skin</option></select>' +
      '<p class="hint">A troca do produto principal quem confirma é a equipe. Seu pedido fica anotado aqui e a gente fala com você.</p>' +
      '<button class="btn" id="cfSaveBtn" style="margin-top:14px;">Anotar e continuar</button>';
    $('cfProduct').value = me.product_focus || 'MAGM7';
  }
  $('cfSaveBtn').addEventListener('click', cfSaveEdit);
}
async function cfSaveEdit() {
  var step = CF_STEPS[cfStep];
  var patch = {};
  if (step === 'address') {
    var fields = { ship_name: 'cfShipName', ship_cep: 'cfCep', ship_street: 'cfStreet', ship_number: 'cfNumber', ship_complement: 'cfComplement', ship_district: 'cfDistrict', ship_city: 'cfCity', ship_state: 'cfState' };
    Object.keys(fields).forEach(function (k) {
      var v = $(fields[k]).value.trim() || null;
      if (v !== (me[k] || null)) cfCorrections[k] = v;
      patch[k] = v;
    });
  } else if (step === 'name') {
    var nm = $('cfName').value.trim() || null;
    var tk = $('cfTiktok').value.trim().replace(/^@/, '') || null;
    if (nm !== (me.name || null)) cfCorrections.name = nm;
    if (tk !== (me.tiktok_handle || null)) cfCorrections.tiktok_handle = tk;
    patch.name = nm; patch.tiktok_handle = tk;
  } else if (step === 'instagram') {
    var ig = $('cfInstagram').value.trim().replace(/^@/, '') || null;
    if (ig !== (me.instagram_handle || null)) cfCorrections.instagram_handle = ig;
    patch.instagram_handle = ig;
  } else {
    var pf = $('cfProduct').value;
    if (pf !== me.product_focus) cfCorrections.product_focus_review = pf;
    patch = null; // Troca de produto: so o pedido, quem muda e a equipe.
  }
  if (patch) {
    var res = await sb.from('creators').update(patch).eq('id', me.id).select().single();
    if (res.error) { setStatus('cfStatus', 'Não salvou agora. Tenta de novo.', true); return; }
    me = res.data;
  }
  setStatus('cfStatus', '');
  cfNext();
}
async function cfNext() {
  if (cfStep < CF_STEPS.length - 1) { cfStep++; cfRender(); return; }
  // Ultimo passo: fecha o fluxo com um evento so.
  try {
    var r = await sb.rpc('finish_pilot_confirmation', { p_corrections: cfCorrections });
    if (r.error) throw r.error;
  } catch (e) {
    // Sem a funcao (migration pendente), fecha local no banco dela.
    await sb.from('creators').update({ needs_confirmation: false, confirmed_at: new Date().toISOString() }).eq('id', me.id);
  }
  me.needs_confirmation = false;
  me.confirmed_at = new Date().toISOString();
  logAppEvent('pilot_data_confirmed', { corrections: Object.keys(cfCorrections).length });
  if (me.onboarding_segment && !me.onboarding_done) { showBoasvindas(); return; }
  $('appShell').classList.remove('hidden');
  go('view-home');
}

/* ---------- Boas-vindas por segmento ---------- */
var bvStep = 0;
var BV_CARDS = {
  SELLER: [
    { t: 'Seus números já estão aqui', body: function () { return 'Você vendeu <span class="big">' + money(window._pilotGmv30d || 0) + '</span> nos últimos 30 dias, e sua conta já nasce com seu nível e seus pontos valendo. Nada de começar do zero.'; }, btn: 'Continuar' },
    { t: 'Tudo em um lugar só', body: function () { return 'Seus vídeos, seus códigos e suas vendas ficam aqui agora. Sem mandar link no WhatsApp para cada passo.'; }, btn: 'Continuar' },
    { t: 'Manda o link de hoje', body: function () { return 'Postou hoje? Cola o link agora e o dia já conta na sua ofensiva.'; }, btn: 'Enviar meu link de hoje', view: 'view-enviar' }
  ],
  POSTER: [
    { t: 'Sua ofensiva começa hoje', body: function () { return 'Postou 1 vídeo ou link no dia, a chama acende. Você começa com 4 congelamentos para descansar sem perder a sequência.'; }, btn: 'Continuar' },
    { t: 'Sua amostra mora aqui agora', body: function () { return 'Pedido, envio e código de rastreio aparecem aqui na plataforma. Sem precisar perguntar no WhatsApp onde está.'; }, btn: 'Continuar' },
    { t: 'Manda o link de hoje', body: function () { return 'Você já está postando. Cola o link do vídeo de hoje e mantém o ritmo.'; }, btn: 'Enviar meu link de hoje', view: 'view-enviar' }
  ],
  DORMANT: [
    { t: 'Que bom te ver de volta', body: function () { return 'Você já vendeu com a gente e seu histórico está salvo aqui. Vamos retomar no seu ritmo, um vídeo por vez.'; }, btn: 'Continuar' },
    { t: 'Sua amostra está com você?', body: function () { return 'Seu produto já foi entregue. Confere seus dados, pega a ideia de hoje e grava o primeiro vídeo da volta.'; }, btn: 'Continuar' },
    { t: 'A ideia de hoje está pronta', body: function () { return 'Na tela inicial tem uma ideia de conteúdo de hoje, com roteiro curto. Salva ela e o dia já começa.'; }, btn: 'Ver a ideia de hoje', view: 'view-home' }
  ]
};
function bvDots() {
  document.querySelectorAll('#bvDots span').forEach(function (d, i) {
    d.classList.toggle('on', i === bvStep);
    d.classList.toggle('done', i < bvStep);
  });
}
async function showBoasvindas() {
  bvStep = 0;
  var first = (me.name || 'criadora').split(' ')[0];
  $('bvTitle').textContent = 'Bem-vinda, ' + first + '!';
  // GMV 30d dela para o cartao do segmento SELLER.
  var since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  var sr = await sb.from('sales_daily').select('gmv').eq('creator_id', me.id).gte('sale_date', since);
  window._pilotGmv30d = (sr.data || []).reduce(function (a, r) { return a + Number(r.gmv || 0); }, 0);
  bvRender();
  show('view-boasvindas');
}
function bvRender() {
  bvDots();
  var cards = BV_CARDS[me.onboarding_segment] || BV_CARDS.POSTER;
  var c = cards[bvStep];
  var box = $('bvCard');
  box.innerHTML = '<div class="card segCard"><h3>' + esc(c.t) + '</h3><p>' + c.body() + '</p>' +
    '<button class="btn" id="bvBtn">' + esc(c.btn) + '</button></div>';
  $('bvBtn').addEventListener('click', async function () {
    if (bvStep < cards.length - 1) { bvStep++; bvRender(); return; }
    await sb.from('creators').update({ onboarding_done: true }).eq('id', me.id);
    me.onboarding_done = true;
    logAppEvent('pilot_onboarding_done', { segment: me.onboarding_segment });
    $('appShell').classList.remove('hidden');
    go(c.view || 'view-home');
  });
}

/* ---------- Username para quem ja tinha conta ---------- */
function showUsernamePrompt() {
  if ($('unInput') && me && me.name) $('unInput').value = suggestUsername(me.name);
  show('view-username');
}
async function unCheck() {
  var u = cleanUsername($('unInput').value);
  if (!u) { setStatus('unStatus', ''); return true; }
  if (!validUsername(u)) { setStatus('unStatus', 'De 3 a 20 caracteres: letras minúsculas, números, ponto e underline, sem começar com ponto.', true); return false; }
  var ok = await usernameAvailable(u, me ? me.id : null);
  if (ok === true) { setStatus('unStatus', '@' + u + ' está livre.'); return true; }
  if (ok === false) { setStatus('unStatus', 'Esse @ já está em uso. Escolhe outro, por favor.', true); return false; }
  return true;
}
async function unSave() {
  var u = cleanUsername($('unInput').value);
  if (!validUsername(u)) { setStatus('unStatus', 'Escolhe seu @: de 3 a 20 caracteres, letras minúsculas, números, ponto e underline.', true); return; }
  if (!(await unCheck())) return;
  var res = await sb.from('creators').update({ username: u }).eq('id', me.id).select().single();
  if (res.error) { setStatus('unStatus', 'Esse @ já está em uso ou não salvou. Escolhe outro, por favor.', true); return; }
  me = res.data;
  window._usernamePromptSeen = true;
  $('appShell').classList.remove('hidden');
  go('view-home');
}
