const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const icon = id => '<svg class="ic" aria-hidden="true"><use href="#'+id+'"/></svg>';
const game = $('#game'), input = $('#guess'), list = $('#suggestions');
const palette = ['#70c7ba','#e19976','#9e9ae4','#e3bc71','#7eb2e1','#d783a2','#9fc87b','#ce9cde','#66c4e0','#ea8275','#81c9a1','#c4c67d'];
const compass = ['E','SE','S','SW','W','NW','N','NE'];
const total=database.countries.length;
const pageTitle=document.title;
const description=document.querySelector('meta[name=description]');
const pageDescription=description.content;
const proximityLimit=database.rules.proximity_range_km;
const session=Storage1444.open(database,palette);
const schedule=database.matrix?Daily1444.create(database):null;
let worldViewer;
let puzzle=null;
$('#version').textContent=database.game;
const text = {
  ru: {
    title:'Угадайте государство', date:'11 ноября 1444', rules:'Как играть', continue:'К игре',
    modes:'Режим игры', free:'Свободная игра', daily:'Страна дня', until:'Новая через',
    showWorld:'Показать на карте', worldTitle:'Карта мира', allAnswers:'Все ответы', wholeWorld:'Весь мир',
    worldHelp:'Выберите страну в списке, чтобы приблизить её. Двигайте карту мышью или стрелками, меняйте масштаб колесом или клавишами + и −.',
    targetLabel:'Загаданная страна', guessesLabel:'Ваши попытки', firstTry:'Угадано с первой попытки',
    share:'Поделиться', copied:'Результат без ответа скопирован. Вставьте его в сообщение.',
    manual:'Скопируйте результат вручную. Ответа в тексте нет.',
    modeRules:'В «Стране дня» у всех одна загадка и шесть попыток до 00:00 UTC. В конце можно поделиться результатом без ответа. В свободной игре можно сыграть сколько угодно раз.',
    statistics:'Статистика', played:'Сыграно', wins:'Победы', winRate:'Доля побед',
    streak:'Серия побед', bestStreak:'Рекорд', distribution:'Победы по попыткам',
    dailyStreak:'Побеждайте каждый день до 00:00 UTC. Поражение или пропуск дня прерывает серию.',
    freeStreak:'Серия растёт с каждой победой подряд. Между раундами можно делать перерывы.',
    statsFirst:'Завершите первый раунд, чтобы увидеть статистику.',
    statsNoWins:'После первой победы здесь появится распределение по попыткам.',
    statsLocal:'Статистика хранится только в этом браузере.',
    statsTemporary:'Хранилище недоступно. Статистика сохранится только до перезагрузки.',
    bucket:(n,wins)=>'Попытка '+n+'. Побед — '+number(wins),
    answer:'Ответить', next:'Следующая страна', lang:'English', guess:'Введите название страны', short:'Название страны',
    select:'Список стран', map:'Увеличить силуэт', close:'Закрыть', used:'Уже выбрано', empty:'Ничего не найдено',
    invalid:'Выберите страну из списка. Попытка сохранена.', duplicate:'Этот ответ уже был. Выберите другую страну.',
    yourGuess:'Ваш ответ', distance:'Расстояние', bearing:'Курс', proximity:'Близость', km:'км',
    caption:'Каждая из первых четырёх ошибок открывает подсказку.',
    note:'Стрелка указывает на загаданную столицу. Расстояние измеряется по прямой на карте.',
    attempt:n=>'Попытка '+n+' из 6', done:n=>'Попытки '+n+'/6',
    hints:['Размер на карте','Длина названия','Ближайшие соседи','Первая буква'],
    locked:n=>'Откроется после ошибки № '+n,
    letters:n=>n+' '+({one:'буква',few:'буквы',many:'букв'})[new Intl.PluralRules('ru').select(n)],
    directions:['Восток','Юго-восток','Юг','Юго-запад','Запад','Северо-запад','Север','Северо-восток'],
    won:'Верно!', lost:'Попытки закончились', capital:'Столица', hit:'Угадано',
    light:'Светлая тема', dark:'Тёмная тема', zoomIn:'Увеличить', zoomOut:'Уменьшить', fit:'Вписать целиком',
    intro:'Угадайте одно из '+total+' государств на 11 ноября 1444 года за шесть попыток.',
    unofficial:'«1444» — независимый фанатский проект по мотивам Europa Universalis IV. Сайт не связан с Paradox Interactive AB и не является официальным ресурсом компании.',
    saved:'Игра сохраняет прогресс и статистику каждого режима, язык и тему в этом браузере.',
    unsaved:'Сохранение недоступно. При обновлении страницы прогресс может пропасть.',
    steps:[
      'Нажмите на силуэт, чтобы увеличить его. Север сверху, цвет случайный. Видны все владения.',
      'Введите название на русском или английском. Выберите вариант из списка и нажмите «Ответить» или Enter. Повтор не тратит попытку.',
      'Стрелка ведёт от выбранной столицы к загаданной по прямой на карте Меркатора, без перехода через край карты. Километры считаются в масштабе экватора. Близость растёт от оранжевого к зелёному. От '+proximityLimit.toLocaleString('ru')+' км — 0 %, при верном ответе — 100 %.',
      'Первые четыре ошибки откроют размер страны, длину названия, две страны с ближайшими столицами и первую букву. Буквы зависят от языка игры.'
    ]
  },
  en: {
    title:'Guess the country', date:'11 November 1444', rules:'How to play', continue:'Back to game',
    modes:'Game mode', free:'Free play', daily:'Daily puzzle', until:'Next in',
    showWorld:'Show on map', worldTitle:'World map', allAnswers:'All guesses', wholeWorld:'Full map',
    worldHelp:'Select a country in the list to zoom in. Drag the map or use the arrow keys to pan. Zoom with the wheel or the + and − keys.',
    targetLabel:'Target country', guessesLabel:'Your guesses', firstTry:'Correct on the first try',
    share:'Share result', copied:'Spoiler-free result copied. Paste it into a message.',
    manual:'Copy your result below. It contains no spoilers.',
    modeRules:'The daily puzzle is the same for everyone, with six guesses until 00:00 UTC. Share your result at the end without revealing the answer. Play unlimited rounds in Free play.',
    statistics:'Statistics', played:'Played', wins:'Wins', winRate:'Win rate',
    streak:'Win streak', bestStreak:'Best streak', distribution:'Wins by guess number',
    dailyStreak:'Win each day before 00:00 UTC. Losing or skipping a day ends your streak.',
    freeStreak:'Each consecutive win adds to your streak. You can take a break between rounds.',
    statsFirst:'Finish your first round to see your statistics.',
    statsNoWins:'Win a round to see your guess distribution here.',
    statsLocal:'Statistics are saved only in this browser.',
    statsTemporary:'Storage is unavailable. Statistics will be lost on reload.',
    bucket:(n,wins)=>'Guess '+n+', '+number(wins)+(wins===1?' win':' wins'),
    answer:'Guess', next:'Next country', lang:'Русский', guess:'Enter a country name', short:'Country name',
    select:'List countries', map:'Enlarge silhouette', close:'Close', used:'Already guessed', empty:'No results',
    invalid:'Choose a country from the list. No attempt used.', duplicate:'Already guessed. Try a different country.',
    yourGuess:'Your guess', distance:'Distance', bearing:'Bearing', proximity:'Proximity', km:'km',
    caption:'Each of your first four incorrect guesses reveals a hint.',
    note:'The arrow points to the target capital. Distance follows a straight line on the map.',
    attempt:n=>'Guess '+n+' of 6', done:n=>'Guesses used '+n+'/6',
    hints:['Size on the map','Name length','Nearest neighbours','Initial'],
    locked:n=>'Unlocks after incorrect guess '+n, letters:n=>n+(n===1?' letter':' letters'),
    directions:['East','Southeast','South','Southwest','West','Northwest','North','Northeast'],
    won:'Correct!', lost:'Out of guesses', capital:'Capital', hit:'Correct',
    light:'Light theme', dark:'Dark theme', zoomIn:'Zoom in', zoomOut:'Zoom out', fit:'Fit to view',
    intro:'Guess one of '+total+' countries as of 11 November 1444 in six attempts.',
    unofficial:$('#disclaimer').textContent,
    saved:'This browser saves your language, theme, and each mode’s progress and statistics.',
    unsaved:'Browser storage is unavailable. You may lose progress on reload.',
    steps:[
      'Select the silhouette to zoom in. North is up, colours are random and all territories are included.',
      'Start typing an English name. Click a suggestion or use ↑ ↓, then press Guess or Enter. Repeated guesses cost no attempts.',
      'The arrow points from your capital to the target on a Mercator map. Distance follows a straight line at the equatorial scale, without wrapping around the edges. The bar goes from orange to green as you get closer. Guesses at least '+proximityLimit.toLocaleString('en')+' km away score 0%. Only the correct answer earns 100%.',
      'The first four misses reveal size, name length, the two countries with the nearest capitals and the initial. Letters follow the language of the game.'
    ]
  }
};
let lang='en', round, freeId, paints, available, suggestions=[], cursor=-1, selected=null;
const t=()=>text[lang];
const playing=()=>round.status==='playing';
const number=n=>n.toLocaleString(lang);

