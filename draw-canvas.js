// Shared by the organiser and Discord spectator screens.
  const drawCanvasColours=['#ff9b01','#67afd3','#b6a0ee','#73d1a9','#f18e97','#e1cf80'];
  function initials(name) { return name.trim().split(/\s+/).map(part=>part[0]).join('').slice(0,2).toUpperCase(); }
  function renderDrawCanvas({wheel,reel,mode,names,angle,highlight,mapWheel=false,paintMapWheelSlice,mapPick=false}) {

    if(mode==='case'){paintCaseReel(reel,names,angle,highlight,mapPick);return;}
    const ctx=wheel.getContext('2d'),n=names.length;
    const label=mapWheel?'Map selection wheel':'Player selection wheel';
    if(wheel.getAttribute('aria-label')!==label)wheel.setAttribute('aria-label',label);
    ctx.clearRect(0,0,640,640);
    ctx.save();ctx.translate(320,320);ctx.rotate(angle*Math.PI/180);
    if(!n){ctx.fillStyle='#23262e';ctx.beginPath();ctx.arc(0,0,302,0,2*Math.PI);ctx.fill();}
    names.forEach((p,i)=>{
      const start=-Math.PI/2+i*2*Math.PI/n,active=i===highlight;
      ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,302,start,start+2*Math.PI/n);ctx.closePath();
      if(mapWheel){
        paintMapWheelSlice(ctx,p.name,start+Math.PI/n,angle,n,active);
        ctx.strokeStyle=active?'#ffe4ad':'#101316';ctx.lineWidth=active?5:2;ctx.stroke();
        return;
      }
      ctx.fillStyle=active?'#ffe4ad':drawCanvasColours[i%drawCanvasColours.length];ctx.globalAlpha=active?1:0.78;ctx.fill();ctx.globalAlpha=1;
      ctx.strokeStyle=active?'#fff5df':'#101316';ctx.lineWidth=active?5:2;ctx.stroke();
      ctx.save();ctx.rotate(start+Math.PI/n);ctx.fillStyle='#101820';ctx.font='bold '+(n>24?12:18)+'px Rajdhani, Arial';ctx.textAlign='right';
      ctx.fillText(p.name.length>19?p.name.slice(0,18)+'…':p.name,278,6);
      if(n<=18){ctx.beginPath();ctx.arc(112,0,19,0,2*Math.PI);ctx.fillStyle='#111c29';ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 12px Rajdhani, Arial';ctx.textAlign='center';ctx.fillText(initials(p.name),112,4);}
      ctx.restore();
    });ctx.restore();
    ctx.beginPath();ctx.arc(320,320,302,0,2*Math.PI);ctx.strokeStyle='#ff9b01';ctx.lineWidth=5;ctx.stroke();
    ctx.beginPath();ctx.arc(320,320,64,0,2*Math.PI);ctx.fillStyle='#1e202f';ctx.fill();ctx.strokeStyle='#65717b';ctx.lineWidth=2;ctx.stroke();
    ctx.fillStyle='#ff9b01';ctx.textAlign='center';ctx.font='bold 19px Rajdhani, Arial';ctx.fillText(mapWheel?'MAP DRAW':n?'DRAFT':'PLAYER',320,316);ctx.font='500 12px Rajdhani, Arial';ctx.fillText(mapWheel?n+(n===1?' MAP':' MAPS'):n?n+' LEFT':'DRAW',320,338);
  }
  function paintCaseReel(reel,names,angle,highlight,mapPick){
    const ctx=reel.getContext('2d'),width=1100,height=360,pitch=210,n=names.length;
    ctx.clearRect(0,0,width,height);ctx.fillStyle='#0d1116';ctx.fillRect(0,0,width,height);
    if(!n){ctx.fillStyle='#a9b4c1';ctx.textAlign='center';ctx.font='700 28px Rajdhani, sans-serif';ctx.fillText('LOAD PLAYERS TO OPEN THE DRAW',width/2,190);}
    else {
      const offset=angle===0 ? -.5 : angle/360*n;
      for(let j=Math.floor(offset)-4;j<=Math.floor(offset)+4;j++){
        const index=((n-1-j)%n+n)%n,centre=width/2+(j+.5-offset)*pitch,x=centre-98,active=Math.abs(centre-width/2)<pitch/2 && index===highlight,colour=drawCanvasColours[index%drawCanvasColours.length];
        const gradient=ctx.createLinearGradient(0,44,0,314);gradient.addColorStop(0,active?'#514027':'#293444');gradient.addColorStop(1,'#171d27');ctx.fillStyle=gradient;ctx.fillRect(x,44,196,270);ctx.fillStyle=colour;ctx.fillRect(x,306,196,8);
        ctx.strokeStyle=active?'#ffbc40':'#4c5868';ctx.lineWidth=active?4:1;ctx.strokeRect(x,44,196,270);
        ctx.fillStyle=colour;ctx.globalAlpha=.14;ctx.beginPath();ctx.moveTo(centre,94);ctx.lineTo(centre+49,120);ctx.lineTo(centre+42,179);ctx.lineTo(centre,207);ctx.lineTo(centre-42,179);ctx.lineTo(centre-49,120);ctx.closePath();ctx.fill();ctx.globalAlpha=1;
        ctx.textAlign='center';ctx.fillStyle=active?'#ffd18a':'#eaf0f6';ctx.font='700 45px Rajdhani, sans-serif';ctx.fillText(initials(names[index].name),centre,166);
        ctx.font='600 13px Rajdhani, sans-serif';ctx.fillStyle='#aab8c7';ctx.fillText(mapPick?'MAP PICK':'PLAYER PICK',centre,227);
        let size=27;ctx.font='700 '+size+'px Rajdhani, sans-serif';while(ctx.measureText(names[index].name).width>174 && size>12){size--;ctx.font='700 '+size+'px Rajdhani, sans-serif';}ctx.fillStyle='#f5f6f8';ctx.fillText(names[index].name,centre,265,174);
      }
      const shade=ctx.createLinearGradient(0,0,width,0);shade.addColorStop(0,'#0d1116');shade.addColorStop(.12,'#0d111600');shade.addColorStop(.88,'#0d111600');shade.addColorStop(1,'#0d1116');ctx.fillStyle=shade;ctx.fillRect(0,0,width,height);
    }
    ctx.fillStyle='#ff9b01';ctx.beginPath();ctx.moveTo(536,12);ctx.lineTo(564,12);ctx.lineTo(550,40);ctx.closePath();ctx.fill();ctx.fillRect(549,40,2,282);ctx.beginPath();ctx.moveTo(536,346);ctx.lineTo(564,346);ctx.lineTo(550,320);ctx.closePath();ctx.fill();
  }

