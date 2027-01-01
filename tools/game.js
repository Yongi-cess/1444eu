const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const icon = id => '<svg class="ic" aria-hidden="true"><use href="#'+id+'"/></svg>';
const game = $('#game'), input = $('#guess'), list = $('#suggestions');
const palette = ['#70c7ba','#e19976','#9e9ae4','#e3bc71','#7eb2e1','#d783a2','#9fc87b','#ce9cde','#66c4e0','#ea8275','#81c9a1','#c4c67d'];
const compass = ['E','SE','S','SW','W','NW','N','NE'];
const total=database.countries.length;
const session=Storage1444.open(database,palette);
$('#version').textContent=database.game;
const text = {
  ru: {
    title:'Угадайте государство', date:'11 ноября 1444', rules:'Как играть', continue:'К игре',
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
    unofficial:'Неофициальная игра по Europa Universalis IV',
    saved:'Раунд, язык и тема сохраняются в этом браузере.',
    unsaved:'Сохранение недоступно. При обновлении страницы прогресс может пропасть.',
    steps:[
      'Нажмите на силуэт, чтобы увеличить его. Север сверху, цвет случайный. Видны все владения.',
      'Введите название на русском или английском. Выберите вариант из списка и нажмите «Ответить» или Enter. Повтор не тратит попытку.',
      'Стрелка ведёт от выбранной столицы к загаданной по прямой на карте Меркатора, без перехода через край карты. Километры считаются в масштабе экватора. Чем ближе ответ, тем выше процент. Только верный ответ даёт 100 %.',
      'Первые четыре ошибки откроют размер страны, длину названия, две страны с ближайшими столицами и первую букву. Буквы зависят от языка игры.'
    ]
  },
  en: {
    title:'Guess the country', date:'11 November 1444', rules:'How to play', continue:'Back to game',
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
    unofficial:'An unofficial game inspired by Europa Universalis IV',
    saved:'This browser saves your round, language and theme.',
    unsaved:'Browser storage is unavailable. You may lose progress on reload.',
    steps:[
      'Select the silhouette to zoom in. North is up, colours are random and all territories are included.',
      'Start typing an English name. Click a suggestion or use ↑ ↓, then press Guess or Enter. Repeated guesses cost no attempts.',
      'The arrow points from your capital to the target on a Mercator map. Distance follows a straight line at the equatorial scale, without wrapping around the edges. Closer guesses score higher. Only the correct answer earns 100%.',
      'The first four misses reveal size, name length, the two countries with the nearest capitals and the initial. Letters follow the language of the game.'
    ]
  }
};
let lang='ru', round, paints, available, suggestions=[], cursor=-1, selected=null;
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
function save(){
  const saved=session.write(round,paints,lang,document.documentElement.classList.contains('light'));
  $('#saveState').textContent=saved?t().saved:t().unsaved;
  $('#storageWarning').hidden=saved;
  $('#storageWarning').textContent=saved?'':t().unsaved;
}
function placeholder(){
  input.placeholder=window.innerWidth<=680?t().short:t().guess;
}
function translate(){
  document.documentElement.lang=lang;
  document.title='1444 · '+t().title;
  all('[data-i]').forEach(el=>el.textContent=t()[el.dataset.i]);
  $('#lang span').textContent=lang==='ru'?'EN':'RU';
  for(const [sel,key] of Object.entries({
    '#lang':'lang','#help':'rules','#options':'select','#openMap':'map',
    '#fit':'fit','#more':'zoomIn','#less':'zoomOut','#zoom .close':'close','#rules .close':'close'
  })) label(sel,t()[key]);
  $('#zoom').setAttribute('aria-label',t().map);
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
  $('#progress span').textContent=playing()?t().attempt(count+1):t().done(count);
  $('.pips').innerHTML=Array.from({length:6},(_,i)=>
    '<i class="'+(won&&i===count-1?'win':i<count?'used':'')+'"></i>').join('');
  hints(lastUnlocked);
  $('#answer').hidden=!playing();
  $('#result').hidden=playing();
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
      '<span class="score"><i style="--value:'+proximity+'%"></i>'+proximity+'%</span></li>';
  }).join('');
  $('#note').textContent=count?t().note:t().caption;
}
function start(restored=null){
  const previous=round?.target.tag;
  round=window.gameRound=restored?.round??Round1444.create(database,{previous});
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
  save();
  game.classList.remove('fresh');
  requestAnimationFrame(()=>game.classList.add('fresh'));
  if(previous){
    window.scrollTo(0,0);
    if(matchMedia('(pointer:fine)').matches) input.focus({preventScroll:true});
  }
}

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
  if(!playing())return;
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
  save();
  if(!playing())$('#next').focus({preventScroll:true});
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
$('#next').onclick=()=>start();
$('#lang').onclick=()=>{
  lang=lang==='ru'?'en':'ru';
  if(selected)input.value=selected.names[lang];
  hideList();translate();render();save();
};
$('#theme').onclick=()=>{
  theme(!document.documentElement.classList.contains('light'));
  save();
};
$('#help').onclick=()=>{
  $('#rules').showModal();
  $('#rules').scrollTop=0;
};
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
const restored=session.read();
if(restored){
  lang=restored.lang;
  document.documentElement.classList.toggle('light',restored.light);
}
margins();translate();start(restored);
