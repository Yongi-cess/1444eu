// The atlas uses the original EU4 pixel grid. Only create the paths after a round.
(() => {
  'use strict';
  function create(database, shapes) {
    const $ = id => document.getElementById(id);
    const dialog = $('world'), map = $('worldMap'), mini = $('worldMini');
    const list = $('worldList'), tip = $('worldTip');
    const ctx = map.getContext('2d'), overview = mini.getContext('2d');
    const {width:W, height:H, positions, land} = database.world;
    const coast = new Path2D(land);
    const countries = database.countries.map(country => {
      const {tag} = country, {w,h,path} = shapes[tag];
      const [x,y,ax,ay] = positions[tag];
      return {country, tag, x, y, w, h, ax, ay, path:new Path2D(path)};
    });
    const byTag = new Map(countries.map(c => [c.tag,c]));
    const pointers = new Map();
    const clamp = (n,min,max) => Math.min(max,Math.max(min,n));
    const box = (x,y,w,h) => ({x,y,w,h});
    const overlaps = (a,b) => a.x < b.x+b.w+4 && a.x+a.w+4 > b.x && a.y < b.y+b.h+4 && a.y+a.h+4 > b.y;
    const screenX = x => width/2 + (x-cx)*scale;
    const screenY = y => height/2 + (y-cy)*scale;
    let width, height, minScale, maxScale, scale, cx, cy, frame, tap;
    let entries, highlighted, lang, ink, labels, miniBase;
    const night = ['#495f6e','#445d69','#506a73','#516574','#435864','#536a72','#476471'];
    const day = ['#c5b590','#d3c4a4','#d7c8a9','#c9bc9c','#cdbb98','#c6bd9d','#cfbf9e'];

    function colors() {
      const styles = getComputedStyle(dialog);
      const palette = {neutral:document.documentElement.classList.contains('light') ? day : night};
      for (const key of ['sea','coast','wild','border','mapGrid','label','mapHalo','highlight']) {
        palette[key] = styles.getPropertyValue('--'+key).trim();
      }
      return palette;
    }

    // Keep the entire world centred at minimum zoom, with room for edge islands.
    function constrain(value, span, pixels) {
      const half = pixels / scale / 2;
      if (span <= half*2) return span/2;
      const inset = Math.min(half*.56,span/2);
      return clamp(value,inset,span-inset);
    }
    function setView(x,y,zoom,focus='custom') {
      scale = clamp(zoom,minScale,maxScale);
      cx = constrain(x,W,width);
      cy = constrain(y,H,height);
      tip.hidden = true;
      if (map.dataset.focus !== focus) {
        map.dataset.focus = focus;
        for (const button of list.querySelectorAll('button')) {
          button.setAttribute('aria-pressed',String(button.dataset.tag===focus));
        }
        $('worldFit').setAttribute('aria-pressed',String(focus==='world'));
        $('worldAll').setAttribute('aria-pressed',String(focus==='all'));
      }
      $('worldScale').textContent = Math.round(scale/minScale*10)/10+'×';
      $('worldPlus').disabled = scale>=maxScale;
      $('worldMinus').disabled = scale<=minScale;
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function focusOn(focus) {
      if (focus==='world') return setView(W/2,H/2,minScale,focus);
      const areas = focus==='all' ? entries.map(e=>e.area) : [byTag.get(focus)];
      const left = Math.min(...areas.map(a=>a.x)), right = Math.max(...areas.map(a=>a.x+a.w));
      const top = Math.min(...areas.map(a=>a.y)), bottom = Math.max(...areas.map(a=>a.y+a.h));
      const pad = areas.length===1 ? 1.65 : 1.18;
      const zoom = Math.min((width-44)/Math.max(58,(right-left)*pad),
                            (height-52)/Math.max(48,(bottom-top)*pad));
      setView((left+right)/2,(top+bottom)/2,zoom,focus);
    }
    function zoomAt(factor,x=width/2,y=height/2,dx=0,dy=0) {
      const next = clamp(scale*factor,minScale,maxScale);
      setView(cx+(x-width/2)/scale-(x+dx-width/2)/next,
              cy+(y-height/2)/scale-(y+dy-height/2)/next,next);
    }
    function resize() {
      if (!dialog.open) return;
      const ratio = Math.min(2,window.devicePixelRatio || 1);
      width = map.clientWidth;
      height = map.clientHeight;
      if (!width || !height) return;
      map.width = Math.round(width*ratio);
      map.height = Math.round(height*ratio);
      minScale = .97*Math.min(width/W,height/H);
      maxScale = Math.max(26,Math.min(width,height)/10);
      // The overview is optional on shorter screens. Keep the answer list intact.
      mini.hidden = false;
      if (mini.clientWidth && list.offsetHeight+mini.offsetHeight+54>list.parentElement.clientHeight) {
        mini.hidden = true;
      }
      if (mini.clientWidth) {
        mini.width = Math.round(mini.clientWidth*ratio);
        mini.height = Math.round(mini.clientHeight*ratio);
        miniBase = document.createElement('canvas');
        miniBase.width = mini.width;
        miniBase.height = mini.height;
        const base = miniBase.getContext('2d');
        base.scale(mini.width/W,mini.height/H);
        base.fillStyle = ink.coast;
        base.fill(coast,'evenodd');
      }
      const focus = map.dataset.focus;
      if (focus==='custom') setView(cx,cy,scale);
      else focusOn(focus || entries[0].area.tag);
    }
    function drawMini() {
      if (!mini.clientWidth || !miniBase) return;
      const w = mini.width, h = mini.height, unit = w/mini.clientWidth;
      overview.clearRect(0,0,w,h);
      overview.drawImage(miniBase,0,0);
      if (scale>minScale) {
        const vw = Math.max(6*unit,width/scale*w/W), vh = Math.max(5*unit,height/scale*h/H);
        const x = cx*w/W-vw/2, y = cy*h/H-vh/2;
        overview.lineWidth = 1.5*unit;
        overview.strokeStyle = ink.highlight;
        overview.fillStyle = ink.highlight+'50';
        overview.fillRect(x,y,vw,vh);
        overview.strokeRect(x,y,vw,vh);
      }
      for (const {area:a,color} of entries.slice().reverse()) {
        overview.beginPath();
        overview.arc(a.ax*w/W,a.ay*h/H,3*unit,0,Math.PI*2);
        overview.fillStyle = color;
        overview.fill();
        overview.lineWidth = unit;
        overview.strokeStyle = '#152636';
        overview.stroke();
      }
    }

    function draw() {
      frame = null;
      if (!dialog.open) return;
      ctx.setTransform(map.width/width,0,0,map.height/height,0,0);
      ctx.fillStyle = ink.sea;
      ctx.fillRect(0,0,width,height);
      const step = scale * 2**Math.ceil(Math.log2(54/scale));
      ctx.beginPath();
      for (let x=screenX(0)%step; x<width; x+=step) {ctx.moveTo(x,0);ctx.lineTo(x,height)}
      for (let y=screenY(0)%step; y<height; y+=step) {ctx.moveTo(0,y);ctx.lineTo(width,y)}
      ctx.strokeStyle = ink.mapGrid;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.save();
      ctx.translate(screenX(0),screenY(0));
      ctx.scale(scale,scale);
      ctx.lineJoin = 'round';
      ctx.fillStyle = ink.wild;
      ctx.fill(coast,'evenodd');
      ctx.strokeStyle = ink.coast;
      ctx.lineWidth = 1.4/scale;
      ctx.stroke(coast);
      function shape(a,fill,stroke,line) {
        ctx.save();
        ctx.translate(a.x,a.y);
        ctx.fillStyle = fill;
        ctx.fill(a.path,'evenodd');
        ctx.strokeStyle = stroke;
        ctx.lineWidth = line/scale;
        ctx.stroke(a.path);
        ctx.restore();
      }
      const visible = [];
      for (const [i,a] of countries.entries()) {
        if (highlighted.has(a.tag) || screenX(a.x)>width || screenX(a.x+a.w)<0 ||
            screenY(a.y)>height || screenY(a.y+a.h)<0) continue;
        shape(a,ink.neutral[i%ink.neutral.length],ink.border,Math.min(.95,.35+.22*scale));
        visible.push(a);
      }
      for (const {area,color,index} of entries.slice().reverse()) {
        shape(area,color,index ? '#f3f5ed' : ink.highlight,index ? 1.25 : 2);
      }
      ctx.restore();
      drawLabels(visible);
      drawMini();
    }

    // Reserve room for leader lines as well as text. In a dense cluster prefer
    // a short crossing over two unreadable labels on top of one another.
    function placeLabel(p,name,w,h,taken,lines) {
      const center = clamp(p.x-w/2,7,width-w-7);
      const above = clamp(screenY(p.area.y)-10-h,p.y-h-84,p.y-h-23);
      const options = [[center,above],[center,p.y+23],[p.x+21,p.y-h/2],[p.x-w-21,p.y-h/2]];
      for (let d=60; d<Math.max(height,width); d+=38) {
        options.push([center,p.y-d-h],[center,p.y+d],[p.x+d,p.y-h/2],[p.x-w-d,p.y-h/2]);
      }
      let best,score=Infinity;
      for (const [x,y] of options) {
        if (y<5 || y+h>height-5 || x<5 || x+w>width-5) continue;
        const b = box(x,y,w,h);
        if (taken.some(t=>overlaps(b,t))) continue;
        const endX = clamp(p.x,x+9,x+w-9), endY = clamp(p.y,y,y+h);
        const line = box(Math.min(p.x,endX),Math.min(p.y,endY),Math.abs(p.x-endX),Math.abs(p.y-endY));
        let cost = 0;
        for (const t of taken) if (t!==p.bounds && overlaps(line,t)) cost+=3;
        for (const other of lines) {
          if (overlaps(other,b)) cost+=3;
          if (overlaps(other,line)) cost++;
        }
        if (cost<score) {
          best = {...b,p,name,line,endX,endY};
          score = cost;
          if (!score) break;
        }
      }
      return best;
    }

    function drawLabels(visible) {
      labels = [];
      const taken = [box(0,height-76,70,76)], lines=[];
      const size = width<500 ? 12 : 14;
      const font = '600 '+size+'px "Segoe UI",sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.font = font;
      const points = entries.map(e=>({...e,x:screenX(e.area.ax),y:screenY(e.area.ay)}))
        .filter(p=>p.x>=0 && p.x<=width && p.y>=0 && p.y<=height);
      for (const p of points) {
        p.bounds = box(p.x-5,p.y-5,10,10);
        taken.push(p.bounds);
      }
      for (const p of points) {
        const name = p.area.country.names[lang];
        const w = Math.min(width-20,Math.ceil(ctx.measureText(name).width)+43), h = 30;
        const label = placeLabel(p,name,w,h,taken,lines);
        if (label) {
          labels.push(label);
          taken.push(label);
          lines.push(label.line);
        }
      }

      // Quiet labels for surrounding states give the player geographical context.
      ctx.strokeStyle = ink.mapHalo;
      ctx.fillStyle = ink.label;
      ctx.lineWidth = 2.8;
      ctx.lineJoin = 'round';
      ctx.globalAlpha = .78;
      taken.push(...lines);
      for (const a of visible) {
        if (scale/minScale<2) break;
        const x = screenX(a.ax), y = screenY(a.ay);
        if (x<0 || x>width || y<10 || y>height-10 || a.h*scale<28 || a.w*scale<36) continue;
        const name = a.country.names[lang];
        const fs = clamp(Math.sqrt(a.w*a.h)*scale/9,12,17);
        ctx.font = fs+'px Georgia,serif';
        const w = ctx.measureText(name).width;
        const b = box(x-w/2,y-fs*.72,w,fs*1.44);
        if (w>a.w*scale || b.x<5 || b.x+w>width-5 || taken.some(t=>overlaps(t,b))) continue;
        taken.push(b);
        ctx.strokeText(name,x,y);
        ctx.fillText(name,x,y);
      }
      ctx.globalAlpha = 1;
      for (const {p,endX,endY} of labels) {
        ctx.beginPath();
        ctx.moveTo(p.x,p.y);
        ctx.lineTo(endX,endY);
        ctx.strokeStyle = '#12202c';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = p.index ? p.color : '#ffda93';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      for (const {x,y,color,index} of points.reverse()) {
        ctx.beginPath();
        ctx.arc(x,y,index?4:5,0,Math.PI*2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#15232e';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x,y,index?5.5:6.5,0,Math.PI*2);
        ctx.strokeStyle = index ? '#fff' : '#ffda93';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
      for (const {x,y,w,h,p,name} of labels) {
        ctx.beginPath();
        ctx.roundRect(x,y,w,h,7);
        ctx.fillStyle = '#0e1925f5';
        ctx.fill();
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = p.index ? p.color : '#ffda93';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x+15,y+h/2,9.5,0,Math.PI*2);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.font = p.index ? 'bold 12px sans-serif' : '15px sans-serif';
        ctx.fillStyle = '#101e29';
        ctx.fillText(p.index || '★',x+15,y+h/2+1);
        ctx.font = font;
        ctx.fillStyle = '#fff9eb';
        ctx.fillText(name,x+31+(w-41)/2,y+h/2,w-41);
      }
    }

    function countryAt(x,y) {
      for (const label of labels) {
        if (x>=label.x && x<=label.x+label.w && y>=label.y && y<=label.y+label.h) return label.p.area;
      }
      const px = cx+(x-width/2)/scale, py = cy+(y-height/2)/scale;
      ctx.save();
      ctx.resetTransform();
      const found = countries.find(a=>px>=a.x && px<a.x+a.w && py>=a.y && py<a.y+a.h &&
        ctx.isPointInPath(a.path,px-a.x,py-a.y,'evenodd'));
      ctx.restore();
      return found;
    }
    function inspect(x,y,select) {
      const area = countryAt(x,y);
      tip.hidden = true;
      if (!area) return;
      if (highlighted.has(area.tag)) {
        if (select) focusOn(area.tag);
        return;
      }
      tip.textContent = area.country.names[lang];
      const capital = document.createElement('small');
      capital.textContent = area.country.capital.names[lang];
      tip.append(capital);
      tip.hidden = false;
      tip.style.left = clamp(x+14,6,width-tip.offsetWidth-6)+'px';
      tip.style.top = (y<tip.offsetHeight+20 ? y+14 : y-tip.offsetHeight-12)+'px';
    }

    function point(e) {
      const bounds = map.getBoundingClientRect();
      return {x:e.clientX-bounds.left,y:e.clientY-bounds.top};
    }
    function gesture() {
      const [a,b] = pointers.values();
      return b ? {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}
               : {...a,d:1};
    }
    map.onpointerdown = e=>{
      if (e.button!==0 || pointers.size>=2) return;
      map.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,point(e));
      tap = pointers.size===1 ? point(e) : null;
      tip.hidden = true;
    };
    map.onpointermove = e=>{
      const p = point(e);
      if (!pointers.has(e.pointerId)) {
        if (!pointers.size && e.pointerType==='mouse') inspect(p.x,p.y,false);
        return;
      }
      if (tap && Math.hypot(p.x-tap.x,p.y-tap.y)<4) return;
      tap = null;
      const before = gesture();
      pointers.set(e.pointerId,p);
      const after = gesture();
      zoomAt(after.d/before.d,before.x,before.y,after.x-before.x,after.y-before.y);
    };
    map.onpointerup = e=>{
      if (!pointers.delete(e.pointerId)) return;
      if (tap) inspect(tap.x,tap.y,true);
      tap = null;
    };
    map.onpointercancel = map.onlostpointercapture = e=>{pointers.delete(e.pointerId); tap=null};
    map.onpointerleave = e=>{if(e.pointerType==='mouse')tip.hidden=true};
    map.onwheel = e=>{
      e.preventDefault();
      const {x,y} = point(e);
      zoomAt(Math.exp(-clamp(e.deltaY*(e.deltaMode?20:1),-240,240)*.003),x,y);
    };
    mini.onclick = e=>{
      const bounds = mini.getBoundingClientRect();
      setView((e.clientX-bounds.left)*W/bounds.width,(e.clientY-bounds.top)*H/bounds.height,
              Math.max(scale,minScale*3));
    };
    dialog.onkeydown = e=>{
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const dx = width/scale*.12, dy = height/scale*.12;
      switch (e.key) {
        case '+': case '=': zoomAt(1.6); break;
        case '-': zoomAt(1/1.6); break;
        case '0': focusOn('world'); break;
        case 'ArrowRight': setView(cx+dx,cy,scale); break;
        case 'ArrowLeft': setView(cx-dx,cy,scale); break;
        case 'ArrowUp': setView(cx,cy-dy,scale); break;
        case 'ArrowDown': setView(cx,cy+dy,scale); break;
        default: return;
      }
      e.preventDefault();
    };
    $('worldAll').onclick = ()=>focusOn('all');
    $('worldFit').onclick = ()=>focusOn('world');
    $('worldPlus').onclick = ()=>zoomAt(1.6);
    $('worldMinus').onclick = ()=>zoomAt(1/1.6);

    const observer = new ResizeObserver(resize);
    dialog.onclose = ()=>{
      if (dialog.open) return;
      observer.disconnect();
      cancelAnimationFrame(frame);
      frame = null;
      tap = null;
      pointers.clear();
      list.replaceChildren();
      tip.hidden = true;
      tip.textContent = '';
      labels = [];
      delete map.dataset.focus;
      // Release the large pixel buffer while playing the next round.
      map.width = map.height = 1;
    };

    function open(round,paints,locale,text) {
      if (round.status==='playing' || dialog.open) return;
      lang = locale;
      const misses = round.guesses.map(g=>g.country).filter(c=>c!==round.target);
      entries = [round.target,...misses].map(({tag},index)=>({area:byTag.get(tag),color:paints[tag],index}));
      highlighted = new Set(entries.map(e=>e.area.tag));
      list.replaceChildren();
      for (const {area:a,color,index} of entries) {
        if (index<2) {
          const title = document.createElement('h3');
          title.textContent = index ? text.guessesLabel : text.targetLabel;
          list.append(title);
        }
        const button = document.createElement('button');
        button.dataset.tag = a.tag;
        button.style.setProperty('--badge',color);
        button.innerHTML = '<span class="badge'+(index?'':' answerBadge')+'">'+(index||'★')+'</span>'+
          '<span class="place"><strong></strong><small></small></span>';
        button.querySelector('strong').textContent = a.country.names[lang];
        button.querySelector('small').textContent = text.capital+' · '+a.country.capital.names[lang];
        button.onclick = ()=>focusOn(a.tag);
        list.append(button);
      }
      if (!misses.length) {
        const first = document.createElement('p');
        first.textContent = text.firstTry;
        list.append(first);
      }
      delete map.dataset.focus;
      dialog.showModal();
      list.parentElement.scrollTop = 0;
      ink = colors();
      resize();
      observer.observe(map);
    }
    return {open};
  }

  globalThis.World1444 = Object.freeze({create});
})();
