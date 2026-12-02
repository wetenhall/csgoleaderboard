// A read-only copy of the visible selection panels. Only presentation elements are transported.
const WatchPanel=(()=>{
  const tags=new Set('section article div p span strong small h3 h4 fieldset legend label ol ul li select input img'.split(' '));
  function capture(el){
    if(el.nodeType===3)return el.textContent.trim()?el.textContent:null;
    if(el.nodeType!==1 || el.hidden)return null;
    let tag=el.localName;
    if(tag==='button'){
      if(!el.matches('.map-picker-card,.draft-slot'))return null;
      tag='div';
    }
    if(!tags.has(tag))return null;
    const record={tag};
    if(el.className)record.cls=el.className;
    if(tag==='select')record.value=el.selectedOptions[0]?.textContent || '';
    else if(tag==='input'){
      if(el.type==='radio'){record.radio=true;record.checked=el.checked;}
      else record.value=el.value;
    }else if(tag==='img'){
      const image=el.getAttribute('src');
      if(!/^assets\/images\/faction-(t|ct)\.png$/.test(image))return null;
      record.image=image;
    }else{
      record.children=Array.from(el.childNodes,capture).filter(n=>n!==null);
      if(el.style.getPropertyValue('--map-image'))record.map=el.querySelector('.map-picker-name,h3')?.textContent || '';
      const colour=el.style.getPropertyValue('--team-colour');if(colour)record.colour=colour;
    }
    return record;
  }
  function display(r){
    if(typeof r==='string')return document.createTextNode(r);
    if(!r || !tags.has(r.tag))return document.createTextNode('');
    const el=document.createElement(r.tag);
    if(typeof r.cls==='string')el.className=r.cls;
    if(r.tag==='select'){el.append(new Option(r.value || ''));el.disabled=true;}
    else if(r.tag==='input'){
      if(r.radio){el.type='radio';el.checked=!!r.checked;el.disabled=true;}
      else{el.value=r.value || '';el.readOnly=true;el.tabIndex=-1;}
    }else if(r.tag==='img'){
      if(/^assets\/images\/faction-(t|ct)\.png$/.test(r.image))el.src=r.image;
      el.alt='';
    }else{
      if(Array.isArray(r.children))el.append(...r.children.map(display));
      if(el.classList.contains('match-glitch-label'))el.dataset.glitch=el.textContent;
      if(typeof r.map==='string' && r.map)setMapBackdrop(el,r.map);
      if(/^#[0-9a-f]{6}$/i.test(r.colour))el.style.setProperty('--team-colour',r.colour);
    }
    return el;
  }
  return {capture,display};
})();