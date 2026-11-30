// Criptografia de dados pessoais com a chave FORA do banco.
//
// A chave fica so na variavel de ambiente CHAVE_CRIPTOGRAFIA do Netlify (32 bytes em base64).
// Quem acessar apenas o banco (painel, backup, copia) ve texto embaralhado e nao consegue ler.
// AES-256-GCM: alem de esconder, detecta qualquer alteracao do texto cifrado.
//
// Formato guardado: "v1:" + base64( iv(12) | etiqueta(16) | texto cifrado )
//
// ATENCAO: se a chave se perder, os dados cifrados nao podem ser recuperados. Guardar uma copia
// da chave em local seguro (gerenciador de senhas), fora do Netlify.

var crypto = require('crypto');

var PREFIXO = 'v1:';

function chave() {
  var b64 = process.env.CHAVE_CRIPTOGRAFIA;
  if (!b64) return null;
  var k = Buffer.from(String(b64).trim(), 'base64');
  return k.length === 32 ? k : null;
}

function disponivel() { return !!chave(); }

function cifrar(texto) {
  if (texto === null || texto === undefined || texto === '') return null;
  var k = chave();
  if (!k) throw new Error('CHAVE_NAO_CONFIGURADA');
  var iv = crypto.randomBytes(12);
  var c = crypto.createCipheriv('aes-256-gcm', k, iv);
  var enc = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return PREFIXO + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}

// Retorna o texto, ou null se o valor estiver vazio. Lanca erro se a chave nao confere.
function decifrar(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  var k = chave();
  if (!k) throw new Error('CHAVE_NAO_CONFIGURADA');
  var s = String(valor);
  if (s.indexOf(PREFIXO) !== 0) throw new Error('FORMATO_INVALIDO');
  var buf = Buffer.from(s.slice(PREFIXO.length), 'base64');
  if (buf.length < 29) throw new Error('FORMATO_INVALIDO');
  var d = crypto.createDecipheriv('aes-256-gcm', k, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
}

// Versao que nunca lanca: devolve null quando nao da para ler (chave ausente/errada)
function decifrarSeguro(valor) {
  try { return decifrar(valor); } catch (e) { return null; }
}

// "Indice cego": permite achar uma pessoa por telefone/e-mail sem guardar o dado aberto.
function indice(texto) {
  var k = chave();
  if (!k || texto === null || texto === undefined || texto === '') return null;
  var norm = String(texto).trim().toLowerCase();
  return crypto.createHmac('sha256', k).update('idx:' + norm).digest('hex');
}

module.exports = { disponivel: disponivel, cifrar: cifrar, decifrar: decifrar, decifrarSeguro: decifrarSeguro, indice: indice };
