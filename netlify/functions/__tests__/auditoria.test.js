// Teste local de auditoria + cripto com fetch simulado. Rodar: node netlify/functions/__tests__/auditoria.test.js
var assert = require('assert');
process.env.SUPABASE_SERVICE_KEY = 'svc-test';
process.env.SUPABASE_URL = 'http://sb.test';
process.env.CHAVE_CRIPTOGRAFIA = Buffer.alloc(32, 7).toString('base64');

var cripto = require('../lib/cripto');
var perfil = 'gestor', funcId = 16, eventos = [], calls = [];
var SESSAO = '11111111-1111-4111-8111-111111111111';
function jwt(sess) { return 'x.' + Buffer.from(JSON.stringify({ session_id: sess })).toString('base64') + '.y'; }

global.fetch = async function (url, opt) {
  opt = opt || {}; var m = opt.method || 'GET'; calls.push({ url: url, method: m, body: opt.body });
  var J = function (s, o) { return { ok: s < 300, status: s, text: async function () { return JSON.stringify(o); }, json: async function () { return o; } }; };
  if (url.indexOf('/auth/v1/user') > 0) return J(200, { id: 'u1', app_metadata: { perfil: perfil, func_id: funcId } });
  if (url.indexOf('/rest/v1/funcionarias?id=eq.' + funcId) > 0) return J(200, [{ id: funcId, nome: 'Jonatas', empresa_id: 1 }]);
  if (url.indexOf('/rest/v1/funcionarias?select=id,nome') > 0) return J(200, [{ id: 16, nome: 'Jonatas', perfil: 'gestor', ativa: true }, { id: 3, nome: 'Ana', perfil: 'vendedora', ativa: true }]);
  if (url.indexOf('/rest/v1/auditoria_eventos') > 0 && m === 'POST') { eventos.push(JSON.parse(opt.body)); return J(201, {}); }
  if (url.indexOf('/rest/v1/auditoria_eventos') > 0 && m === 'GET') {
    if (url.indexOf('limit=1') > 0 && url.indexOf('select=id&') > 0) return J(200, eventos.some(function (e) { return e.evento === 'login' && url.indexOf('evento=eq.login') > 0 && url.indexOf(e.session_id) > 0; }) ? [{ id: 1 }] : []);
    if (url.indexOf('evento=eq.login&quando=gte.') > 0) return J(200, [{ func_id: 3, nome: 'Ana', perfil: 'vendedora', quando: new Date().toISOString(), user_agent: 'Chrome', ip_cifrado: cripto.cifrar('200.1.2.3') }]);
    return J(200, [{ id: 9, quando: '2026-11-30T12:00:00Z', func_id: 3, nome: '=cmd()', perfil: 'vendedora', evento: 'login', origem: 'app', user_agent: 'Chrome', ip_cifrado: cripto.cifrar('200.1.2.3'), session_id: SESSAO }]);
  }
  return J(404, {});
};
var h = require('../auditoria').handler;
async function chama(corpo, ev) {
  return h({ httpMethod: 'POST', headers: Object.assign({ authorization: 'Bearer ' + jwt(SESSAO), 'user-agent': 'Chrome/1', 'x-nf-client-connection-ip': '200.1.2.3' }, ev || {}), body: JSON.stringify(corpo) });
}

(async function () {
  // --- cripto
  var c = cripto.cifrar('35999990001');
  assert(c.indexOf('v1:') === 0 && c.indexOf('35999990001') < 0, 'texto cifrado nao pode conter o original');
  assert.strictEqual(cripto.decifrar(c), '35999990001');
  assert.notStrictEqual(cripto.cifrar('a'), cripto.cifrar('a'), 'IV diferente a cada vez');
  var adulterado = c.slice(0, -2) + (c.slice(-2) === 'AA' ? 'BB' : 'AA');
  assert.throws(function () { cripto.decifrar(adulterado); }, 'alteracao detectada');
  assert.strictEqual(cripto.indice(' ABC@x.com '), cripto.indice('abc@x.com'));
  process.env.CHAVE_CRIPTOGRAFIA = Buffer.alloc(32, 9).toString('base64');
  assert.strictEqual(cripto.decifrarSeguro(c), null, 'chave errada nao le');
  process.env.CHAVE_CRIPTOGRAFIA = Buffer.alloc(32, 7).toString('base64');

  // --- registrar
  var r = await chama({ acao: 'registrar', evento: 'login' });
  assert.strictEqual(r.statusCode, 200);
  assert.strictEqual(eventos.length, 1);
  assert(eventos[0].ip_cifrado && eventos[0].ip_cifrado.indexOf('200.1.2.3') < 0, 'IP cifrado, nao aberto');
  assert.strictEqual(eventos[0].session_id, SESSAO);
  assert.strictEqual(JSON.parse((await chama({ acao: 'registrar', evento: 'login' })).body).repetido, true, 'login repetido na mesma sessao nao duplica');
  assert.strictEqual((await chama({ acao: 'registrar', evento: 'alteracao' })).statusCode, 400, 'evento fora da lista nao entra');
  assert.strictEqual((await chama({ acao: 'registrar', evento: 'tela' })).statusCode, 400, 'tela exige nome');
  // --- vendedora nao ve auditoria
  perfil = 'vendedora'; funcId = 3;
  assert.strictEqual((await chama({ acao: 'listar' })).statusCode, 403);
  assert.strictEqual((await chama({ acao: 'exportar' })).statusCode, 403);
  assert.strictEqual((await chama({ acao: 'resumo' })).statusCode, 403);
  perfil = 'gestor'; funcId = 16;
  // --- gestor
  var res = JSON.parse((await chama({ acao: 'resumo' })).body);
  assert.strictEqual(res.pessoas.find(function (p) { return p.func_id === 3; }).ultimo_ip, '200.1.2.3');
  var li = JSON.parse((await chama({ acao: 'listar', func_id: 3, de: '2026-11-01', ate: '2026-11-30' })).body);
  assert.strictEqual(li.eventos[0].ip, '200.1.2.3');
  assert(!('ip_cifrado' in li.eventos[0]), 'campo cifrado nao sai da funcao');
  assert(calls.some(function (x) { return x.url.indexOf('func_id=eq.3') > 0 && x.url.indexOf('quando=gte.2026-11-01T00%3A00%3A00-03%3A00') > 0 && x.url.indexOf('quando=lt.2026-12-01T00%3A00%3A00-03%3A00') > 0; }), 'filtros de pessoa e periodo');
  var ex = JSON.parse((await chama({ acao: 'exportar' })).body);
  assert(ex.csv.indexOf("\"'=cmd()\"") > 0, 'celula que comeca com = vira texto (injecao de formula)');
  assert(eventos.some(function (e) { return e.evento === 'exportacao'; }), 'exportar tambem fica registrado');
  assert(eventos.some(function (e) { return e.evento === 'leitura'; }), 'consultar tambem fica registrado');
  // --- sem chave: nao quebra o login
  delete process.env.CHAVE_CRIPTOGRAFIA; eventos.length = 0;
  var sem = await chama({ acao: 'registrar', evento: 'abertura_app' }, {});
  assert.strictEqual(sem.statusCode, 200);
  assert.strictEqual(eventos[0].ip_cifrado, null, 'sem chave nao grava IP aberto');
  console.log('auditoria/cripto: todos os testes passaram');
})().catch(function (e) { console.error('FALHOU:', e); process.exit(1); });
