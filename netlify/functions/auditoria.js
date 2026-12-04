// Netlify Function: auditoria (trilha de acessos e alteracoes)
//
// A tabela `auditoria_eventos` nao tem acesso pelo navegador: so esta funcao (chave de servico) le e grava.
// Ninguem altera nem apaga registros (o banco bloqueia). O IP de cada acesso e guardado CIFRADO.
//
// Acoes (POST, corpo JSON { acao, ... }):
//   registrar -> qualquer pessoa logada: { evento: 'login'|'abertura_app'|'tela', tela? }
//   resumo    -> gestor: por pessoa, ultimo acesso, quantidade de acessos e aparelhos
//   listar    -> gestor: { func_id?, evento?, tabela?, de?, ate?, limite?, antes_id? }
//   exportar  -> gestor: mesmos filtros, devolve CSV (a exportacao tambem fica registrada)
//
// Marco Civil da Internet (art. 15): guardar os registros de acesso a aplicacao por no minimo 6 meses.
// Esta funcao nao apaga nada.

var identidade = require('./lib/identidade');
var cripto = require('./lib/cripto');

var EVENTOS_APP = ['login', 'abertura_app', 'tela'];
var LIMITE_PADRAO = 100;
var LIMITE_MAX = 500;
var LIMITE_EXPORT = 20000;

function resp(status, obj) {
  return { statusCode: status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(obj) };
}
function sbUrl() { return process.env.SUPABASE_URL || 'https://wkiwpszvhprjkilppdbr.supabase.co'; }
function hdr() { var k = process.env.SUPABASE_SERVICE_KEY; return { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }; }
function h(event, nome) {
  var hs = event.headers || {};
  return hs[nome] || hs[nome.toLowerCase()] || '';
}

function ipDe(event) {
  var ip = h(event, 'x-nf-client-connection-ip') || h(event, 'client-ip') || String(h(event, 'x-forwarded-for')).split(',')[0].trim();
  return String(ip || '').trim().slice(0, 64) || null;
}

// Le o session_id do JWT (o token ja foi validado pelo Supabase em identidade.identificar)
function sessaoDe(token) {
  try {
    var p = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString('utf8'));
    return /^[0-9a-f-]{36}$/i.test(p.session_id || '') ? p.session_id : null;
  } catch (e) { return null; }
}

