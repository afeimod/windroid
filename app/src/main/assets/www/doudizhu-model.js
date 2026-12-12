/* Pure deterministic rules for offline, three-player standard Landlord. */
(() => {
  'use strict';
  const XP = window.XP = window.XP || {};
  const suits = ['♠', '♥', '♦', '♣'];
  const rankLabel = r => ({11:'J',12:'Q',13:'K',14:'A',15:'2',16:'小王',17:'大王'}[r] || String(r));
  function makeDeck() {
    const deck = [];
    for (let rank = 3; rank <= 17; rank++) for (let suit = 0; suit < (rank < 16 ? 4 : 1); suit++)
      deck.push({id: deck.length, rank, suit: rank < 16 ? suit : -1, label: rank < 16 ? suits[suit]+rankLabel(rank) : rankLabel(rank)});
    return deck;
  }
  function shuffle(seed = 1) {
    const deck = makeDeck(); let x = (Number(seed) >>> 0) || 1;
    for (let i = deck.length-1; i > 0; i--) { x = (Math.imul(x,1664525)+1013904223)>>>0; const j=x%(i+1); [deck[i],deck[j]]=[deck[j],deck[i]]; }
    return deck;
  }
  const sorted = cards => [...cards].sort((a,b)=>b.rank-a.rank || a.suit-b.suit);
  const groups = cards => { const map=new Map(); for(const card of cards) {if(!map.has(card.rank))map.set(card.rank,[]);map.get(card.rank).push(card);}return map; };
  const consecutive = keys => keys.every((v,i)=>!i || v===keys[i-1]+1);
  function detect(cards) {
    if (!Array.isArray(cards) || !cards.length || cards.some(c=>!c||!Number.isInteger(c.rank)||c.rank<3||c.rank>17)) return null;
    const map=groups(cards),keys=[...map.keys()].sort((a,b)=>a-b),n=cards.length;
    const count=r=>map.get(r)?.length||0, result=(type,rank,core=1)=>({type,rank,len:n,core});
    if(n===2 && count(16)===1 && count(17)===1)return result('rocket',17);
    if(keys.length===1){if(n===1)return result('single',keys[0]);if(n===2&&keys[0]<16)return result('pair',keys[0]);if(n===3&&keys[0]<16)return result('triple',keys[0]);if(n===4&&keys[0]<16)return result('bomb',keys[0]);return null;}
    const triple=keys.find(r=>count(r)===3);
    if(n===4&&triple)return result('tripleSingle',triple);
    if(n===5&&triple&&keys.some(r=>count(r)===2))return result('triplePair',triple);
    if(n>=5 && keys.length===n && keys.at(-1)<=14 && consecutive(keys))return result('straight',keys[0],n);
    if(n>=6 && n%2===0 && keys.length===n/2 && keys.every(r=>count(r)===2) && keys.at(-1)<=14 && consecutive(keys))return result('pairSeq',keys[0],keys.length);
    // Try each consecutive triple core. Wings may include a pair, but not any core rank.
    for(const [type,unit] of [['airplane',3],['airplaneSingle',4],['airplanePair',5]]) {
      const length=n/unit;if(!Number.isInteger(length)||length<2)continue;
      for(let start=3;start+length-1<=14;start++){
        const core=Array.from({length},(_,i)=>start+i);
        if(!core.every(r=>count(r)===3))continue;
        const wings=keys.filter(r=>!core.includes(r));
        if(type==='airplane'&&wings.length===0)return result(type,start,length);
        if(type==='airplaneSingle'&&wings.reduce((s,r)=>s+count(r),0)===length&&wings.every(r=>count(r)<4))return result(type,start,length);
        if(type==='airplanePair'&&wings.length===length&&wings.every(r=>count(r)===2&&r<16))return result(type,start,length);
      }
    }
    const quad=keys.find(r=>count(r)===4);
    if(quad&&n===6 && keys.filter(r=>r!==quad).every(r=>count(r)<=2))return result('fourTwoSingles',quad);
    if(quad&&n===8 && keys.length===3 && keys.filter(r=>r!==quad).every(r=>count(r)===2&&r<16))return result('fourTwoPairs',quad);
    return null;
  }
  function beats(cards,last) {
    const a=detect(cards),b=Array.isArray(last)?detect(last):last;
    if(!a)return false;if(!last)return true;if(!b)return false;
    if(a.type==='rocket')return b.type!=='rocket';if(b.type==='rocket')return false;
    if(a.type==='bomb'&&b.type!=='bomb')return true;
    return a.type===b.type&&a.len===b.len&&a.core===b.core&&a.rank>b.rank;
  }
  function create(seed=Date.now()) {
    const deck=shuffle(seed);
    return {seed:Number(seed)>>>0,hands:[sorted(deck.slice(0,17)),sorted(deck.slice(17,34)),sorted(deck.slice(34,51))],kitty:deck.slice(51),landlord:-1,current:0,bids:[-1,-1,-1],bidTurn:0,bidTop:0,last:null,lastPlayer:-1,passes:0,phase:'bidding',multiplier:1,scores:[0,0,0],history:[],chat:[],played:[0,0,0],redeals:0,finished:false};
  }
  function bid(state,player,value) {
    if(state.phase!=='bidding'||player!==state.current||!Number.isInteger(value)||value<0||value>3||(value>0&&value<=state.bidTop))return false;
    state.bids[player]=value;state.bidTurn++;state.history.push({kind:'bid',player,value});
    if(value>state.bidTop){state.bidTop=value;state.landlord=player;}
    if(value===3||state.bidTurn>=3){
      if(state.landlord<0){const fresh=create(state.seed+1),history=state.history,chat=state.chat,redeals=state.redeals+1;Object.assign(state,fresh,{history,chat,redeals});state.history.push({kind:'redeal'});return true;}
      state.hands[state.landlord]=sorted([...state.hands[state.landlord],...state.kitty]);state.phase='playing';state.current=state.landlord;state.multiplier=state.bidTop;
    }else state.current=(player+1)%3;
    return true;
  }
  function finish(state,winner) {
    if(state.phase!=='playing'||!Number.isInteger(winner)||winner<0||winner>2)return false;
    const lordWins=winner===state.landlord;
    if(lordWins&&state.played.every((n,p)=>p===state.landlord||n===0)||!lordWins&&state.played[state.landlord]<=1){state.multiplier*=2;state.spring=true;}
    const unit=state.multiplier;state.scores=state.scores.map((score,p)=>score+(p===state.landlord?(lordWins?2:-2)*unit:(lordWins?-1:1)*unit));
    state.phase='ended';state.finished=true;state.winner=winner;state.history.push({kind:'finish',winner,multiplier:unit});return true;
  }
  function play(state,player,ids) {
    if(state.phase!=='playing'||player!==state.current||!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)return false;
    const hand=state.hands[player],cards=ids.map(id=>hand.find(c=>c.id===id));if(cards.some(c=>!c)||!beats(cards,state.last?.pattern||null))return false;
    const pattern=detect(cards);state.hands[player]=hand.filter(c=>!ids.includes(c.id));state.last={cards:sorted(cards),pattern,player};state.lastPlayer=player;state.passes=0;state.played[player]++;
    state.history.push({kind:'play',player,cards:cards.map(c=>c.id),pattern});if(['bomb','rocket'].includes(pattern.type))state.multiplier*=2;
    if(!state.hands[player].length)return finish(state,player);state.current=(player+1)%3;return true;
  }
  function pass(state,player) {
    if(state.phase!=='playing'||player!==state.current||!state.last||player===state.lastPlayer)return false;
    state.history.push({kind:'pass',player});state.passes++;
    if(state.passes===2){state.last=null;state.passes=0;state.current=state.lastPlayer;}else state.current=(player+1)%3;return true;
  }
  function combinations(items,count,emit,start=0,chosen=[]) {
    if(chosen.length===count){emit(chosen.flat());return;}
    for(let i=start;i<=items.length-(count-chosen.length);i++)combinations(items,count,emit,i+1,[...chosen,items[i]]);
  }
  function candidates(hand) {
    const map=groups(hand),keys=[...map.keys()].sort((a,b)=>a-b),out=new Map();
    const add=cards=>{if(detect(cards)){const key=cards.map(c=>c.id).sort((a,b)=>a-b).join(',');out.set(key,cards);}};
    for(const rank of keys){const cards=map.get(rank);for(let n=1;n<=cards.length;n++)add(cards.slice(0,n));
      const rest=keys.filter(r=>r!==rank);
      if(cards.length>=3){for(const r of rest){add([...cards.slice(0,3),...map.get(r).slice(0,1)]);if(map.get(r).length>=2)add([...cards.slice(0,3),...map.get(r).slice(0,2)]);}}
      if(cards.length===4){const singles=hand.filter(c=>c.rank!==rank);combinations(singles,2,wing=>add([...cards,...wing]));const pairs=rest.filter(r=>map.get(r).length>=2).map(r=>map.get(r).slice(0,2));combinations(pairs,2,wing=>add([...cards,...wing]));}
    }
    if(map.has(16)&&map.has(17))add([map.get(16)[0],map.get(17)[0]]);
    for(let multiplicity=1;multiplicity<=3;multiplicity++)for(let length=multiplicity===1?5:multiplicity===2?3:2;length*multiplicity<=hand.length;length++)for(let start=3;start+length-1<=14;start++){
      const seq=Array.from({length},(_,i)=>start+i);if(!seq.every(r=>(map.get(r)?.length||0)>=multiplicity))continue;
      const core=seq.flatMap(r=>map.get(r).slice(0,multiplicity));add(core);
      if(multiplicity===3){const rest=hand.filter(c=>!seq.includes(c.rank));if(rest.length>=length)combinations(rest,length,wing=>add([...core,...wing]));const pairs=keys.filter(r=>!seq.includes(r)&&map.get(r).length>=2).map(r=>map.get(r).slice(0,2));if(pairs.length>=length)combinations(pairs,length,wing=>add([...core,...wing]));}
    }
    return [...out.values()];
  }
  function hint(state,player=state.current) {
    if(state.phase!=='playing'||player!==state.current)return null;
    const moves=candidates(state.hands[player]).filter(cards=>beats(cards,state.last?.pattern||null));
    moves.sort((a,b)=>{if(a.length===state.hands[player].length)return -1;if(b.length===state.hands[player].length)return 1;const ap=detect(a),bp=detect(b),ab=['bomb','rocket'].includes(ap.type),bb=['bomb','rocket'].includes(bp.type);return Number(ab)-Number(bb)||(!state.last?b.length-a.length:0)||ap.rank-bp.rank;});
    return moves.length?moves[0].map(c=>c.id):null;
  }
  function aiTurn(state) {
    const player=state.current;
    if(state.phase==='bidding'){const map=groups(state.hands[player]),strength=(map.has(17)?3:0)+(map.has(16)?2:0)+[...map.values()].filter(c=>c.length===4).length*2+(map.get(15)?.length||0);const desired=strength>=6?3:strength>=4?2:strength>=2?1:0;const value=state.redeals>=2?3:desired>state.bidTop?desired:0;return bid(state,player,value)?{kind:'bid',player,value}:null;}
    if(state.phase!=='playing')return null;
    const move=hint(state,player);
    // Keep cooperation selective: the old unconditional pass made the downstream
    // farmer sit out every trick even when it could cheaply take control.
    if(state.last&&state.landlord!==player&&state.last.player!==state.landlord&&move&&move.length!==state.hands[player].length){
      const teammate=state.last.player,chosen=state.hands[player].filter(c=>move.includes(c.id)),pattern=detect(chosen);
      const costly=['bomb','rocket'].includes(pattern.type)||pattern.rank>=14;
      const teammateNearFinish=state.hands[teammate].length<=2;
      const teammateStrong=state.last.pattern.rank>=13;
      if(costly||teammateNearFinish||teammateStrong){if(pass(state,player))return {kind:'pass',player};}
    }
    if(move&&play(state,player,move))return {kind:'play',player,cards:move};
    if(pass(state,player))return {kind:'pass',player};return null;
  }
  function addChat(state,player,text){const item={player,text:String(text).slice(0,300),time:Date.now()};state.chat.push(item);return item;}
  XP.landlordModel={create,makeDeck,shuffle,detect,pattern:detect,beats,bid,play,pass,hint,aiTurn,addChat,finish,rankLabel,candidates};
})();
