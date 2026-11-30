// Google Drive do dono do app: guarda os PDFs de holerite FORA do banco de dados e do Supabase.
// Autorização única (OAuth) com a conta Google dele; escopo drive.file = o app só enxerga o que ele mesmo criou.
// Variáveis de ambiente (só no Netlify): GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN.
// Opcional: DRIVE_HOLERITES_PASTA (nome da pasta; padrão "Holerites Maria Elegante").
// A pasta é criada sozinha na primeira vez, na raiz do Drive.

var API = 'https://www.googleapis.com';
var cache = { token: null, exp: 0, pasta: null };

function configurado() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN);
}

async function token() {
  if (cache.token && Date.now() < cache.exp - 60000) return cache.token;
  var corpo = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    client_secret: process.env.GOOGLE_CLIENT_SECRET,
    refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
    grant_type: 'refresh_token'
  });
  var r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: corpo.toString() });
  var j = {};
  try { j = await r.json(); } catch (e) {}
  if (!r.ok || !j.access_token) throw new Error('drive: autorização recusada');
  cache.token = j.access_token;
  cache.exp = Date.now() + (j.expires_in || 3000) * 1000;
  return cache.token;
}

async function chamar(metodo, url, opcoes) {
  var t = await token();
  var h = Object.assign({ Authorization: 'Bearer ' + t }, (opcoes && opcoes.headers) || {});
  return fetch(url, { method: metodo, headers: h, body: opcoes && opcoes.body });
}

async function pasta() {
  if (cache.pasta) return cache.pasta;
  var nome = process.env.DRIVE_HOLERITES_PASTA || 'Holerites Maria Elegante';
  var q = "name='" + nome.replace(/'/g, "\\'") + "' and mimeType='application/vnd.google-apps.folder' and trashed=false";
  var r = await chamar('GET', API + '/drive/v3/files?spaces=drive&fields=files(id)&q=' + encodeURIComponent(q));
  var j = {};
  try { j = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error('drive: não foi possível procurar a pasta');
  if (j.files && j.files.length) { cache.pasta = j.files[0].id; return cache.pasta; }
  var c = await chamar('POST', API + '/drive/v3/files?fields=id', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nome, mimeType: 'application/vnd.google-apps.folder' }) });
  var jc = {};
  try { jc = await c.json(); } catch (e) {}
  if (!c.ok || !jc.id) throw new Error('drive: não foi possível criar a pasta');
  cache.pasta = jc.id;
  return cache.pasta;
}

// Envia um PDF para a pasta. Devolve o id do arquivo no Drive.
async function enviar(nome, bytes) {
  var pai = await pasta();
  var limite = 'mariaelegante' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  var meta = JSON.stringify({ name: nome, parents: [pai], mimeType: 'application/pdf' });
  var corpo = Buffer.concat([
    Buffer.from('--' + limite + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + limite + '\r\nContent-Type: application/pdf\r\n\r\n', 'utf8'),
    Buffer.from(bytes),
    Buffer.from('\r\n--' + limite + '--', 'utf8')
  ]);
  var r = await chamar('POST', API + '/upload/drive/v3/files?uploadType=multipart&fields=id', { headers: { 'Content-Type': 'multipart/related; boundary=' + limite }, body: corpo });
  var j = {};
  try { j = await r.json(); } catch (e) {}
  if (!r.ok || !j.id) throw new Error('drive: envio recusado');
  return j.id;
}

// O arquivo existe, está na nossa pasta e não está na lixeira?
async function existe(id) {
  var pai = await pasta();
  var r = await chamar('GET', API + '/drive/v3/files/' + encodeURIComponent(id) + '?fields=id,parents,trashed');
  if (!r.ok) return false;
  var j = {};
  try { j = await r.json(); } catch (e) {}
  return !!(j.id && !j.trashed && Array.isArray(j.parents) && j.parents.indexOf(pai) >= 0);
}

async function baixar(id) {
  var r = await chamar('GET', API + '/drive/v3/files/' + encodeURIComponent(id) + '?alt=media');
  if (!r.ok) throw new Error('drive: não foi possível ler o arquivo');
  return Buffer.from(await r.arrayBuffer());
}

async function apagar(id) {
  var r = await chamar('DELETE', API + '/drive/v3/files/' + encodeURIComponent(id));
  return r.ok || r.status === 404;
}

module.exports = { configurado: configurado, enviar: enviar, existe: existe, baixar: baixar, apagar: apagar };