function dataValida(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? s : null; }
function proximoDia(s) { var d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }
function inteiro(v) { var n = parseInt(v, 10); return n > 0 ? n : null; }
function texto(v, max) { return String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').slice(0, max); }

async function gravar(linha) {
  var r = await fetch(sbUrl() + '/rest/v1/auditoria_eventos', {
    method: 'POST', headers: Object.assign({ Prefer: 'return=minimal' }, hdr()), body: JSON.stringify(linha)
  });
  return r.ok;
}

async function existe(query) {
  var r = await fetch(sbUrl() + '/rest/v1/auditoria_eventos?' + query + '&select=id&limit=1', { headers: hdr() });
  if (!r.ok) return false;
  var j = await r.json();
  return Array.isArray(j) && j.length > 0;
}

function filtros(corpo) {
  var q = [];
  var f = inteiro(corpo.func_id); if (f) q.push('func_id=eq.' + f);
  if (corpo.evento) q.push('evento=eq.' + encodeURIComponent(texto(corpo.evento, 30)));
  if (corpo.tabela) q.push('tabela=eq.' + encodeURIComponent(texto(corpo.tabela, 60)));
  var de = dataValida(corpo.de), ate = dataValida(corpo.ate);
  if (de) q.push('quando=gte.' + encodeURIComponent(de + 'T00:00:00-03:00'));
  if (ate) q.push('quando=lt.' + encodeURIComponent(proximoDia(ate) + 'T00:00:00-03:00'));
  return q;
}

function linhaPublica(e) {
  return {
    id: e.id, quando: e.quando, func_id: e.func_id, nome: e.nome, perfil: e.perfil, evento: e.evento, origem: e.origem,
    tabela: e.tabela, registro_id: e.registro_id, operacao: e.operacao, detalhe: e.detalhe,
    user_agent: e.user_agent, ip: cripto.decifrarSeguro(e.ip_cifrado), session_id: e.session_id
  };
}

function csvCel(v) {
  if (v === null || v === undefined) return '';
  var s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return resp(405, { codigo: 'METODO_NAO_PERMITIDO', mensagem: 'Use POST.' });
  var m = /^Bearer (.+)$/.exec((event.headers && (event.headers.authorization || event.headers.Authorization)) || '');
  var token = m ? m[1] : '';
  var id = await identidade.identificar(token);
  if (!id.ok) return resp(id.status, { codigo: id.codigo, mensagem: id.mensagem });
  var corpo = {};
  try { corpo = JSON.parse(event.body || '{}'); } catch (e) { return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Corpo inválido.' }); }

  var ator = { auth_user_id: id.uid, func_id: id.funcId, nome: id.funcionaria.nome || null, perfil: id.perfil, session_id: sessaoDe(token) };

  if (corpo.acao === 'registrar') {
    var ev = String(corpo.evento || '');
    if (EVENTOS_APP.indexOf(ev) < 0) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Evento inválido.' });
    var sess = ator.session_id;
    if (sess && ev === 'login' && await existe('session_id=eq.' + sess + '&evento=eq.login')) return resp(200, { ok: true, repetido: true });
    var desde = encodeURIComponent(new Date(Date.now() - 30 * 60000).toISOString());
    if (sess && ev === 'abertura_app' && await existe('session_id=eq.' + sess + '&evento=eq.abertura_app&quando=gte.' + desde)) return resp(200, { ok: true, repetido: true });
    var tela = ev === 'tela' ? texto(corpo.tela, 60) : null;
    if (ev === 'tela') {
      if (!tela) return resp(400, { codigo: 'DADOS_INVALIDOS', mensagem: 'Tela não informada.' });
      var dez = encodeURIComponent(new Date(Date.now() - 10 * 60000).toISOString());
      if (sess && await existe('session_id=eq.' + sess + '&evento=eq.tela&detalhe->>tela=eq.' + encodeURIComponent(tela) + '&quando=gte.' + dez)) return resp(200, { ok: true, repetido: true });
    }
    var ip = ipDe(event), ipc = null;
    if (ip && cripto.disponivel()) { try { ipc = cripto.cifrar(ip); } catch (e) { ipc = null; } }
    var linha = Object.assign({}, ator, {
      evento: ev, origem: 'app', user_agent: texto(h(event, 'user-agent'), 300) || null, ip_cifrado: ipc,
      detalhe: ev === 'tela' ? { tela: tela } : (ip && !ipc ? { ip: 'não registrado (chave de criptografia ausente)' } : null)
    });
    var ok = await gravar(linha);
    return ok ? resp(200, { ok: true }) : resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível registrar.' });
  }

  // Daqui para baixo: so gestor
  if (id.perfil !== 'gestor') return resp(403, { codigo: 'SEM_PERMISSAO', mensagem: 'Apenas gestores veem a auditoria.' });

  if (corpo.acao === 'resumo') {
    var desde90 = encodeURIComponent(new Date(Date.now() - 90 * 86400000).toISOString());
    var re = await fetch(sbUrl() + '/rest/v1/auditoria_eventos?evento=eq.login&quando=gte.' + desde90 + '&select=func_id,nome,perfil,quando,user_agent,ip_cifrado&order=quando.desc&limit=5000', { headers: hdr() });
    var rf = await fetch(sbUrl() + '/rest/v1/funcionarias?select=id,nome,perfil,ativa,data_demissao&order=nome.asc', { headers: hdr() });
    if (!re.ok || !rf.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível ler os acessos.' });
    var evs = await re.json(), fs = await rf.json();
    var por = {};
    evs.forEach(function (e) {
      var p = por[e.func_id] || (por[e.func_id] = { ultimo: null, ultimo_aparelho: null, ultimo_ip: null, acessos_30d: 0, acessos_90d: 0, aparelhos: {} });
      if (!p.ultimo) { p.ultimo = e.quando; p.ultimo_aparelho = e.user_agent; p.ultimo_ip = cripto.decifrarSeguro(e.ip_cifrado); }
      p.acessos_90d++;
      if (Date.now() - new Date(e.quando).getTime() <= 30 * 86400000) p.acessos_30d++;
      if (e.user_agent) p.aparelhos[e.user_agent] = 1;
    });
    await gravar(Object.assign({}, ator, { evento: 'leitura', origem: 'app', tabela: 'auditoria_eventos', operacao: 'resumo', detalhe: { acao: 'resumo de acessos' } }));
    return resp(200, { ok: true, pessoas: fs.map(function (f) {
      var p = por[f.id] || {};
      return { func_id: f.id, nome: f.nome, perfil: f.perfil, ativa: f.ativa, ultimo_acesso: p.ultimo || null, ultimo_aparelho: p.ultimo_aparelho || null, ultimo_ip: p.ultimo_ip || null,
        acessos_30d: p.acessos_30d || 0, acessos_90d: p.acessos_90d || 0, aparelhos_distintos: p.aparelhos ? Object.keys(p.aparelhos).length : 0 };
    }) });
  }

  if (corpo.acao === 'listar' || corpo.acao === 'exportar') {
    var exp = corpo.acao === 'exportar';
    var q = filtros(corpo);
    var lim = exp ? LIMITE_EXPORT : Math.min(inteiro(corpo.limite) || LIMITE_PADRAO, LIMITE_MAX);
    var antes = inteiro(corpo.antes_id); if (antes && !exp) q.push('id=lt.' + antes);
    var rl = await fetch(sbUrl() + '/rest/v1/auditoria_eventos?' + q.concat(['select=*', 'order=id.desc', 'limit=' + lim]).join('&'), { headers: hdr() });
    if (!rl.ok) return resp(502, { codigo: 'FALHA', mensagem: 'Não foi possível ler a auditoria.' });
    var linhas = (await rl.json()).map(linhaPublica);
    await gravar(Object.assign({}, ator, { evento: exp ? 'exportacao' : 'leitura', origem: 'app', tabela: 'auditoria_eventos', operacao: corpo.acao,
      detalhe: { filtros: { func_id: corpo.func_id || null, evento: corpo.evento || null, tabela: corpo.tabela || null, de: corpo.de || null, ate: corpo.ate || null }, linhas: linhas.length } }));
    if (!exp) return resp(200, { ok: true, eventos: linhas, proximo: linhas.length === lim ? linhas[linhas.length - 1].id : null });
    var cab = ['id', 'quando (UTC)', 'pessoa', 'perfil', 'evento', 'origem', 'tabela', 'registro', 'operacao', 'detalhe', 'ip', 'aparelho', 'sessao'];
    var csv = '﻿' + cab.join(';') + '\n' + linhas.map(function (e) {
      return [e.id, e.quando, e.nome, e.perfil, e.evento, e.origem, e.tabela, e.registro_id, e.operacao, e.detalhe, e.ip, e.user_agent, e.session_id].map(csvCel).join(';');
    }).join('\n');
    return resp(200, { ok: true, arquivo: 'auditoria-' + new Date().toISOString().slice(0, 10) + '.csv', csv: csv, linhas: linhas.length });
  }

  return resp(400, { codigo: 'ACAO_INVALIDA', mensagem: 'Ação inválida.' });
};
