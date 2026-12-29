// Netlify Function: documentos-arquivos
// Arquivos anexados aos documentos enviados às funcionárias. O arquivo fica no bucket
// PRIVADO `documentos-privados` (sem políticas: só a chave de serviço acessa). A funcionária
// nunca recebe o caminho nem acesso direto: ela pede `abrir`, a função confere se o
// documento é dela e devolve um link assinado que expira em 60 segundos.
// Exige o login (JWT do Supabase Auth). A chave de serviço fica só em process.env.
//
// Ações (POST, corpo JSON { acao, ... }):
//   preparar -> gestor: { tipo_arquivo, tamanho } -> { path, upload_url } (o navegador envia o arquivo para upload_url)
//   criar    -> gestor: { nome, tipo, filial_id, func_ids[], exige_assinatura, arquivo_path, arquivo_nome }
//   abrir    -> gestor ou funcionária com acesso: { id } -> { url, nome } (e registra a abertura da funcionária)
//   minhas   -> funcionária: ids dos documentos cujo arquivo ela já abriu
//   resumo   -> gestor: quantas pessoas abriram o arquivo de cada documento
//   historico-> gestor: { id } -> quem abriu (quando, quantas vezes) e quem assinou
//   remover  -> gestor: { id } apaga o arquivo e o documento (e os arquivos assinados devolvidos)
//   preparar_devolucao -> funcionária: { documento_id, tipo_arquivo, tamanho } -> { path, upload_url } (arquivo assinado)
//   devolver -> funcionária: { documento_id, arquivo_path, arquivo_nome } registra o arquivo assinado dela (conta como assinado)
//   abrir_devolvido -> gestora (qualquer) ou funcionária (só o dela): { documento_id, func_id } -> { url, nome }
//
// Quem vê o documento (mesma regra da tela):
//   func_ids preenchido -> só quem está na lista; senão filial_id vazio (todas) ou igual à filial da funcionária.

var crypto = require('crypto');
var identidade = require('./lib/identidade');

var BUCKET = 'documentos-privados';
var MAX_BYTES = 15 * 1024 * 1024;
var EXT_DEV = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
var EXT = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx'
};

function resp(status, obj) {
  return { statusCode: status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(obj) };
}

