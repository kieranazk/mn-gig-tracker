(function(){
  var app=document.getElementById('app');
  var gigs=[],open=new Set(),editing=new Set(),filter='all',db=null,col=null,loaded=false,pendingRender=false,delArmed=null;
  var timers={},queue={};
  var view=(location.hash==='#todo'?'todo':(location.hash==='#archive'?'archive':'shows')),bd=new Set(),todos=[],tcol=null,showDone=false,clearArmed=false;
  var DEP={none:['Deposit not agreed',''],owed:['Deposit due','warn'],paid:['Deposit paid','ok']};
  var NEXT={none:'owed',owed:'paid',paid:'none'};

  function el(tag,attrs){
    var n=document.createElement(tag);
    for(var k in (attrs||{})){
      var v=attrs[k];
      if(v==null||v===false)continue;
      if(k==='class')n.className=v;
      else if(k.indexOf('on')===0)n.addEventListener(k.slice(2),v);
      else if(k==='value')n.value=v;
      else if(k==='checked'||k==='disabled')n[k]=!!v;
      else n.setAttribute(k,v===true?'':v);
    }
    for(var i=2;i<arguments.length;i++){
      var kids=[].concat(arguments[i]);
      for(var j=0;j<kids.length;j++){
        var c=kids[j];
        if(c==null||c===false)continue;
        n.append(c.nodeType?c:document.createTextNode(String(c)));
      }
    }
    return n;
  }
  function uid(){return Math.random().toString(36).slice(2,9)}
  function money(n){return '£'+Number(n).toLocaleString('en-GB')}
  function dateOf(g){return g.date?new Date(g.date+'T00:00:00'):null}
  function today(){var d=new Date();d.setHours(0,0,0,0);return d}
  function daysTo(g){var d=dateOf(g);return d?Math.round((d-today())/864e5):9999}
  function isArch(g){return daysTo(g)<=-5}
  function when(g){
    var n=daysTo(g);
    if(n===0)return 'Today';
    if(n===1)return 'Tomorrow';
    if(n>1)return 'in '+n+' days';
    return Math.abs(n)+' days ago';
  }
  function acts(g){return g.bands||[]}
  function unconf(g){return acts(g).filter(function(b){return !b.confirmed}).length}
  function dueActs(g){return acts(g).filter(function(b){return b.deposit==='owed'})}
  function needs(g){return !g.gigConfirmed||!g.venueConfirmed||unconf(g)>0}
  function people(g){return (g.guestlist||[]).reduce(function(s,x){return s+1+(x.plus||0)},0)}
  var VENUES={'star and garter':160,'rebellion':450,'gorilla':520,'castle':70,'gullivers':110,'rat and pigeon':70,'satans hollow':300,'locker':450,'ambers':450,'yes pink room':250,'yes basement':120};
  function vkey(s){return String(s||'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9 ]/g,'').replace(/\s+/g,' ').trim().replace(/^the /,'')}
  function venueCap(g){var c=VENUES[vkey(g.venue)];return c==null?null:c}
  function onSale(g){return g.sold!=null}
  function breakdown(g){
    var s=g.soldBy||{},parts=[];
    [['see','See Tickets'],['dice','DICE'],['bigcartel','Big Cartel']].forEach(function(p){if(s[p[0]]!=null)parts.push([p[1],s[p[0]]])});
    if(g.soldOther)parts.push(['Other sellers',g.soldOther]);
    if(!parts.length)return el('div',{class:'m-break'},el('span',{class:'lbl'},'Entered by hand, no seller breakdown'));
    return el('div',{class:'m-break'},parts.map(function(p){return el('span',{class:'badge'},p[0]+' '+p[1])}));
  }
  // Tickets sold from one day's sales update to the next. Only shown when it matches the newest update.
  function dailyFor(g){var d=window.mn.daily();return d&&g.soldAt===d.at?d:null}
  function newSales(g){
    var d=dailyFor(g),n=d?d.by[g.id]:null;
    if(n==null)return null;
    return [(n<0?'\u2212':'+')+Math.abs(n),n>0?' up':(n<0?' down':'')];
  }
  function meter(g,big){
    var cap=Number(g.capacity)||0,has=g.sold!=null,sold=has?(Number(g.sold)||0):0;
    var p=cap&&has?Math.min(1,sold/cap):0;
    var fill=p>=0.8?'var(--ok)':(p>=0.4?'var(--accent)':'var(--warn)');
    var status;
    if(!has)status='Not on sale yet';
    else if(!cap)status='Set a capacity';
    else if(sold>=cap)status='Sold out';
    else if(p>=0.8)status='Nearly sold out';
    else if(p>=0.4)status='Selling';
    else status='Needs a push';
    var tone=(has&&cap&&p>=0.8)?'ok-t':((has&&cap&&p<0.4)?'warn-t':'');
    var left=(has&&cap&&sold<cap)?(cap-sold)+' left':'';
    var nw=has&&daysTo(g)>=0?newSales(g):null;
    var tap=has&&!big&&!open.has(g.id);
    var i=el('i'),bar=el('div',{class:'bar'},i);
    i.style.width=(p*100)+'%';
    bar.style.setProperty('--fill',fill);
    return el('div',{class:'meter'+(big?' big':'')+(has?'':' off'),role:'img','aria-label':has?(sold+' of '+(cap||'unknown')+' tickets sold. '+(nw?nw[0]+' since the previous daily update. ':'')+status):'Tickets not on sale yet'},
      el('div',{class:'m-top'},el('span',{class:'m-num'+(tap?' tap':''),title:tap?'Tap for a breakdown by seller':null,onclick:tap?function(e){e.stopPropagation();e.preventDefault();if(bd.has(g.id))bd.delete(g.id);else bd.add(g.id);render()}:null},has?sold:'\u2013',el('small',null,' / '+(cap||'?'))),nw?el('span',{class:'m-new'+nw[1]},nw[0]):null,el('span',{class:'m-pct'},has&&cap?Math.round(p*100)+'%':'')),
      bar,
      el('div',{class:'m-foot'},el('span',{class:tone},status),el('span',null,left)),
      (has&&(big||(tap&&bd.has(g.id))))?breakdown(g):null);
  }
  function refreshMeters(g){
    var art=document.getElementById('g-'+g.id);if(!art)return;
    art.querySelectorAll('.meter').forEach(function(m){m.replaceWith(meter(g,m.classList.contains('big')))});
  }

  var toastTimer;
  function flash(msg){
    var old=document.querySelector('.toast');if(old)old.remove();
    var t=el('div',{class:'toast',role:'status'},msg);document.body.append(t);
    clearTimeout(toastTimer);toastTimer=setTimeout(function(){t.remove()},3500);
  }

  function save(g,delay){
    clearTimeout(timers[g.id]);
    timers[g.id]=setTimeout(function(){
      delete timers[g.id];
      if(!col)return;
      queue[g.id]=(queue[g.id]||Promise.resolve()).then(function(){
        var data=Object.assign({},g);delete data.id;
        return col.doc(g.id).set(data);
      }).catch(function(){flash('Could not save that change. Check your connection and try again.')});
    },delay||0);
  }
  function change(g,fn,rerender){
    fn(g);save(g,rerender===false?500:0);
    if(rerender!==false)render();
  }

  function typing(){var a=document.activeElement;return a&&app.contains(a)&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA')&&a.type!=='checkbox'}

  function fmtParts(g){
    var d=dateOf(g);if(!d)return{day:'–',sub:'No date'};
    return{day:d.getDate(),sub:d.toLocaleDateString('en-GB',{weekday:'short'})+' '+d.toLocaleDateString('en-GB',{month:'short'})+(d.getFullYear()!==today().getFullYear()?' '+String(d.getFullYear()).slice(2):'')};
  }

  function header(){
    var at=gigs.reduce(function(m,g){return g.soldAt&&g.soldAt>m?g.soldAt:m},'');
    var up=gigs.filter(function(g){return g.soldAt===at&&dailyFor(g)})[0],from=up&&dailyFor(up).from;
    return el('div',{class:'top'},el('h1',null,'Moving North Presents'),el('p',null,'Gig tracker'),at?el('div',{class:'lbl',style:'margin-top:6px'},'Ticket sales updated '+new Date(at).toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+(from?' \u00b7 + is since '+new Date(from).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}):'')):null);
  }

  function summary(list){
    var up=list.filter(function(g){return daysTo(g)>=0}),next=up[0];
    var unc=up.reduce(function(n,g){return n+unconf(g)},0);
    function tile(k,v){return el('div',{class:'tile'},el('div',{class:'v'},v),el('div',{class:'k'},k))}
    return el('div',{class:'tiles'},
      tile('Next show',next?when(next).replace('in ',''):'None'),
      tile('Shows ahead',up.length),
      tile('Acts to confirm',unc));
  }

  function filters(list){
    var counts={all:list.length,unconf:list.filter(needs).length,dep:list.filter(function(g){return dueActs(g).length>0}).length};
    function seg(key,label){return el('button',{class:'seg','aria-pressed':String(filter===key),onclick:function(){filter=key;render()}},label+' '+counts[key])}
    return el('div',{class:'filters'},seg('all','All'),seg('unconf','Needs attention'),seg('dep','Deposits due'));
  }

  function card(g){
    var isOpen=open.has(g.id),p=fmtParts(g),a=acts(g),uc=unconf(g),due=dueActs(g);
    var head=a.length?a.map(function(b){return b.name+(b.confirmed?'':'?')}).join(' · '):'Lineup to come';
    var badges=[];
    if(!g.gigConfirmed)badges.push(el('span',{class:'badge bad'},'Show unconfirmed'));
    else if(!g.venueConfirmed)badges.push(el('span',{class:'badge warn'},'Venue unconfirmed'));
    badges.push(el('span',{class:'badge '+(uc?'warn':'ok')},(a.length-uc)+'/'+a.length+' acts confirmed'));
    if(due.length)badges.push(el('span',{class:'badge warn'},due.length+' deposit'+(due.length>1?'s':'')+' due'));
    var pc=people(g);if(pc)badges.push(el('span',{class:'badge'},pc+' on list'));
    badges.push(el('span',{class:'badge'},when(g)));
    var h=el('button',{class:'head','aria-expanded':String(isOpen),onclick:function(){if(open.has(g.id)){open.delete(g.id);editing.delete(g.id);if(delArmed===g.id)delArmed=null}else open.add(g.id);render()}},
      el('div',{class:'dt'},el('b',null,p.day),el('span',null,p.sub),g.num?el('em',{class:'no'},'#'+g.num):null),
      el('div',{style:'min-width:0'},
        el('div',{class:'ti'},head),
        el('div',{class:'ve'},(g.venue||'Venue TBC')),
        el('div',{class:'badges'},badges),
        meter(g,false)),
      el('span',{class:'chev','aria-hidden':'true'},'›'));
    return el('article',{class:'gig'+(isOpen?' open':'')+(daysTo(g)<0?' past':''),id:'g-'+g.id},h,isOpen?(editing.has(g.id)?body(g):info(g)):null);
  }

  function setEdit(g,on){
    if(on)editing.add(g.id);else{editing.delete(g.id);if(delArmed===g.id)delArmed=null}
    render();
    var c=document.getElementById('g-'+g.id);
    if(c&&c.getBoundingClientRect().top<0)c.scrollIntoView({block:'start'});
  }
  function info(g){
    var a=acts(g),gl=g.guestlist||[];
    function sec(title,right,kids){return el('div',{class:'sec'},el('h3',null,el('span',null,title),right?el('span',null,right):null),kids)}
    var out=[];
    if(onSale(g))out.push(sec('Tickets',null,breakdown(g)));
    out.push(sec('Lineup',null,a.length?a.map(function(b){
      var d=DEP[b.deposit||'none'],dep=null;
      if(b.deposit&&b.deposit!=='none')dep=el('span',{class:'badge '+d[1]},d[0]+(b.fee!=null?' '+money(b.fee):'')+(b.depDate?' \u00b7 '+shortDate(b.depDate):''));
      return el('div',{class:'line'},el('span',{class:'gn'},b.name),el('span',{class:'badges'},el('span',{class:'badge '+(b.confirmed?'ok':'warn')},b.confirmed?'Confirmed':'Unconfirmed'),dep));
    }):el('div',{class:'empty'},'No acts added yet.')));
    if(gl.length)out.push(sec('Guestlist',people(g)+' people \u00b7 '+gl.filter(function(x){return x.in}).reduce(function(s,x){return s+1+(x.plus||0)},0)+' in',gl.map(function(x){
      return el('label',{class:'guest'+(x.in?' in-yes':'')},
        el('input',{type:'checkbox','aria-label':'Checked in: '+x.name,checked:!!x.in,onchange:function(e){change(g,function(){x.in=e.target.checked})}}),
        el('span',{class:'gn'},x.name),x.plus?el('span',{class:'step'},'+'+x.plus):null);
    })));
    if(g.photographers)out.push(sec('Photographers',null,el('div',{class:'txt'},g.photographers)));
    if(g.notes)out.push(sec('Notes',null,el('div',{class:'txt'},g.notes)));
    out.push(el('div',{class:'sec'},el('button',{class:'btn wide',type:'button',onclick:function(){setEdit(g,true)}},'Edit show')));
    return el('div',{class:'body'},out);
  }

  function body(g){
    function doneBtn(){return el('button',{class:'btn wide',type:'button',onclick:function(){setEdit(g,false)}},'Done')}
    var a=acts(g);
    var show=el('div',{class:'sec'},
      el('h3',null,'Show'),
      el('div',{class:'row'},
        el('input',{class:'in date',type:'date',id:'d-'+g.id,'aria-label':'Date',value:g.date||'',oninput:function(e){change(g,function(x){x.date=e.target.value},false)},onchange:function(){render()}}),
        el('input',{class:'in num',type:'text',id:'n-'+g.id,'aria-label':'Show number, set by date order',title:'Numbers follow date order',readonly:true,value:g.num==null?'':'#'+g.num}),
        el('input',{class:'in',style:'flex:1 1 160px',id:'v-'+g.id,'aria-label':'Venue',placeholder:'Venue',value:g.venue||'',oninput:function(e){change(g,function(x){x.venue=e.target.value},false)}})),
      el('div',{class:'row'},
        el('button',{class:'chip '+(g.gigConfirmed?'ok':'bad'),onclick:function(){change(g,function(x){x.gigConfirmed=!x.gigConfirmed})}},g.gigConfirmed?'Show confirmed':'Show unconfirmed'),
        el('button',{class:'chip '+(g.venueConfirmed?'ok':'warn'),onclick:function(){change(g,function(x){x.venueConfirmed=!x.venueConfirmed})}},g.venueConfirmed?'Venue confirmed':'Venue unconfirmed')));

    var vc=venueCap(g);
    function fld(label,input){return el('label',{class:'fld'},el('span',{class:'lbl'},label),input)}
    function liveTix(fn){return function(e){var v=e.target.value;change(g,function(x){fn(x,v)},false);pendingRender=true;refreshMeters(g)}}
    var tix=el('div',{class:'sec'},
      el('h3',null,'Tickets'),
      meter(g,true),
      el('div',{class:'row end'},
        (g.soldAuto!=null)?[fld('Auto: DICE, See Tickets, Big Cartel',el('input',{class:'in tk',type:'number',id:'auto-'+g.id,readonly:true,value:g.soldAuto})),fld('Other sellers',el('input',{class:'in tk',type:'number',inputmode:'numeric',min:'0',id:'oth-'+g.id,placeholder:'0',value:g.soldOther==null?'':g.soldOther,oninput:liveTix(function(x,v){x.soldOther=v===''?0:Math.max(0,Number(v));x.sold=(Number(x.soldAuto)||0)+x.soldOther})}))]:fld('Sold',el('input',{class:'in tk',type:'number',inputmode:'numeric',min:'0',id:'sold-'+g.id,placeholder:'Not on sale',value:g.sold==null?'':g.sold,oninput:liveTix(function(x,v){x.sold=v===''?null:Math.max(0,Number(v))})})),
        fld('Capacity',el('input',{class:'in tk',type:'number',inputmode:'numeric',min:'0',id:'cap-'+g.id,placeholder:'Capacity',value:g.capacity==null?'':g.capacity,oninput:liveTix(function(x,v){x.capacity=v===''?null:Math.max(0,Number(v))})})),
        (vc!=null&&vc!==g.capacity)?el('button',{class:'btn ghost',type:'button',onclick:function(){change(g,function(x){x.capacity=vc})}},'Use venue capacity ('+vc+')'):null),
      el('div',{class:'lbl'},g.soldAuto!=null?'The auto figure updates every weekday morning. Add tickets sold by other promoters or box offices under Other sellers.':'Leave Sold empty until tickets go on sale.'));

    var lineup=el('div',{class:'sec'},
      el('h3',null,el('span',null,'Lineup'),el('span',null,a.length+' acts')),
      a.length?a.map(function(b,i){return actRow(g,b,i)}):el('div',{class:'empty'},'No acts added yet.'),
      addActForm(g));

    var crew=el('div',{class:'sec'},
      el('h3',null,'Photographers'),
      el('input',{class:'in',id:'ph-'+g.id,'aria-label':'Photographers',placeholder:'Who is shooting',value:g.photographers||'',oninput:function(e){change(g,function(x){x.photographers=e.target.value},false)}}));

    var gl=g.guestlist||[];
    var guests=el('div',{class:'sec'},
      el('h3',null,el('span',null,'Guestlist'),el('span',null,people(g)+' people · '+gl.filter(function(x){return x.in}).reduce(function(s,x){return s+1+(x.plus||0)},0)+' in')),
      gl.length?gl.map(function(x){return guestRow(g,x)}):el('div',{class:'empty'},'Nobody on the list yet.'),
      addGuestForm(g));

    var notes=el('div',{class:'sec'},
      el('h3',null,'Notes'),
      el('textarea',{class:'in',id:'no-'+g.id,'aria-label':'Notes',placeholder:'Door split, load-in, contracts, anything else',value:g.notes||'',oninput:function(e){change(g,function(x){x.notes=e.target.value},false)}}));

    var armed=delArmed===g.id;
    var del=el('div',{class:'sec'},
      el('div',{class:'row'},el('button',{class:'btn ghost danger',onclick:function(){
        if(!armed){delArmed=g.id;render();return}
        delArmed=null;
        queue[g.id]=(queue[g.id]||Promise.resolve()).then(function(){return col.doc(g.id).delete()}).catch(function(){flash('Could not delete that show.')});
      }},armed?'Tap again to delete this show':'Delete show'),
      armed?el('button',{class:'btn ghost',onclick:function(){delArmed=null;render()}},'Cancel'):null));

    return el('div',{class:'body'},el('div',{class:'sec'},doneBtn()),show,tix,lineup,crew,guests,notes,el('div',{class:'sec'},doneBtn()),del);
  }

  function actRow(g,b,i){
    var d=DEP[b.deposit||'none'];
    return el('div',{class:'act'},
      el('div',{class:'row'},
        el('input',{class:'in name',style:'flex:1 1 140px',id:'an-'+g.id+'-'+b.id,'aria-label':'Act name',value:b.name,oninput:function(e){change(g,function(){b.name=e.target.value},false)}}),
        el('button',{class:'x','aria-label':'Remove '+b.name,onclick:function(){change(g,function(x){x.bands.splice(i,1)})}},'×')),
      el('div',{class:'row'},
        el('button',{class:'chip '+(b.confirmed?'ok':'warn'),onclick:function(){change(g,function(){b.confirmed=!b.confirmed})}},b.confirmed?'Confirmed':'Unconfirmed'),
        el('button',{class:'chip '+d[1],'aria-label':'Deposit status, tap to change',onclick:function(){change(g,function(){b.deposit=NEXT[b.deposit||'none']})}},d[0])),
      (b.deposit&&b.deposit!=='none')?el('div',{class:'row'},
        el('input',{class:'in sm',type:'number',inputmode:'decimal',id:'af-'+g.id+'-'+b.id,'aria-label':'Deposit amount in pounds',placeholder:'£ amount',value:b.fee==null?'':b.fee,oninput:function(e){change(g,function(){b.fee=e.target.value===''?null:Number(e.target.value)},false)}}),
        el('input',{class:'in date',type:'date',id:'ad-'+g.id+'-'+b.id,'aria-label':b.deposit==='paid'?'Date paid':'Date due',value:b.depDate||'',oninput:function(e){change(g,function(){b.depDate=e.target.value},false)}}),
        el('span',{class:'lbl'},b.deposit==='paid'?'date paid':'due by')):null);
  }

  function addActForm(g){
    var inp=el('input',{class:'in',style:'flex:1 1 160px',id:'newact-'+g.id,'aria-label':'New act name',placeholder:'Add an act'});
    function add(e){
      e.preventDefault();
      var v=inp.value.trim();if(!v)return;
      change(g,function(x){x.bands=x.bands||[];x.bands.push({id:uid(),name:v,confirmed:false,deposit:'none',fee:null,depDate:''})});
    }
    return el('form',{class:'row',onsubmit:add},inp,el('button',{class:'btn ghost',type:'submit'},'Add act'));
  }

  function guestRow(g,x){
    return el('div',{class:'guest'+(x.in?' in-yes':'')},
      el('input',{type:'checkbox','aria-label':'Checked in: '+x.name,checked:!!x.in,onchange:function(e){change(g,function(){x.in=e.target.checked})}}),
      el('span',{class:'gn'},x.name),
      el('span',{class:'step'},
        el('button',{'aria-label':'Fewer plus ones',onclick:function(){change(g,function(){x.plus=Math.max(0,(x.plus||0)-1)})}},'−'),
        '+'+(x.plus||0),
        el('button',{'aria-label':'More plus ones',onclick:function(){change(g,function(){x.plus=(x.plus||0)+1})}},'+')),
      el('button',{class:'x','aria-label':'Remove '+x.name,onclick:function(){change(g,function(k){k.guestlist=k.guestlist.filter(function(y){return y!==x})})}},'×'));
  }

  function addGuestForm(g){
    var inp=el('input',{class:'in',style:'flex:1 1 160px',id:'newguest-'+g.id,'aria-label':'Guest name',placeholder:'Guest name'});
    function add(e){
      e.preventDefault();
      var v=inp.value.trim();if(!v)return;
      change(g,function(x){x.guestlist=x.guestlist||[];x.guestlist.push({id:uid(),name:v,plus:0,in:false})});
    }
    return el('form',{class:'row',onsubmit:add},inp,el('button',{class:'btn ghost',type:'submit'},'Add guest'));
  }

  function addPanel(){
    var d=el('input',{class:'in date',type:'date',id:'newgig-date','aria-label':'Date',required:true});
    var v=el('input',{class:'in',style:'flex:1 1 160px',id:'newgig-venue','aria-label':'Venue',placeholder:'Venue'});
    var f=el('form',{class:'row',style:'margin-top:10px',onsubmit:function(e){
      e.preventDefault();
      if(!d.value)return;
      var g={id:'g'+uid(),num:null,date:d.value,venue:v.value.trim(),venueConfirmed:false,gigConfirmed:false,bands:[],guestlist:[],photographers:'',notes:'',capacity:VENUES[vkey(v.value)]||null,sold:null};
      gigs.push(g);open.add(g.id);editing.add(g.id);save(g,0);render();
    }},d,v,el('button',{class:'btn',type:'submit'},'Add show'));
    return el('details',{class:'add'},el('summary',null,'Add a show'),f);
  }

  var FIRST_NUM=233,synced=false;
  function renumber(){
    if(!synced)return;
    var seq=gigs.filter(function(g){return g.date}).sort(function(a,b){return a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id))});
    var n=FIRST_NUM;
    seq.forEach(function(g){
      if(g.num!==n){g.num=n;save(g,0)}
      n++;
    });
    gigs.forEach(function(g){if(!g.date&&g.num!=null){g.num=null;save(g,0)}});
  }
  function pad(n){return n<10?'0'+n:''+n}
  function isoToday(){var d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())}
  function shortDate(iso){return new Date(iso+'T00:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'})}
  function gigLabel(g){var a=acts(g);return (g.date?shortDate(g.date)+' · ':'')+(a[0]?a[0].name:(g.venue||'Show'))}
  function tsave(t){
    if(!tcol)return;
    var data=Object.assign({},t);delete data.id;
    queue[t.id]=(queue[t.id]||Promise.resolve()).then(function(){return tcol.doc(t.id).set(data)}).catch(function(){flash('Could not save that task. Check your connection and try again.')});
  }
  function tdel(id){
    if(!tcol)return;
    queue[id]=(queue[id]||Promise.resolve()).then(function(){return tcol.doc(id).delete()}).catch(function(){flash('Could not delete that task.')});
  }
  function setView(v){
    view=v;
    try{location.hash=v}catch(e){}
    render();
  }
  window.addEventListener('hashchange',function(){
    var v=location.hash==='#todo'?'todo':(location.hash==='#archive'?'archive':'shows');
    if(v!==view){view=v;render()}
  });
  function goShow(id){
    var gg=gigs.filter(function(x){return x.id===id})[0];var vw=(gg&&isArch(gg))?'archive':'shows';
    open.add(id);filter='all';view=vw;
    try{location.hash=vw}catch(e){}
    render();
    var a=document.getElementById('g-'+id);if(a)a.scrollIntoView({block:'start'});
  }
  function tabs(){
    var n=todos.filter(function(t){return !t.done}).length;
    function tab(key,label,count){return el('button',{class:'tab',role:'tab','aria-selected':String(view===key),onclick:function(){setView(key)}},label,count?el('span',{class:'ct'},count):null)}
    var na=gigs.filter(isArch).length;
    return el('div',{class:'tabs',role:'tablist'},tab('shows','Shows'),tab('todo','To-do',n||null),tab('archive','Archive'+(na?' ('+na+')':'')));
  }
  function todoView(){
    var today=isoToday();
    var open_=todos.filter(function(t){return !t.done}).sort(function(a,b){
      var ad=a.due||'9999',bd2=b.due||'9999';
      return ad<bd2?-1:(ad>bd2?1:(a.created||0)-(b.created||0));
    });
    var done=todos.filter(function(t){return t.done}).sort(function(a,b){return (b.doneAt||0)-(a.doneAt||0)});
    var over=open_.filter(function(t){return t.due&&t.due<today}).length;

    var input=el('input',{class:'in',id:'newtodo','aria-label':'New task',placeholder:'Add a task, e.g. Chase deposit invoice',autocomplete:'off'});
    var shows=gigs.filter(function(g){return daysTo(g)>=-14}).sort(function(a,b){return (a.date||'').localeCompare(b.date||'')});
    var sel=el('select',{class:'in sel',id:'newtodo-show','aria-label':'Link to a show'},el('option',{value:''},'No show linked'),shows.map(function(g){return el('option',{value:g.id},gigLabel(g))}));
    var due=el('input',{class:'in date',type:'date',id:'newtodo-due','aria-label':'Due date'});
    var form=el('form',{class:'addtodo',onsubmit:function(e){
      e.preventDefault();
      var v=input.value.trim();if(!v)return;
      var t={id:'t'+uid(),text:v,done:false,show:sel.value,due:due.value,created:Date.now()};
      todos.push(t);tsave(t);render();
      var nx=document.getElementById('newtodo');if(nx)nx.focus();
    }},input,el('div',{class:'row'},sel,due,el('button',{class:'btn',type:'submit'},'Add task')));

    function row(t){
      var g=t.show?gigs.filter(function(x){return x.id===t.show})[0]:null;
      var meta=[];
      if(t.due){
        var late=!t.done&&t.due<today;
        meta.push(el('span',{class:'badge '+(late?'bad':((!t.done&&t.due===today)?'warn':''))},(late?'Overdue · ':'')+shortDate(t.due)));
      }
      if(g)meta.push(el('button',{class:'chip',type:'button',onclick:function(){goShow(g.id)}},gigLabel(g)));
      return el('li',{class:'todo'+(t.done?' done':'')},
        el('input',{type:'checkbox',id:'tk-'+t.id,'aria-label':(t.done?'Mark not done: ':'Mark done: ')+t.text,checked:t.done,onchange:function(e){t.done=e.target.checked;t.doneAt=t.done?Date.now():null;tsave(t);render()}}),
        el('div',{class:'tbody'},el('div',{class:'tx'},t.text),meta.length?el('div',{class:'meta'},meta):null),
        el('button',{class:'x','aria-label':'Delete task: '+t.text,onclick:function(){todos=todos.filter(function(x){return x!==t});tdel(t.id);render()}},'×'));
    }

    var out=[form,el('div',{class:'tsum'},open_.length+' open'+(over?' · '+over+' overdue':'')+' · '+done.length+' done')];
    if(!todos.length)out.push(el('p',{class:'note'},'No tasks yet. Type one above and press Add task. Link it to a show if it belongs to a gig.'));
    else out.push(open_.length?el('ul',{class:'todos'},open_.map(row)):el('p',{class:'note'},'Nothing left to do.'));
    if(done.length){
      out.push(el('div',{class:'row'},
        el('button',{class:'btn ghost',type:'button',onclick:function(){showDone=!showDone;clearArmed=false;render()}},(showDone?'Hide':'Show')+' done ('+done.length+')'),
        showDone?el('button',{class:'btn ghost danger',type:'button',onclick:function(){
          if(!clearArmed){clearArmed=true;render();return}
          clearArmed=false;
          done.forEach(function(t){tdel(t.id)});
          todos=todos.filter(function(t){return !t.done});
          render();
        }},clearArmed?'Tap again to clear all done':'Clear done'):null));
      if(showDone)out.push(el('ul',{class:'todos'},done.map(row)));
    }
    return out;
  }

  function render(){
    pendingRender=false;
    if(db&&loaded)renumber();
    if(!db){app.replaceChildren(el('p',{class:'note'},'Saving is not available here, so the tracker cannot load.'));return}
    if(!loaded){app.replaceChildren(el('p',{class:'note'},'Loading shows…'));return}
    var all=gigs.slice().sort(function(a,b){return (a.date||'').localeCompare(b.date||'')});
    var list=all.filter(function(g){return !isArch(g)}),arch=all.filter(isArch).reverse();
    var vis=list.filter(function(g){
      return filter==='all'||(filter==='unconf'&&needs(g))||(filter==='dep'&&dueActs(g).length>0);
    });
    var items=[header(),tabs()];
    if(view==='todo'){items.push.apply(items,todoView());app.replaceChildren.apply(app,items);return}
    if(view==='archive'){
      items.push(el('p',{class:'tsum'},arch.length+' archived. Shows move here 5 days after the show date.'));
      items.push(arch.length?el('div',{class:'list'},arch.map(card)):el('p',{class:'note'},'Nothing archived yet.'));
      app.replaceChildren.apply(app,items);return;
    }
    if(list.length){items.push(summary(list),filters(list))}
    items.push(vis.length?el('div',{class:'list'},vis.map(card)):el('p',{class:'note'},list.length?'No shows match this filter.':'No shows yet. Add your first show below, or restore a backup in Settings.'));
    items.push(addPanel());
    app.replaceChildren.apply(app,items);
  }

  document.addEventListener('focusout',function(){
    setTimeout(function(){if(pendingRender&&!typing())render()},200);
  });

  render();
  (window.claude&&window.claude.use?window.claude.use('db'):Promise.resolve(null)).then(function(d){
    db=d;
    if(!db){render();return}
    col=db.collection('gigs');
    tcol=db.collection('todos');
    tcol.onSnapshot(function(snap){
      todos=snap.docs.map(function(doc){return Object.assign({id:doc.id},JSON.parse(JSON.stringify(doc.data()||{})))});
      if(typing()){pendingRender=true;return}
      render();
    },function(){flash('Lost the connection to saved tasks. Reload to try again.')});
    col.onSnapshot(function(snap){
      var prev={};gigs.forEach(function(g){prev[g.id]=g});
      gigs=snap.docs.map(function(doc){
        var data=doc.data()||{};
        var g=Object.assign({id:doc.id},JSON.parse(JSON.stringify(data)));
        return timers[g.id]&&prev[g.id]?prev[g.id]:g;
      });
      loaded=true;
      if(!snap.metadata.fromCache)synced=true;
      if(typing()&&snap.metadata.hasPendingWrites){return}
      if(typing()){pendingRender=true;return}
      render();
    },function(){loaded=true;flash('Lost the connection to saved shows. Reload to try again.');render()});
  }).catch(function(){db=null;render()});
})();
