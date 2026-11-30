// Netlify Function: holerites
// Único caminho do app para ler/gravar as tabelas `holerites` e `holerite_lotes`
// (elas ficam fechadas para a chave anon, com RLS ligado e sem políticas).
// Exige o login (JWT do Supabase Auth). A chave de serviço fica só em process.env.
//
// Ações (POST, corpo JSON { acao, ... }):
//   meus     -> qualquer funcionária ativa: lista só os próprios holerites JÁ COMPARTILHADOS (enviado/assinado)
//   assinar  -> qualquer funcionária ativa: confirma a assinatura do próprio holerite compartilhado { id }
//   baixar   -> funcionária: link de 60 s do PDF do PRÓPRIO holerite compartilhado { id }; gestora: de qualquer um da empresa
//   listar   -> gestor: holerites e últimos lotes da empresa
//   nomes    -> gestor: nomes do PDF já conhecidos (nome do PDF -> funcionária)
//   enviar_arquivo -> gestor: guarda o PDF de UMA funcionária no Drive { func_id, mes, ano, pdf_base64 } -> { path }
//   importar -> gestor: cria o lote e os holerites
//                { mes, ano, pdf_nome, itens:[{ func_id, nome_pdf, paginas[], arquivo_path }] }  (PDF separado por pessoa)
//   descartar-> gestor: apaga arquivos enviados que não chegaram a ser usados { paths[] }
//   marcar   -> gestor: { id, status } ou { todos:true, mes, ano } (pendente -> enviado)
//
// O PDF de cada pessoa fica no Google Drive do dono (lib/drive.js; 'drive:<id>' em arquivo_path), fora do Supabase.
// Arquivos antigos podem estar no bucket PRIVADO `holerites-privados` (sem políticas: só a chave de
// serviço acessa). A funcionária nunca recebe o caminho: pede `baixar`, o servidor confere que o
// holerite é dela e devolve um link que expira em 60 segundos.
//
// O perfil vem do app_metadata do usuário (lib/identidade.js), nunca da tabela funcionarias.
//
// Variável opcional HOLERITES_ADMIN_FUNC_IDS (ex.: "1,7"): se definida, só esses ids
// de funcionária (que também precisam ser gestores) podem listar/importar/marcar.

var crypto = require('crypto');
var BUCKET = 'holerites-privados';

function resp(status, obj) {
  return { statusCode: status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(obj) };
}

// Mesma regra do index.html (hlNorm): sem acento, maiúsculas, só letras separadas por 1 espaço.
function normNome(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]+/g, ' ').trim();
}

