const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const ui = fs.readFileSync('multiplayer-ui.js', 'utf8');
const gameUi = fs.readFileSync('game-ui.js', 'utf8');
const styles = fs.readFileSync('multiplayer.css', 'utf8');

test('friends UI presents one host plus eight friends from the server capacity', () => {
  assert.match(ui, /DEFAULT_MAX_PLAYERS=9/);
  assert.match(ui, /data\?\.maxPlayers/);
  assert.match(ui, /up to eight friends/);
  assert.match(ui, /Create Room &amp; Code/);
  assert.doesNotMatch(ui, /2–8 players|\/ 8 players|Up to 8 players/);
});

test('direct invites take precedence over a different stored room', () => {
  assert.match(ui, /if\(room\)\{let invite;try\{invite=service\.prepareInvite\(room\)/);
  assert.match(ui, /if\(matchesSession\)\{\s*await service\.resume\(\)/);
  assert.match(ui, /try\{await joinScreen\(invite\.code,/);
  assert.match(ui, /invitationError\(invite\.code,err\)/);
});

test('friends UI exposes a resilient room-code join and sharing path', () => {
  assert.match(ui, /<h3>Join a Room<\/h3>/);
  assert.match(ui, /GEOABC123 or paste invite link/);
  assert.match(ui, /enterkeyhint="go"/);
  assert.match(ui, /pressEnter\('joinCode','joinFriendRoom'\)/);
  assert.match(ui, /id="copyRoomCode"/);
  assert.match(ui, /Room code: \$\{service\.room\?\.code/);
  assert.match(styles, /\.friend-room-code/);
  assert.doesNotMatch(ui, /Share this code or link\. Friends choose/);
});

test('friends mode clears unrelated profile UI and exits an old remote game for a different invite', () => {
  assert.match(ui, /profileDialog\?\.open\)profileDialog\.close\(\)/);
  assert.match(ui, /async open\(\{room\}=\{\}\)\{window\.CountryMemoryFriendsActive=true/);
  assert.match(gameUi, /function friendsRouteRequested\(\)/);
  assert.match(gameUi, /searchParams\.get\('game'\) === 'multiplayer'/);
  assert.doesNotMatch(gameUi.match(/players\?\.initialize\(\).*$/m)?.[0] || '', /profileUI/);
  assert.match(ui, /suspend\(\{keepRoom=false\}=\{\}\)\{window\.CountryMemoryFriendsActive=false/);
  assert.match(ui, /!invite\.matchesSession&&activeGameKey\)\{gameController\.exitRemote\(\);activeGameKey=null/);
});

test('nine-person lobby exposes capacity, readiness, roster, and responsive standings', () => {
  assert.match(ui, /<progress class="friend-capacity"/);
  assert.match(ui, /role="list" aria-label="Players in this room"/);
  assert.match(ui, /aria-describedby="friendStartHint"/);
  assert.match(styles, /max-height:min\(52vh,430px\)/);
  assert.match(styles, /@media\(max-height:500px\) and \(min-width:600px\)/);
});

test('first-load multiplayer routes wait for the controller and focus the visible panel', () => {
  assert.match(gameUi, /addEventListener\('country-memory-multiplayer-ready', open, \{ once: true \}\)/);
  assert.match(ui, /dispatchEvent\(new CustomEvent\('country-memory-multiplayer-ready'\)\)/);
  assert.match(gameUi, /const primary = friendsPanel\.querySelector\('#friendName, #setReady, #acceptInvite, #createFriendRoom, #joinCode'\)/);
  assert.match(gameUi, /\(primary \|\| friendsPanel\.querySelector\('button, select, input'\)\)\?\.focus/);
  assert.match(ui, /panel\.contains\(document\.activeElement\)/);
  assert.match(ui, /pendingFocusId=target\.id/);
  assert.match(ui, /next\?\.focus\(\{preventScroll:true\}\)/);
});

test('anonymous invite preview renders counts, accepts a name and respects full or active rooms',async()=>{
  const vm=require('node:vm');
  const code='GEOABCDEFGH';
  const preview={code,kind:'live',state:'LOBBY',config:{family:'conquest',variant:'blitz'},
    hostName:'Host',playerCount:2,readyCount:1,maxPlayers:9};
  const input={value:'',focus(){}},handlers={},status={};
  let html,joined;
  const context={
    viewVersion:1,service:{
      prepareInvite:()=>({code,matchesSession:false}),inspect:async()=>preview,
      join:async(...args)=>{joined=args}
    },
    esc:String,panel:{querySelector:()=>status},document:{getElementById:id=>html.includes('id="'+id+'"')?input:null},
    bind:(id,fn)=>{handlers[id]=fn},nameValue:()=>input.value,pressEnter(){},home(){},
    shell:markup=>{html=markup}
  };
  vm.runInNewContext(ui.slice(ui.indexOf(' const titles='),ui.indexOf(' function shell('))+
    ui.slice(ui.indexOf(' function nameField('),ui.indexOf(' function codeField('))+
    ui.slice(ui.indexOf(' function maxPlayers('),ui.indexOf(' function home('))+
    ui.slice(ui.indexOf(' async function joinScreen('),ui.indexOf(' function invitationError(')),context);
  await context.joinScreen(code,'Guest');
  assert.match(html,/<strong>2<\/strong> \/ 9 players/);
  assert.match(html,/id="acceptInvite"/);
  await handlers.acceptInvite();
  assert.deepEqual(joined,[code,'Guest']);
  preview.playerCount=9;
  await context.joinScreen(code);
  assert.match(html,/ROOM FULL/);
  assert.doesNotMatch(html,/id="acceptInvite"/);
  preview.state='PLAYING';
  await context.joinScreen(code);
  assert.match(html,/MATCH IN PROGRESS/);
  assert.match(context.roomStatus({players:[{ready:true,connected:true}]}),/<strong>1<\/strong> ready/);
  await assert.rejects(context.joinScreen(code,'',{code:'OTHER123'}),/Room details/);
});
