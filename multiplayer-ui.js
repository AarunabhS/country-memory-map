(function(){
 function boot(){
 if(!window.FriendService)return;
 if(!window.gameController){
   if(!window.COUNTRY_MEMORY_SINGLE_APP)window.addEventListener('mapready',boot,{once:true});
   return;
 }
 const app=document.querySelector('.app');let panel=document.createElement('section');panel.id='friendsPanel';panel.hidden=true;panel.setAttribute('aria-label','Play with friends');app.append(panel);
 const menu=document.querySelector('.game-choices');const entry=document.createElement('button');entry.type='button';entry.id='playFriends';entry.textContent='Play With Friends ↗';menu.before(entry);
 const board=document.createElement('details');board.id='liveBoard';board.hidden=true;board.innerHTML='<summary>LIVE STANDINGS</summary><div id="liveRows"></div>';document.querySelector('.map-shell').append(board);
 const countdown=document.createElement('div');countdown.id='friendCountdown';countdown.hidden=true;countdown.setAttribute('role','status');document.querySelector('.map-shell').append(countdown);
 const connection=document.createElement('div');connection.id='friendConnection';connection.setAttribute('role','status');connection.hidden=true;app.append(connection);
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let viewVersion=0;let latest=null,renderKey='',pendingReplay=null,pendingFocusId='',submitBusy=false,questionShownAt=0,questionKey=null,activeGameKey=null,noticeAt=0,lastLeader=null,lastEvent=null;
 const hosted=Boolean(window.COUNTRY_MEMORY_SINGLE_APP)||window.top!==window;
 const service=new FriendService(render,text=>{connection.textContent=text;connection.hidden=!text||!window.CountryMemoryFriendsActive;if(window.CountryMemoryFriendsActive&&text&&latest?.game?.gameStatus==='playing')gameController.blockRemote(true);});
 const titles={conquest:'World Conquest',find:'Find the Country',capital:'Capital Clash',flag:'Flag Games'};
 const modeLabels={relaxed:'Relaxed',sudden:'Sudden Death',sprint:'Sprint · 3 min',blitz:'Blitz · 60 sec',continent:'Continent',standard:'Standard',classic:'Classic',recall:'Flag Recall',match:'Flag Match'};
 const DEFAULT_MAX_PLAYERS=9;
 function shell(content){window.CountryMemoryFriendsActive=true;const active=panel.contains(document.activeElement)?document.activeElement:null,focusId=active?.id||pendingFocusId,focusPlayer=active?.dataset?.player||'';pendingFocusId='';const profileDialog=document.getElementById('profileDialog');if(profileDialog?.open)profileDialog.close();panel.hidden=false;panel.innerHTML='<div class="friend-heading"><span class="eyebrow">PLAY WITH FRIENDS</span></div>'+content+'<p id="friendError" role="status"></p>';const next=focusId?document.getElementById(focusId):focusPlayer?[...panel.querySelectorAll('[data-player]')].find(button=>button.dataset.player===focusPlayer):null;next?.focus({preventScroll:true});}
 function error(e){let el=document.querySelector('#friendError');if(!el){panel.hidden=false;panel.innerHTML+='<p id="friendError" role="status"></p>';el=document.querySelector('#friendError');}el.textContent=e.message||String(e);}
 function bind(id,fn){document.getElementById(id)?.addEventListener('click',async event=>{const target=event.currentTarget;pendingFocusId=target.id;target.disabled=true;try{await fn();}catch(err){error(err);}finally{if(target.isConnected)target.disabled=false;if(pendingFocusId===target.id)pendingFocusId='';}});}
 function nameValue(){return document.getElementById('friendName')?.value||'';}
 function nameField(){return '<label>Your name<input id="friendName" maxlength="20" autocomplete="nickname" enterkeyhint="go" placeholder="Enter your name"></label>';}
 function codeField(value=''){return `<label>Room code<input id="joinCode" value="${esc(value)}" placeholder="GEOABC123 or paste invite link" maxlength="180" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go"></label>`;}
 function pressEnter(inputId,buttonId){document.getElementById(inputId)?.addEventListener('keydown',event=>{if(event.key!=='Enter'||event.isComposing)return;event.preventDefault();document.getElementById(buttonId)?.click();});}
 function maxPlayers(data){return Number.isInteger(data?.maxPlayers)&&data.maxPlayers>=2?data.maxPlayers:DEFAULT_MAX_PLAYERS;}
 // Before joining, the service deliberately withholds the member roster.
 function roomCounts(data){
  const players=Array.isArray(data.players)?data.players:null;
  const count=players?players.length:data.playerCount;
  const ready=players?players.filter(p=>p.connected&&p.ready).length:data.readyCount;
  const capacity=maxPlayers(data);
  if(!Number.isInteger(count)||count<0||count>capacity||!Number.isInteger(ready)||ready<0||ready>count)
   throw new Error('Room details are unavailable. Please try again.');
  return {count,ready,capacity};
 }
 function roomStatus(data){
  const {count,ready,capacity}=roomCounts(data);
  return `<div class="friend-room-status" role="status" aria-live="polite"><span><strong>${count}</strong> / ${capacity} players</span><span><strong>${ready}</strong> ready</span></div><progress class="friend-capacity" max="${capacity}" value="${count}" aria-label="Room capacity: ${count} of ${capacity} players"></progress>`;
 }
 function home(prefillCode=''){pendingReplay=null;panel.hidden=false;board.hidden=true;renderKey='';shell('<h2>Create or join a room</h2><p>Private rooms for you and up to eight friends. No accounts.</p><h3>Create a Room</h3>'+nameField()+'<button id="createFriendRoom" class="primary-button">Create Room &amp; Code</button><div class="friend-divider" aria-hidden="true"><span>OR</span></div><h3>Join a Room</h3>'+codeField(prefillCode)+'<button id="joinFriendRoom" class="primary-button">Join Room</button>'+(service.session?'<button id="activeFriendRoom">My Active Room</button>':'')+'<button id="backSolo">Back to Home</button>');bind('createFriendRoom',()=>service.create(nameValue()));bind('joinFriendRoom',()=>joinScreen(document.getElementById('joinCode').value,nameValue()));bind('activeFriendRoom',()=>service.resume());bind('backSolo',()=>{window.CountryMemoryFriendsActive=false;if(!window.CountryMemoryApp?.requestHostNavigation({type:'home'}))panel.hidden=true;});pressEnter('friendName','createFriendRoom');pressEnter('joinCode','joinFriendRoom');}
 async function joinScreen(rawCode,name='',invite=service.prepareInvite(rawCode)){
  const version=viewVersion;
  const {code,matchesSession}=invite;
  if(matchesSession){
   await service.resume();
   if(version!==viewVersion||service.room?.code===code)return;
   if(service.session?.code===code)throw new Error('Reconnecting to your room…');
  }
  const status=panel.querySelector('#friendError');
  if(status)status.textContent='Checking room…';
  const data=await service.inspect(code);
  if(version!==viewVersion)return;
  const {count,capacity}=roomCounts(data);
  const playing=data.kind==='live'&&['COUNTDOWN','PLAYING'].includes(data.state);
  const full=count>=capacity;
  if(!data.config||data.code!==code)throw new Error('Room details are unavailable. Please try again.');
  const details=`<h2>Join ${esc(data.hostName||'a friend')}’s room</h2><p>Room <strong class="inline-room-code">${esc(code)}</strong> · ${esc(titles[data.config.family]||'Friend game')} · ${esc(modeLabels[data.config.variant]||data.config.variant)}</p>${roomStatus(data)}`;
  const actions=playing?'<h3>MATCH IN PROGRESS</h3><p>Wait here for the next round.</p><button id="refreshInvite">Wait / Refresh lobby</button>':
   full?'<h3>ROOM FULL</h3><p>Ask the host to make room, then refresh.</p><button id="refreshInvite">Refresh lobby</button>':
   nameField()+'<button id="acceptInvite" class="primary-button">'+(data.kind==='challenge'?'Join Challenge':'Join Room')+'</button>';
  shell(details+actions+'<button id="enterRoomCode">Enter a Different Code</button><button id="newRoom">Create New Room</button>');
  const input=document.getElementById('friendName');
  if(input)input.value=name;
  bind('acceptInvite',async()=>{
   if(!nameValue().trim()){input.focus();throw new Error('Enter your name to join.');}
   panel.querySelector('#friendError').textContent='Joining room…';
   try{await service.join(code,nameValue());}
   catch(err){
    if(version!==viewVersion)return;
    if(['ROOM_FULL','CHALLENGE_FULL','MATCH_ALREADY_STARTED'].includes(err.code))return joinScreen(code,nameValue());
    throw err;
   }
  });
  bind('refreshInvite',()=>joinScreen(code,name));
  bind('enterRoomCode',()=>home());
  bind('newRoom',home);
  pressEnter('friendName','acceptInvite');
  (input||document.getElementById('refreshInvite'))?.focus({preventScroll:true});
 }
 function invitationError(code,err){latest=null;renderKey='';const expired=err?.code==='ROOM_EXPIRED',missing=err?.code==='ROOM_NOT_FOUND';const title=expired?'This room has expired':missing?'Room not found':'Could not open this room';shell(`<h2>${title}</h2><p>${esc(err?.message||'Check your connection and try again.')}</p>${code?`<p>Room code <strong class="inline-room-code">${esc(code)}</strong></p>`:''}<button id="retryInvite" class="primary-button">Try Again</button><button id="enterRoomCode">Enter a Different Code</button><button id="newRoom">Create New Room</button>`);bind('retryInvite',()=>joinScreen(code).catch(error=>invitationError(code,error)));bind('enterRoomCode',()=>home(code));bind('newRoom',home);board.hidden=true;countdown.hidden=true;gameController.blockRemote(true);}
 function options(list,value){return list.map(([v,t])=>`<option value="${esc(v)}"${v===value?' selected':''}>${esc(t)}</option>`).join('');}
 function standings(data){return data.standings.map((p,i)=>`<div class="friend-standing${p.id===data.you?' is-you':''}"><b>${p.dnf?'DNF':p.rank}</b><span>${esc(p.name)}${p.id===data.you?' · you':''}</span><strong>${p.score.toLocaleString()}</strong><small>${p.dnf?'Did not finish':p.finished?'Finished':data.config.family==='conquest'?p.correct+' found':'Q '+p.progress+(data.config.variant==='blitz'?'':' / '+data.config.questionCount)}</small></div>`).join('');}
 function lobby(data){const host=data.hostPlayerId===data.you,me=data.players.find(p=>p.id===data.you);const variants=data.config.family==='flag'?['recall','match']:data.config.family==='conquest'?['sprint','blitz','continent']:data.config.family==='find'?['standard','blitz','continent']:['classic','blitz','continent'];const allReady=data.players.length>=2&&data.players.every(p=>p.connected&&p.ready),offline=data.players.filter(p=>!p.connected).length,waiting=data.players.filter(p=>p.connected&&!p.ready).length;
 const avatars=['🌍','🧭','🚩','🗺️','✈️','🌐','📍','🏛️','🛰️'];const players=data.players.map((p,i)=>`<div class="friend-player${p.id===data.you?' is-you':''}${p.ready?' is-ready':''}${!p.connected?' is-offline':''}" role="listitem"><span class="player-avatar" aria-hidden="true">${avatars[i%avatars.length]}</span><span>${esc(p.name)}${p.id===data.you?' <small>YOU</small>':''}${p.id===data.hostPlayerId?' <small>HOST</small>':''}</span><b>${!p.connected?'Offline':p.ready?'Ready':'Not ready'}</b>${host&&p.id!==data.you?`<button class="remove-player" data-player="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">×</button>`:''}</div>`).join('');
 const startHint=data.players.length<2?'Invite at least one friend to start.':offline?`${offline} player${offline===1?' is':'s are'} offline.`:waiting?`${waiting} player${waiting===1?'':'s'} still ${waiting===1?'needs':'need'} to be ready.`:'Everyone is ready. Start when you are.';
 shell(`<div class="friend-lobby-heading"><h2>Friend room</h2>${roomStatus(data)}</div><button id="copyRoomCode" class="friend-room-code" aria-label="Copy room code ${esc(data.code)}">${esc(data.code)}</button><div class="friend-players" role="list" aria-label="Players in this room">${players}</div><div class="friend-settings"><label>Game<select id="roomGame"${host?'':' disabled'}>${options(Object.entries(titles),data.config.family)}</select></label><label>Mode<select id="roomMode"${host?'':' disabled'}>${options(variants.map(x=>[x,modeLabels[x]]),data.config.variant)}</select></label>${data.config.family!=='conquest'?`<label>Difficulty<select id="roomDifficulty"${host?'':' disabled'}>${options(['easy','medium','hard','expert'].map(x=>[x,x]),data.config.difficulty)}</select></label><label>Time per question<select id="roomQuestionTime"${host?'':' disabled'}>${options([[30,'30 seconds'],[20,'20 seconds'],[15,'15 seconds'],[10,'10 seconds · challenging']].map(([v,t])=>[String(v),t]),String(data.config.questionTime||20))}</select></label>`:''}${data.config.variant==='continent'?`<label>Continent<select id="roomContinent"${host?'':' disabled'}>${options(['Africa','Asia','Europe','North America','South America','Oceania'].map(x=>[x,x]),data.config.region)}</select></label>`:''}${data.config.family!=='conquest'&&data.config.variant!=='blitz'?`<label>Questions<select id="roomQuestions"${host?'':' disabled'}>${options([10,20,30].map(x=>[String(x),String(x)]),String(data.config.questionCount))}</select></label>`:''}</div><p class="friend-note">${data.config.family==='conquest'&&data.config.variant==='continent'?'Continent games run for 3 minutes. ':''}Everyone receives the same rules and question order.</p><div class="friend-primary-actions"><button id="setReady" class="primary-button">${me?.ready?'Not Ready':'Ready'}</button>${host?`<button id="startMatch" aria-describedby="friendStartHint"${allReady?'':' disabled'}>Start Game</button>`:''}</div><p id="friendStartHint" class="friend-start-hint">${host?startHint:'Waiting for the host to start when everyone is ready.'}</p><div class="share-actions"><button id="copyInvite">Copy Invite Link</button>${navigator.share?'<button id="nativeShare">Share</button>':''}</div><input class="invite-link" aria-label="Invite link" readonly value="${esc(service.invite())}"><div class="friend-room-actions"><button id="leaveFriendRoom">Leave Room</button>${host?'<button id="closeFriendRoom">Close Room</button>':''}</div>${data.notice?`<p role="status">${esc(data.notice)}</p>`:''}`);
 bind('setReady',()=>service.action('ready',{ready:!me.ready}));bind('startMatch',()=>service.action('start'));bind('closeFriendRoom',()=>service.action('close'));bind('leaveFriendRoom',leave);bindShare();
 document.querySelectorAll('.remove-player').forEach(b=>b.addEventListener('click',()=>service.action('kick',{playerId:b.dataset.player}).catch(error)));
 ['roomGame','roomMode','roomDifficulty','roomQuestionTime','roomContinent','roomQuestions'].forEach(id=>document.getElementById(id)?.addEventListener('change',()=>{const c={...data.config,family:document.getElementById('roomGame').value,variant:document.getElementById('roomMode').value,difficulty:document.getElementById('roomDifficulty')?.value||data.config.difficulty,questionTime:Number(document.getElementById('roomQuestionTime')?.value||data.config.questionTime||20),region:document.getElementById('roomContinent')?.value||data.config.region,questionCount:Number(document.getElementById('roomQuestions')?.value||data.config.questionCount)};const controls=[...panel.querySelectorAll('select')];controls.forEach(control=>control.disabled=true);service.action('settings',{config:c}).catch(error).finally(()=>controls.forEach(control=>{if(control.isConnected)control.disabled=false;}));}));
 }
 function finalResults(data,waiting=false){const remaining=data.standings.filter(p=>!p.finished).length;const own=data.result;const winner=data.standings.filter(p=>p.rank===1&&!p.dnf);const finished=data.standings.filter(p=>p.finished&&!p.dnf);const fastest=[...finished].filter(p=>p.average!==null).sort((a,b)=>a.average-b.average)[0];const accurate=[...finished].sort((a,b)=>b.accuracy-a.accuracy)[0];const longest=[...finished].sort((a,b)=>b.bestStreak-a.bestStreak)[0];
 const questionGame=own&&own.config.family!=='conquest';
 shell(`<button id="friendsHome" class="friends-home">Back to Home</button><h2>${waiting?"You’re done":data.kind==='challenge'?'Friend Challenge':'Final results'}</h2>${waiting?`<p>Waiting for ${remaining} player${remaining===1?'':'s'}…</p>`:winner.length?`<div class="podium">${winner.length>1?'TIED WINNERS':'🥇'}<strong>${winner.map(p=>esc(p.name)).join(' & ')}</strong></div>`:''}${!waiting?'<div class="friend-podium">'+data.standings.filter(p=>!p.dnf&&p.rank<=3).map(p=>'<div><span>'+['🥇','🥈','🥉'][p.rank-1]+'</span><strong>'+esc(p.name)+'</strong><small>'+p.score.toLocaleString()+' points</small></div>').join('')+'</div>':''}<div>${standings(data)}</div>${own?`<h3>Your result</h3><div class="your-stats"><span><b>${own.score}</b> Score</span><span><b>${own.correct}</b> Correct</span><span><b>${own.wrong}</b> ${questionGame?'Missed':'Incorrect entries'}</span><span><b>${own.accuracy}%</b> Accuracy</span><span><b>${own.bestStreak}</b> Best streak</span><span><b>${own.averageResponseTime?.toFixed(1)||'—'}s</b> Average correct answer</span></div>${questionGame?`<p class="friend-note">Accuracy is correct questions divided by questions played. ${own.incorrectAttempts||0} incorrect entries or timeouts were recorded.</p>`:''}`:''}${!waiting&&fastest?`<p class="friend-note">Fastest: ${esc(fastest.name)} · ${fastest.average.toFixed(1)}s<br>Best accuracy: ${esc(accurate.name)} · ${Math.round(accurate.accuracy)}%<br>Longest streak: ${esc(longest.name)} · ${longest.bestStreak}</p>`:''}<p class="friend-note">Ranking: score, accuracy, average response time, then fewer mistakes. Exact ties share a place. DNF players follow finishers.</p>${!waiting&&data.kind==='live'&&data.hostPlayerId===data.you?'<button id="rematch" class="primary-button">Rematch / Change Game</button>':''}${data.kind==='challenge'&&!data.game?'<button id="playChallenge" class="primary-button">Play Challenge · one official attempt</button>':''}<button id="copyInvite">Share Results / Copy Link</button>${navigator.share?'<button id="nativeShare">Share</button>':''}<button id="leaveFriendRoom">${data.kind==='challenge'?'Play Again Solo / Leave Challenge':'Leave Room'}</button>`);
 bind('friendsHome',backHome);bind('rematch',()=>service.action('rematch'));bind('playChallenge',()=>service.action('attempt'));bind('leaveFriendRoom',leave);bindShare();
 }
 function backHome(){window.CountryMemoryMultiplayer.suspend({keepRoom:true});if(!window.CountryMemoryApp?.requestHostNavigation({type:'home'}))history.replaceState(null,'',location.pathname);}
 async function leave(){viewVersion++;submitBusy=false;GameMap.stopVoice();await service.leave();window.CountryMemoryFriendsActive=false;gameController.exitRemote();latest=null;activeGameKey=null;board.hidden=true;countdown.hidden=true;panel.hidden=true;if(!window.CountryMemoryApp?.requestHostNavigation({type:'home'}))history.replaceState(null,'',location.pathname);}
 function flash(message){connection.textContent=message;connection.hidden=false;setTimeout(()=>connection.hidden=true,2200);}
 async function copyLink(){const link=service.invite();try{await navigator.clipboard.writeText(link);flash('Invite link copied');}catch{const field=panel.querySelector('.invite-link');if(field){field.focus();field.select();flash('Invite link selected. Choose Copy.');}else throw new Error('Copy this link: '+link);}}
 async function copyCode(){const code=service.room?.code||service.session?.code||'';try{await navigator.clipboard.writeText(code);flash('Room code copied: '+code);}catch{flash('Copy this room code: '+code);}}
 function bindShare(){bind('copyInvite',copyLink);bind('copyRoomCode',copyCode);bind('nativeShare',()=>navigator.share({title:'Country Memory Map · Friend room',text:`Join my private geography game. Room code: ${service.room?.code||service.session?.code||''}`,url:service.invite()}));}
 function connectGame(data){const key=data.match.id+':'+data.game.startedAt;if(activeGameKey!==key){activeGameKey=key;const flagGame=data.config.family==='flag';const surface=document.querySelector(flagGame?'#flagGameView':'.map-shell');surface.prepend(board);surface.append(countdown);board.open=!flagGame&&innerWidth>760;questionKey=null;lastEvent=null;gameController.connectRemote({now:()=>service.now(),submit,finish:()=>service.action('finish').catch(error)});}
  const qkey=data.game.currentQuestion?.id||key;if(questionKey!==qkey){submitBusy=false;questionKey=qkey;questionShownAt=performance.now()+Math.max(0,data.game.startedAt-service.now());}
  if(data.event?.type==='correct'&&lastEvent!==data.event.id){lastEvent=data.event.id;if(data.config.family==='conquest')questionShownAt=performance.now();}
  gameController.renderRemote(data);
 }
 async function submit(kind,value){
  if(submitBusy||!latest?.game||(kind==='text'&&!String(value).trim()))return false;
  const attempt={},version=viewVersion;
  submitBusy=attempt;gameController.blockRemote(true);
  const payload={kind,value,matchId:latest.match.id,questionId:latest.game.currentQuestion?.id||null,seq:latest.nextSeq,responseTime:Math.max(0,(performance.now()-questionShownAt)/1000)};
  try{await service.action('answer',payload);return version===viewVersion;}
  catch(e){const sameQuestion=!payload.questionId||payload.questionId===latest?.game?.currentQuestion?.id;if(version===viewVersion&&sameQuestion){connection.textContent=e.message;connection.hidden=false;}return false;}
  finally{if(submitBusy===attempt){submitBusy=false;if(version===viewVersion&&latest?.game)gameController.renderRemote(latest);}}
 }

 function render(data){if(!window.CountryMemoryFriendsActive){latest=data;return;}if(data.error){invitationError(data.code,data);return;}
 latest=data;const playing=data.game?.gameStatus==='playing'&&service.now()>=data.game.startedAt;
 if(hosted&&service.session?.code===data.code)window.CountryMemoryApp?.requestHostNavigation({type:'multiplayer-room',room:data.code});
 const countdownActive=data.game&&data.game.gameStatus==='playing'&&service.now()<data.game.startedAt;
 const key=JSON.stringify([data.kind,data.state,data.config,data.players,data.standings,data.you,!!data.game,data.game?.gameStatus,data.notice]);
 if(countdownActive){connectGame(data);gameController.blockRemote(true);panel.hidden=true;board.hidden=false;countdown.hidden=false;return;}
 countdown.hidden=true;
 if(playing){panel.hidden=true;board.hidden=false;document.getElementById('liveRows').innerHTML=standings(data);connectGame(data);if(submitBusy)gameController.blockRemote(true);const lead=data.standings[0]?.id;if(lastLeader&&lead!==lastLeader&&Date.now()-noticeAt>8000){connection.textContent=data.standings[0].name+' took the lead';connection.hidden=false;noticeAt=Date.now();setTimeout(()=>connection.hidden=true,2000);}lastLeader=lead;return;}
 if(data.game?.gameStatus==='ended'&&activeGameKey)gameController.renderRemote(data);
 if(key===renderKey)return;renderKey=key;
 board.hidden=true;
 if(data.state==='CLOSED'){shell('<h2>This room is closed</h2><button id="leaveFriendRoom">Back to games</button>');bind('leaveFriendRoom',leave);gameController.blockRemote(true);return;}
 if(data.kind==='challenge'){finalResults(data);return;}
 if(data.state==='RESULTS'){finalResults(data);return;}
 if(data.state==='PLAYING'&&data.game?.gameStatus==='ended'){finalResults(data,true);return;}
 lobby(data);
 }
 setInterval(()=>{if(!window.CountryMemoryFriendsActive||!latest?.game)return;const seconds=Math.ceil((latest.game.startedAt-service.now())/1000);if(seconds>0&&latest.game.gameStatus==='playing'){countdown.textContent=seconds;countdown.hidden=false;}else if(!countdown.hidden){countdown.hidden=true;renderKey='';render(latest);service.poll();}},80);
 window.Friends={challenge(replay){pendingReplay=replay;shell('<h2>Challenge your friends</h2><p>The same questions and rules. You and up to eight friends can play whenever you’re ready.</p>'+nameField()+'<button id="createAsync" class="primary-button">Create Challenge Link</button><button id="cancelChallenge">Back</button>');bind('createAsync',()=>service.create(nameValue(),pendingReplay));bind('cancelChallenge',()=>{window.CountryMemoryFriendsActive=false;panel.hidden=true;});}};
 window.CountryMemoryMultiplayer={
  leave,
  get hasSession(){return Boolean(service.session);},
  async open({room}={}){window.CountryMemoryFriendsActive=true;const version=++viewVersion;shell('<h2>Opening room…</h2><p role="status">Connecting to your room.</p>');renderKey='';if(room){let invite;try{invite=service.prepareInvite(room);}catch(err){invitationError(service.normalizeCode(room),err);return;}if(!invite.matchesSession&&activeGameKey){gameController.exitRemote();activeGameKey=null;board.hidden=true;countdown.hidden=true;}try{await joinScreen(invite.code,'',invite);}catch(err){if(version===viewVersion)invitationError(invite.code,err);}return;}await service.resume();if(version!==viewVersion)return;if(service.room)return;home();},
  suspend({keepRoom=false}={}){window.CountryMemoryFriendsActive=false;viewVersion++;submitBusy=false;service.suspend({keepAlive:keepRoom||service.background});panel.hidden=true;board.hidden=true;countdown.hidden=true;connection.hidden=true;if(activeGameKey){gameController.exitRemote();activeGameKey=null;}else gameController.blockRemote(true);renderKey="";}
 };
 document.dispatchEvent(new CustomEvent('country-memory-multiplayer-ready'));
 entry.addEventListener('click',()=>{window.CountryMemoryFriendsActive=true;if(!window.CountryMemoryApp?.requestHostNavigation({type:'multiplayer'}))home();});
 const invited=new URL(location.href).searchParams.get('room');if(!hosted&&!invited&&service.session)service.poll();if(invited&&!window.COUNTRY_MEMORY_SINGLE_APP){window.CountryMemoryFriendsActive=true;const invite=service.prepareInvite(invited);joinScreen(invite.code).catch(e=>invitationError(invite.code,e));}
 }
 boot();
})();