var identidade = require('./lib/identidade');
var drive = require('./lib/drive');

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return resp(405, { codigo: 'METODO_NAO_PERMITIDO', mensagem: 'Use POST.' });
  var sbUrl = process.env.SUPABASE_URL || 'https://wkiwpszvhprjkilppdbr.supabase.co';
  var svc = process.env.SUPABASE_SERVICE_KEY;
  if (!svc) return resp(500, { codigo: 'SERVIDOR_NAO_CONFIGURADO', mensagem: 'Servidor sem configuração.' });
  var H = { apikey: svc, Authorization: 'Bearer ' + svc, 'Content-Type': 'application/json' };

  async function rest(metodo, caminho, corpo, retornar) {
    var h = Object.assign({}, H);
    if (retornar) h.Prefer = 'return=representation';
    var r = await fetch(sbUrl + '/rest/v1/' + caminho, { method: metodo, headers: h, body: corpo ? JSON.stringify(corpo) : undefined });
    var tx = await r.text();
    var j = [];
    try { j = tx ? JSON.parse(tx) : []; } catch (e) {}
    return { ok: r.ok, status: r.status, j: j };
  }

  // 1) Quem chama? Precisa de JWT válido de uma funcionária ativa, com perfil liberado.
  var m = /^Bearer (.+)$/.exec((event.headers && (event.headers.authorization || event.headers.Authorization)) || '');
  var id = await identidade.identificar(m ? m[1] : '');
  if (!id.ok) return resp(id.status, { codigo: id.codigo, mensagem: id.mensagem });
  var quem = { id: id.funcId, perfil: id.perfil, empresa_id: id.funcionaria.empresa_id, nome: id.funcionaria.nome };

  var admins = String(process.env.HOLERITES_ADMIN_FUNC_IDS || '').split(',').map(function (s) { return parseInt(s, 10); }).filter(Boolean);
  var ehAdmin = quem.perfil === 'gestor' && (!admins.length || admins.indexOf(quem.id) >= 0);

  var corpo = {};
  try { corpo = JSON.parse(event.body || '{}'); } catch (e) {}
  var acao = String(corpo.acao || '');
  var emp = quem.empresa_id;
  var eq = emp ? '&empresa_id=eq.' + emp : '';

  function exigirAdmin() { return ehAdmin ? null : resp(403, { codigo: 'SEM_PERMISSAO', mensagem: 'Sem permissão para gerenciar holerites.' }); }
  function inteiro(v, min, max) { var n = parseInt(v, 10); return n >= min && n <= max ? n : null; }

  // URL do storage devolvida pelo Supabase vem relativa (/object/...): completa com o host.
  function urlStorage(rel) {
    if (/^https?:\/\//.test(rel)) return rel;
    return sbUrl + '/storage/v1' + (rel.charAt(0) === '/' ? rel : '/' + rel);
  }
  // 'drive:<id>' = arquivo no Google Drive do dono (novo). '<empresa>/<uuid>.pdf' = armazenamento privado antigo.
  function ehDrive(p) { return /^drive:[A-Za-z0-9_-]{10,128}$/.test(String(p || '')); }
  function caminhoValido(p) { return ehDrive(p) || new RegExp('^' + emp + '/[0-9a-f-]{36}\\.pdf$').test(String(p || '')); }
  async function apagarArquivo(p) {
    if (ehDrive(p)) { try { if (await drive.existe(p.slice(6))) await drive.apagar(p.slice(6)); } catch (e) { console.error('holerites: drive apagar', e); } return; }
    try { await fetch(sbUrl + '/storage/v1/object/' + BUCKET + '/' + p, { method: 'DELETE', headers: H }); } catch (e) {}
  }
  async function arquivoExiste(p) {
    if (ehDrive(p)) { try { return await drive.existe(p.slice(6)); } catch (e) { return false; } }
    var rin = await fetch(sbUrl + '/storage/v1/object/info/' + BUCKET + '/' + p, { headers: H });
    return rin.ok;
  }
  // Tira o caminho do arquivo da resposta: o navegador só fica sabendo SE existe arquivo.
  function semCaminho(l) {
    var o = Object.assign({}, l);
    o.tem_arquivo = !!o.arquivo_path;
    delete o.arquivo_path;
    return o;
  }

  try {
    // ── funcionária: só os próprios, e só os que a gestora já compartilhou ──
    if (acao === 'meus') {
      var rm = await rest('GET', 'holerites?func_id=eq.' + quem.id + '&status=in.(enviado,assinado)&select=id,mes,ano,status,assinado_em,arquivo_path&order=ano.desc,mes.desc');
      if (!rm.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível carregar.' });
      return resp(200, { holerites: rm.j.map(semCaminho) });
    }
    if (acao === 'assinar') {
      var idA = inteiro(corpo.id, 1, 2147483647);
      if (!idA) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Holerite inválido.' });
      // só dá para assinar o que já foi compartilhado (status enviado)
      var ra = await rest('PATCH', 'holerites?id=eq.' + idA + '&func_id=eq.' + quem.id + '&status=eq.enviado', { status: 'assinado', assinado_em: new Date().toISOString() }, true);
      if (!ra.ok || !ra.j.length) return resp(404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Holerite não encontrado.' });
      return resp(200, { ok: true });
    }

    // ── PDF do holerite: da própria funcionária (já compartilhado) ou, para a gestora, de qualquer uma ──
    if (acao === 'baixar') {
      var idB = inteiro(corpo.id, 1, 2147483647);
      if (!idB) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Holerite inválido.' });
      var rb = await rest('GET', 'holerites?id=eq.' + idB + eq + '&select=id,func_id,status,arquivo_path');
      var hb = rb.ok && rb.j.length ? rb.j[0] : null;
      // mesma resposta para "não existe" e "não é seu": não revela que o holerite existe
      if (!hb) return resp(404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Holerite não encontrado.' });
      if (!ehAdmin && (hb.func_id !== quem.id || (hb.status !== 'enviado' && hb.status !== 'assinado'))) {
        return resp(404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Holerite não encontrado.' });
      }
      if (!hb.arquivo_path) return resp(404, { codigo: 'SEM_ARQUIVO', mensagem: 'O arquivo deste holerite ainda não está disponível.' });
      if (ehDrive(hb.arquivo_path)) {
        try {
          var buf = await drive.baixar(hb.arquivo_path.slice(6));
          return resp(200, { pdf_base64: buf.toString('base64') });
        } catch (e) { console.error('holerites: drive baixar', e); return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível abrir o arquivo agora.' }); }
      }
      var rsb = await fetch(sbUrl + '/storage/v1/object/sign/' + BUCKET + '/' + hb.arquivo_path, { method: 'POST', headers: H, body: JSON.stringify({ expiresIn: 60 }) });
      var jsb = {};
      try { jsb = await rsb.json(); } catch (e) {}
      if (!rsb.ok || !jsb.signedURL) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível abrir o arquivo agora.' });
      return resp(200, { url: urlStorage(jsb.signedURL) });
    }

    // ── gestor ──
    if (acao === 'listar') {
      var n1 = exigirAdmin(); if (n1) return n1;
      var rl = await Promise.all([
        rest('GET', 'holerites?select=id,func_id,mes,ano,status,enviado_em,assinado_em,lote_id,arquivo_path,paginas' + eq + '&order=created_at.desc'),
        rest('GET', 'holerite_lotes?select=id,mes,ano,pdf_nome,total_encontrados,status,created_at' + eq + '&order=created_at.desc&limit=5')
      ]);
      if (!rl[0].ok || !rl[1].ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível carregar.' });
      return resp(200, { holerites: rl[0].j.map(semCaminho), lotes: rl[1].j });
    }

    // nomes do PDF que a gestora já confirmou antes (nome do PDF -> funcionária)
    if (acao === 'nomes') {
      var nN = exigirAdmin(); if (nN) return nN;
      var rno = await rest('GET', 'holerite_nomes?select=func_id,nome_norm' + eq);
      if (!rno.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível carregar.' });
      return resp(200, { nomes: rno.j });
    }

    // guarda o PDF de UMA funcionária no Google Drive do dono (não fica no Supabase)
    if (acao === 'enviar_arquivo') {
      var nE = exigirAdmin(); if (nE) return nE;
      if (!emp) return resp(403, { codigo: 'SEM_PERMISSAO', mensagem: 'Usuária sem empresa vinculada.' });
      if (!drive.configurado()) return resp(503, { codigo: 'SEM_DRIVE', mensagem: 'O Google Drive ainda não foi configurado no servidor. Nada foi salvo.' });
      var fidE = inteiro(corpo.func_id, 1, 2147483647), mesE = inteiro(corpo.mes, 1, 12), anoE = inteiro(corpo.ano, 2024, 2100);
      var b64 = String(corpo.pdf_base64 || '');
      if (!fidE || !mesE || !anoE || !b64 || b64.length > 4000000 || !/^[A-Za-z0-9+\/=]+$/.test(b64)) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Arquivo inválido.' });
      var bytesE = Buffer.from(b64, 'base64');
      if (bytesE.length < 100 || bytesE.slice(0, 5).toString('latin1') !== '%PDF-') return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'O arquivo não é um PDF.' });
      var rfe = await rest('GET', 'funcionarias?id=eq.' + fidE + eq + '&select=id,nome');
      if (!rfe.ok || !rfe.j.length) return resp(400, { codigo: 'FUNCIONARIA_INVALIDA', mensagem: 'Funcionária não pertence à empresa.' });
      var nomeArq = 'Holerite ' + anoE + '-' + (mesE < 10 ? '0' : '') + mesE + ' - ' + (normNome(rfe.j[0].nome) || 'funcionaria') + '.pdf';
      try {
        var idDrive = await drive.enviar(nomeArq, bytesE);
        return resp(200, { path: 'drive:' + idDrive });
      } catch (e) { console.error('holerites: drive enviar', e); return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível guardar o arquivo no Google Drive.' }); }
    }

    // apaga arquivos enviados que não chegaram a virar holerite (importação interrompida)
    if (acao === 'descartar') {
      var nD = exigirAdmin(); if (nD) return nD;
      var pathsD = (Array.isArray(corpo.paths) ? corpo.paths : []).filter(caminhoValido).slice(0, 100);
      if (pathsD.length) {
        var rus = await rest('GET', 'holerites?arquivo_path=in.(' + pathsD.join(',') + ')' + eq + '&select=arquivo_path');
        var emUso = {};
        (rus.ok ? rus.j : []).forEach(function (x) { emUso[x.arquivo_path] = true; });
        for (var di = 0; di < pathsD.length; di++) {
          if (!emUso[pathsD[di]]) await apagarArquivo(pathsD[di]);
        }
      }
      return resp(200, { ok: true });
    }

    if (acao === 'importar') {
      var n2 = exigirAdmin(); if (n2) return n2;
      var mes = inteiro(corpo.mes, 1, 12), ano = inteiro(corpo.ano, 2024, 2100);
      var pdfNome = String(corpo.pdf_nome || '').slice(0, 200);

      // ── formato novo: um PDF separado por pessoa, já conferido pela gestora ──
      if (Array.isArray(corpo.itens)) {
        var itens = corpo.itens;
        if (!mes || !ano || !emp || !itens.length || itens.length > 500) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Dados do lote inválidos.' });
        var vistosF = {}, vistosP = {};
        for (var ii = 0; ii < itens.length; ii++) {
          var it = itens[ii] || {};
          var fid = inteiro(it.func_id, 1, 2147483647);
          var pgs = (Array.isArray(it.paginas) ? it.paginas : []).map(function (v) { return parseInt(v, 10); });
          var pgsOk = pgs.length > 0 && pgs.length <= 50 && pgs.every(function (v) { return v >= 1 && v <= 5000; });
          if (!fid || !pgsOk || !caminhoValido(it.arquivo_path)) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Item de holerite inválido.' });
          if (vistosF[fid] || vistosP[it.arquivo_path]) return resp(400, { codigo: 'DUPLICADO', mensagem: 'Há duas entradas para a mesma funcionária ou o mesmo arquivo.' });
          vistosF[fid] = true; vistosP[it.arquivo_path] = true;
          it.func_id = fid; it.paginas = pgs;
        }
        var idsN = itens.map(function (x) { return x.func_id; });
        var rfn = await rest('GET', 'funcionarias?id=in.(' + idsN.join(',') + ')' + eq + '&select=id');
        if (!rfn.ok || rfn.j.length !== idsN.length) return resp(400, { codigo: 'FUNCIONARIA_INVALIDA', mensagem: 'Há funcionárias que não pertencem à empresa.' });
        // cada arquivo precisa ter chegado ao armazenamento
        for (var ij = 0; ij < itens.length; ij++) {
          if (!(await arquivoExiste(itens[ij].arquivo_path))) return resp(400, { codigo: 'ARQUIVO_NAO_ENVIADO', mensagem: 'Um dos arquivos não chegou ao servidor. Tente de novo.' });
        }

        // um arquivo já ligado a um holerite nunca pode ser ligado a outro (evita mandar o PDF de uma pessoa para outra)
        var pathsN = itens.map(function (x) { return x.arquivo_path; });
        var rusa = await rest('GET', 'holerites?arquivo_path=in.(' + pathsN.join(',') + ')&select=id');
        if (!rusa.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível conferir os arquivos.' });
        if (rusa.j.length) return resp(400, { codigo: 'ARQUIVO_EM_USO', mensagem: 'Um dos arquivos já pertence a outro holerite.' });

        var rlote2 = await rest('POST', 'holerite_lotes', { empresa_id: emp, mes: mes, ano: ano, pdf_nome: pdfNome, total_encontrados: itens.length, status: 'pronto' }, true);
        if (!rlote2.ok || !rlote2.j.length) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível criar o lote.' });
        var lote2 = rlote2.j[0].id;

        var rex2 = await rest('GET', 'holerites?mes=eq.' + mes + '&ano=eq.' + ano + '&func_id=in.(' + idsN.join(',') + ')' + eq + '&select=id,func_id,arquivo_path');
        if (!rex2.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível conferir os holerites existentes.' });
        var jaTem2 = {};
        rex2.j.forEach(function (e) { jaTem2[e.func_id] = e; });
        var antigos = [];
        for (var ik = 0; ik < itens.length; ik++) {
          var item = itens[ik], ex = jaTem2[item.func_id];
          var dadosH = { lote_id: lote2, status: 'pendente', arquivo_path: item.arquivo_path, paginas: item.paginas, enviado_em: null, assinado_em: null };
          if (ex) {
            var rup = await rest('PATCH', 'holerites?id=eq.' + ex.id + eq, dadosH);
            if (!rup.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível atualizar os holerites.' });
            if (ex.arquivo_path && ex.arquivo_path !== item.arquivo_path) antigos.push(ex.arquivo_path);
          } else {
            var rcr = await rest('POST', 'holerites', Object.assign({ empresa_id: emp, func_id: item.func_id, mes: mes, ano: ano }, dadosH));
            if (!rcr.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível criar os holerites.' });
          }
        }
        // lembra "nome no PDF -> funcionária" para a próxima vez (só nomes com 2+ palavras)
        try {
          for (var il = 0; il < itens.length; il++) {
            var nn = normNome(itens[il].nome_pdf);
            if (nn.split(' ').length < 2) continue;
            await fetch(sbUrl + '/rest/v1/holerite_nomes?on_conflict=empresa_id,nome_norm', {
              method: 'POST',
              headers: Object.assign({}, H, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
              body: JSON.stringify({ empresa_id: emp, func_id: itens[il].func_id, nome_norm: nn })
            });
          }
        } catch (e) { console.error('holerites: nomes', e); }
        // apaga o PDF antigo que foi substituído
        for (var ia = 0; ia < antigos.length; ia++) {
          await apagarArquivo(antigos[ia]);
        }
        return resp(200, { ok: true, lote_id: lote2, total: itens.length });
      }

      return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Formato de lote não aceito. Envie o PDF pelo app.' });
    }

    if (acao === 'marcar') {
      var n3 = exigirAdmin(); if (n3) return n3;
      var agora = new Date().toISOString();
      if (corpo.todos) {
        var mesT = inteiro(corpo.mes, 1, 12), anoT = inteiro(corpo.ano, 2024, 2100);
        if (!mesT || !anoT) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Mês inválido.' });
        var rt = await rest('PATCH', 'holerites?status=eq.pendente&mes=eq.' + mesT + '&ano=eq.' + anoT + eq, { status: 'enviado', enviado_em: agora }, true);
        if (!rt.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível atualizar.' });
        return resp(200, { ok: true, total: rt.j.length });
      }
      var idM = inteiro(corpo.id, 1, 2147483647);
      var st = String(corpo.status || '');
      if (!idM || (st !== 'enviado' && st !== 'assinado')) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Dados inválidos.' });
      var dados = st === 'enviado' ? { status: 'enviado', enviado_em: agora, assinado_em: null } : { status: 'assinado', assinado_em: agora };
      var rk = await rest('PATCH', 'holerites?id=eq.' + idM + eq, dados, true);
      if (!rk.ok || !rk.j.length) return resp(404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Holerite não encontrado.' });
      return resp(200, { ok: true });
    }

    return resp(400, { codigo: 'ACAO_INVALIDA', mensagem: 'Ação desconhecida.' });
  } catch (e) {
    console.error('holerites:', e);
    return resp(500, { codigo: 'ERRO', mensagem: 'Erro inesperado.' });
  }
};