// Only the target and up to six guesses need distinct colours within a round.
function paint(tag){
  return paints[tag]??=available.splice(Math.floor(Math.random()*available.length),1)[0];
}

// Abstract contour lines in the margins, unrelated to the target.
function margins(){
  const paths=[];
  for(const [cx,cy,phase] of [[-60,130,0],[1625,740,2],[125,1020,4],[1470,-90,1]]){
    for(let n=0;n<27;n++){
      const points=[];
      for(let j=0;j<180;j++){
        const a=j*Math.PI/90;
        const r=(58+14*n)*(1+.12*Math.sin(3*a+phase+n*.04)+.09*Math.sin(5*a+phase)
           +.035*Math.cos(9*a+n*.12)+.02*Math.sin(16*a+phase));
        points.push(Math.round(cx+Math.cos(a)*r)+' '+Math.round(cy+Math.sin(a)*r*.86));
      }
      paths.push('<path d="M'+points.join('L')+'Z"/>');
    }
  }
  $('#terrain').innerHTML=paths.join('');
}
function label(selector,value){
  const el=$(selector);
  el.title=value;
  el.setAttribute('aria-label',value);
}
function theme(light){
  document.documentElement.classList.toggle('light',light);
  $('meta[name=theme-color]').content=light?'#f4efe4':'#0e151d';
  $('#theme').innerHTML=icon(light?'moon':'sun');
  label('#theme',light?t().dark:t().light);
}
function save(changes){
  const saved=session.write(changes);
  $('#saveState').textContent=saved?t().saved:t().unsaved;
  $('#storageWarning').hidden=saved;
  $('#storageWarning').textContent=saved?'':t().unsaved;
}
function saveRound(completed=false){
  save({round,paints,freeId,day:puzzle?.day,completed});
}
function placeholder(){
  input.placeholder=window.innerWidth<=680?t().short:t().guess;
}
function translate(){
  document.documentElement.lang=lang;
  document.title=lang==='en'?pageTitle:'1444 · Угадайте государство по силуэту | Викторина EU4';
  description.content=lang==='en'?pageDescription:
    'Угадайте одно из '+total+' государств Europa Universalis IV по границам на 11 ноября 1444 года. Шесть попыток и четыре подсказки.'+
    (schedule?' Решайте загадку дня или играйте в свободном режиме.':'');
  all('[data-i]').forEach(el=>el.textContent=t()[el.dataset.i]);
  $('#lang span').textContent=lang==='ru'?'EN':'RU';
  for(const [sel,key] of Object.entries({
    '#lang':'lang','#help':'rules','#openStats':'statistics','#stats .close':'close','#options':'select','#openMap':'map',
    '#fit':'fit','#more':'zoomIn','#less':'zoomOut','#zoom .close':'close','#rules .close':'close',
    '#world .close':'close','#worldPlus':'zoomIn','#worldMinus':'zoomOut','#worldMap':'worldTitle'
  })) label(sel,t()[key]);
  $('#zoom').setAttribute('aria-label',t().map);
  all('.modeSwitch').forEach(el=>el.setAttribute('aria-label',t().modes));
  list.setAttribute('aria-label',t().select);
  $('#history').setAttribute('aria-label',t().yourGuess);
  $('#steps').innerHTML=t().steps.map(s=>'<li>'+s+'</li>').join('');
  input.setAttribute('aria-label',t().guess);
  placeholder();
  theme(document.documentElement.classList.contains('light'));
  $('#feedback').textContent='';
}
function hints(previous){
  const goal=round.target;
  const values=[
    database.rules.size_labels[goal.size][lang],
    t().letters(goal.letters[lang].length),
    goal.neighbors.map(c=>c.names[lang]).join(', '),
    goal.letters[lang].initial+'…'
  ];
  $('#hints').innerHTML=t().hints.map((title,i)=>{
    const open=i<round.unlocked;
    const fresh=open && i>=previous;
    return '<div class="hint'+(fresh?' new':'')+'" data-open="'+open+'"'+
      (open?'':' title="'+t().locked(i+1)+'" aria-label="'+title+'. '+t().locked(i+1)+'" role="group"')+'>'+icon(['area','measure','near','letter'][i])+
      '<div><span>'+title+'</span>'+(open?'<strong>'+values[i]+'</strong>':'')+'</div>'+
      (open?'':icon('lock'))+'</div>';
  }).join('');
}
function render(lastUnlocked=4,submitted=false){
  const count=round.guesses.length;
  const won=round.status==='won';
  game.dataset.status=round.status;
  game.dataset.mode=puzzle?'daily':'free';
  $('#freeMode').setAttribute('aria-pressed',String(!puzzle));
  $('#dailyMode').setAttribute('aria-pressed',String(!!puzzle));
  $('#dailyInfo').hidden=!puzzle;
  if(puzzle){
    const date=$('#puzzleDate');
    date.dateTime=puzzle.day;
    date.textContent=new Date(puzzle.day).toLocaleDateString(lang==='ru'?'ru-RU':'en-GB',
      {timeZone:'UTC',day:'numeric',month:'long',year:'numeric'});
    $('#countdown').textContent=puzzle.remaining;
  }
  $('#progress span').textContent=playing()?t().attempt(count+1):t().done(count);
  $('.pips').innerHTML=Array.from({length:6},(_,i)=>
    '<i class="'+(won&&i===count-1?'win':i<count?'used':'')+'"></i>').join('');
  hints(lastUnlocked);
  $('#answer').hidden=!playing();
  $('#result').hidden=playing();
  $('#openWorld').hidden=playing() || !database.world;
  $('#next').hidden=!!puzzle;
  $('#dailyActions').hidden=!puzzle;
  $('#shareStatus').textContent='';
  $('#shareText').hidden=true;
  $('#shareText').value='';
  $('#result').classList.toggle('new',submitted&&!playing());
  $('#summary').innerHTML=playing()?'':'<div class="outcome">'+(won?t().won+' · '+count+'/6':t().lost)+'</div>'+
     '<strong>'+round.target.names[lang]+'</strong><div>'+t().capital+' — '+round.target.capital.names[lang]+'</div>';
  $('#log').hidden=!count;
  $('#history').innerHTML=round.guesses.map(({country,km,direction,proximity},i)=>{
    const correct=country.tag===round.target.tag;
    const d=compass.indexOf(direction);
    const arrow=correct?icon('check'):d<0?'–':'<svg class="ic" style="transform:rotate('+d*45+'deg)"><use href="#arrow"/></svg>';
    return '<li class="attempt row'+(correct?' correct':'')+(submitted && i===count-1?' new':'')+'" data-tag="'+country.tag+'">'+
      '<span class="country"><i class="dot" style="--dot:'+paint(country.tag)+'"></i><span>'+country.names[lang]+'</span></span>'+
      '<span class="dist">'+number(km)+' '+t().km+'</span>'+
      '<span class="direction" role="img" aria-label="'+(correct?t().hit:t().directions[d]||'–')+'">'+arrow+'</span>'+
      proximityBar(proximity)+'</li>';
  }).join('');
  $('#note').textContent=count?t().note:t().caption;
}
function start(restored=null,today=null,activate=true){
  const previous=round?.target.tag;
  if($('#zoom').open)$('#zoom').close();
  if($('#world').open)$('#world').close();
  puzzle=today;
  round=window.gameRound=restored?.round??Round1444.create(database,{previous,target:today?.target});
  freeId=today?null:(restored?.id || crypto.getRandomValues(new Uint32Array(4)).join('-'));
  paints=restored?.paints??Object.create(null);
  const usedPaints=new Set(Object.values(paints));
  available=palette.filter(color=>!usedPaints.has(color));
  const shape=shapes[round.target.tag];
  document.documentElement.style.setProperty('--paint',paint(round.target.tag));
  all('.land').forEach(el=>{
    el.setAttribute('viewBox','0 0 '+shape.w+' '+shape.h);
    el.firstElementChild.setAttribute('d',shape.path);
  });
  selected=null;
  input.value='';
  $('#feedback').textContent='';
  hideList();
  render();
  if(activate || !restored)saveRound();
  game.classList.remove('fresh');
  requestAnimationFrame(()=>game.classList.add('fresh'));
  if(previous && activate)window.scrollTo(0,0);
}

