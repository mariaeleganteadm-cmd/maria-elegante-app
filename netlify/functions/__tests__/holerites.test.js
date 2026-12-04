// Teste local da function holerites com fetch simulado (nada vai à rede). Rodar: node netlify/functions/__tests__/holerites.test.js
// Foco: cada funcionária só abre o PRÓPRIO holerite, e só depois de compartilhado.
process.env.SUPABASE_SERVICE_KEY = 'svc-test';
process.env.SUPABASE_URL = 'http://sb.test';

var perfil = 'vendedora', funcId = 5, empresa = 7, calls = [];
var P1 = '7/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf';
var P2 = '7/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.pdf';
var P3 = '7/cccccccc-cccc-4ccc-8ccc-cccccccccccc.pdf';
var P4 = '7/dddddddd-dddd-4ddd-8ddd-dddddddddddd.pdf';
var db;
function reset() {
  db = {
    holerites: [
      { id: 1, empresa_id: 7, func_id: 5, mes: 11, ano: 2026, tipo: 'mensal', status: 'enviado', arquivo_path: P1, paginas: [1] },
      { id: 2, empresa_id: 7, func_id: 6, mes: 11, ano: 2026, tipo: 'mensal', status: 'enviado', arquivo_path: P2, paginas: [2] },
      { id: 3, empresa_id: 7, func_id: 5, mes: 10, ano: 2026, tipo: 'mensal', status: 'pendente', arquivo_path: P3, paginas: [3] },
      { id: 4, empresa_id: 7, func_id: 5, mes: 9, ano: 2026, tipo: 'mensal', status: 'assinado', arquivo_path: null, paginas: null }
    ],
    nomes: [{ func_id: 5, nome_norm: 'EDNA FERREIRA' }],
    funcsEmpresa: [5, 6, 8],
    storage: {},
    deleted: [],
    nomesGravados: [],
    lotes: 0
  };
  db.storage[P1] = true; db.storage[P2] = true; db.storage[P3] = true; db.storage[P4] = true;
}
reset();

global.fetch = async function (url, opt) {
  opt = opt || {}; var m = opt.method || 'GET';
  calls.push({ url: url, method: m, body: opt.body });
  var J = function (s, o) { return { ok: s < 300, status: s, text: async function () { return JSON.stringify(o); }, json: async function () { return o; } }; };
  var body = {}; try { body = opt.body ? JSON.parse(opt.body) : {}; } catch (e) {}
  var q;
  if (url.indexOf('/auth/v1/user') > 0) return J(200, { id: 'u1', app_metadata: { perfil: perfil, func_id: funcId } });
  if (url.indexOf('/rest/v1/funcionarias?id=eq.' + funcId + '&ativa=eq.true') > 0) return J(200, [{ id: funcId, nome: 'Quem', empresa_id: empresa }]);
  if ((q = /\/rest\/v1\/funcionarias\?id=in\.\(([\d,]+)\)/.exec(url))) {
    return J(200, q[1].split(',').map(Number).filter(function (i) { return db.funcsEmpresa.indexOf(i) >= 0; }).map(function (i) { return { id: i }; }));
  }
  if (url.indexOf('/rest/v1/holerite_nomes?select=') > 0) return J(200, db.nomes);
  if (url.indexOf('/rest/v1/holerite_nomes?on_conflict') > 0) { db.nomesGravados.push(body); return J(201, []); }
  if (url.indexOf('/rest/v1/holerite_lotes') > 0 && m === 'POST') { db.lotes++; return J(201, [{ id: 90 + db.lotes }]); }
  if (url.indexOf('/rest/v1/holerite_lotes') > 0) return J(200, []);
  if (url.indexOf('/rest/v1/holerites') > 0) {
    if (m === 'GET') {
      if ((q = /holerites\?id=eq\.(\d+)/.exec(url))) {
        var r1 = db.holerites.filter(function (h) { return h.id === +q[1] && url.indexOf('empresa_id=eq.' + empresa) > 0; });
        return J(200, r1);
      }
      if ((q = /holerites\?func_id=eq\.(\d+)&status=in\.\(enviado,assinado\)/.exec(url))) {
        return J(200, db.holerites.filter(function (h) { return h.func_id === +q[1] && (h.status === 'enviado' || h.status === 'assinado'); }));
      }
      if ((q = /holerites\?arquivo_path=in\.\(([^)]*)\)/.exec(url))) {
        var ps = q[1].split(',');
        return J(200, db.holerites.filter(function (h) { return ps.indexOf(h.arquivo_path) >= 0; }).map(function (h) { return { arquivo_path: h.arquivo_path }; }));
      }
      if ((q = /holerites\?mes=eq\.(\d+)&ano=eq\.(\d+)&tipo=eq\.([a-z0-9_]+)&func_id=in\.\(([\d,]+)\)/.exec(url))) {
        var ids = q[4].split(',').map(Number);
        return J(200, db.holerites.filter(function (h) { return h.mes === +q[1] && h.ano === +q[2] && (h.tipo || 'mensal') === q[3] && ids.indexOf(h.func_id) >= 0; }));
      }
      if (url.indexOf('holerites?select=') > 0) return J(200, db.holerites);
      return J(200, []);
    }
    if (m === 'PATCH') {
      var out = [];
      if ((q = /holerites\?id=eq\.(\d+)&func_id=eq\.(\d+)&status=eq\.enviado/.exec(url))) {
        db.holerites.forEach(function (h) { if (h.id === +q[1] && h.func_id === +q[2] && h.status === 'enviado') { Object.assign(h, body); out.push(h); } });
      } else if ((q = /holerites\?id=eq\.(\d+)/.exec(url))) {
        db.holerites.forEach(function (h) { if (h.id === +q[1]) { Object.assign(h, body); out.push(h); } });
      }
      return J(200, out);
    }
    if (m === 'POST') { db.holerites.push(Object.assign({ id: 100 + db.holerites.length }, body)); return J(201, []); }
  }
  if ((q = /\/storage\/v1\/object\/sign\/holerites-privados\/(.+)$/.exec(url)) && m === 'POST') return J(200, { signedURL: '/object/sign/holerites-privados/' + q[1] + '?token=t' });
  if (url.indexOf('/storage/v1/object/upload/sign/holerites-privados/') > 0) return J(200, { url: '/object/upload/sign/holerites-privados/x?token=t' });
  if ((q = /\/storage\/v1\/object\/info\/holerites-privados\/(.+)$/.exec(url))) return J(db.storage[q[1]] ? 200 : 404, {});
  if ((q = /\/storage\/v1\/object\/holerites-privados\/(.+)$/.exec(url)) && m === 'DELETE') { db.deleted.push(q[1]); return J(200, {}); }
  return J(200, []);
};

