// Teste local da function marketing-assistente com fetch simulado (nada vai à rede).
// Rodar: node netlify/functions/__tests__/marketing-assistente.test.js
process.env.SUPABASE_SERVICE_KEY = 'svc-test';
process.env.SUPABASE_URL = 'http://sb.test';
process.env.OPENAI_API_KEY = 'sk-test';
delete process.env.OPENAI_MODEL_TEXT;
delete process.env.USD_BRL;

var CONV = '22222222-2222-4222-8222-222222222222';
var PID = '11111111-1111-4111-8111-111111111111';
var RUN = '33333333-3333-4333-8333-333333333333';
var AG = '44444444-4444-4444-8444-444444444444';
var CHAVE = '55555555-5555-4555-8555-555555555555';
var MSG_ID = '66666666-6666-4666-8666-666666666666';

var perfil, empresa, calls, S;
function reset() {
  perfil = 'gestor'; empresa = 7; calls = [];
  S = {
    settings: [], usage: [], agents: null, runs: [], idem: [], brand: [], conv: [], hist: [], projeto: [{ id: PID, title: 'Promoção de Verão', objective: 'Vender mais' }],
    runPost: 201, msgPost: 201, ia: { tipo: 'ok', texto: 'Texto da IA', tin: 1000, tout: 500 }
  };
}
var AGENTES_DB = function () {
  return require('../marketing-assistente')._interno.AGENTES_PADRAO.map(function (a, i) {
    return { id: AG.slice(0, -1) + i, code: a.code, name: a.name, description: a.description, instructions: a.instructions, model_config: a.model_config };
  });
};
global.fetch = async function (url, opt) {
  opt = opt || {}; var metodo = opt.method || 'GET';
  calls.push({ url: url, method: metodo, body: opt.body, headers: opt.headers });
  var J = function (s, o) { return { ok: s < 300, status: s, text: async function () { return JSON.stringify(o); }, json: async function () { return o; } }; };
  if (url.indexOf('api.openai.com') >= 0) {
    if (S.ia.tipo === 'timeout') { var e = new Error('abort'); e.name = 'AbortError'; throw e; }
    if (S.ia.tipo === 'sem_credito') return J(429, { error: { code: 'insufficient_quota', message: 'secret details' } });
    if (S.ia.tipo === 'vazio') return J(200, { choices: [{ message: { content: '  ' } }] });
    return J(200, { choices: [{ message: { content: S.ia.texto } }], usage: { prompt_tokens: S.ia.tin, completion_tokens: S.ia.tout } });
  }
  if (url.indexOf('/auth/v1/user') > 0) return J(200, { id: 'u1', app_metadata: { perfil: perfil, func_id: 3 } });
  if (url.indexOf('/rest/v1/funcionarias') > 0) return J(200, [{ id: 3, nome: 'G', empresa_id: empresa }]);
  if (url.indexOf('/rest/v1/mkt_settings') > 0) return J(200, S.settings);
  if (url.indexOf('/rest/v1/mkt_ai_usage') > 0) return metodo === 'POST' ? J(201, []) : J(200, S.usage);
  if (url.indexOf('/rest/v1/mkt_brand_settings') > 0) return J(200, S.brand);
  if (url.indexOf('/rest/v1/mkt_agents') > 0) {
    if (metodo === 'POST') { S.agents = AGENTES_DB(); return J(201, []); }
    if (S.agents === null) return J(200, []);
    return J(200, S.agents);
  }
  if (url.indexOf('/rest/v1/mkt_agent_runs') > 0) {
    if (metodo === 'POST') return S.runPost < 300 ? J(201, [{ id: RUN }]) : J(S.runPost, {});
    if (metodo === 'PATCH') return J(200, []);
    return J(200, url.indexOf('idempotency_key') > 0 ? S.idem : S.runs);
  }
  if (url.indexOf('/rest/v1/mkt_conversations') > 0) {
    if (metodo === 'POST') return J(201, [{ id: CONV }]);
    if (metodo === 'PATCH') return J(200, url.indexOf('id=eq.') > 0 ? [{ id: CONV }] : []);
    return J(200, S.conv);
  }
  if (url.indexOf('/rest/v1/mkt_messages') > 0) {
    if (metodo === 'POST') {
      if (S.msgPost >= 300) return J(S.msgPost, {});
      var linhas = JSON.parse(opt.body).map(function (x, i) { return Object.assign({ id: i ? MSG_ID : 'user-msg' }, x); });
      return J(201, linhas);
    }
    if (/[?&]id=eq\./.test(url)) return J(200, [{ id: MSG_ID, role: 'assistant', content: 'Texto antigo', created_at: '2026-11-30T10:00:00Z' }]);
    return J(200, S.hist);
  }
  if (url.indexOf('/rest/v1/mkt_projects') > 0) return J(200, S.projeto);
  if (url.indexOf('/rest/v1/mkt_project_stores') > 0) return J(200, [{ filiais: { nome: 'Lavras' } }, { filiais: { nome: 'Campo Belo' } }]);
  if (url.indexOf('/rest/v1/mkt_activity_logs') > 0) return J(201, []);
  return J(200, []);
};