// Check the date on interaction too. Background tabs can sleep through midnight.
function refreshRound(sync=false){
  if(puzzle){
    const today=schedule.at();
    if(today.day!==puzzle.day){
      start(session.read(today).daily,today,false);
      window.scrollTo(0,0);
      return true;
    }
    puzzle=today;
    $('#countdown').textContent=today.remaining;
  }
  if(sync){
    const saved=session.read(puzzle)[game.dataset.mode];
    if(saved && ((!puzzle && saved.id && saved.id!==freeId) ||
       saved.round.target!==round.target || saved.round.guesses.length!==round.guesses.length ||
       saved.round.guesses.some((g,i)=>g.country!==round.guesses[i].country))){
      start(saved,puzzle,false);
      return true;
    }
  }
  return false;
}

function chooseMode(mode){
  if(mode===game.dataset.mode)return refreshRound(true);
  const today=mode==='daily'?schedule.at():null;
  start(session.read(today)[mode],today);
  // An explicit choice takes precedence over a previously opened share link.
  if(location.hash!=='#'+mode)history.replaceState(null,'','#'+mode);
}

function shareResult(){
  const score=round.status==='won'?round.guesses.length:'X';
  const tiles=Array.from({length:6},(_,i)=>{
    const guess=round.guesses[i];
    if(!guess)return '⬜';
    if(guess.country===round.target)return '✅';
    return ['🟧','🟨','🟢','🟩'][proximityBand(guess.proximity)];
  });
  return ['1444 · '+t().daily+' · '+puzzle.day,tiles.join('')+' '+score+'/6','https://1444eu.com/#daily'].join('\n');
}
$('#share').onclick=async()=>{
  if(!puzzle || refreshRound(true) || playing())return;
  const current=round, locale=lang, message=shareResult();
  let copied=false;
  try{
    await navigator.clipboard.writeText(message);
    copied=true;
  }catch{
    // Local files and some browsers require a manual copy.
  }
  if(current!==round || locale!==lang)return;
  $('#shareStatus').textContent=copied?t().copied:t().manual;
  const box=$('#shareText');
  box.hidden=copied;
  if(!copied){
    box.value=message;
    box.focus();
    box.select();
  }
};