function inteiro(v, min, max) { var n = parseInt(v, 10); return n >= min && n <= max ? n : null; }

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

  // URL do storage devolvida pelo Supabase vem relativa (/object/...): completa com o host.
  function urlStorage(rel) {
    if (/^https?:\/\//.test(rel)) return rel;
    return sbUrl + '/storage/v1' + (rel.charAt(0) === '/' ? rel : '/' + rel);
  }

  // 1) Quem chama? JWT válido de uma funcionária ativa, com perfil liberado.
  var m = /^Bearer (.+)$/.exec((event.headers && (event.headers.authorization || event.headers.Authorization)) || '');
  var id = await identidade.identificar(m ? m[1] : '');
  if (!id.ok) return resp(id.status, { codigo: id.codigo, mensagem: id.mensagem });
  var quem = { id: id.funcId, perfil: id.perfil, empresa_id: id.funcionaria.empresa_id };
  var ehGestor = quem.perfil === 'gestor';
  var emp = quem.empresa_id;
  if (!emp) return resp(403, { codigo: 'SEM_PERMISSAO', mensagem: 'Usuária sem empresa vinculada.' });

  // Mesma regra da tela: func_ids preenchido -> só quem está na lista; senão filial vazia (todas) ou igual à dela.
  async function podeVer(d) {
    if (Array.isArray(d.func_ids) && d.func_ids.length) return d.func_ids.indexOf(quem.id) >= 0;
    var rme = await rest('GET', 'funcionarias?id=eq.' + quem.id + '&select=filial_id');
    var minhaFilial = rme.ok && rme.j.length ? rme.j[0].filial_id : null;
    return !d.filial_id || d.filial_id === minhaFilial;
  }

  var corpo = {};
  try { corpo = JSON.parse(event.body || '{}'); } catch (e) {}
  var acao = String(corpo.acao || '');

  function exigirGestor() { return ehGestor ? null : resp(403, { codigo: 'SEM_PERMISSAO', mensagem: 'Somente a gestora pode fazer isso.' }); }

  try {
    // ── gestor: reserva o lugar do arquivo e devolve o endereço de envio ──
    if (acao === 'preparar') {
      var n1 = exigirGestor(); if (n1) return n1;
      var ext = EXT[String(corpo.tipo_arquivo || '')];
      var tam = inteiro(corpo.tamanho, 1, MAX_BYTES);
      if (!ext) return resp(400, { codigo: 'TIPO_INVALIDO', mensagem: 'Tipo de arquivo não permitido. Use PDF, imagem, Word ou Excel.' });
      if (!tam) return resp(400, { codigo: 'TAMANHO_INVALIDO', mensagem: 'O arquivo precisa ter no máximo 15 MB.' });
      var path = emp + '/' + crypto.randomUUID() + '.' + ext;
      var rs = await fetch(sbUrl + '/storage/v1/object/upload/sign/' + BUCKET + '/' + path, { method: 'POST', headers: H, body: '{}' });
      var js = {};
      try { js = await rs.json(); } catch (e) {}
      if (!rs.ok || !js.url) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível preparar o envio do arquivo.' });
      return resp(200, { path: path, upload_url: urlStorage(js.url) });
    }

    // ── gestor: registra o documento (o arquivo já foi enviado) ──
    if (acao === 'criar') {
      var n2 = exigirGestor(); if (n2) return n2;
      var nome = String(corpo.nome || '').trim().slice(0, 200);
      var tipo = String(corpo.tipo || 'outro').slice(0, 40);
      if (!nome) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Digite o nome do documento.' });
      var ap = String(corpo.arquivo_path || '');
      var okPath = new RegExp('^' + emp + '/[0-9a-f-]{36}\\.(pdf|jpg|png|webp|docx|xlsx)$').test(ap);
      if (!okPath) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Arquivo inválido.' });
      var ri = await fetch(sbUrl + '/storage/v1/object/info/' + BUCKET + '/' + ap, { headers: H });
      if (!ri.ok) return resp(400, { codigo: 'ARQUIVO_NAO_ENVIADO', mensagem: 'O arquivo não chegou ao servidor. Tente enviar de novo.' });

      var ids = (Array.isArray(corpo.func_ids) ? corpo.func_ids : []).map(function (v) { return parseInt(v, 10); }).filter(Boolean);
      ids = ids.filter(function (v, i) { return ids.indexOf(v) === i; });
      var filial = corpo.filial_id ? inteiro(corpo.filial_id, 1, 2147483647) : null;
      if (ids.length) {
        if (ids.length > 500) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Vendedoras demais.' });
        var rf = await rest('GET', 'funcionarias?id=in.(' + ids.join(',') + ')&empresa_id=eq.' + emp + '&select=id');
        if (!rf.ok || rf.j.length !== ids.length) return resp(400, { codigo: 'FUNCIONARIA_INVALIDA', mensagem: 'Há vendedoras que não pertencem à empresa.' });
        filial = null;
      }
      var rc = await rest('POST', 'documentos', {
        nome: nome, tipo: tipo, empresa_id: emp, filial_id: filial,
        func_ids: ids.length ? ids : null,
        exige_assinatura: corpo.exige_assinatura !== false,
        arquivo_path: ap, arquivo_nome: String(corpo.arquivo_nome || '').slice(0, 200)
      }, true);
      if (!rc.ok || !rc.j.length) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível registrar o documento.' });
      return resp(200, { ok: true, id: rc.j[0].id });
    }

    // ── gestor ou funcionária: link temporário do arquivo ──
    if (acao === 'abrir') {
      var idD = inteiro(corpo.id, 1, 9007199254740991);
      if (!idD) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Documento inválido.' });
      var rd = await rest('GET', 'documentos?id=eq.' + idD + '&empresa_id=eq.' + emp + '&select=id,nome,filial_id,func_ids,arquivo_path,arquivo_nome');
      var d = rd.ok && rd.j.length ? rd.j[0] : null;
      // mesma resposta para "não existe" e "não é para você": não revela que o documento existe
      if (!d || !d.arquivo_path) return resp(404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Arquivo não encontrado.' });
      if (!ehGestor) {
        if (!(await podeVer(d))) return resp(404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Arquivo não encontrado.' });
      }
      var rsg = await fetch(sbUrl + '/storage/v1/object/sign/' + BUCKET + '/' + d.arquivo_path, { method: 'POST', headers: H, body: JSON.stringify({ expiresIn: 60 }) });
      var jsg = {};
      try { jsg = await rsg.json(); } catch (e) {}
      if (!rsg.ok || !jsg.signedURL) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível abrir o arquivo agora.' });

      // Histórico: só conta abertura de funcionária (a gestora conferindo o arquivo não conta).
      // Falha ao gravar o histórico não impede a pessoa de abrir o arquivo.
      if (!ehGestor) {
        try {
          var agoraL = new Date().toISOString();
          var rlt = await rest('GET', 'documento_leituras?documento_id=eq.' + idD + '&func_id=eq.' + quem.id + '&select=id,total_aberturas');
          if (rlt.ok && rlt.j.length) {
            await rest('PATCH', 'documento_leituras?id=eq.' + rlt.j[0].id, { ultima_abertura: agoraL, total_aberturas: (rlt.j[0].total_aberturas || 0) + 1 });
          } else {
            await rest('POST', 'documento_leituras', { documento_id: idD, func_id: quem.id, empresa_id: emp, primeira_abertura: agoraL, ultima_abertura: agoraL, total_aberturas: 1 });
          }
        } catch (e) { console.error('documentos-arquivos: histórico', e); }
      }
      return resp(200, { url: urlStorage(jsg.signedURL), nome: d.arquivo_nome || d.nome });
    }

    // ── funcionária: reserva o lugar do arquivo assinado ──
    if (acao === 'preparar_devolucao') {
      var idP = inteiro(corpo.documento_id, 1, 9007199254740991);
      var extD = EXT_DEV[String(corpo.tipo_arquivo || '')];
      var tamD = inteiro(corpo.tamanho, 1, MAX_BYTES);
      if (!idP) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Documento inválido.' });
      if (!extD) return resp(400, { codigo: 'TIPO_INVALIDO', mensagem: 'Envie um PDF ou uma foto (JPG, PNG ou WEBP).' });
      if (!tamD) return resp(400, { codigo: 'TAMANHO_INVALIDO', mensagem: 'O arquivo precisa ter no máximo 15 MB.' });
      var rdp = await rest('GET', 'documentos?id=eq.' + idP + '&empresa_id=eq.' + emp + '&select=id,filial_id,func_ids,exige_assinatura');
      var dp = rdp.ok && rdp.j.length ? rdp.j[0] : null;
      if (!dp || dp.exige_assinatura === false || !(await podeVer(dp))) return resp(404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Documento não encontrado.' });
      var pathD = emp + '/dev/' + crypto.randomUUID() + '.' + extD;
      var rsd = await fetch(sbUrl + '/storage/v1/object/upload/sign/' + BUCKET + '/' + pathD, { method: 'POST', headers: H, body: '{}' });
      var jsd = {};
      try { jsd = await rsd.json(); } catch (e) {}
      if (!rsd.ok || !jsd.url) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível preparar o envio do arquivo.' });
      return resp(200, { path: pathD, upload_url: urlStorage(jsd.url) });
    }

    // ── funcionária: registra o arquivo assinado (já enviado). Troca o anterior, se houver. ──
    if (acao === 'devolver') {
      var idV = inteiro(corpo.documento_id, 1, 9007199254740991);
      var apd = String(corpo.arquivo_path || '');
      if (!idV) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Documento inválido.' });
      if (!new RegExp('^' + emp + '/dev/[0-9a-f-]{36}\\.(pdf|jpg|png|webp)$').test(apd)) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Arquivo inválido.' });
      var rdv = await rest('GET', 'documentos?id=eq.' + idV + '&empresa_id=eq.' + emp + '&select=id,filial_id,func_ids,exige_assinatura');
      var dv = rdv.ok && rdv.j.length ? rdv.j[0] : null;
      if (!dv || dv.exige_assinatura === false || !(await podeVer(dv))) return resp(404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Documento não encontrado.' });
      var riv = await fetch(sbUrl + '/storage/v1/object/info/' + BUCKET + '/' + apd, { headers: H });
      if (!riv.ok) return resp(400, { codigo: 'ARQUIVO_NAO_ENVIADO', mensagem: 'O arquivo não chegou ao servidor. Tente enviar de novo.' });
      // um arquivo só pode pertencer a um registro (ninguém reaproveita o caminho de outra pessoa)
      var ruso = await rest('GET', 'documento_devolvidos?arquivo_path=eq.' + encodeURIComponent(apd) + '&select=id');
      if (!ruso.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível registrar o arquivo.' });
      if (ruso.j.length) return resp(409, { codigo: 'ARQUIVO_EM_USO', mensagem: 'Este arquivo já foi registrado.' });
      var rant = await rest('GET', 'documento_devolvidos?documento_id=eq.' + idV + '&func_id=eq.' + quem.id + '&select=id,arquivo_path');
      if (!rant.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível registrar o arquivo.' });
      var nomeV = String(corpo.arquivo_nome || '').slice(0, 200);
      var rgv;
      if (rant.j.length) rgv = await rest('PATCH', 'documento_devolvidos?id=eq.' + rant.j[0].id, { arquivo_path: apd, arquivo_nome: nomeV, enviado_em: new Date().toISOString() });
      else rgv = await rest('POST', 'documento_devolvidos', { empresa_id: emp, documento_id: idV, func_id: quem.id, arquivo_path: apd, arquivo_nome: nomeV });
      if (!rgv.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível registrar o arquivo.' });
      if (rant.j.length) await fetch(sbUrl + '/storage/v1/object/' + BUCKET + '/' + rant.j[0].arquivo_path, { method: 'DELETE', headers: H });
      // devolver o arquivo assinado conta como assinatura do documento
      var rja = await rest('GET', 'documento_assinaturas?documento_id=eq.' + idV + '&func_id=eq.' + quem.id + '&select=id');
      if (rja.ok && !rja.j.length) await rest('POST', 'documento_assinaturas', { documento_id: idV, func_id: quem.id, observacao: 'arquivo assinado enviado' });
      return resp(200, { ok: true });
    }

    // ── link temporário do arquivo assinado: gestora qualquer; funcionária só o dela ──
    if (acao === 'abrir_devolvido') {
      var idO = inteiro(corpo.documento_id, 1, 9007199254740991);
      var fO = ehGestor ? inteiro(corpo.func_id, 1, 9007199254740991) : quem.id;
      if (!idO || !fO) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Dados inválidos.' });
      var rdo = await rest('GET', 'documento_devolvidos?documento_id=eq.' + idO + '&func_id=eq.' + fO + '&empresa_id=eq.' + emp + '&select=arquivo_path,arquivo_nome');
      if (!rdo.ok || !rdo.j.length) return resp(404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Arquivo não encontrado.' });
      var rso = await fetch(sbUrl + '/storage/v1/object/sign/' + BUCKET + '/' + rdo.j[0].arquivo_path, { method: 'POST', headers: H, body: JSON.stringify({ expiresIn: 60 }) });
      var jso = {};
      try { jso = await rso.json(); } catch (e) {}
      if (!rso.ok || !jso.signedURL) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível abrir o arquivo agora.' });
      return resp(200, { url: urlStorage(jso.signedURL), nome: rdo.j[0].arquivo_nome || 'arquivo-assinado' });
    }

    // ── funcionária: quais documentos ela já abriu (para o aviso de "novo") ──
    if (acao === 'minhas') {
      var rmi = await rest('GET', 'documento_leituras?func_id=eq.' + quem.id + '&select=documento_id');
      if (!rmi.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível carregar.' });
      var rdev = await rest('GET', 'documento_devolvidos?func_id=eq.' + quem.id + '&select=documento_id,enviado_em');
      var devs = {};
      if (rdev.ok) rdev.j.forEach(function (x) { devs[x.documento_id] = x.enviado_em; });
      return resp(200, { abertos: rmi.j.map(function (x) { return x.documento_id; }), devolvidos: devs });
    }

    // ── gestor: quantas pessoas abriram o arquivo de cada documento ──
    if (acao === 'resumo') {
      var n4 = exigirGestor(); if (n4) return n4;
      var rre = await rest('GET', 'documento_leituras?empresa_id=eq.' + emp + '&select=documento_id');
      if (!rre.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível carregar.' });
      var cont = {};
      rre.j.forEach(function (x) { cont[x.documento_id] = (cont[x.documento_id] || 0) + 1; });
      return resp(200, { abriram: cont });
    }

    // ── gestor: quem abriu e quem assinou um documento ──
    if (acao === 'historico') {
      var n5 = exigirGestor(); if (n5) return n5;
      var idH = inteiro(corpo.id, 1, 9007199254740991);
      if (!idH) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Documento inválido.' });
      var rdh = await rest('GET', 'documentos?id=eq.' + idH + '&empresa_id=eq.' + emp + '&select=id,filial_id,func_ids,arquivo_path,exige_assinatura');
      if (!rdh.ok || !rdh.j.length) return resp(404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Documento não encontrado.' });
      var dh = rdh.j[0];
      var filtro = '';
      if (Array.isArray(dh.func_ids) && dh.func_ids.length) filtro = '&id=in.(' + dh.func_ids.join(',') + ')';
      else if (dh.filial_id) filtro = '&filial_id=eq.' + dh.filial_id;
      var rh = await Promise.all([
        rest('GET', 'funcionarias?ativa=eq.true&login=neq.admin&empresa_id=eq.' + emp + filtro + '&select=id,nome,filial_id&order=nome.asc'),
        rest('GET', 'documento_leituras?documento_id=eq.' + idH + '&select=func_id,primeira_abertura,ultima_abertura,total_aberturas'),
        rest('GET', 'documento_assinaturas?documento_id=eq.' + idH + '&select=func_id,assinado_em'),
        rest('GET', 'documento_devolvidos?documento_id=eq.' + idH + '&select=func_id,enviado_em,arquivo_nome')
      ]);
      if (!rh[0].ok || !rh[1].ok || !rh[2].ok || !rh[3].ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível carregar o histórico.' });
      var lei = {}, asn = {};
      rh[1].j.forEach(function (x) { lei[x.func_id] = x; });
      rh[2].j.forEach(function (x) { asn[x.func_id] = x; });
      var dev = {};
      rh[3].j.forEach(function (x) { dev[x.func_id] = x; });
      var pessoas = rh[0].j.map(function (p) {
        var l = lei[p.id], a = asn[p.id];
        return {
          func_id: p.id, nome: p.nome,
          primeira_abertura: l ? l.primeira_abertura : null,
          ultima_abertura: l ? l.ultima_abertura : null,
          total_aberturas: l ? l.total_aberturas : 0,
          assinado_em: a ? a.assinado_em : null,
          devolvido_em: dev[p.id] ? dev[p.id].enviado_em : null,
          devolvido_nome: dev[p.id] ? dev[p.id].arquivo_nome : null
        };
      });
      return resp(200, { tem_arquivo: !!dh.arquivo_path, exige_assinatura: dh.exige_assinatura !== false, pessoas: pessoas });
    }

    // ── gestor: apaga o arquivo e o documento ──
    if (acao === 'remover') {
      var n3 = exigirGestor(); if (n3) return n3;
      var idR = inteiro(corpo.id, 1, 9007199254740991);
      if (!idR) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Documento inválido.' });
      var rr = await rest('GET', 'documentos?id=eq.' + idR + '&empresa_id=eq.' + emp + '&select=id,arquivo_path');
      if (!rr.ok || !rr.j.length) return resp(404, { codigo: 'NAO_ENCONTRADO', mensagem: 'Documento não encontrado.' });
      if (rr.j[0].arquivo_path) {
        var rdel = await fetch(sbUrl + '/storage/v1/object/' + BUCKET + '/' + rr.j[0].arquivo_path, { method: 'DELETE', headers: H });
        if (!rdel.ok && rdel.status !== 404) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível apagar o arquivo.' });
      }
      var rdvs = await rest('GET', 'documento_devolvidos?documento_id=eq.' + idR + '&select=arquivo_path');
      if (rdvs.ok) {
        for (var q = 0; q < rdvs.j.length; q++) {
          var rdq = await fetch(sbUrl + '/storage/v1/object/' + BUCKET + '/' + rdvs.j[q].arquivo_path, { method: 'DELETE', headers: H });
          if (!rdq.ok && rdq.status !== 404) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível apagar os arquivos assinados.' });
        }
      }
      await rest('DELETE', 'documento_devolvidos?documento_id=eq.' + idR);
      await rest('DELETE', 'documento_assinaturas?documento_id=eq.' + idR);
      var rdoc = await rest('DELETE', 'documentos?id=eq.' + idR + '&empresa_id=eq.' + emp);
      if (!rdoc.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível remover o documento.' });
      return resp(200, { ok: true });
    }

    return resp(400, { codigo: 'ACAO_INVALIDA', mensagem: 'Ação desconhecida.' });
  } catch (e) {
    console.error('documentos-arquivos:', e);
    return resp(500, { codigo: 'ERRO', mensagem: 'Erro inesperado.' });
  }
};
