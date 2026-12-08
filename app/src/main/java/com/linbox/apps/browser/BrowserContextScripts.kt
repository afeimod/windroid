package com.linbox.apps.browser

/** Inline browser commands only; no origin grants, page bridge or remote-frame traversal. */
internal object BrowserContextScripts {
    // Observe without preventing/stopping the event. Store the event itself so defaultPrevented is
    // inspected after the site's handlers have run, including handlers registered after ours.
    const val OBSERVER = """
        (function(){
          if(window.__winoidContextObserved)return;
          window.__winoidContextObserved=true;
          document.addEventListener('contextmenu',function(e){
            window.__winoidContextEvent={event:e,time:Date.now(),x:e.clientX,y:e.clientY};
          },true);
        })();
    """

    fun collect(x: Float, y: Float, token: String): String = """
        (function(){try{
          var x=$x,y=$y,w=window,d=document,el=null,blocked=false;
          function cancelled(win,cx,cy){
            var c=win.__winoidContextEvent;
            return !!(c&&Date.now()-c.time<650&&Math.abs(c.x-cx)<12&&Math.abs(c.y-cy)<12&&c.event.defaultPrevented);
          }
          if(cancelled(w,x,y))return {cancelled:true};
          for(var depth=0;depth<12;depth++){
            el=d.elementFromPoint(x,y);if(!el)break;
            while(el.shadowRoot){var inner=el.shadowRoot.elementFromPoint(x,y);if(!inner||inner===el)break;el=inner;}
            if(el.tagName!=='IFRAME'&&el.tagName!=='FRAME')break;
            try{
              var child=el.contentWindow,doc=child.document;if(!doc)throw 0;
              var r=el.getBoundingClientRect(),sx=r.width/(el.offsetWidth||r.width),sy=r.height/(el.offsetHeight||r.height);
              x=(x-r.left)/(sx||1)-el.clientLeft;y=(y-r.top)/(sy||1)-el.clientTop;
              w=child;d=doc;if(cancelled(w,x,y))return {cancelled:true};
            }catch(e){blocked=true;break;}
          }
          var out={kind:'page',url:'',linkUrl:'',linkText:'',mimeType:'',domAvailable:!blocked,token:'$token'};
          if(blocked){window.__winoidContextTarget=null;return out;}
          function closest(node,selector){return node&&node.closest?node.closest(selector):null;}
          function absolute(value){try{return value?new URL(value,d.baseURI).href:'';}catch(e){return '';}}
          function mimeFrom(value){
            var dataMime=(value||'').match(/^data:([^;,]+)/i);if(dataMime)return dataMime[1].toLowerCase();
            var path=(value||'').split(/[?#]/)[0];
            try{var u=new URL(value,d.baseURI);path=u.searchParams.get('filename')||u.searchParams.get('file')||u.searchParams.get('name')||path;}catch(e){}
            var ext=path.split('.').pop().toLowerCase();
            return ({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',avif:'image/avif',bmp:'image/bmp',svg:'image/svg+xml',mp4:'video/mp4',m4v:'video/mp4',webm:'video/webm',mov:'video/quicktime',m3u8:'application/vnd.apple.mpegurl',mp3:'audio/mpeg',m4a:'audio/mp4',ogg:'audio/ogg',wav:'audio/wav',flac:'audio/flac'})[ext]||'';
          }
          function largestSrcset(value){
            var best='',size=-1;(value||'').split(',').forEach(function(entry){
              var p=entry.trim().split(/\s+/),n=parseFloat(p[1]||'1');
              if(p[0]&&n>size){size=n;best=p[0];}
            });return absolute(best);
          }
          var link=closest(el,'a[href],area[href]'),image=closest(el,'img'),media=closest(el,'video,audio'),object=closest(el,'object,embed');
          if(!media&&!image){
            var videos=d.querySelectorAll('video,audio');for(var i=0;i<videos.length;i++){
              var r=videos[i].getBoundingClientRect();if(x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom){media=videos[i];break;}
            }
          }
          if(link){out.linkUrl=link.href||'';out.linkText=(link.innerText||link.textContent||'').trim().slice(0,16384);out.kind='link';out.url=out.linkUrl;}
          if(image){
            out.kind='image';
            var original=image.getAttribute('data-original')||image.getAttribute('data-original-src')||image.getAttribute('data-src-original')||image.getAttribute('data-full')||image.getAttribute('data-zoom-image')||image.getAttribute('data-hi-res-src')||image.getAttribute('data-large')||image.getAttribute('data-big');
            var picture=closest(image,'picture'),sources=picture?picture.querySelectorAll('source[srcset],source[data-srcset]'):[],source='';
            for(var s=0;s<sources.length;s++)source=largestSrcset(sources[s].getAttribute('data-srcset')||sources[s].getAttribute('srcset'))||source;
            var linked=out.linkUrl,linkedName='';try{var u=new URL(linked,d.baseURI);linkedName=u.searchParams.get('filename')||u.searchParams.get('file')||u.searchParams.get('name')||'';}catch(e){}
            var linkedOriginal=/\.(jpe?g|png|gif|webp|avif|bmp|svg)$/i.test(linked.split(/[?#]/)[0])||/\.(jpe?g|png|gif|webp|avif|bmp|svg)$/i.test(linkedName);
            out.url=absolute(original)||(linkedOriginal?linked:'')||source||largestSrcset(image.getAttribute('data-srcset')||image.getAttribute('srcset'))||absolute(image.getAttribute('data-src'))||absolute(image.getAttribute('data-lazy-src'))||absolute(image.currentSrc||image.src);
            out.mimeType=image.getAttribute('type')||image.getAttribute('data-mime-type')||mimeFrom(out.url);
          }else if(media){
            out.kind=media.tagName.toLowerCase();out.paused=media.paused;out.muted=media.muted;out.loop=media.loop;
            var sources=media.querySelectorAll('source'),best='',quality=-1,bestMime='';
            for(var v=0;v<sources.length;v++){
              var candidate=sources[v],url=candidate.getAttribute('data-original')||candidate.getAttribute('data-src')||candidate.src||'';
              var q=parseInt(candidate.getAttribute('data-quality')||candidate.getAttribute('data-res')||candidate.getAttribute('label')||'')||0;
              q=Math.max(q,parseInt((url.match(/(2160|1440|1080|720|480|360)p/i)||[])[1]||'0'));
              if(url&&q>=quality){quality=q;best=url;bestMime=candidate.type||'';}
            }
            out.url=absolute(media.getAttribute('data-original')||media.getAttribute('data-full'))||absolute(best)||absolute(media.getAttribute('data-src')||media.getAttribute('src'))||absolute(media.currentSrc);
            out.mimeType=bestMime||media.getAttribute('type')||mimeFrom(out.url);
          }else if(object){out.kind='flash';out.url=absolute(object.data||object.src);out.mimeType=object.type||mimeFrom(out.url);}
          var field=closest(el,'input,textarea'),editable=field||closest(el,'[contenteditable]');
          var isField=!!field&&(/^(text|search|email|url|tel|password)$/i.test(field.type)||field.tagName==='TEXTAREA');
          if(field&&!isField)editable=null;
          if(editable&&!isField&&!editable.isContentEditable)editable=null;
          out.editable=!!editable;out.password=!!(isField&&field.type==='password');
          var selection=w.getSelection(),range=selection&&selection.rangeCount?selection.getRangeAt(0).cloneRange():null;
          var start=isField?field.selectionStart:null,end=isField?field.selectionEnd:null;
          out.canSelectAll=!isField||(!field.disabled&&start!==null&&end!==null);
          out.writable=!!(editable&&!editable.disabled&&!editable.readOnly&&(!isField||(start!==null&&end!==null)));
          // A selection elsewhere in the document must never become a cut in this editor.
          if(editable&&!isField&&range&&!editable.contains(range.commonAncestorContainer))range=null;
          // Never read password.value, even into an internal snapshot.
          var value=isField&&!out.password?field.value:null;
          var selected=out.password?'':(isField?(value||'').slice(start||0,end||0):(range?range.toString():''));
          // Do not offer a destructive cut if the native clipboard snapshot would be truncated.
          out.selectedText=selected.length<=1048576?selected:'';
          var caret=d.caretRangeFromPoint?d.caretRangeFromPoint(x,y):null;
          if(!caret&&d.caretPositionFromPoint){var p=d.caretPositionFromPoint(x,y);if(p){caret=d.createRange();caret.setStart(p.offsetNode,p.offset);caret.collapse(true);}}
          if(editable&&!isField&&!range&&caret&&editable.contains(caret.startContainer))range=caret.cloneRange();
          if(editable&&!isField&&!range)out.writable=false;
          out.selectable=!!(caret&&caret.startContainer.nodeType===3&&caret.startContainer.textContent.trim());
          window.__winoidContextTarget={token:'$token',win:w,doc:d,element:el,editor:editable,field:isField?field:null,password:out.password,value:value,start:start,end:end,range:range,selectedText:out.selectedText,caret:caret,media:media};
          return out;
        }catch(e){return {kind:'page',domAvailable:false};}})()
    """.trimIndent()