function hideList(){
  list.hidden=true;
  list.replaceChildren();
  suggestions=[];
  cursor=-1;
  input.setAttribute('aria-expanded','false');
  input.removeAttribute('aria-activedescendant');
}
// A phone keyboard can shrink just the visual viewport, leaving the layout unchanged.
function positionList(keepInput=false){
  if(list.hidden && !keepInput)return;
  const viewport=window.visualViewport;
  const y=viewport?.offsetTop||0;
  const bottom=y+(viewport?.height||innerHeight);
  const field=$('.field');
  let rect=field.getBoundingClientRect();
  if(keepInput && document.activeElement===input && (rect.top<y+12 || rect.bottom>bottom-12)){
    const dy=rect.top<y+12?rect.top-y-16:rect.bottom-bottom+16;
    window.scrollBy(0,dy);
    rect=field.getBoundingClientRect();
  }
  if(list.hidden)return;
  const below=bottom-rect.bottom-15;
  const above=rect.top-y-15;
  const up=below<Math.min(232,list.scrollHeight+2) && above>below;
  list.style.bottom=up?'calc(100% + 7px)':'auto';
  list.style.top=up?'auto':'calc(100% + 7px)';
  list.style.maxHeight=Math.min(232,Math.max(44,up?above:below))+'px';
}
function used(c){return round.guesses.some(g=>g.country.tag===c.tag)}
function showList(){
  if(!playing() || !/\p{L}/u.test(input.value))return hideList();
  cursor=-1;
  input.removeAttribute('aria-activedescendant');
  suggestions=round.suggest(input.value,lang);
  if(!suggestions.length && round.resolve(input.value))return hideList();
  list.innerHTML=suggestions.map((c,i)=>{
    const secondary=lang==='ru'?c.names.en:'';
    const detail=[secondary,used(c)?t().used:''].filter(Boolean).join(' · ');
    return '<div role="option" aria-selected="false" aria-disabled="'+used(c)+'" id="option'+i+'" data-irow="'+i+'">'+
      c.names[lang]+(detail?'<small>'+detail+'</small>':'')+'</div>';
  }).join('')||'<div>'+t().empty+'</div>';
  list.hidden=false;
  list.scrollTop=0;
  input.setAttribute('aria-expanded','true');
  positionList(true);
}
function choose(i){
  const c=suggestions[i];
  if(!c)return;
  if(!used(c)){
    selected=c;
    input.value=c.names[lang];
  }
  hideList();
  input.focus({preventScroll:true});
  $('#feedback').textContent=used(c)?t().duplicate:'';
}
function moveCursor(delta){
  if(list.hidden)showList();
  if(list.hidden)return;
  const len=suggestions.length;
  let i=cursor===-1 && delta<0?len:cursor;
  for(let n=0;n<len;n++){
    i=(i+delta+len)%len;
    if(!used(suggestions[i])){
      if(cursor>=0)list.children[cursor].setAttribute('aria-selected','false');
      cursor=i;
      const option=list.children[i];
      option.setAttribute('aria-selected','true');
      input.setAttribute('aria-activedescendant',option.id);
      const bounds=option.getBoundingClientRect(), box=list.getBoundingClientRect();
      if(bounds.top<box.top)list.scrollTop-=box.top-bounds.top+5;
      else if(bounds.bottom>box.bottom)list.scrollTop+=bounds.bottom-box.bottom+5;
      break;
    }
  }
}
input.addEventListener('input',e=>{
  selected=null;
  $('#feedback').textContent='';
  if(e.isComposing)hideList();else showList();
});
input.addEventListener('compositionend',showList);
input.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();moveCursor(e.key==='ArrowDown'?1:-1);
  }else if(e.key==='Escape'||e.key==='Tab')hideList();
});
$('#options').onclick=()=>{
  input.focus({preventScroll:true});
  if(list.hidden)showList();else hideList();
};
list.onmousedown=e=>e.preventDefault();
list.onclick=e=>{
  const el=e.target.closest('[role=option]');
  if(el)choose(Number(el.dataset.irow));
};
document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('#answer'))hideList();
});
function resizeInput(){
  placeholder();
  requestAnimationFrame(()=>positionList(true));
}
window.addEventListener('resize',resizeInput);
window.visualViewport?.addEventListener('resize',resizeInput);
window.visualViewport?.addEventListener('scroll',()=>positionList());
window.addEventListener('scroll',()=>positionList(),{passive:true});
input.addEventListener('focus',()=>requestAnimationFrame(()=>positionList(true)));
$('#answer').onsubmit=e=>{
  e.preventDefault();
  if(refreshRound(true) || !playing())return;
  const tag=cursor>=0?suggestions[cursor].tag:selected?.tag??round.resolve(input.value);
  const previous=round.unlocked;
  const result=round.submit(tag);
  hideList();
  if(result!=='ok'){
    $('#feedback').textContent=t()[result];
    input.focus({preventScroll:true});
    input.select();
    return;
  }
  selected=null;
  input.value='';
  $('#feedback').textContent='';
  if(matchMedia('(pointer:coarse)').matches)input.blur();
  render(previous,true);
  saveRound(!playing());
  if(!playing())$(puzzle?'#share':'#next').focus({preventScroll:true});
  else if(matchMedia('(pointer:fine)').matches)input.focus({preventScroll:true});
  const recent=$('#history').lastElementChild;
  // Keep the new clue and search field on screen, even during long rounds.
  requestAnimationFrame(()=>{
    if(recent.isConnected && recent.getBoundingClientRect().bottom>innerHeight-8){
      const overshoot=recent.getBoundingClientRect().bottom-innerHeight+14;
      window.scrollBy(0,Math.min(overshoot,Math.max(0,$('#hints').getBoundingClientRect().top-10)));
    }
  });
};
$('#next').onclick=()=>{
  if(puzzle || refreshRound(true) || playing())return;
  start();
  if(matchMedia('(pointer:fine)').matches)input.focus({preventScroll:true});
};
$('#lang').onclick=()=>{
  refreshRound(true);
  lang=lang==='ru'?'en':'ru';
  if(selected)input.value=selected.names[lang];
  hideList();translate();render();save({lang});
};
$('#theme').onclick=()=>{
  refreshRound(true);
  const light=!document.documentElement.classList.contains('light');
  theme(light);
  save({light});
};
$('#help').onclick=()=>{
  $('#rules').showModal();
  $('#rules').scrollTop=0;
};

