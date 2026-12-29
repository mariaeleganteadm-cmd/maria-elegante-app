// Teste local da function documentos-arquivos (devolução do arquivo assinado) com fetch simulado.
// Rodar: node netlify/functions/__tests__/documentos-arquivos.test.js
process.env.SUPABASE_SERVICE_KEY = 'svc-test';
process.env.SUPABASE_URL = 'http://sb.test';
var perfil = 'vendedora', funcId = 5, empresa = 7, db, calls = [];
var PD = '7/dev/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf';
var PD2 = '7/dev/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg';
var PDOC = '7/cccccccc-cccc-4ccc-8ccc-cccccccccccc.pdf';
function reset() {
  db = {
    documentos: [
      { id: 1, empresa_id: 7, filial_id: null, func_ids: [5], exige_assinatura: true, arquivo_path: PDOC },
      { id: 2, empresa_id: 7, filial_id: null, func_ids: [6], exige_assinatura: true, arquivo_path: PDOC },
      { id: 3, empresa_id: 7, filial_id: null, func_ids: [5], exige_assinatura: false, arquivo_path: PDOC }
    ],
    dev: [], ass: [], storage: {}, deleted: []
  };
  db.storage[PD] = true; db.storage[PD2] = true;
}
reset();
global.fetch = async function (url, opt) {
  opt = opt || {}; var m = opt.method || 'GET'; calls.push({ url: url, method: m });
  var J = function (s, o) { return { ok: s < 300, status: s, text: async function () { return JSON.stringify(o); }, json: async function () { return o; } }; };
  var body = {}; try { body = opt.body ? JSON.parse(opt.body) : {}; } catch (e) {}
  var q;
  if (url.indexOf('/auth/v1/user') > 0) return J(200, { id: 'u1', app_metadata: { perfil: perfil, func_id: funcId } });
  if (url.indexOf('/rest/v1/funcionarias?id=eq.' + funcId + '&ativa=eq.true') > 0) return J(200, [{ id: funcId, nome: 'Quem', empresa_id: empresa }]);
  if (url.indexOf('/rest/v1/funcionarias?id=eq.') > 0) return J(200, [{ filial_id: 1 }]);
  if ((q = /\/rest\/v1\/documentos\?id=eq\.(\d+)&empresa_id=eq\.7/.exec(url))) return J(200, db.documentos.filter(function (d) { return d.id === +q[1]; }));
  if (url.indexOf('/storage/v1/object/upload/sign/') > 0) return J(200, { url: '/object/upload/sign/x?token=t' });
  if (url.indexOf('/storage/v1/object/info/documentos-privados/') > 0) { var pi = url.split('documentos-privados/')[1]; return db.storage[pi] ? J(200, {}) : J(404, {}); }
  if (url.indexOf('/storage/v1/object/sign/documentos-privados/') > 0) return J(200, { signedURL: '/object/sign/x?token=t' });
  if (m === 'DELETE' && url.indexOf('/storage/v1/object/documentos-privados/') > 0) { db.deleted.push(url.split('documentos-privados/')[1]); return J(200, {}); }
  if (url.indexOf('/rest/v1/documento_devolvidos') > 0) {
    if (m === 'POST') { db.dev.push(Object.assign({ id: db.dev.length + 1, enviado_em: 'x' }, body)); return J(201, []); }
    if (m === 'PATCH') { var id = +/id=eq\.(\d+)/.exec(url)[1]; db.dev.forEach(function (r) { if (r.id === id) Object.assign(r, body); }); return J(200, []); }
    if (m === 'DELETE') { db.dev = []; return J(200, []); }
    if ((q = /arquivo_path=eq\.([^&]+)/.exec(url))) return J(200, db.dev.filter(function (r) { return r.arquivo_path === decodeURIComponent(q[1]); }));
    if ((q = /documento_id=eq\.(\d+)&func_id=eq\.(\d+)/.exec(url))) return J(200, db.dev.filter(function (r) { return r.documento_id === +q[1] && r.func_id === +q[2]; }));
    if ((q = /func_id=eq\.(\d+)/.exec(url))) return J(200, db.dev.filter(function (r) { return r.func_id === +q[1]; }));
    return J(200, db.dev);
  }
  if (url.indexOf('/rest/v1/documento_assinaturas') > 0) {
    if (m === 'POST') { db.ass.push(body); return J(201, []); }
    if (m === 'DELETE') return J(200, []);
    return J(200, db.ass.filter(function (a) { return url.indexOf('documento_id=eq.' + a.documento_id) > 0 && url.indexOf('func_id=eq.' + a.func_id) > 0; }));
  }
  if (url.indexOf('/rest/v1/documento_leituras') > 0) return J(200, []);
  if (url.indexOf('/rest/v1/documentos?id=eq.') > 0) return J(200, []);
  throw new Error('rota não simulada: ' + m + ' ' + url);
};
var fn = require('../documentos-arquivos.js');
var falhas = 0;
function ok(n, c, x) { console.log((c ? 'OK     ' : 'FALHOU ') + n + (!c && x ? '  → ' + JSON.stringify(x) : '')); if (!c) falhas++; }
async function chama(c) { var r = await fn.handler({ httpMethod: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify(c) }); return { s: r.statusCode, j: JSON.parse(r.body) }; }