    fun command(token: String, action: String, text: String = ""): String = """
        (function(){try{
          var s=window.__winoidContextTarget;
          if(!s||s.token!==${org.json.JSONObject.quote(token)}||!s.doc.documentElement.isConnected||s.win.document!==s.doc)return {ok:false};
          var d=s.doc,w=s.win,el=s.editor,field=s.field,selection=w.getSelection();
          function restore(){
            if(el){if(!el.isConnected)return false;el.focus();
              if(field&&s.start!==null&&s.end!==null){field.setSelectionRange(s.start,s.end);return true;}}
            if(s.range){selection.removeAllRanges();selection.addRange(s.range);return true;}return false;
          }
          var action=${org.json.JSONObject.quote(action)},text=${org.json.JSONObject.quote(text)};
          if(action==='selectAll'){
            if(el){el.focus();if(field){field.select();return {ok:true};}}
            var r=d.createRange();r.selectNodeContents(el||d.body||d.documentElement);selection.removeAllRanges();selection.addRange(r);return {ok:true};
          }
          if(action==='selectWord'){
            if(!s.caret)return {ok:false};selection.removeAllRanges();selection.addRange(s.caret);
            if(selection.modify){selection.modify('move','backward','word');selection.modify('extend','forward','word');}else selection.selectAllChildren(s.caret.startContainer);
            return {ok:selection.toString().length>0};
          }
          if(action==='cut'||action==='paste'){
            if(!el||!el.isConnected||el.disabled||el.readOnly||(action==='cut'&&s.password))return {ok:false};
            if(field&&!s.password&&field.value!==s.value)return {ok:false};
            if(!field&&(!s.range||!el.contains(s.range.commonAncestorContainer)||s.range.toString()!==s.selectedText))return {ok:false};
            if(!restore())return {ok:false};
            var insert=action==='paste'?text:'';
            if(field){
              if(s.start===null||s.end===null)return {ok:false};
              var before=new w.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:action==='cut'?'deleteByCut':'insertFromPaste',data:insert});
              if(!field.dispatchEvent(before))return {ok:false};
              field.setRangeText(insert,s.start,s.end,'end');
              field.dispatchEvent(new w.InputEvent('input',{bubbles:true,inputType:action==='cut'?'deleteByCut':'insertFromPaste',data:insert}));return {ok:true};
            }
            return {ok:d.execCommand(action==='cut'?'delete':'insertText',false,insert)};
          }
          if(action==='playPause'||action==='mute'||action==='loop'){
            var m=s.media;if(!m||!m.isConnected)return {ok:false};
            if(action==='mute')m.muted=!m.muted;
            else if(action==='loop')m.loop=!m.loop;
            else if(m.paused){var promise=m.play();if(promise&&promise.catch)promise.catch(function(){s.mediaError=true;});}
            else m.pause();return {ok:true};
          }
          if(action==='source'||action==='savePage'){
            var source=d.documentElement?d.documentElement.outerHTML:'';
            if(action==='savePage'&&source.length>2097152)return {ok:false};
            return {ok:true,text:source.slice(0,2097152),truncated:source.length>2097152};
          }
          return {ok:false};
        }catch(e){return {ok:false};}})()
    """.trimIndent()
}