// Browsing another mode's statistics must not switch or restart the active round.
const statsDialog=$('#stats');
let statsMode, statsDay;
function renderStats(mode){
  statsMode=mode;
  statsDay=schedule?.at().day;
  const {played,wins,winRate,streak,best,distribution}=session.stats(mode,statsDay);
  $('#statsDaily').setAttribute('aria-pressed',String(mode==='daily'));
  $('#statsFree').setAttribute('aria-pressed',String(mode==='free'));
  $('#statPlayed').textContent=number(played);
  $('#statWins').textContent=number(wins);
  $('#statRate').textContent=winRate+'%';
  $('#statStreak').textContent=number(streak);
  $('#statBest').textContent=number(best);
  $('#streakRule').textContent=mode==='daily'?t().dailyStreak:t().freeStreak;
  $('#statsStorage').textContent=$('#storageWarning').hidden?t().statsLocal:t().statsTemporary;
  $('#statsEmpty').hidden=wins>0;
  $('#statsEmpty').textContent=played?t().statsNoWins:t().statsFirst;
  const peak=Math.max(1,...distribution);
  $('#distribution').hidden=!wins;
  $('#distribution').innerHTML=distribution.map((count,i)=>
    '<li aria-label="'+t().bucket(i+1,count)+'"><span>'+(i+1)+'</span>'+
    '<div aria-hidden="true"><i style="width:'+100*count/peak+'%"></i></div>'+
    '<strong>'+number(count)+'</strong></li>'
  ).join('');
}
$('#openStats').onclick=()=>{
  refreshRound(true);
  renderStats(game.dataset.mode);
  statsDialog.showModal();
  statsDialog.scrollTop=0;
};
$('#statsDaily').onclick=()=>renderStats('daily');
$('#statsFree').onclick=()=>renderStats('free');
all('dialog').forEach(modal=>{
  modal.querySelectorAll('.close').forEach(b=>b.onclick=()=>modal.close());
  modal.addEventListener('click',e=>{
    if(e.target!==modal)return;
    const r=modal.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();
  });
});