var mod = require('../marketing-assistente');
var h = mod.handler, pass = 0, fail = 0;
function ok(n, c) { if (c) pass++; else { fail++; console.log('FALHOU:', n); } }
async function call(body, tok) {
  calls = [];
  var r = await h({ httpMethod: 'POST', headers: { authorization: tok === undefined ? 'Bearer t' : tok }, body: JSON.stringify(body) });
  r.j = JSON.parse(r.body); return r;
}
function chamadas(filtro, metodo) {
  return calls.filter(function (c) { return c.url.indexOf(filtro) >= 0 && (!metodo || c.method === metodo); });
}
function ia() { return chamadas('api.openai.com'); }

(async function () {
  reset();
  ok('GET recusado', (await h({ httpMethod: 'GET', headers: {} })).statusCode === 405);
  ok('sem token', (await call({ acao: 'assistente_agentes' }, '')).statusCode === 401);
  perfil = 'gerente'; ok('gerente barrado', (await call({ acao: 'assistente_enviar', mensagem: 'oi' })).statusCode === 403);
  perfil = 'vendedora'; ok('vendedora barrada', (await call({ acao: 'assistente_enviar', mensagem: 'oi' })).statusCode === 403);
  ok('barrados nao chamam IA', ia().length === 0);
  perfil = 'gestor';
  ok('acao desconhecida', (await call({ acao: 'x' })).statusCode === 400);

  // validações
  ok('mensagem vazia', (await call({ acao: 'assistente_enviar', mensagem: '   ' })).statusCode === 400);
  ok('agente com formato invalido', (await call({ acao: 'assistente_enviar', mensagem: 'oi', agente: "x' or 1=1" })).statusCode === 400);
  ok('conversa invalida', (await call({ acao: 'assistente_enviar', mensagem: 'oi', conversation_id: "1' or 1=1" })).statusCode === 400);
  ok('projeto invalido', (await call({ acao: 'assistente_enviar', mensagem: 'oi', project_id: 'abc' })).statusCode === 400);
  ok('chave de envio invalida', (await call({ acao: 'assistente_enviar', mensagem: 'oi', chave: 'abc' })).statusCode === 400);
  ok('validacao nao chama IA', ia().length === 0);

  // sem chave da OpenAI
  delete process.env.OPENAI_API_KEY;
  reset(); var r = await call({ acao: 'assistente_enviar', mensagem: 'oi' });
  ok('sem chave OpenAI -> 503', r.statusCode === 503 && r.j.codigo === 'IA_NAO_CONFIGURADA' && ia().length === 0);
  process.env.OPENAI_API_KEY = 'sk-test';

  // agentes: cadastro no primeiro uso
  reset(); r = await call({ acao: 'assistente_agentes' });
  var postAg = chamadas('mkt_agents', 'POST')[0];
  ok('agentes 200 com 4 padrao', r.statusCode === 200 && r.j.agentes.length === 4);
  ok('cadastro usa on_conflict e ignora duplicados', postAg && postAg.url.indexOf('on_conflict=empresa_id,code') > 0 && postAg.headers.Prefer.indexOf('ignore-duplicates') >= 0);
  ok('cadastro com empresa da identidade', JSON.parse(postAg.body).every(function (a) { return a.empresa_id === 7; }));
  ok('agentes nao expõem instrucoes', JSON.stringify(r.j).indexOf('Você') < 0 && !('instructions' in r.j.agentes[0]));
  ok('codigos dos agentes validos', mod._interno.AGENTES_PADRAO.every(function (a) { return /^[a-z][a-z0-9_]{1,40}$/.test(a.code); }));
  S.agents = AGENTES_DB(); calls = []; await call({ acao: 'assistente_agentes' });
  ok('nao recadastra se ja existem', chamadas('mkt_agents', 'POST').length === 0);

  // modelo
  var esc = mod._interno.escolherModelo;
  ok('modelo padrao', esc({}) === 'gpt-4.1-mini' && esc(null) === 'gpt-4.1-mini');
  ok('modelo desconhecido cai no padrao', esc({ model: 'modelo-inexistente' }) === 'gpt-4.1-mini');
  ok('modelo conhecido do agente', esc({ model: 'gpt-4.1' }) === 'gpt-4.1');
  process.env.OPENAI_MODEL_TEXT = 'gpt-4o-mini'; ok('modelo por variavel', esc({}) === 'gpt-4o-mini');
  process.env.OPENAI_MODEL_TEXT = 'gpt-9'; ok('variavel invalida ignorada', esc({}) === 'gpt-4.1-mini'); delete process.env.OPENAI_MODEL_TEXT;

  // envio com sucesso (conversa nova)
  reset(); S.agents = AGENTES_DB();
  r = await call({ acao: 'assistente_enviar', mensagem: 'Crie um reels de verão', agente: 'reels', project_id: PID, empresa_id: 99, chave: CHAVE });
  ok('enviar 200', r.statusCode === 200 && r.j.ok && r.j.conversation_id === CONV);
  ok('resposta traz o texto da IA', r.j.mensagem.content === 'Texto da IA' && r.j.mensagem.role === 'assistant');
  var pIA = ia()[0], corpoIA = JSON.parse(pIA.body);
  ok('chave OpenAI enviada so no cabecalho da OpenAI', pIA.headers.Authorization === 'Bearer sk-test' && ia().length === 1);
  ok('modelo e limite de saida', corpoIA.model === 'gpt-4.1-mini' && corpoIA.max_completion_tokens === 700);
  ok('prompt de sistema com marca, agente e projeto', corpoIA.messages[0].role === 'system' && corpoIA.messages[0].content.indexOf('Roteiro de Reels') > 0 &&
    corpoIA.messages[0].content.indexOf('Maria Elegante') > 0 && corpoIA.messages[0].content.indexOf('Promoção de Verão') > 0 && corpoIA.messages[0].content.indexOf('Lavras') > 0);
  ok('ultima mensagem e a do usuario', corpoIA.messages[corpoIA.messages.length - 1].content === 'Crie um reels de verão');
  var pConv = chamadas('mkt_conversations', 'POST')[0];
  ok('empresa do corpo ignorada', JSON.parse(pConv.body).empresa_id === 7 && JSON.parse(chamadas('mkt_agent_runs', 'POST')[0].body).empresa_id === 7);
  ok('conversa nova leva projeto e titulo', JSON.parse(pConv.body).project_id === PID && JSON.parse(pConv.body).title === 'Crie um reels de verão');
  var uso = JSON.parse(chamadas('mkt_ai_usage', 'POST')[0].body);
  ok('uso registrado (openai/chat)', uso.provider === 'openai' && uso.operation_type === 'chat' && uso.model === 'gpt-4.1-mini' && uso.input_tokens === 1000 && uso.output_tokens === 500);
  ok('custo estimado correto (US$ 0,0012 e R$ 0,0072)', uso.estimated_cost_usd === 0.0012 && uso.estimated_cost_brl === 0.0072 && uso.fx_usd_brl === 6);
  var msgs = JSON.parse(chamadas('mkt_messages', 'POST')[0].body);
  ok('salva usuario e assistente, nessa ordem', msgs.length === 2 && msgs[0].role === 'user' && msgs[1].role === 'assistant' && msgs[0].created_at < msgs[1].created_at);
  ok('assistente com modelo e tokens', msgs[1].model_name === 'gpt-4.1-mini' && msgs[1].tokens_input === 1000 && msgs[1].tokens_output === 500);
  ok('execucao concluida', chamadas('mkt_agent_runs', 'PATCH').some(function (c) { return JSON.parse(c.body).status === 'succeeded'; }));
  ok('execucao com chave de idempotencia', JSON.parse(chamadas('mkt_agent_runs', 'POST')[0].body).idempotency_key === 'assistente:' + CHAVE);
  ok('log gravado sem segredos', chamadas('mkt_activity_logs', 'POST').length === 1 && chamadas('mkt_activity_logs', 'POST')[0].body.indexOf('sk-test') < 0);
  ok('leituras filtram por empresa', calls.filter(function (c) {
    return c.method === 'GET' && /mkt_(settings|ai_usage|brand_settings|agents)\?/.test(c.url);
  }).every(function (c) { return c.url.indexOf('empresa_id=eq.7') > 0; }));
  ok('uso no retorno', r.j.uso.limite_brl === 100 && r.j.uso.gasto_mes_brl === 0.01 && r.j.uso.em_alerta === false);
  ok('nada de segredo na resposta', JSON.stringify(r).indexOf('sk-test') < 0 && JSON.stringify(r).indexOf('svc-test') < 0);

  // mensagem longa é truncada em 4000
  reset(); S.agents = AGENTES_DB();
  r = await call({ acao: 'assistente_enviar', mensagem: new Array(6001).join('a') });
  var ultima = JSON.parse(ia()[0].body).messages; ok('mensagem longa truncada em 4000', ultima[ultima.length - 1].content.length === 4000);

  // conversa existente com histórico
  reset(); S.agents = AGENTES_DB(); S.conv = [{ id: CONV, project_id: PID, title: 'x' }];
  S.hist = [{ role: 'assistant', content: 'resposta 2' }, { role: 'user', content: 'pergunta 2' }, { role: 'assistant', content: 'resposta 1' }, { role: 'user', content: 'pergunta 1' }];
  r = await call({ acao: 'assistente_enviar', mensagem: 'agora mais curto', conversation_id: CONV });
  var m2 = JSON.parse(ia()[0].body).messages;
  ok('historico em ordem cronologica', r.statusCode === 200 && m2.length === 6 && m2[1].content === 'pergunta 1' && m2[4].content === 'resposta 2' && m2[5].content === 'agora mais curto');
  ok('conversa existente nao cria outra', chamadas('mkt_conversations', 'POST').length === 0);
  ok('projeto herdado da conversa', JSON.parse(ia()[0].body).messages[0].content.indexOf('Promoção de Verão') > 0);

  // conversa de outra empresa / inexistente
  reset(); S.agents = AGENTES_DB(); S.conv = [];
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi', conversation_id: CONV });
  ok('conversa de outra empresa -> 404 sem chamar IA', r.statusCode === 404 && ia().length === 0);
  ok('busca da conversa filtra por empresa', chamadas('mkt_conversations').some(function (c) { return c.url.indexOf('empresa_id=eq.7') > 0; }));

  // projeto inexistente
  reset(); S.agents = AGENTES_DB(); S.projeto = [];
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi', project_id: PID });
  ok('projeto inexistente -> 400 sem chamar IA', r.statusCode === 400 && ia().length === 0);

  // agente inexistente
  reset(); S.agents = AGENTES_DB();
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi', agente: 'nao_existe' });
  ok('agente inexistente -> 400', r.statusCode === 400 && ia().length === 0);

  // orçamento
  reset(); S.agents = AGENTES_DB(); S.usage = [{ estimated_cost_brl: 60 }, { estimated_cost_brl: '40.00' }];
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi' });
  ok('orcamento esgotado -> 429 sem chamar IA', r.statusCode === 429 && r.j.codigo === 'ORCAMENTO_ESGOTADO' && ia().length === 0);
  reset(); S.agents = AGENTES_DB(); S.usage = [{ estimated_cost_brl: 99.99 }]; S.settings = [{ monthly_budget_brl: 100, alert_threshold_pct: 80, block_on_limit: true }];
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi' });
  ok('abaixo do limite passa e avisa alerta', r.statusCode === 200 && r.j.uso.em_alerta === true);
  reset(); S.agents = AGENTES_DB(); S.usage = [{ estimated_cost_brl: 150 }]; S.settings = [{ monthly_budget_brl: 100, alert_threshold_pct: 80, block_on_limit: false }];
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi' });
  ok('sem bloqueio configurado, segue', r.statusCode === 200);
  reset(); S.agents = AGENTES_DB(); S.settings = [{ monthly_budget_brl: 0, alert_threshold_pct: 80, block_on_limit: true }];
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi' });
  ok('orcamento zero bloqueia', r.statusCode === 429);

  // limite por hora
  reset(); S.agents = AGENTES_DB(); S.runs = new Array(40).fill({ id: 'x' });
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi' });
  ok('excesso de pedidos por hora -> 429', r.statusCode === 429 && r.j.codigo === 'MUITOS_PEDIDOS' && ia().length === 0);

  // falhas da IA
  reset(); S.agents = AGENTES_DB(); S.ia = { tipo: 'sem_credito' };
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi' });
  ok('sem credito -> 402 amigavel', r.statusCode === 402 && r.j.codigo === 'IA_SEM_CREDITO' && JSON.stringify(r).indexOf('secret details') < 0);
  ok('falha: execucao marcada como falha, sem custo, conversa nova arquivada',
    chamadas('mkt_agent_runs', 'PATCH').some(function (c) { return JSON.parse(c.body).status === 'failed'; }) &&
    chamadas('mkt_ai_usage', 'POST').length === 0 && chamadas('mkt_messages', 'POST').length === 0 &&
    chamadas('mkt_conversations', 'PATCH').some(function (c) { return JSON.parse(c.body).status === 'archived'; }));
  reset(); S.agents = AGENTES_DB(); S.ia = { tipo: 'timeout' };
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi' });
  ok('timeout -> 504', r.statusCode === 504 && r.j.codigo === 'IA_DEMOROU');
  reset(); S.agents = AGENTES_DB(); S.ia = { tipo: 'vazio' };
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi' });
  ok('resposta vazia -> 502 sem custo', r.statusCode === 502 && chamadas('mkt_ai_usage', 'POST').length === 0);

  // idempotência
  reset(); S.agents = AGENTES_DB(); S.idem = [{ id: RUN, status: 'succeeded', output_data: { message_id: MSG_ID }, conversation_id: CONV }];
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi', chave: CHAVE });
  ok('reenvio devolve a resposta anterior sem chamar IA', r.statusCode === 200 && r.j.repetida === true && r.j.mensagem.content === 'Texto antigo' && ia().length === 0);
  reset(); S.agents = AGENTES_DB(); S.idem = [{ id: RUN, status: 'running', output_data: null, conversation_id: CONV }];
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi', chave: CHAVE });
  ok('em andamento -> 409 sem chamar IA', r.statusCode === 409 && ia().length === 0);
  reset(); S.agents = AGENTES_DB(); S.runPost = 409;
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi', chave: CHAVE });
  ok('corrida na criacao da execucao -> 409 sem chamar IA', r.statusCode === 409 && ia().length === 0);

  // falha ao salvar a conversa depois de gastar: devolve o texto e mantém o custo
  reset(); S.agents = AGENTES_DB(); S.msgPost = 500;
  r = await call({ acao: 'assistente_enviar', mensagem: 'oi' });
  ok('falha ao salvar -> 200 com aviso e texto', r.statusCode === 200 && r.j.nao_salvo === true && r.j.mensagem.content === 'Texto da IA');
  ok('custo registrado mesmo assim', chamadas('mkt_ai_usage', 'POST').length === 1);

  // conversas e mensagens
  reset();
  r = await call({ acao: 'assistente_conversas', project_id: "x&select=*" }); ok('conversas: projeto invalido', r.statusCode === 400);
  r = await call({ acao: 'assistente_conversas' });
  ok('conversas 200 e filtradas por empresa', r.statusCode === 200 && chamadas('mkt_conversations')[0].url.indexOf('empresa_id=eq.7') > 0);
  ok('mensagens: conversa invalida', (await call({ acao: 'assistente_mensagens', conversation_id: 'abc' })).statusCode === 400);
  ok('mensagens: conversa de outra empresa', (await call({ acao: 'assistente_mensagens', conversation_id: CONV })).statusCode === 404 && chamadas('mkt_messages').length === 0);
  S.conv = [{ id: CONV, project_id: null, title: 't' }]; S.hist = [{ id: 'a', role: 'user', content: 'oi', created_at: 'x' }];
  r = await call({ acao: 'assistente_mensagens', conversation_id: CONV });
  ok('mensagens 200 so user/assistant', r.statusCode === 200 && r.j.mensagens.length === 1 && chamadas('mkt_messages')[0].url.indexOf('role=in.(user,assistant)') > 0);
  ok('arquivar: conversa invalida', (await call({ acao: 'assistente_arquivar', conversation_id: 'abc' })).statusCode === 400);
  r = await call({ acao: 'assistente_arquivar', conversation_id: CONV });
  ok('arquivar 200 filtrando por empresa', r.statusCode === 200 && chamadas('mkt_conversations', 'PATCH')[0].url.indexOf('empresa_id=eq.7') > 0);

  console.log('passaram', pass, 'falharam', fail); process.exit(fail ? 1 : 0);
})();
