// Give each asset a content-based URL so deployments cannot reuse stale files.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const output = path.join(__dirname, '_site');
fs.mkdirSync(output, { recursive: true });
fs.cpSync(path.join(__dirname, 'assets'), path.join(output, 'assets'), { recursive: true });
let html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const archiveUrl=process.env.SUPABASE_URL, publicKey=process.env.SUPABASE_PUBLISHABLE_KEY;
if(archiveUrl || publicKey){
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(archiveUrl) || !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(publicKey))throw Error('Use the public Supabase URL and an sb_publishable_ key only.');
  html=html.replace('</head>',`<meta name="custom-archive" content="${archiveUrl}" data-key="${publicKey}"></head>`);
}
const repository = process.env.GITHUB_REPOSITORY || '';
const branch = process.env.GITHUB_REF_NAME || 'main';
if (repository && !/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(repository)) throw Error('Invalid GITHUB_REPOSITORY: use owner/repository.');
const escapeAttribute = value => value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const tournament = JSON.parse(fs.readFileSync(path.join(__dirname, 'tournament.json'), 'utf8'));
const pageTitle = escapeAttribute(tournament.headers?.brand || tournament.name);
const pageDescription = escapeAttribute(tournament.headers?.banner || tournament.name);
html = html.replace(/<title>[^<]*<\/title>/, () => '<title>'+pageTitle+'</title>');
html = html.replace(/(<meta (?:name|property)="(?:description|og:title|og:description|twitter:title|twitter:description)" content=")[^"]*(">)/g,
  (tag, before, after) => before + (before.includes(':title') ? pageTitle : pageDescription) + after);
html = html.replace('</head>', '<meta name="dashboard-repository" content="'+escapeAttribute(repository)+'">\n<meta name="dashboard-branch" content="'+escapeAttribute(branch)+'">\n</head>');
for (const filename of ['changelog.js', 'custom-archive.js', 'draw-canvas.js', 'team-reveal-publisher.js', 'watch-panel.js', 'broadcast.js', 'waiting-screen.js', 'fixture-import.js', 'connect.js', 'styles.css', 'app.js', 'tournament.js', 'extras.js', 'game-night.js', 'discord-events.js', 'setup.js', 'manager.js']) {
  const content = filename === 'tournament.js' ? Buffer.from('const TOURNAMENT = ' + fs.readFileSync(path.join(__dirname, 'tournament.json'), 'utf8') + ';') : fs.readFileSync(path.join(__dirname, filename));
  const hash = crypto.createHash('sha256').update(content).digest('hex').slice(0, 12);
  const versioned = filename.replace(/(\.[^.]+)$/, `.${hash}$1`);
  fs.writeFileSync(path.join(output, versioned), content);
  html = html.replaceAll(`"${filename}"`, `"${versioned}"`);
}
fs.writeFileSync(path.join(output, 'index.html'), html);
fs.writeFileSync(path.join(output, '.nojekyll'), '');
fs.copyFileSync(path.join(__dirname, 'tournament.json'), path.join(output, 'tournament.json'));

require('./discord-events.js').validateDiscordEvents(JSON.parse(fs.readFileSync(path.join(__dirname, 'discord-events.json'), 'utf8')));
fs.copyFileSync(path.join(__dirname, 'discord-events.json'), path.join(output, 'discord-events.json'));

for(const name of ['connect.html','connect.js','game-night.js'])fs.copyFileSync(path.join(__dirname,name),path.join(output,name));

if(fs.existsSync(path.join(__dirname,'faceit-games.json')))fs.copyFileSync(path.join(__dirname,'faceit-games.json'),path.join(output,'faceit-games.json'));