// Zoom is independent of the guess field and never reveals the country name.
const pan=$('#pan');
let scale=1, dx=0, dy=0, drag=null;
function zoomTo(value,x=0,y=0){
  const next=Math.max(1,Math.min(16,value));
  const clamp=(n,limit)=>Math.max(-limit,Math.min(limit,n));
  dx=clamp(x+(dx-x)*next/scale,pan.clientWidth*(next-1)/2);
  dy=clamp(y+(dy-y)*next/scale,pan.clientHeight*(next-1)/2);
  scale=next;
  pan.firstElementChild.style.transform='translate('+dx+'px,'+dy+'px) scale('+scale+')';
  $('#fit').textContent=Math.round(100*scale)+'%';
  $('#less').disabled=scale===1;$('#more').disabled=scale===16;
  pan.style.cursor=scale===1?'zoom-in':drag?'grabbing':'grab';
}
$('#openMap').onclick=()=>{$('#zoom').showModal();zoomTo(1)};
$('#openWorld').onclick=()=>{
  if(!database.world || refreshRound(true) || playing())return;
  worldViewer??=World1444.create(database,shapes);
  worldViewer.open(round,paints,lang,t());
};
$('#more').onclick=()=>zoomTo(scale*2);
$('#less').onclick=()=>zoomTo(scale/2);
$('#fit').onclick=()=>zoomTo(1);
$('#zoom').addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  const step=Math.max(36,pan.clientWidth/10);
  switch(e.key){
    case '+': case '=': zoomTo(scale*2);break;
    case '-': zoomTo(scale/2);break;
    case '0': zoomTo(1);break;
    case 'ArrowLeft': dx+=step;zoomTo(scale);break;
    case 'ArrowRight': dx-=step;zoomTo(scale);break;
    case 'ArrowUp': dy+=step;zoomTo(scale);break;
    case 'ArrowDown': dy-=step;zoomTo(scale);break;
    default:return;
  }
  e.preventDefault();
});
pan.onwheel=e=>{
  e.preventDefault();
  const r=pan.getBoundingClientRect();
  zoomTo(scale*(e.deltaY<0?1.25:.8),e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2);
};
pan.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  pan.setPointerCapture(e.pointerId);
  drag={x:e.clientX,y:e.clientY,dx,dy,moved:false};
};
pan.onpointermove=e=>{
  if(!drag||!e.isPrimary)return;
  const x=e.clientX-drag.x, y=e.clientY-drag.y;
  if(Math.abs(x)+Math.abs(y)>5)drag.moved=true;
  dx=drag.dx+x;dy=drag.dy+y;zoomTo(scale);
};
pan.onpointerup=e=>{
  if(!drag||!e.isPrimary)return;
  const click=!drag.moved;drag=null;
  const r=pan.getBoundingClientRect();
  zoomTo(click?(scale>1?1:2):scale,e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2);
};
pan.onpointercancel=()=>{drag=null};
const today=schedule?.at();
const restored=session.read(today);
lang=restored.lang;
document.documentElement.classList.toggle('light',restored.light);
const linkedMode=()=>location.hash==='#free'?'free':'daily';
if(schedule){
  $('#modes').hidden=$('#modeRules').hidden=$('#statsModes').hidden=false;
  $('#freeMode').onclick=$('#backToFree').onclick=()=>chooseMode('free');
  $('#dailyMode').onclick=()=>chooseMode('daily');
  window.addEventListener('hashchange',()=>chooseMode(linkedMode()));
  setInterval(()=>{
    refreshRound();
    if(statsDialog.open && statsMode==='daily' && schedule.at().day!==statsDay)renderStats(statsMode);
  },1000);
}
function syncSession(){
  refreshRound(true);
  if(statsDialog.open)renderStats(statsMode);
}
window.addEventListener('storage',e=>{if(e.key===session.key)syncSession()});
window.addEventListener('focus',syncSession);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncSession()});
const mode=schedule?linkedMode():'free';
margins();translate();start(restored[mode],mode==='daily'?today:null);