(async function () {
  var r = await chama({ acao: 'preparar_devolucao', documento_id: 1, tipo_arquivo: 'application/pdf', tamanho: 1000 });
  ok('vendedora prepara envio do assinado do próprio documento', r.s === 200 && /^7\/dev\/[0-9a-f-]{36}\.pdf$/.test(r.j.path), r);
  r = await chama({ acao: 'preparar_devolucao', documento_id: 2, tipo_arquivo: 'application/pdf', tamanho: 1000 });
  ok('documento de OUTRA pessoa → 404', r.s === 404, r);
  r = await chama({ acao: 'preparar_devolucao', documento_id: 3, tipo_arquivo: 'application/pdf', tamanho: 1000 });
  ok('documento que não exige assinatura → 404', r.s === 404, r);
  r = await chama({ acao: 'preparar_devolucao', documento_id: 1, tipo_arquivo: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', tamanho: 1000 });
  ok('Word não é aceito como assinado', r.s === 400 && r.j.codigo === 'TIPO_INVALIDO', r);
  r = await chama({ acao: 'preparar_devolucao', documento_id: 1, tipo_arquivo: 'application/pdf', tamanho: 16 * 1024 * 1024 });
  ok('>15MB barrado', r.s === 400, r);

  r = await chama({ acao: 'devolver', documento_id: 1, arquivo_path: PD, arquivo_nome: 'assinado.pdf' });
  ok('devolver registra e conta como assinado', r.s === 200 && db.dev.length === 1 && db.ass.length === 1 && db.dev[0].func_id === 5, [r, db]);
  r = await chama({ acao: 'devolver', documento_id: 1, arquivo_path: PD, arquivo_nome: 'x.pdf' });
  ok('mesmo caminho não pode ser reaproveitado', r.s === 409, r);
  r = await chama({ acao: 'devolver', documento_id: 2, arquivo_path: PD2, arquivo_nome: 'x.jpg' });
  ok('devolver em documento de outra → 404 e nada gravado', r.s === 404 && db.dev.length === 1, r);
  r = await chama({ acao: 'devolver', documento_id: 1, arquivo_path: '7/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf', arquivo_nome: 'x' });
  ok('caminho de documento comum (fora de /dev/) recusado', r.s === 400, r);
  r = await chama({ acao: 'devolver', documento_id: 1, arquivo_path: '8/dev/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf', arquivo_nome: 'x' });
  ok('caminho de outra empresa recusado', r.s === 400, r);
  r = await chama({ acao: 'devolver', documento_id: 1, arquivo_path: PD2, arquivo_nome: 'novo.jpg' });
  ok('trocar o arquivo: atualiza, apaga o antigo, sem duplicar', r.s === 200 && db.dev.length === 1 && db.dev[0].arquivo_path === PD2 && db.deleted.indexOf(PD) >= 0 && db.ass.length === 1, [db.dev, db.deleted]);

  r = await chama({ acao: 'abrir_devolvido', documento_id: 1, func_id: 99 });
  ok('vendedora só abre o PRÓPRIO (ignora func_id enviado)', r.s === 200, r);
  funcId = 6;
  r = await chama({ acao: 'abrir_devolvido', documento_id: 1, func_id: 5 });
  ok('outra vendedora NÃO abre o arquivo da colega', r.s === 404, r);
  funcId = 5; perfil = 'gestor';
  r = await chama({ acao: 'abrir_devolvido', documento_id: 1, func_id: 5 });
  ok('gestora abre o de qualquer uma', r.s === 200 && /sb\.test/.test(r.j.url), r);
  perfil = 'vendedora'; funcId = 5;
  r = await chama({ acao: 'minhas' });
  ok('minhas devolve o mapa de devolvidos', r.s === 200 && r.j.devolvidos && r.j.devolvidos[1], r);
  perfil = 'gestor';
  r = await chama({ acao: 'remover', id: 1 });
  ok('remover apaga também o arquivo assinado', r.s === 200 && db.deleted.indexOf(PD2) >= 0, [r, db.deleted]);
  console.log(falhas ? '\n' + falhas + ' FALHAS' : '\nTUDO OK');
  process.exit(falhas ? 1 : 0);
})();
