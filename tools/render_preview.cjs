// Render the share card from the game's coastline only. No country data or daily seed.
const {chromium} = require('playwright');
const path = require('node:path');
const {width,height,land} = require('../gallery-all/world.json');

function draw({width,height,land}) {
  const canvas = document.querySelector('canvas'), ctx = canvas.getContext('2d');
  const navy = '#101e2b', gold = '#e7bf7f', cream = '#fff3d6', brass='#a7824b';
  function line(x1,y1,x2,y2,stroke,w=1){
    ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2);
    ctx.strokeStyle=stroke; ctx.lineWidth=w; ctx.stroke();
  }
  function disk(r,stroke,w=1,fill=null){
    ctx.beginPath(); ctx.arc(0,0,r,0,Math.PI*2);
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    ctx.strokeStyle=stroke; ctx.lineWidth=w; ctx.stroke();
  }
  function lettering(text,x,y,size,color,spacing=0,weight=400){
    ctx.font=weight+' '+size+'px Georgia, serif';
    ctx.letterSpacing=spacing+'px';
    ctx.fillStyle=color; ctx.textAlign='center'; ctx.fillText(text,x+spacing/2,y);
  }
  function repeat(n,render){
    ctx.save();
    for(let i=0;i<n;i++){render(i);ctx.rotate(2*Math.PI/n)}
    ctx.restore();
  }

  const sea=ctx.createRadialGradient(877,309,0,877,309,870);
  sea.addColorStop(0,'#1b4352'); sea.addColorStop(1,'#0b141f');
  ctx.fillStyle=sea; ctx.fillRect(0,0,1200,630);
  ctx.save();
  const scale=730/height;
  ctx.translate(660-width*scale/2,-68);
  ctx.scale(scale,scale);
  const shore=new Path2D(land);
  ctx.fillStyle='#47767b85'; ctx.fill(shore,'evenodd');
  ctx.lineWidth=3; ctx.strokeStyle='#8cc6b894'; ctx.stroke(shore);
  ctx.restore();
  for(let i=-1;i<21;i++){
    line(i*64+13,0,i*64+13,630,'#b1cebf26');
    line(0,i*64+20,1200,i*64+20,'#b1cebf26');
  }
  const shade=ctx.createLinearGradient(0,0,1200,0);
  shade.addColorStop(0,'#0c1826ea'); shade.addColorStop(.38,'#0c1826c9');
  shade.addColorStop(.72,'#0b162633'); shade.addColorStop(1,'#0b16267a');
  ctx.fillStyle=shade; ctx.fillRect(0,0,1200,630);

  // Engraved compass rose with alternating light and shaded faces.
  ctx.save(); ctx.translate(889,315);
  repeat(32,()=>{
    const ray=ctx.createLinearGradient(0,-205,0,-590);
    ray.addColorStop(0,'#e7bf7f50');ray.addColorStop(1,'#e7bf7f00');
    line(0,-195,0,-590,ray);
  });
  disk(227,'#edc589aa',1,'#0b192985');
  disk(215,gold,2); disk(210,brass);
  disk(196,brass,1,'#0e2031bc');
  repeat(120,i=>line(0,-209,0,i%5?-203:-197,i%5?'#b39c74':cream,i%5?1:2));
  disk(155,'#e7bf7f77'); disk(151,'#e7bf7f77');
  disk(105,'#e7bf7f79');
  function point(length,half,bright,dark){
    for(const sign of [-1,1]){
      ctx.beginPath(); ctx.moveTo(0,-length); ctx.lineTo(sign*half,-half); ctx.lineTo(0,0); ctx.closePath();
      ctx.fillStyle=sign<0?bright:dark;ctx.fill();
      ctx.strokeStyle=gold;ctx.lineWidth=1.5;ctx.stroke();
    }
  }
  ctx.save();ctx.rotate(Math.PI/8);
  repeat(8,()=>point(123,19,'#b49a65',navy));ctx.restore();
  ctx.save();ctx.rotate(Math.PI/4);
  repeat(4,()=>point(195,28,gold,'#285265'));ctx.restore();
  repeat(4,()=>point(155,36,cream,'#b28b50'));
  for(const [letter,x,y] of [['N',0,-169],['E',177,10],['S',0,186],['W',-177,10]])
    lettering(letter,x,y,27,cream);
  disk(35,gold,2,navy); disk(28,brass);disk(18,gold,2,brass);disk(11,cream,1,cream);
  ctx.restore();

  // Title and rules in the typography and colours of the game.
  const x=343;
  lettering('EUROPA UNIVERSALIS IV',x,143,25,gold,4);
  lettering('1444',x,312,194,cream,-6,700);
  lettering('Guess the country',x,426,60,cream,-1);
  line(x-206,468,x-12,468,brass);line(x+12,468,x+206,468,brass);
  ctx.save();ctx.translate(x,468);ctx.rotate(Math.PI/4);ctx.fillStyle=gold;ctx.fillRect(-4,-4,8,8);ctx.restore();
  lettering('DAILY SILHOUETTE QUIZ',x,518,21,gold,3);
  ctx.lineWidth=1;ctx.strokeStyle='#dcc1939a';ctx.strokeRect(21.5,21.5,1157,587);
  for(const [a,b] of [[22,22],[22,608],[1178,22],[1178,608]]){
    ctx.save();ctx.translate(a,b);ctx.rotate(Math.PI/4);ctx.fillStyle=gold;ctx.fillRect(-4,-4,8,8);ctx.restore();
  }
  return canvas.toDataURL('image/png').split(',')[1];
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.GALLERY_TEST_CHANNEL||'chrome',headless:true});
  try {
    const page=await browser.newPage({offline:true});
    await page.setContent('<canvas width="1200" height="630"></canvas>');
    const png=await page.evaluate(draw,{width,height,land});
    require('node:fs').writeFileSync(path.resolve(__dirname,'../site/preview.png'),Buffer.from(png,'base64'));
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