function drawMapSlice(ctx,name,mid,angle,count,active,image,margin=0,wheelPanX=0,wheelPanY=0){
    ctx.save();
    ctx.clip();
    ctx.rotate(mid);

    ctx.fillStyle='#292d37';ctx.fillRect(-302,-302,604,604);
    if(image){
      const left=count===1?-302:0,width=302-left;
      const height=count<=2?604:604*Math.sin(Math.PI/count);

      const scale=Math.max((width+2*margin)/image.naturalWidth,(height+2*margin)/image.naturalHeight);
      const sourceWidth=width/scale,sourceHeight=height/scale;
      const rotation=mid+angle*Math.PI/180;
      const shiftX=margin*(wheelPanX*Math.cos(rotation)+wheelPanY*Math.sin(rotation))/scale;
      const shiftY=margin*(wheelPanY*Math.cos(rotation)-wheelPanX*Math.sin(rotation))/scale;
      ctx.drawImage(image,(image.naturalWidth-sourceWidth)/2+shiftX,(image.naturalHeight-sourceHeight)/2+shiftY,
        sourceWidth,sourceHeight,left,-height/2,width,height);
    }
    const tint=ctx.createLinearGradient(55,0,302,0);
    tint.addColorStop(0,'#121620ee');
    tint.addColorStop(1,active?'#493215a8':'#11141b88');
    ctx.fillStyle=tint;ctx.fillRect(-302,-302,604,604);
    ctx.translate(204,0);
    if(Math.cos(mid+angle*Math.PI/180)<0)ctx.rotate(Math.PI);
    ctx.font='700 26px Rajdhani, Arial';
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.shadowColor='#101316';
    ctx.shadowBlur=5;
    ctx.fillStyle=active?'#ffe275':'#ffc33f';
    ctx.fillText(name,0,1,154);
    ctx.restore();
  }
