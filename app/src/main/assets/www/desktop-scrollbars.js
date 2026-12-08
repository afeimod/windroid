/* DOM scrollbars share the desktop pointer in every input mode. Android's
   painted WebView scroll indicators have no draggable DOM hit targets. */
(() => {
  'use strict';
  const XP=window.XP, records=new Map();let dirty=true,active=null,lastScan=0,lastPaint=0;
  function create(node,axis,win){
    const track=document.createElement('div');track.className='xp-scrollbar xp-scrollbar-'+axis;track.hidden=true;
    track.setAttribute('role','scrollbar');track.setAttribute('aria-orientation',axis==='y'?'vertical':'horizontal');track.tabIndex=0;
    const before=document.createElement('button'),after=document.createElement('button'),thumb=document.createElement('div');
    before.type=after.type='button';before.className='xp-scroll-arrow before';after.className='xp-scroll-arrow after';thumb.className='xp-scroll-thumb';
    before.textContent=axis==='y'?'▲':'◀';after.textContent=axis==='y'?'▼':'▶';
    before.setAttribute('aria-label',axis==='y'?'向上滚动':'向左滚动');after.setAttribute('aria-label',axis==='y'?'向下滚动':'向右滚动');
    track.append(before,thumb,after);win.append(track);
    const r={node,axis,win,track,before,after,thumb,start:0,length:0,size:0,max:0};
    track.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;event.preventDefault();event.stopPropagation();
      XP.getWindow(win.dataset.windowId)?.focus();paint(r);
      const value=axis==='y'?node.scrollTop:node.scrollLeft;
      if(event.target===thumb){active={r,pointerId:event.pointerId,origin:axis==='y'?event.clientY:event.clientX,value};try{track.setPointerCapture(event.pointerId);}catch{}}
      else if(event.target===before||event.target===after)set(r,value+(event.target===before?-1:1)*40);
      else {const p=(axis==='y'?event.clientY:event.clientX)/XP.scale-r.start;set(r,value+(p<14+value/r.max*(r.length-28-r.size)?-1:1)*(axis==='y'?node.clientHeight:node.clientWidth)*.85);}
    });
    track.addEventListener('click',event=>{event.stopPropagation();event.preventDefault();});
    track.addEventListener('keydown',event=>{const key=event.key,value=axis==='y'?node.scrollTop:node.scrollLeft;let next;
      if(key==='Home')next=0;else if(key==='End')next=r.max;else if(['ArrowUp','ArrowLeft'].includes(key))next=value-40;else if(['ArrowDown','ArrowRight'].includes(key))next=value+40;else if(key==='PageUp')next=value-node.clientHeight*.85;else if(key==='PageDown')next=value+node.clientHeight*.85;
      if(next!==undefined){event.preventDefault();set(r,next);}
    });return r;
  }
  function set(r,value){if(r.axis==='y')r.node.scrollTop=value;else r.node.scrollLeft=value;paint(r);}
  function paint(r){
    const {node,win,axis,track}=r;if(!node.isConnected||!win.isConnected){track.remove();return false;}
    const rect=node.getBoundingClientRect(),wr=win.getBoundingClientRect(),scale=XP.scale;
    const style=getComputedStyle(node),allowed=/(auto|scroll|overlay)/.test(axis==='y'?style.overflowY:style.overflowX);
    const max=axis==='y'?node.scrollHeight-node.clientHeight:node.scrollWidth-node.clientWidth;
    if(!allowed||max<1||rect.width<20||rect.height<35||win.hidden){track.hidden=true;return true;}
    let left=rect.left,right=rect.right,top=rect.top,bottom=rect.bottom;
    for(let p=node.parentElement;p&&p!==win;p=p.parentElement){const ps=getComputedStyle(p),pr=p.getBoundingClientRect();if(/hidden|auto|scroll|clip/.test(ps.overflowY)){top=Math.max(top,pr.top);bottom=Math.min(bottom,pr.bottom);}if(/hidden|auto|scroll|clip/.test(ps.overflowX)){left=Math.max(left,pr.left);right=Math.min(right,pr.right);}}
    const length=(axis==='y'?bottom-top:right-left)/scale;if(length<44){track.hidden=true;return true;}
    track.hidden=false;r.max=max;r.length=length;r.start=(axis==='y'?top:left)/scale;
    const visible=axis==='y'?node.clientHeight:node.clientWidth,total=axis==='y'?node.scrollHeight:node.scrollWidth;
    r.size=Math.max(22,(length-28)*visible/total);r.size=Math.min(r.size,length-28);
    const value=axis==='y'?node.scrollTop:node.scrollLeft,position=14+(length-28-r.size)*value/max;
    track.style.left=((axis==='y'?right-15*scale:left)-wr.left)/scale-3+'px';
    track.style.top=((axis==='y'?top:bottom-15*scale)-wr.top)/scale+'px';
    track.style.width=(axis==='y'?15:length)+'px';track.style.height=(axis==='y'?length:15)+'px';
    r.thumb.style[axis==='y'?'top':'left']=position+'px';r.thumb.style[axis==='y'?'height':'width']=r.size+'px';
    track.setAttribute('aria-valuenow',String(Math.round(value)));track.setAttribute('aria-valuemax',String(max));track.setAttribute('aria-valuemin','0');return true;
  }
  window.addEventListener('pointermove',event=>{if(!active||event.pointerId!==active.pointerId)return;if(event.pointerType==='mouse'&&event.buttons===0){release(event);return;}event.preventDefault();const {r,origin,value}=active,coordinate=r.axis==='y'?event.clientY:event.clientX;set(r,value+(coordinate-origin)/XP.scale*r.max/Math.max(1,r.length-28-r.size));},{capture:true,passive:false});
  function release(event){if(active&&(!event||event.pointerId===active.pointerId)){try{active.r.track.releasePointerCapture(active.pointerId);}catch{}active=null;}}
  window.addEventListener('pointerup',release,true);window.addEventListener('pointercancel',release,true);window.addEventListener('lostpointercapture',release,true);window.addEventListener('blur',()=>release());
  new MutationObserver(mutations=>{if(mutations.some(m=>!m.target.closest?.('.xp-scrollbar')&&[...m.addedNodes,...m.removedNodes].some(n=>!n.classList?.contains('xp-scrollbar'))))dirty=true;}).observe(document.getElementById('windows'),{childList:true,subtree:true});
  function frame(time){
    if(dirty&&time-lastScan>150){dirty=false;lastScan=time;
      for(const node of document.querySelectorAll('.xp-window-body,.xp-window-body *')){
        if(node.closest('.xp-scrollbar')||/^(OPTION|SCRIPT|STYLE|IMG|VIDEO|AUDIO)$/.test(node.tagName))continue;
        const style=getComputedStyle(node);if(!/(auto|scroll|overlay)/.test(style.overflowX+' '+style.overflowY))continue;
        if(!records.has(node)){const win=node.closest('.xp-window');records.set(node,['y','x'].map(axis=>create(node,axis,win)));}
      }
    }
    if(time-lastPaint>80){lastPaint=time;for(const [node,pair]of records){if(!node.isConnected){pair.forEach(r=>r.track.remove());records.delete(node);continue;}pair.forEach(paint);}}
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);XP.refreshScrollbars=()=>{dirty=true;};
})();
