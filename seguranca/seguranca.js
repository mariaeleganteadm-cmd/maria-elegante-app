// Segurança e LGPD — política de privacidade, ciência no primeiro acesso, pedidos de titulares
// e auditoria de acessos (gestor). Carregado sob demanda pelo index.html.
// Fala com o banco pelo mesmo caminho do app (login do usuário + regras do banco) e com
// /.netlify/functions/auditoria. Nenhuma chave, segredo ou contato pessoal fica neste arquivo:
// o contato do encarregado é lido da tabela lgpd_config e editado pelo gestor na tela de pedidos.
(function () {
  'use strict';

  var TZ = 'America/Sao_Paulo';
  var VERSAO = '2026-11-30';

  var TIPOS = {
    confirmacao: 'Confirmar se vocês tratam meus dados',
    acesso: 'Ver quais dados meus vocês têm',
    correcao: 'Corrigir dados incorretos ou desatualizados',
    anonimizacao_eliminacao: 'Apagar ou anonimizar meus dados (quando a lei permitir)',
    portabilidade: 'Receber meus dados',
    compartilhamento: 'Saber com quem meus dados foram compartilhados',
    revogacao: 'Retirar um consentimento que dei',
    outro: 'Outro assunto de privacidade'
  };
  var STATUS = { aberto: 'Aberto', em_andamento: 'Em andamento', atendido: 'Atendido', recusado: 'Não atendido (com justificativa)' };
  var TABELAS = {
    funcionarias: 'Cadastro de funcionária', documento_assinaturas: 'Assinatura de documento', documentos: 'Documento', comunicados: 'Comunicado',
    vendas: 'Venda lançada', metas_mensais: 'Meta mensal', empresas: 'Dados da empresa', filiais: 'Loja', estoque_movimentos: 'Movimento de estoque',
    distribuicao: 'Distribuição', holerites: 'Holerite', holerite_lotes: 'Lote de holerites', holerite_nomes: 'Nomes de holerites',
    lgpd_pedidos: 'Pedido de LGPD', lgpd_ciencias: 'Ciência da política de privacidade', lgpd_config: 'Contato do encarregado', auditoria_eventos: 'Auditoria'
  };
  var OP = { INSERT: 'Criou', UPDATE: 'Alterou', DELETE: 'Apagou' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function dh(iso) { return iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'; }
  function dia(iso) { return iso ? new Date(iso + (String(iso).length === 10 ? 'T12:00:00' : '')).toLocaleDateString('pt-BR', { timeZone: TZ }) : '—'; }
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  function aparelho(ua) {
    ua = String(ua || '');
    if (!ua) return '—';
    var so = /iPhone|iPad|iPod/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Outro';
    var nav = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
    return nav + ' em ' + so;
  }

  // ── estilo próprio (prefixo sg-) ──
  function estilo() {
    if ($('sg-css')) return;
    var s = document.createElement('style'); s.id = 'sg-css';
    s.textContent =
      '.sg-wrap{max-width:900px;margin:0 auto;padding:0 0 24px}' +
      '.sg-pol h3{font-size:15px;font-weight:700;margin:16px 0 6px;color:var(--td,#00695C)}' +
      '.sg-pol p,.sg-pol li{font-size:14px;line-height:1.55;color:#333}' +
      '.sg-pol ul{margin:6px 0 6px 18px;padding:0}' +
      '.sg-tb{width:100%;border-collapse:collapse;font-size:13px}' +
      '.sg-tb th{text-align:left;background:var(--tl,#E0F2F1);color:var(--td,#00695C);padding:8px;font-weight:700;white-space:nowrap}' +
      '.sg-tb td{padding:8px;border-bottom:1px solid #eee;vertical-align:top}' +
      '.sg-scroll{overflow-x:auto}' +
      '.sg-b{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700}' +
      '.sg-ok{background:#E8F5E9;color:#2E7D32}.sg-wn{background:#FFF3E0;color:#E65100}.sg-no{background:#ECEFF1;color:#455A64}.sg-rd{background:#FFEBEE;color:#C62828}' +
      '.sg-row{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px}' +
      '.sg-row .fi{margin:0;min-width:140px;flex:1}' +
      '.sg-mut{font-size:12px;color:#777}' +
      '@media print{body *{visibility:hidden}.sg-print,.sg-print *{visibility:visible}.sg-print{position:absolute;left:0;top:0;width:100%}.sg-nop{display:none!important}}';
    document.head.appendChild(s);
  }

  // ── contato do encarregado (vem do banco) ──
  async function carregaCfg() {
    try {
      var r = await gt('lgpd_config', '?id=eq.1&select=encarregado_nome,encarregado_email');
      return Array.isArray(r) && r[0] ? r[0] : {};
    } catch (e) { return {}; }
  }

  // ── política de privacidade ──
  function politicaHtml(cfg) {
    cfg = cfg || {};
    var emp = (window.EMP && window.EMP.nome) || 'Maria Elegante';
    var contato = cfg.encarregado_nome || cfg.encarregado_email ?
      '<p><b>' + esc(cfg.encarregado_nome || 'Encarregado(a)') + '</b>' + (cfg.encarregado_email ? ' — <a href="mailto:' + esc(cfg.encarregado_email) + '">' + esc(cfg.encarregado_email) + '</a>' : '') + '. Você também pode usar o formulário desta tela.</p>' :
      '<p>Use o formulário desta tela. Ele chega direto para a gestão da empresa.</p>';
    return '<div class="sg-pol">' +
      '<p class="sg-mut">Versão ' + esc(VERSAO) + '. Este texto explica como a ' + esc(emp) + ' trata os seus dados pessoais neste sistema, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018, a LGPD).</p>' +
      '<h3>1. Quem é responsável pelos seus dados</h3><p>A ' + esc(emp) + ' é a controladora: ela decide para que e como os dados são usados.</p>' +
      '<h3>2. Quem cuida das suas dúvidas (encarregado)</h3>' + contato +
      '<h3>3. Quais dados tratamos</h3><ul>' +
      '<li><b>Cadastro:</b> nome, e-mail, telefone e função.</li>' +
      '<li><b>Vínculo de trabalho:</b> loja, metas, vendas atribuídas a você, módulos liberados, datas de admissão e demissão.</li>' +
      '<li><b>Documentos e holerites:</b> arquivos que a empresa envia para você e a confirmação de leitura ou assinatura (data, hora e aparelho).</li>' +
      '<li><b>Registros de acesso:</b> quando você entra e usa o sistema, o aparelho, o endereço IP e quais dados foram criados, alterados ou apagados.</li>' +
      '<li><b>Pedidos de privacidade:</b> o que você nos escrever nesta tela e as respostas.</li></ul>' +
      '<h3>4. Para que usamos e em que base legal</h3><ul>' +
      '<li>Gerir o vínculo de trabalho, metas, comissões e holerites — execução do contrato e obrigações trabalhistas (art. 7º, II e V).</li>' +
      '<li>Guardar registros de acesso ao sistema — obrigação legal (Marco Civil da Internet, art. 15) e segurança (art. 7º, IX).</li>' +
      '<li>Comprovar assinaturas e ciências de documentos — exercício regular de direitos (art. 7º, VI).</li></ul>' +
      '<p>Não usamos seus dados para publicidade nem os vendemos.</p>' +
      '<h3>5. Com quem compartilhamos</h3><ul>' +
      '<li>Serviços de tecnologia que operam o sistema por nossa conta: banco de dados e login (Supabase), hospedagem e servidor (Netlify) e o sistema de vendas (Azul). Alguns deles podem guardar dados em servidores fora do Brasil, sempre com contrato e medidas de segurança.</li>' +
      '<li>Autoridades públicas, quando a lei exigir.</li></ul>' +
      '<h3>6. Como protegemos</h3><ul>' +
      '<li>Acesso só com e-mail e senha, e cada pessoa vê apenas o que o perfil dela permite (gestora, gerente ou vendedora).</li>' +
      '<li>Dados de contato e IP guardados criptografados, com a chave separada do banco de dados.</li>' +
      '<li>Arquivos de holerites e documentos em área privada, abertos só pela pessoa a quem pertencem.</li>' +
      '<li>Registro de quem acessou e alterou dados, que não pode ser apagado.</li></ul>' +
      '<h3>7. Por quanto tempo guardamos</h3><p>Enquanto durar o vínculo de trabalho e pelos prazos que a lei exige depois dele (por exemplo, documentos trabalhistas e registros de acesso, no mínimo 6 meses). Depois disso, eliminamos ou anonimizamos, salvo quando a lei mandar guardar.</p>' +
      '<h3>8. Seus direitos (art. 18)</h3><p>Você pode pedir: confirmação de que tratamos seus dados; acesso; correção; anonimização, bloqueio ou eliminação do que for desnecessário ou excessivo; portabilidade; informação sobre com quem compartilhamos; e revogar um consentimento. Respondemos em até <b>15 dias</b>. Use o formulário desta tela.</p>' +
      '<h3>9. Se algo der errado</h3><p>Se houver um incidente de segurança que possa causar risco ou dano a você, comunicaremos você e a Autoridade Nacional de Proteção de Dados (ANPD), como a lei exige (art. 48).</p>' +
      '<h3>10. Reclamações</h3><p>Se não ficar satisfeita com a resposta, você pode reclamar à ANPD (<a href="https://www.gov.br/anpd" target="_blank" rel="noopener">gov.br/anpd</a>).</p>' +
      '</div>';
  }

  // ── ciência no primeiro acesso ──
  async function portao(f, proximo) {
    var seguir = function () { try { proximo(); } catch (e) { console.error(e); } };
    try {
      if (!f || !f.id) return seguir();
      var r = await gt('lgpd_ciencias', '?func_id=eq.' + f.id + '&versao=eq.' + encodeURIComponent(VERSAO) + '&select=id');
      if (!Array.isArray(r) || r.length) return seguir();
      estilo();
      var m = $('modal-lgpd');
      if (!m) return seguir();
      var cfg = await carregaCfg();
      m.style.display = 'block';
      $('modal-lgpd-body').innerHTML =
        '<div style="background:#fff;border-radius:16px;padding:20px;margin:16px auto;max-width:620px">' +
        '<div style="font-size:20px;font-weight:800;margin-bottom:4px"><i class="ti ti-shield-lock"></i> Privacidade e seus dados</div>' +
        '<div class="sg-mut" style="margin-bottom:8px">Leia com calma. Você pode rever este texto quando quiser, pelo botão de escudo no topo.</div>' +
        '<div style="max-height:46vh;overflow-y:auto;border:1px solid #eee;border-radius:10px;padding:4px 12px">' + politicaHtml(cfg) + '</div>' +
        '<label style="display:flex;gap:10px;align-items:flex-start;margin:14px 0;font-size:14px"><input type="checkbox" id="sg-ok" style="margin-top:3px"> <span>Li e estou ciente de como meus dados são tratados.</span></label>' +
        '<div id="sg-err" class="ae aer" style="display:none"></div>' +
        '<button class="btn bp" id="sg-ac" style="width:100%;justify-content:center" disabled>Continuar</button></div>';
      $('sg-ok').onchange = function () { $('sg-ac').disabled = !$('sg-ok').checked; };
      $('sg-ac').onclick = async function () {
        var b = $('sg-ac'); b.disabled = true;
        try {
          var x = await pt('lgpd_ciencias', { func_id: f.id, auth_user_id: (window.AUTH && AUTH.uid) || null, versao: VERSAO });
          if (!Array.isArray(x)) throw new Error((x && x.message) || 'Falha ao salvar.');
          m.style.display = 'none'; seguir();
        } catch (e) {
          var er = $('sg-err'); er.textContent = 'Não foi possível registrar agora. Tente de novo.'; er.style.display = 'block'; b.disabled = false;
        }
      };
    } catch (e) { console.error('LGPD:', e); seguir(); }
  }

  // ── chamada ao servidor ──
  async function aud(acao, dados) {
    var tk = await authToken();
    if (!tk) return { ok: false, j: { mensagem: 'Sessão expirada. Entre novamente.' } };
    try {
      var r = await fetch('/.netlify/functions/auditoria', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk }, body: JSON.stringify(Object.assign({ acao: acao }, dados || {})) });
      var j = {}; try { j = await r.json(); } catch (x) {}
      return { ok: r.ok, j: j };
    } catch (e) { return { ok: false, j: { mensagem: 'Sem conexão com o servidor.' } }; }
  }

  function badgeStatus(st) {
    var c = st === 'atendido' ? 'sg-ok' : st === 'recusado' ? 'sg-no' : st === 'em_andamento' ? 'sg-wn' : 'sg-rd';
    return '<span class="sg-b ' + c + '">' + esc(STATUS[st] || st) + '</span>';
  }

  // ── todas: política e pedidos ──
  async function telaLgpd() {
    estilo();
    var f = S.func || {};
    var c = $('ct');
    c.innerHTML = '<div class="ld"><i class="ti ti-loader"></i>Carregando...</div>';
    var rs = await Promise.all([
      gt('lgpd_ciencias', '?func_id=eq.' + S.funcId + '&select=versao,aceito_em&order=aceito_em.desc&limit=1'),
      gt('lgpd_pedidos', '?func_id=eq.' + S.funcId + '&select=*&order=criado_em.desc'),
      carregaCfg()
    ]);
    var ci = Array.isArray(rs[0]) && rs[0][0], pd = Array.isArray(rs[1]) ? rs[1] : [];
    var h = '<div class="sg-wrap"><div class="h1"><i class="ti ti-shield-lock"></i> Privacidade e LGPD</div>' +
      '<div class="card">' + (ci ? '<div class="sg-mut" style="margin-bottom:8px"><i class="ti ti-circle-check" style="color:#2E7D32"></i> Você deu ciência desta política em ' + dh(ci.aceito_em) + ' (versão ' + esc(ci.versao) + ').</div>' : '') + politicaHtml(rs[2]) + '</div>' +
      '<div class="card"><h3 style="font-size:15px;font-weight:700;margin-bottom:10px"><i class="ti ti-message-question"></i> Fazer um pedido sobre meus dados</h3>' +
      '<div id="sg-er" class="ae aer" style="display:none"></div>' +
      '<div class="fi"><label>O que você precisa?</label><select id="sg-tipo">' + Object.keys(TIPOS).map(function (k) { return '<option value="' + k + '">' + esc(TIPOS[k]) + '</option>'; }).join('') + '</select></div>' +
      '<div class="fi"><label>Explique (opcional)</label><textarea id="sg-txt" rows="3" maxlength="1500" style="width:100%;font-size:16px;font-family:inherit"></textarea></div>' +
      '<button class="btn bp" id="sg-env" style="width:100%;justify-content:center"><i class="ti ti-send"></i> Enviar pedido</button>' +
      '<div class="sg-mut" style="margin-top:8px">Respondemos em até 15 dias. Você acompanha a resposta aqui mesmo.</div></div>' +
      '<div class="card"><h3 style="font-size:15px;font-weight:700;margin-bottom:10px">Meus pedidos</h3>' +
      (pd.length ? pd.map(function (p) {
        return '<div style="border-top:1px solid #eee;padding:10px 0"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>' + esc(TIPOS[p.tipo] || p.tipo) + '</b>' + badgeStatus(p.status) + '</div>' +
          '<div class="sg-mut">Enviado em ' + dh(p.criado_em) + ' · resposta até ' + dia(p.prazo_ate) + '</div>' +
          (p.mensagem ? '<div style="font-size:13px;margin-top:4px">' + esc(p.mensagem) + '</div>' : '') +
          (p.resposta ? '<div style="background:#F1F8E9;border-radius:8px;padding:8px;margin-top:6px;font-size:13px"><b>Resposta:</b> ' + esc(p.resposta) + '</div>' : '') + '</div>';
      }).join('') : '<div class="sg-mut">Você ainda não fez nenhum pedido.</div>') + '</div></div>';
    c.innerHTML = h;
    $('sg-env').onclick = async function () {
      var b = $('sg-env'), er = $('sg-er'); er.style.display = 'none'; b.disabled = true;
      try {
        var x = await pt('lgpd_pedidos', { func_id: S.funcId, nome: f.nome || null, tipo: $('sg-tipo').value, mensagem: ($('sg-txt').value || '').trim().slice(0, 1500) || null });
        if (!Array.isArray(x)) throw new Error((x && x.message) || 'Falha');
        telaLgpd();
      } catch (e) { er.textContent = 'Não foi possível enviar agora. Tente de novo.'; er.style.display = 'block'; b.disabled = false; }
    };
  }

  // ── gestor: acessos ──
  async function telaAcessos() {
    estilo();
    var c = $('ct'); c.innerHTML = '<div class="ld"><i class="ti ti-loader"></i>Carregando...</div>';
    var r = await aud('resumo');
    if (!r.ok) { c.innerHTML = '<div class="card"><div class="ae aer">' + esc(r.j.mensagem || 'Não foi possível carregar.') + '</div></div>'; return; }
    var ps = r.j.pessoas || [];
    c.innerHTML = '<div class="sg-wrap"><div class="h1"><i class="ti ti-user-search"></i> Acessos</div>' +
      '<div class="card"><div class="sg-mut" style="margin-bottom:8px">Entradas no sistema nos últimos 90 dias. O IP fica guardado criptografado e só aparece aqui para gestor. Toque em uma pessoa para ver o histórico completo dela.</div>' +
      '<div class="sg-scroll"><table class="sg-tb"><tr><th>Pessoa</th><th>Último acesso</th><th>Aparelho</th><th>IP</th><th>30 dias</th><th>90 dias</th><th>Aparelhos</th></tr>' +
      ps.map(function (p) {
        return '<tr style="cursor:pointer" onclick="segIrHistorico(' + Number(p.func_id) + ')"><td><b>' + esc(p.nome) + '</b><div class="sg-mut">' + esc(p.perfil || '') + (p.ativa === false ? ' · inativa' : '') + '</div></td>' +
          '<td>' + (p.ultimo_acesso ? dh(p.ultimo_acesso) : '<span class="sg-mut">nunca entrou</span>') + '</td><td>' + esc(aparelho(p.ultimo_aparelho)) + '</td><td>' + esc(p.ultimo_ip || '—') + '</td>' +
          '<td>' + Number(p.acessos_30d) + '</td><td>' + Number(p.acessos_90d) + '</td><td>' + Number(p.aparelhos_distintos) + '</td></tr>';
      }).join('') + '</table></div></div></div>';
  }

  // ── gestor: histórico ──
  var H = { func: '', evento: '', tabela: '', de: '', ate: '', linhas: [], proximo: null, pessoas: null };

  function descreve(e) {
    var t = TABELAS[e.tabela] || e.tabela || '';
    if (e.evento === 'login') return 'Entrou no sistema';
    if (e.evento === 'abertura_app') return 'Abriu o app';
    if (e.evento === 'tela') return 'Abriu a tela ' + esc((e.detalhe && e.detalhe.tela) || '');
    if (e.evento === 'exportacao') return 'Exportou a auditoria (' + Number((e.detalhe && e.detalhe.linhas) || 0) + ' linhas)';
    if (e.evento === 'leitura') return 'Consultou a auditoria';
    if (e.evento === 'alteracao') {
      var cols = e.detalhe ? Object.keys(e.detalhe) : [];
      var mud = cols.map(function (k) {
        var v = e.detalhe[k];
        if (v && typeof v === 'object') return esc(k) + ': ' + esc(v.de == null ? '(vazio)' : v.de) + ' → ' + esc(v.para == null ? '(vazio)' : v.para);
        return esc(k) + ': ' + esc(v);
      });
      return (OP[e.operacao] || esc(e.operacao)) + ' <b>' + esc(t) + '</b>' + (e.registro_id ? ' #' + esc(e.registro_id) : '') + (mud.length ? '<div class="sg-mut">' + mud.join(' · ') + '</div>' : '');
    }
    return esc(e.evento);
  }

  function filtrosAtuais() {
    return { func_id: H.func || undefined, evento: H.evento || undefined, tabela: H.tabela || undefined, de: H.de || undefined, ate: H.ate || undefined };
  }

  async function carregarHistorico(mais) {
    var r = await aud('listar', Object.assign(filtrosAtuais(), { limite: 100, antes_id: mais ? H.proximo : undefined }));
    var el = $('sg-lista');
    if (!el) return;
    if (!r.ok) { el.innerHTML = '<div class="ae aer">' + esc(r.j.mensagem || 'Não foi possível carregar.') + '</div>'; return; }
    H.linhas = mais ? H.linhas.concat(r.j.eventos) : r.j.eventos; H.proximo = r.j.proximo;
    pintaLista();
  }

  function pintaLista() {
    var el = $('sg-lista'); if (!el) return;
    el.innerHTML = H.linhas.length ?
      '<div class="sg-scroll"><table class="sg-tb"><tr><th>Quando</th><th>Pessoa</th><th>O que fez</th><th>IP</th><th>Aparelho</th></tr>' +
      H.linhas.map(function (e) {
        return '<tr><td style="white-space:nowrap">' + dh(e.quando) + '</td><td>' + esc(e.nome || (e.origem === 'servidor' ? 'Sistema' : '—')) + '<div class="sg-mut">' + esc(e.perfil || '') + '</div></td><td>' + descreve(e) + '</td><td>' + esc(e.ip || '') + '</td><td>' + esc(aparelho(e.user_agent)) + '</td></tr>';
      }).join('') + '</table></div>' + (H.proximo ? '<button class="btn bsm sg-nop" id="sg-mais" style="margin-top:10px">Carregar mais</button>' : '') :
      '<div class="sg-mut">Nada encontrado com esses filtros.</div>';
    var b = $('sg-mais'); if (b) b.onclick = function () { carregarHistorico(true); };
  }

  async function telaHistorico() {
    estilo();
    var c = $('ct'); c.innerHTML = '<div class="ld"><i class="ti ti-loader"></i>Carregando...</div>';
    if (!H.de) { var d = new Date(); d.setDate(d.getDate() - 30); H.de = ymd(d); H.ate = ymd(new Date()); }
    if (!H.pessoas) { var rr = await aud('resumo'); H.pessoas = rr.ok ? rr.j.pessoas : []; }
    var evs = { '': 'Tudo', login: 'Entradas', abertura_app: 'Aberturas do app', tela: 'Telas abertas', alteracao: 'Alterações de dados', leitura: 'Consultas à auditoria', exportacao: 'Exportações' };
    c.innerHTML = '<div class="sg-wrap"><div class="h1"><i class="ti ti-history"></i> Histórico</div><div class="card sg-print">' +
      '<div class="sg-row sg-nop"><div class="fi"><label>Pessoa</label><select id="sg-f"><option value="">Todas</option>' + H.pessoas.map(function (p) { return '<option value="' + Number(p.func_id) + '"' + (String(H.func) === String(p.func_id) ? ' selected' : '') + '>' + esc(p.nome) + '</option>'; }).join('') + '</select></div>' +
      '<div class="fi"><label>O quê</label><select id="sg-e">' + Object.keys(evs).map(function (k) { return '<option value="' + k + '"' + (H.evento === k ? ' selected' : '') + '>' + esc(evs[k]) + '</option>'; }).join('') + '</select></div>' +
      '<div class="fi"><label>De</label><input type="date" id="sg-de" value="' + esc(H.de) + '"></div><div class="fi"><label>Até</label><input type="date" id="sg-ate" value="' + esc(H.ate) + '"></div>' +
      '<button class="btn bp bsm" id="sg-ap"><i class="ti ti-filter"></i> Filtrar</button></div>' +
      '<div class="sg-row sg-nop"><button class="btn bsm" id="sg-csv"><i class="ti ti-file-spreadsheet"></i> Exportar CSV</button><button class="btn bsm" id="sg-pdf"><i class="ti ti-printer"></i> Imprimir / salvar em PDF</button></div>' +
      '<div id="sg-lista"><div class="ld"><i class="ti ti-loader"></i>Carregando...</div></div></div></div>';
    $('sg-ap').onclick = function () { H.func = $('sg-f').value; H.evento = $('sg-e').value; H.de = $('sg-de').value; H.ate = $('sg-ate').value; carregarHistorico(false); };
    $('sg-pdf').onclick = function () { window.print(); };
    $('sg-csv').onclick = async function () {
      var b = $('sg-csv'); b.disabled = true;
      var r = await aud('exportar', filtrosAtuais());
      b.disabled = false;
      if (!r.ok) { alert(r.j.mensagem || 'Não foi possível exportar.'); return; }
      var blob = new Blob([r.j.csv], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = r.j.arquivo; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    };
    carregarHistorico(false);
  }

  // ── gestor: pedidos de LGPD e contato do encarregado ──
  async function telaPedidos() {
    estilo();
    var c = $('ct'); c.innerHTML = '<div class="ld"><i class="ti ti-loader"></i>Carregando...</div>';
    var rs = await Promise.all([gt('lgpd_pedidos', '?select=*&order=criado_em.desc'), carregaCfg()]);
    var pd = Array.isArray(rs[0]) ? rs[0] : [], cfg = rs[1] || {};
    var hoje = ymd(new Date());
    c.innerHTML = '<div class="sg-wrap"><div class="h1"><i class="ti ti-inbox"></i> Pedidos de LGPD</div>' +
      '<div class="card"><h3 style="font-size:15px;font-weight:700;margin-bottom:6px"><i class="ti ti-user-shield"></i> Encarregado (aparece na política)</h3>' +
      '<div class="sg-mut" style="margin-bottom:8px">A LGPD manda divulgar o nome e o contato de quem recebe os pedidos. Use um e-mail da empresa, de preferência.</div>' +
      '<div id="sg-cf-ok" class="ae aok" style="display:none"></div>' +
      '<div class="sg-row"><div class="fi"><label>Nome</label><input id="sg-cf-n" value="' + esc(cfg.encarregado_nome || '') + '" maxlength="80"></div><div class="fi"><label>E-mail</label><input id="sg-cf-e" type="email" value="' + esc(cfg.encarregado_email || '') + '" maxlength="120"></div>' +
      '<button class="btn bp bsm" onclick="segSalvarCfg()">Salvar</button></div></div>' +
      '<div class="card"><div class="sg-mut" style="margin-bottom:8px">A lei dá 15 dias para responder. O prazo vencido aparece em vermelho.</div>' +
      (pd.length ? pd.map(function (p) {
        var venc = p.status !== 'atendido' && p.status !== 'recusado' && p.prazo_ate < hoje;
        return '<div style="border-top:1px solid #eee;padding:12px 0"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>' + esc(p.nome || 'Funcionária #' + p.func_id) + ' — ' + esc(TIPOS[p.tipo] || p.tipo) + '</b>' + badgeStatus(p.status) + '</div>' +
          '<div class="sg-mut">Enviado em ' + dh(p.criado_em) + ' · prazo ' + (venc ? '<b style="color:#C62828">' + dia(p.prazo_ate) + ' (vencido)</b>' : dia(p.prazo_ate)) + '</div>' +
          (p.mensagem ? '<div style="font-size:13px;margin:4px 0">' + esc(p.mensagem) + '</div>' : '') +
          '<div class="sg-row" style="margin-top:8px"><div class="fi" style="flex:2"><label>Resposta</label><textarea id="sg-r-' + Number(p.id) + '" rows="2" style="width:100%;font-size:16px;font-family:inherit">' + esc(p.resposta || '') + '</textarea></div>' +
          '<div class="fi"><label>Situação</label><select id="sg-s-' + Number(p.id) + '">' + Object.keys(STATUS).map(function (k) { return '<option value="' + k + '"' + (p.status === k ? ' selected' : '') + '>' + esc(STATUS[k]) + '</option>'; }).join('') + '</select></div>' +
          '<button class="btn bp bsm" onclick="segResponder(' + Number(p.id) + ')">Salvar</button></div></div>';
      }).join('') : '<div class="sg-mut">Nenhum pedido recebido.</div>') + '</div></div>';
  }

  window.segSalvarCfg = async function () {
    var nome = ($('sg-cf-n').value || '').trim(), email = ($('sg-cf-e').value || '').trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { alert('E-mail inválido.'); return; }
    var x = await pk('lgpd_config', '?id=eq.1', { encarregado_nome: nome || null, encarregado_email: email || null, atualizado_em: new Date().toISOString() });
    if (!Array.isArray(x)) { alert('Não foi possível salvar agora.'); return; }
    var ok = $('sg-cf-ok'); ok.textContent = 'Contato salvo. Já aparece na política.'; ok.style.display = 'block';
  };
  window.segResponder = async function (id) {
    var st = $('sg-s-' + id).value, rs = ($('sg-r-' + id).value || '').trim();
    if ((st === 'atendido' || st === 'recusado') && !rs) { alert('Escreva a resposta para a funcionária antes de concluir o pedido.'); return; }
    var x = await pk('lgpd_pedidos', '?id=eq.' + id, { status: st, resposta: rs || null, respondido_em: new Date().toISOString(), respondido_por: S.funcId });
    if (!Array.isArray(x)) { alert('Não foi possível salvar agora.'); return; }
    telaPedidos();
  };
  window.segIrHistorico = function (funcId) {
    H.func = String(funcId); H.evento = ''; H.linhas = [];
    navTo('s-hist');
  };

  window.segTela = function (qual) {
    if (qual === 'lgpd') return telaLgpd();
    if (qual === 'acessos') return telaAcessos();
    if (qual === 'hist') return telaHistorico();
    if (qual === 'pedidos') return telaPedidos();
  };
  window.segPortao = portao;
})();