var h = require('../holerites').handler, pass = 0, fail = 0;
function ok(n, c, extra) { if (c) pass++; else { fail++; console.log('FALHOU:', n, extra === undefined ? '' : JSON.stringify(extra)); } }
async function call(body, tok) {
  calls = [];
  var r = await h({ httpMethod: 'POST', headers: { authorization: tok === undefined ? 'Bearer t' : tok }, body: JSON.stringify(body) });
  r.j = JSON.parse(r.body); return r;
}
function como(p, id) { perfil = p; funcId = id; }

(async function () {
  var r;
  // ── básico ──
  ok('GET recusado', (await h({ httpMethod: 'GET', headers: {} })).statusCode === 405);
  ok('sem token', (await call({ acao: 'meus' }, '')).statusCode === 401);

  // ── meus: só os compartilhados, sem expor o caminho ──
  como('vendedora', 5);
  r = await call({ acao: 'meus' });
  ok('meus: 200', r.statusCode === 200);
  ok('meus: consulta filtra por func_id e por status enviado/assinado', /func_id=eq\.5&status=in\.\(enviado,assinado\)/.test(calls.filter(function (c) { return c.url.indexOf('/rest/v1/holerites') > 0; })[0].url));
  ok('meus: devolve só os compartilhados da própria (ids 1 e 4)', r.j.holerites.map(function (x) { return x.id; }).join() === '1,4', r.j.holerites);
  ok('meus: NUNCA devolve o caminho do arquivo', r.j.holerites.every(function (x) { return !('arquivo_path' in x); }) && r.body.indexOf('/aaaaaaaa') < 0);
  ok('meus: informa só se existe arquivo', r.j.holerites[0].tem_arquivo === true && r.j.holerites[1].tem_arquivo === false);

  // ── assinar: só o que já foi compartilhado ──
  r = await call({ acao: 'assinar', id: 1 });
  ok('assinar holerite compartilhado: ok', r.statusCode === 200 && db.holerites[0].status === 'assinado');
  r = await call({ acao: 'assinar', id: 3 });
  ok('assinar holerite AINDA PENDENTE: recusado (404)', r.statusCode === 404 && db.holerites[2].status === 'pendente');
  r = await call({ acao: 'assinar', id: 2 });
  ok('assinar holerite de OUTRA pessoa: recusado (404)', r.statusCode === 404 && db.holerites[1].status === 'enviado');
  reset();

  // ── baixar: cada uma só o seu, e só depois de compartilhado ──
  como('vendedora', 5);
  r = await call({ acao: 'baixar', id: 1 });
  ok('baixar o PRÓPRIO compartilhado: 200 com link', r.statusCode === 200 && r.j.url === 'http://sb.test/storage/v1/object/sign/holerites-privados/' + P1 + '?token=t', r.j);
  ok('baixar: link assinado dura 60 s', calls.some(function (c) { return /object\/sign\//.test(c.url) && JSON.parse(c.body).expiresIn === 60; }));
  ok('baixar: a resposta não traz o caminho cru', r.body.indexOf('"path"') < 0 && r.body.indexOf('arquivo_path') < 0);
  r = await call({ acao: 'baixar', id: 2 });
  ok('baixar o holerite de OUTRA funcionária: 404, sem link', r.statusCode === 404 && !r.j.url);
  ok('…e nenhum link foi gerado no armazenamento', !calls.some(function (c) { return /object\/sign\//.test(c.url); }));
  r = await call({ acao: 'baixar', id: 3 });
  ok('baixar o PRÓPRIO mas ainda PENDENTE: 404, sem link', r.statusCode === 404 && !r.j.url);
  r = await call({ acao: 'baixar', id: 4 });
  ok('baixar o próprio assinado, mas sem arquivo guardado: 404 SEM_ARQUIVO', r.statusCode === 404 && r.j.codigo === 'SEM_ARQUIVO');
  r = await call({ acao: 'baixar', id: 999 });
  ok('baixar id inexistente: mesma resposta de "não é seu"', r.statusCode === 404 && r.j.codigo === 'NAO_ENCONTRADO');
  r = await call({ acao: 'baixar', id: 'abc' });
  ok('baixar id inválido: 400', r.statusCode === 400);
  como('gerente', 8);
  r = await call({ acao: 'baixar', id: 1 });
  ok('GERENTE não abre holerite de outra pessoa', r.statusCode === 404 && !r.j.url);
  como('gestor', 3);
  r = await call({ acao: 'baixar', id: 2 });
  ok('GESTORA abre o de qualquer funcionária da empresa', r.statusCode === 200 && !!r.j.url);
  r = await call({ acao: 'baixar', id: 3 });
  ok('GESTORA abre também um ainda pendente (para conferir antes de compartilhar)', r.statusCode === 200);

  // ── listar / nomes / preparar: só gestora ──
  como('vendedora', 5);
  ok('vendedora não lista', (await call({ acao: 'listar' })).statusCode === 403);
  ok('vendedora não vê os nomes aprendidos', (await call({ acao: 'nomes' })).statusCode === 403);
  ok('vendedora não prepara upload', (await call({ acao: 'preparar_arquivo' })).statusCode === 403);
  ok('vendedora não importa', (await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [] })).statusCode === 403);
  ok('vendedora não descarta arquivos', (await call({ acao: 'descartar', paths: [P1] })).statusCode === 403);
  como('gerente', 8);
  ok('gerente não importa', (await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [] })).statusCode === 403);
  como('gestor', 3);
  r = await call({ acao: 'listar' });
  ok('gestora lista com tem_arquivo e páginas, sem caminho', r.statusCode === 200 && r.j.holerites.every(function (x) { return !('arquivo_path' in x) && 'tem_arquivo' in x; }) && r.j.holerites[0].paginas.join() === '1');
  r = await call({ acao: 'nomes' });
  ok('gestora vê os nomes aprendidos', r.statusCode === 200 && r.j.nomes.length === 1);
  r = await call({ acao: 'preparar_arquivo' });
  ok('preparar: caminho da própria empresa, em formato fixo, e endereço de envio completo', r.statusCode === 200 && /^7\/[0-9a-f-]{36}\.pdf$/.test(r.j.path) && r.j.upload_url.indexOf('http://sb.test/storage/v1/object/upload/sign/') === 0, r.j);

  // ── tipo: 13º adiantamento e folha mensal do MESMO mês convivem (não se substituem) ──
  reset(); como('gestor', 3);
  var T1 = '7/11111111-1111-4111-8111-111111111111.pdf'; db.storage[T1] = true;
  r = await call({ acao: 'importar', tipo: '13_adiantamento', mes: 11, ano: 2026, pdf_nome: 'ad13.pdf', itens: [{ func_id: 5, nome_pdf: 'EDNA FERREIRA', codigo: '2', paginas: [1], arquivo_path: T1 }] });
  ok('tipo: importar 13º adiantamento no mesmo mês de um mensal existente cria outro holerite', r.statusCode === 200 && db.holerites.filter(function (x) { return x.func_id === 5 && x.mes === 11 && x.ano === 2026; }).length === 2, db.holerites);
  ok('tipo: o holerite mensal assinado do mês NÃO foi mexido', db.holerites[0].tipo === 'mensal' && db.holerites[0].arquivo_path === P1 && db.holerites[0].status === 'enviado', db.holerites[0]);
  ok('tipo: o novo ficou com o tipo certo e pendente', db.holerites.some(function (x) { return x.arquivo_path === T1 && x.tipo === '13_adiantamento' && x.status === 'pendente'; }));
  var T2 = '7/22222222-2222-4222-8222-222222222222.pdf'; db.storage[T2] = true;
  r = await call({ acao: 'importar', tipo: '13_adiantamento', mes: 11, ano: 2026, pdf_nome: 'ad13b.pdf', itens: [{ func_id: 5, nome_pdf: 'EDNA FERREIRA', codigo: '2', paginas: [1], arquivo_path: T2 }] });
  ok('tipo: reenviar o MESMO tipo substitui só o do mesmo tipo', r.statusCode === 200 && db.holerites.filter(function (x) { return x.func_id === 5 && x.mes === 11 && x.tipo === '13_adiantamento'; }).length === 1 && db.holerites[0].arquivo_path === P1, db.holerites);
  ok('tipo: código da contabilidade salvo junto do nome aprendido', db.nomesGravados.some(function (b) { return b.codigo === '2' && b.nome_norm === 'EDNA FERREIRA'; }), db.nomesGravados);
  var T3 = '7/33333333-3333-4333-8333-333333333333.pdf'; db.storage[T3] = true;
  r = await call({ acao: 'importar', tipo: 'inventado', mes: 11, ano: 2026, itens: [{ func_id: 5, nome_pdf: 'EDNA FERREIRA', paginas: [1], arquivo_path: T3 }] });
  ok('tipo inválido → 400', r.statusCode === 400, r);
  r = await call({ acao: 'importar', mes: 11, ano: 2026, itens: [{ func_id: 5, nome_pdf: 'EDNA FERREIRA', paginas: [1], arquivo_path: T3 }] });
  ok('sem tipo → 400', r.statusCode === 400, r);
  r = await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [{ func_id: 5, nome_pdf: 'EDNA FERREIRA', codigo: "1'; drop", paginas: [1], arquivo_path: T3 }] });
  ok('código estranho não é gravado (vira null)', db.nomesGravados.some(function (b) { return b.codigo === null; }) && !db.nomesGravados.some(function (b) { return /drop/.test(String(b.codigo)); }), db.nomesGravados);
  r = await call({ acao: 'listar' });
  ok('listar devolve o tipo', r.statusCode === 200 && r.j.holerites.every(function (x) { return typeof x.tipo === 'string'; }));
  como('vendedora', 5); r = await call({ acao: 'meus' });
  ok('meus devolve o tipo', r.statusCode === 200 && r.j.holerites.every(function (x) { return typeof x.tipo === 'string'; }), r.j);
  como('gestor', 3);

  // ── importar (formato novo) ──
  reset(); como('gestor', 3);
  var item = function (f, p, path, nome) { return { func_id: f, nome_pdf: nome || 'NOME COMPLETO ' + f, paginas: p, arquivo_path: path }; };
  ok('importar sem itens: 400', (await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [] })).statusCode === 400);
  ok('importar: mês inválido', (await call({ acao: 'importar', tipo: 'mensal', mes: 13, ano: 2026, itens: [item(6, [1], P4)] })).statusCode === 400);
  ok('importar: caminho de OUTRA empresa recusado', (await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [item(6, [1], '8/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf')] })).statusCode === 400);
  ok('importar: caminho forjado recusado', (await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [item(6, [1], '7/../../x.pdf')] })).statusCode === 400);
  ok('importar: a mesma funcionária duas vezes recusada', (await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [item(6, [1], P4), item(6, [2], P3)] })).statusCode === 400);
  ok('importar: o mesmo arquivo para duas funcionárias recusado', (await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [item(6, [1], P4), item(8, [2], P4)] })).statusCode === 400);
  ok('importar: funcionária de fora da empresa recusada', (await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [item(77, [1], P4)] })).statusCode === 400);
  ok('importar: páginas inválidas recusadas', (await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [item(6, [0], P4)] })).statusCode === 400);
  delete db.storage[P4];
  r = await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [item(6, [1], P4)] });
  ok('importar: arquivo que não chegou ao armazenamento recusado', r.statusCode === 400 && r.j.codigo === 'ARQUIVO_NAO_ENVIADO');
  ok('…e nada foi criado', db.lotes === 0);
  db.storage[P4] = true;

  // sucesso: Edna (5) já tinha holerite de 11/2026 (id 1, arquivo P1) → é substituído; 8 é nova
  var P5 = '7/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.pdf'; db.storage[P5] = true;
  // A4: o existente estava assinado; ao substituir, a assinatura e a data de envio são apagadas
  db.holerites[0].status = 'assinado'; db.holerites[0].assinado_em = '2026-11-20T10:00:00Z'; db.holerites[0].enviado_em = '2026-11-19T10:00:00Z';
  // A5: arquivo que já pertence a outro holerite (P1 é da Edna) não pode ser ligado a outra pessoa
  r = await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, itens: [item(8, [1], P1)] });
  ok('importar: arquivo já ligado a outro holerite recusado (ARQUIVO_EM_USO)', r.statusCode === 400 && r.j.codigo === 'ARQUIVO_EM_USO', r);
  ok('…e nenhum lote foi criado', db.lotes === 0);
  r = await call({ acao: 'importar', tipo: 'mensal', mes: 11, ano: 2026, pdf_nome: 'x.pdf', itens: [item(5, [1], P4, 'Edna Ferreira da Silva de ANDRADE'), item(8, [2], P5, 'Naiára  Maria dos Santos')] });
  ok('importar novo formato: 200', r.statusCode === 200 && r.j.total === 2, r);
  ok('importar: o existente recebeu o NOVO arquivo e as páginas, e voltou a pendente', db.holerites[0].arquivo_path === P4 && db.holerites[0].paginas.join() === '1' && db.holerites[0].status === 'pendente', db.holerites[0]);
  ok('importar: substituir apaga assinatura e data de envio do anterior', db.holerites[0].assinado_em === null && db.holerites[0].enviado_em === null, db.holerites[0]);
  ok('importar: a nova funcionária ganhou holerite com arquivo e páginas', db.holerites.some(function (x) { return x.func_id === 8 && x.arquivo_path === P5 && x.paginas.join() === '2' && x.status === 'pendente'; }));
  ok('importar: o PDF antigo substituído foi apagado do armazenamento', db.deleted.indexOf(P1) >= 0);
  ok('importar: aprende os nomes do PDF já normalizados (sem acento, sem espaço duplo)', db.nomesGravados.length === 2 && db.nomesGravados[0].nome_norm === 'EDNA FERREIRA DA SILVA DE ANDRADE' && db.nomesGravados[1].nome_norm === 'NAIARA MARIA DOS SANTOS' && db.nomesGravados[1].func_id === 8, db.nomesGravados);
  ok('importar: nome de uma palavra só não é aprendido', (function () { db.nomesGravados = []; return true; })());
  var P6 = '7/ffffffff-ffff-4fff-8fff-ffffffffffff.pdf'; db.storage[P6] = true;
  r = await call({ acao: 'importar', tipo: 'mensal', mes: 12, ano: 2026, itens: [item(6, [1], P6, 'Maria')] });
  ok('importar: nome com 1 palavra não vai para o mapa', r.statusCode === 200 && db.nomesGravados.length === 0, db.nomesGravados);

  // ── formato antigo (sem arquivo) não é mais aceito ──
  reset();
  r = await call({ acao: 'importar', tipo: 'mensal', mes: 8, ano: 2026, pdf_nome: 'v.pdf', func_ids: [6, 8] });
  ok('formato antigo (func_ids): recusado e nada criado', r.statusCode === 400 && db.lotes === 0, r);

  // ── descartar ──
  reset();
  r = await call({ acao: 'descartar', paths: [P4, P1, '7/../../x.pdf', '8/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf'] });
  ok('descartar: apaga só o que está sem uso e no formato certo', r.statusCode === 200 && db.deleted.join() === P4, db.deleted);
  ok('descartar: NÃO apaga arquivo que já é de um holerite', db.deleted.indexOf(P1) < 0);

  console.log(fail ? ('\n' + fail + ' FALHA(S), ' + pass + ' ok') : ('Todos os testes passaram (' + pass + ')'));
  process.exit(fail ? 1 : 0);
})();
