(function(){
  var app=document.getElementById('app');
  var gigs=[],open=new Set(),editing=new Set(),filter='all',db=null,col=null,loaded=false,pendingRender=false,delArmed=null;
  var timers={},queue={};
  var view=(location.hash==='#todo'?'todo':(location.hash==='#archive'?'archive':'shows')),bd=new Set(),todos=[],tcol=null,showDone=false,clearArmed=false;
  var depForm={};
  var COLS=['#C81E5E','#1F3FBF','#007A5A','#D9480F','#6B2FB3','#141216'];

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
    return el('div',{class:'m-break'},parts.map(function(p){return el('span',{class:'badge'},el('b',null,p[1]),p[0])}));
  }
  // Tickets sold from one day's sales update to the next. Only shown when it matches the newest update.
  function dailyFor(g){var d=window.mn.daily();return d&&g.soldAt===d.at?d:null}
  function newSales(g){
    var d=dailyFor(g),n=d?d.by[g.id]:null;
    if(n==null)return null;
    return [(n<0?'\u2212':'+')+Math.abs(n),n>0?' up':(n<0?' down':'')];
  }
  function capOf(g){return Number(g.capacity)||0}
  function dailyN(g){var d=dailyFor(g),n=d?d.by[g.id]:null;return n==null||daysTo(g)<0?0:n}
  function dots(g){
    var cap=capOf(g),has=onSale(g),sold=has?Number(g.sold)||0:0,n=dailyN(g);
    var on=cap&&has?Math.min(60,Math.round(sold/cap*60)):0;
    if(cap&&sold>0&&!on)on=1;
    var nw=cap&&n>0?Math.min(on,Math.max(1,Math.round(n/cap*60))):0;
    var box=el('span',{class:'dots','aria-hidden':'true'});
    for(var i=0;i<60;i++)box.append(el('i',{class:i<on-nw?'s':(i<on?'n':null)}));
    return box;
  }
  function stub(g){
    var has=onSale(g),nw=has&&daysTo(g)>=0?newSales(g):null;
    return el('span',{class:'stub'},
      el('b',null,has?String(Number(g.sold)||0):'\u2013'),
      el('small',null,has?('of '+(capOf(g)||'?')):'Not on sale'),
      nw&&dailyN(g)!==0?el('em',{class:dailyN(g)<0?'down':null},nw[0]+(dailyN(g)>0?' new':'')):null);
  }
  function refreshMeters(g){
    var art=document.getElementById('g-'+g.id);if(!art)return;
    art.querySelector('.dots').replaceWith(dots(g));
    art.querySelector('.stub').replaceWith(stub(g));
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
    var up=gigs.filter(function(g){return daysTo(g)>=0}).sort(function(a,b){return (a.date||'').localeCompare(b.date||'')});
    var next=up.filter(function(g){return g.date})[0],n=next?daysTo(next):null;
    var total=0,from=null;
    up.forEach(function(g){var d=dailyFor(g);if(d&&d.by[g.id]!=null){total+=d.by[g.id];from=d.from}});
    function box(k,v,cls){return el('div',{class:'count'+(cls||'')},el('span',null,k),el('b',null,v))}
    return el('header',{class:'top'},
      el('h1',null,el('img',{src:'icons/mark.png',alt:'Moving North'})),
      box(n>0?'next show in':'next show',n==null?'None':(n===0?'Today':(n===1?'1 day':n+' days'))),
      box(from?'new since '+new Date(from).toLocaleDateString('en-GB',{weekday:'long'}):'new tickets',from?(total<0?'\u2212':'+')+Math.abs(total):'\u2013',' hot'));
  }
  function updated(){
    var at=gigs.reduce(function(m,g){return g.soldAt&&g.soldAt>m?g.soldAt:m},'');
    return at?el('p',{class:'stamp'},'Ticket sales updated '+new Date(at).toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})):null;
  }

  function filters(list){
    var counts={all:list.length,unconf:list.filter(needs).length,dep:list.filter(function(g){return dueActs(g).length>0}).length};
    function seg(key,label){return el('button',{class:'seg','aria-pressed':String(filter===key),onclick:function(){filter=key;render()}},label+' '+counts[key])}
    return el('div',{class:'filters'},seg('all','All'),seg('unconf','Needs attention'),seg('dep','Deposits due'));
  }

  function showTodos(g){
    return todos.filter(function(t){return !t.done&&t.show===g.id}).sort(function(a,b){return (a.due||'9999').localeCompare(b.due||'9999')||(a.created||0)-(b.created||0)});
  }
  function isLate(date){return !!date&&date<isoToday()}
  function tags(g){
    var out=[],td=showTodos(g),due=dueActs(g);
    function tag(text,cls){out.push(el('span',{class:'tag'+(cls||'')},text))}
    if(!g.gigConfirmed)tag('Show unconfirmed',' warn');
    else if(!g.venueConfirmed)tag('Venue unconfirmed',' warn');
    if(td.length){
      tag((isLate(td[0].due)?'Overdue: ':'To-do: ')+td[0].text,isLate(td[0].due)?' late':'');
      if(td.length>1)tag('+'+(td.length-1)+' more');
    }
    if(due.length){
      var first=due.map(function(b){return b.depDate}).filter(Boolean).sort()[0],late=isLate(first);
      var lbl=due.length>1?due.length+' deposits ':'Deposit ';
      tag(lbl+(late?'overdue':'due'+(first?' '+new Date(first+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'}):'')),late?' late':'');
    }
    return out.length?el('span',{class:'tags'},out):null;
  }
  function longDate(g){
    var d=dateOf(g);if(!d)return 'No date';
    return d.toLocaleDateString('en-GB',{weekday:'short'})+' '+d.getDate()+' '+d.toLocaleDateString('en-GB',{month:'long'})+(d.getFullYear()<today().getFullYear()?' '+d.getFullYear():'');
  }
  function card(g){
    var isOpen=open.has(g.id),a=acts(g);
    function nm(b){return b.confirmed?b.name.trim():b.name.replace(/[\s?]+$/,'')+'?'}
    var colour=COLS[(((g.num||0)+5)%6+6)%6];
    var h=el('button',{class:'ticket','aria-expanded':String(isOpen),onclick:function(){if(open.has(g.id)){open.delete(g.id);editing.delete(g.id);delete depForm[g.id];if(delArmed===g.id)delArmed=null}else open.add(g.id);render()}},
      el('span',{class:'main'},
        el('span',{class:'when'},longDate(g)),
        el('span',{class:'act1',role:'heading','aria-level':'2'},a.length?nm(a[0]):'Lineup to come'),
        a.length>1?el('span',{class:'sup'},a.slice(1).map(nm).join(', ')):null,
        el('span',{class:'venue'},g.venue||'Venue TBC'),
        dots(g),
        tags(g)),
      stub(g));
    var art=el('article',{class:'gig'+(isOpen?' open':'')+(daysTo(g)<0?' past':''),id:'g-'+g.id},h,isOpen?(editing.has(g.id)?body(g):info(g)):null);
    art.style.setProperty('--c',colour);
    return art;
  }

  function sec(title,right,kids){return el('div',{class:'sec'},el('h3',null,el('span',null,title),right?el('span',null,right):null),kids)}
  function todoBox(t){
    var late=isLate(t.due);
    return el('label',{class:'task'},
      el('input',{type:'checkbox','aria-label':'Mark done: '+t.text,onchange:function(){t.done=true;t.doneAt=Date.now();tsave(t);render()}}),
      el('span',null,t.text,t.due?el('small',{class:late?'late':null},(late?'Was due ':'Due ')+shortDate(t.due)):null));
  }
  function calUrl(g,b){
    var day=b.depDate.replace(/-/g,'');
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text='+encodeURIComponent('Deposit due: '+b.name)+'&dates='+day+'T090000/'+day+'T091500&ctz=Europe/London&details='+encodeURIComponent('Show: '+gigLabel(g));
  }
  function depRow(g,b,editable){
    var paid=b.deposit==='paid',late=!paid&&isLate(b.depDate);
    var sub=paid?'Paid':(b.depDate?(late?'Was due ':'Due ')+shortDate(b.depDate):'No date yet');
    if(b.fee!=null)sub+=' \u00b7 '+money(b.fee);
    var tick=el('input',{type:'checkbox','aria-label':'Deposit paid: '+b.name,checked:paid,onchange:function(e){change(g,function(){b.deposit=e.target.checked?'paid':'owed'})}});
    return el('div',{class:'task'+(paid?' done':'')},
      el('label',null,tick,el('span',null,b.name,el('small',{class:late?'late':null},sub))),
      !paid&&b.depDate?el('a',{class:'cal',href:calUrl(g,b),target:'_blank',rel:'noopener'},'Add to calendar'):null,
      editable?el('button',{class:'x',type:'button','aria-label':'Remove deposit for '+b.name,onclick:function(){change(g,function(){b.deposit='none';b.depDate=''})}},'\u00d7'):null,
      editable&&!paid?el('input',{class:'in date wide',type:'date',id:'ad-'+g.id+'-'+b.id,'aria-label':'Date deposit is due',value:b.depDate||'',oninput:function(e){change(g,function(){b.depDate=e.target.value},false)},onchange:function(){pendingRender=true}}):null);
  }
  function deposits(g,editable){
    var a=acts(g),has=a.filter(function(b){return b.deposit&&b.deposit!=='none'}),free=a.filter(function(b){return !b.deposit||b.deposit==='none'});
    var f=depForm[g.id],add=null;
    if(f&&free.length){
      var sel=el('select',{class:'in sel',id:'dep-b-'+g.id,'aria-label':'Band',onchange:function(e){f.band=e.target.value}},free.map(function(b){return el('option',{value:b.id},b.name)}));
      if(free.some(function(b){return b.id===f.band}))sel.value=f.band;else f.band=sel.value;
      var date=el('input',{class:'in date',type:'date',id:'dep-d-'+g.id,'aria-label':'Date deposit is due',required:true,value:f.date,oninput:function(e){f.date=e.target.value}});
      add=el('form',{class:'row depform',onsubmit:function(e){
        e.preventDefault();if(!date.value)return;
        var b=a.filter(function(x){return x.id===sel.value})[0];if(!b)return;
        delete depForm[g.id];
        change(g,function(){b.deposit='owed';b.depDate=date.value});
      }},sel,date,el('button',{class:'btn',type:'submit'},'Save'),el('button',{class:'btn ghost',type:'button',onclick:function(){delete depForm[g.id];render()}},'Cancel'));
    }else if(free.length){
      add=el('button',{class:'addline',type:'button',onclick:function(){depForm[g.id]={band:free[0].id,date:''};render()}},'Add a deposit');
    }
    return sec('Deposit due',null,has.map(function(b){return depRow(g,b,editable)}).concat(add,a.length?null:el('div',{class:'empty'},'Add an act first.')));
  }

  function setEdit(g,on){
    if(on)editing.add(g.id);else{editing.delete(g.id);if(delArmed===g.id)delArmed=null}
    render();
    var c=document.getElementById('g-'+g.id);
    if(c&&c.getBoundingClientRect().top<0)c.scrollIntoView({block:'start'});
  }
  function dayLabel(s){return new Date(s+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'})}
  function pace(g){
    var w=window.mn.weekly();
    if(!w||g.soldAuto==null||daysTo(g)<0)return null;
    var weeks=w.weeks.filter(function(x){return x.by[g.id]!=null});
    var text,chart=null;
    if(!weeks.length){
      var f=new Date(w.first+'T12:00:00');f.setDate(f.getDate()+7);
      var from=f.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
      text=f>new Date()?'Weekly sales will show here from '+from+'.':'Weekly sales will show here after a full week of figures.';
    }else{
      var last=weeks[weeks.length-1],prev=weeks[weeks.length-2];
      var max=Math.max.apply(null,[1].concat(weeks.map(function(x){return x.by[g.id]})));
      text=last.by[g.id]+' sold in the week to '+dayLabel(last.end)+(prev?', '+prev.by[g.id]+' the week before':'')+'.';
      chart=el('div',{class:'pace'},weeks.map(function(x,i){
        var n=x.by[g.id];
        return el('div',{class:i===weeks.length-1?'now':null},el('b',null,String(n)),el('i',{style:'height:'+Math.round(Math.max(0,n)/max*70)+'px'}),el('small',null,dayLabel(x.end)));
      }));
    }
    var colour=COLS[(((g.num||0)+5)%6+6)%6];
    var box=sec('Sales pace',null,[el('div',{class:'txt'},text),chart,el('div',{class:'lbl'},'DICE, See Tickets and Big Cartel only.')]);
    box.style.setProperty('--c',colour);
    return box;
  }
  function info(g){
    var a=acts(g),gl=g.guestlist||[],td=showTodos(g);
    var out=[];
    var p=pace(g);if(p)out.push(p);
    if(td.length)out.push(sec('To-do',null,td.map(todoBox)));
    if(onSale(g))out.push(sec('Tickets',g.num?'Show #'+g.num:null,breakdown(g)));
    out.push(deposits(g,false));
    out.push(sec('Lineup',null,a.length?a.map(function(b){
      return el('div',{class:'line'},el('span',{class:'gn'},b.name),el('span',{class:'badge '+(b.confirmed?'ok':'warn')},b.confirmed?'Confirmed':'Unconfirmed'));
    }):el('div',{class:'empty'},'No acts added yet.')));
    if(gl.length)out.push(sec('Guestlist',people(g)+' people \u00b7 '+gl.filter(function(x){return x.in}).reduce(function(s,x){return s+1+(x.plus||0)},0)+' in',gl.map(function(x){
      return el('label',{class:'guest'+(x.in?' in-yes':'')},
        el('input',{type:'checkbox','aria-label':'Checked in: '+x.name,checked:!!x.in,onchange:function(e){change(g,function(){x.in=e.target.checked})}}),
        el('span',{class:'gn'},x.name),x.plus?el('span',{class:'step'},'+'+x.plus):null);
    })));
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
      onSale(g)?breakdown(g):null,
      el('div',{class:'row end'},
        (g.soldAuto!=null)?[fld('Auto: DICE, See Tickets, Big Cartel',el('input',{class:'in tk',type:'number',id:'auto-'+g.id,readonly:true,value:g.soldAuto})),fld('Other sellers',el('input',{class:'in tk',type:'number',inputmode:'numeric',min:'0',id:'oth-'+g.id,placeholder:'0',value:g.soldOther==null?'':g.soldOther,oninput:liveTix(function(x,v){x.soldOther=v===''?0:Math.max(0,Number(v));x.sold=(Number(x.soldAuto)||0)+x.soldOther})}))]:fld('Sold',el('input',{class:'in tk',type:'number',inputmode:'numeric',min:'0',id:'sold-'+g.id,placeholder:'Not on sale',value:g.sold==null?'':g.sold,oninput:liveTix(function(x,v){x.sold=v===''?null:Math.max(0,Number(v))})})),
        fld('Capacity',el('input',{class:'in tk',type:'number',inputmode:'numeric',min:'0',id:'cap-'+g.id,placeholder:'Capacity',value:g.capacity==null?'':g.capacity,oninput:liveTix(function(x,v){x.capacity=v===''?null:Math.max(0,Number(v))})})),
        (vc!=null&&vc!==g.capacity)?el('button',{class:'btn ghost',type:'button',onclick:function(){change(g,function(x){x.capacity=vc})}},'Use venue capacity ('+vc+')'):null),
      el('div',{class:'lbl'},g.soldAuto!=null?'The auto figure updates every weekday morning. Add tickets sold by other promoters or box offices under Other sellers.':'Leave Sold empty until tickets go on sale.'));

    var lineup=el('div',{class:'sec'},
      el('h3',null,el('span',null,'Lineup'),el('span',null,a.length+' acts')),
      a.length?a.map(function(b,i){return actRow(g,b,i)}):el('div',{class:'empty'},'No acts added yet.'),
      addActForm(g));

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

    return el('div',{class:'body'},el('div',{class:'sec'},doneBtn()),show,tix,lineup,deposits(g,true),guests,notes,el('div',{class:'sec'},doneBtn()),del);
  }

  function actRow(g,b,i){
    return el('div',{class:'act'},
      el('div',{class:'row nowrap'},
        el('input',{class:'in name',id:'an-'+g.id+'-'+b.id,'aria-label':'Act name',value:b.name,oninput:function(e){change(g,function(){b.name=e.target.value},false)}}),
        el('button',{class:'chip '+(b.confirmed?'ok':'warn'),onclick:function(){change(g,function(){b.confirmed=!b.confirmed})}},b.confirmed?'Confirmed':'Unconfirmed'),
        el('button',{class:'x','aria-label':'Remove '+b.name,onclick:function(){change(g,function(x){x.bands.splice(i,1)})}},'×')));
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
      var g={id:'g'+uid(),num:null,date:d.value,venue:v.value.trim(),venueConfirmed:false,gigConfirmed:false,bands:[],guestlist:[],notes:'',capacity:VENUES[vkey(v.value)]||null,sold:null};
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
  function owed(){
    var out=[];
    gigs.forEach(function(g){dueActs(g).forEach(function(b){out.push({g:g,b:b})})});
    return out.sort(function(x,y){return (x.b.depDate||'9999').localeCompare(y.b.depDate||'9999')});
  }
  function tabs(){
    var n=todos.filter(function(t){return !t.done}).length+owed().length;
    function tab(key,label,count){return el('button',{class:'tab',role:'tab','aria-selected':String(view===key),onclick:function(){setView(key)}},label,count?el('span',{class:'ct'},count):null)}
    var na=gigs.filter(isArch).length;
    return el('div',{class:'tabs'},el('div',{role:'tablist'},tab('shows','Shows'),tab('todo','To-do',n||null),tab('archive','Archive',na||null)),
      el('button',{class:'gear',type:'button','aria-label':'Settings',onclick:function(){document.getElementById('openSet').click()}},'\u2699\ufe0e'));
  }
  function todoView(){
    var today=isoToday();
    var open_=todos.filter(function(t){return !t.done}).sort(function(a,b){
      var ad=a.due||'9999',bd2=b.due||'9999';
      return ad<bd2?-1:(ad>bd2?1:(a.created||0)-(b.created||0));
    });
    var done=todos.filter(function(t){return t.done}).sort(function(a,b){return (b.doneAt||0)-(a.doneAt||0)});
    var deps=owed();
    var over=open_.filter(function(t){return t.due&&t.due<today}).length+deps.filter(function(d){return d.b.depDate&&d.b.depDate<today}).length;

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

    function depTask(d){
      var late=isLate(d.b.depDate);
      return el('li',{class:'todo'},
        el('input',{type:'checkbox','aria-label':'Deposit paid: '+d.b.name,onchange:function(){change(d.g,function(){d.b.deposit='paid'})}}),
        el('div',{class:'tbody'},el('div',{class:'tx'},'Deposit: '+d.b.name),el('div',{class:'meta'},
          d.b.depDate?el('span',{class:'badge '+(late?'bad':'')},(late?'Overdue · ':'')+shortDate(d.b.depDate)):null,
          el('button',{class:'chip',type:'button',onclick:function(){goShow(d.g.id)}},gigLabel(d.g)))),
        d.b.depDate?el('a',{class:'cal',href:calUrl(d.g,d.b),target:'_blank',rel:'noopener'},'Add to calendar'):el('span'));
    }
    var out=[form,deps.length?el('ul',{class:'todos'},deps.map(depTask)):null,el('div',{class:'tsum'},(open_.length+deps.length)+' open'+(over?' · '+over+' overdue':'')+' · '+done.length+' done')];
    if(!todos.length&&!deps.length)out.push(el('p',{class:'note'},'No tasks yet. Type one above and press Add task. Link it to a show if it belongs to a gig.'));
    else out.push(open_.length?el('ul',{class:'todos'},open_.map(row)):(deps.length?null:el('p',{class:'note'},'Nothing left to do.')));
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
    return out.filter(Boolean);
  }

  // Anything typed in the old Photographers box moves into Notes.
  function tidy(){
    gigs.forEach(function(g){
      if(!g.photographers)return;
      g.notes=(g.notes?g.notes+'\n':'')+'Photographers: '+g.photographers;
      g.photographers='';save(g,0);
    });
  }
  function fit(){
    app.querySelectorAll('.act1').forEach(function(h){
      var s=33;h.style.whiteSpace='nowrap';h.style.fontSize=s+'px';
      while(h.scrollWidth>h.clientWidth&&s>18)h.style.fontSize=(--s)+'px';
      if(h.scrollWidth>h.clientWidth)h.style.whiteSpace='normal';
    });
  }
  window.addEventListener('resize',fit);
  window.addEventListener('mn-font',fit);
  if(document.fonts){document.fonts.ready.then(fit);document.fonts.addEventListener('loadingdone',fit)}

  function render(){
    draw();fit();
  }
  function draw(){
    pendingRender=false;
    if(db&&loaded){tidy();renumber()}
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
    if(list.length)items.push(filters(list));
    items.push(vis.length?el('div',{class:'list'},vis.map(card)):el('p',{class:'note'},list.length?'No shows match this filter.':'No shows yet. Add your first show below, or restore a backup in Settings.'));
    items.push(addPanel());
    var stamp=updated();if(stamp)items.push(stamp);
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
