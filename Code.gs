// 服薬ノート・設定はスクリプトプロパティで管理
const SHEET_NAME = 'db'; // スプレッドシートのタブ名
const LIFF_URL = 'https://liff.line.me/'+props_().getProperty('LIFF_ID');

// 服薬ノート v11・日本時間
function props_(){return PropertiesService.getScriptProperties()}
function locked_(fn){
  const lock=LockService.getScriptLock();lock.waitLock(15000);
  try{return fn()}finally{try{SpreadsheetApp.flush()}finally{lock.releaseLock()}}
}
function shift_(d,n){return new Date(Date.parse(d+'T00:00:00Z')+86400000*n).toISOString().slice(0,10)}
function valid_(d){return typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&shift_(d,0)===d}
function taken_(s){return s==='taken'||s==='taken_bleed'}
function rest_(s){return s==='resting'||s==='resting_bleed'}
function bleed_(s){return !!s&&s.endsWith('bleed')}
function marked_(s){return taken_(s)||rest_(s)}
function count_(m,d,test){let n=0;while(test(m[d])){n++;d=shift_(d,-1)}return n}
function doses_(m,d){
  let n=0;
  for(const k of Object.keys(m).sort().reverse()){
    if(k>d)continue;
    if(rest_(m[k]))break;
    if(taken_(m[k]))n++;
  }
  return n;
}
function sheet_(){
  const book=SpreadsheetApp.openById(props_().getProperty('SHEET_ID'));
  const sheet=book.getSheetByName(SHEET_NAME);
  if(!sheet||sheet.getLastRow()<1)throw Error('db 見出しを確認');
  return sheet;
}
function db_(){
  const sheet=sheet_(), rows=sheet.getRange(1,1,sheet.getLastRow(),3).getValues(),m={},idx={};
  rows.slice(1).forEach(([v,s],i)=>{
    if(!v&&!s)return;
    const d=v instanceof Date?formatDate(v):String(v).replaceAll('/','-');
    if(!valid_(d)||(idx[d]&&(m[d]||'')!==s)||(s&&!marked_(s)&&s!=='bleed'))throw Error('db 日付、重複または状態を確認 行'+(i+2));
    (idx[d]||(idx[d]=[])).push(i+2);if(s)m[d]=s;
  });
  function save(changes){
    const add=[];
    for(const [d,s] of Object.entries(changes)){
      if(!valid_(d)||!(s===null||marked_(s)||s==='bleed'))throw Error('入力不正');
      if((m[d]||null)===s)continue;
      if(idx[d])for(const row of idx[d])sheet.getRange(row,2,1,2).setValues([[s||'',new Date()]]);
      else if(s){idx[d]=[rows.length+add.length+1];add.push([d,s,new Date()])}
      if(s)m[d]=s;else delete m[d];
    }
    if(add.length)sheet.getRange(rows.length+1,1,add.length,3).setValues(add);
  }
  return {m,save};
}
function withBleed_(m,d,s){return s+(bleed_(m[d])?'_bleed':'')}
function fillRest_(db,d,plan){
  const m=db.m,y=shift_(d,-1);
  if(marked_(m[d]))return;
  const r=count_(m,y,rest_);
  if(count_(m,y,taken_)===120||(r>0&&r<4)||(r>=4&&plan===d))db.save({[d]:withBleed_(m,d,'resting')});
}
function text_(text){return {type:'text',text}}
function ask_(q,a,b){return {q,a,b}}
function prompt_(m,d,am){
  const y=shift_(d,-1),z=shift_(d,-2),r=count_(m,d,rest_),prior=count_(m,y,rest_);
  const last=Object.keys(m).filter(k=>k<=y&&marked_(m[k])).sort().pop(),n=doses_(m,y);
  if(!marked_(m[y])&&(last||m[y])&&!rest_(m[d])){
    if(last!==z)return text_('未入力の日があります。'+(last?'最終記録 '+last+'（'+(rest_(m[last])?'休薬'+count_(m,last,rest_):'服薬'+n)+'日目）。':'')+'カレンダーで実績を確認してください。\n'+LIFF_URL);
    return ask_((rest_(m[z])?'休薬後です。':'服薬'+n+'日目まで記録済み。')+y+' が未入力です。昨日から休薬していますか？「いいえ」は昨日服薬済みの場合だけ選択。不明なら回答せず処方医・薬剤師に確認してください。',['はい（休薬中）','rest'],['いいえ（昨日服薬済）','fix']);
  }
  if(am)return null;
  if(r>=4)return ask_('休薬'+r+'日目です。明日から服薬を再開しますか？通常の休薬は4日間です。再開しない場合は処方医・薬剤師に確認してください。',['再開する','resume'],['再開しない','extend']);
  if(r)return text_('🍊 '+d+' は休薬'+r+'日目です（全4日間）。\n'+LIFF_URL);
  if(taken_(m[d]))return null;
  if(n>=120&&!prior)return text_('服薬記録が120日以上あります。未入力日と休薬記録を確認してください。\n'+LIFF_URL);
  const info=prior>=4?'休薬'+prior+'日間の後です。':n>=24&&count_(m,y,bleed_)>=3?'出血が3日以上続いています。処方医の指示を確認してください。':'';
  return ask_(info+'本日（'+d+'、服薬'+(n+1)+'日目）の服薬はお済みですか？',['はい（服薬済）','take'],['いいえ','skip']);
}
function answer_(db,d,action){
  const m=db.m,y=shift_(d,-1),next=shift_(d,1);
  if(action==='take'){
    db.save({[d]:withBleed_(m,d,'taken')});
    return [text_(d+' の服薬を記録しました（'+doses_(m,d)+'日目）。\n'+LIFF_URL)];
  }
  if(action==='skip')return [text_('未入力のままにしました。服薬後に記録してください。\n'+LIFF_URL)];
  if(action==='resume'||action==='extend'){
    if(marked_(m[next]))return [text_('明日の記録がすでにあります。確認してください。\n'+LIFF_URL)];
    props_().setProperty('extendOn',action==='extend'?next:'');
    return [text_(action==='resume'?'明日は服薬1日目として確認します。まだ服薬済みにはしていません。':'明日は休薬'+(count_(m,d,rest_)+1)+'日目として再確認します。通常の休薬は4日間です。延長については処方医・薬剤師に確認してください。')];
  }
  if(action==='rest'&&rest_(m[shift_(d,-2)])){
    db.save({[y]:withBleed_(m,y,'resting')});
    return [text_('昨日も休薬として記録しました。通常の休薬は4日間です。再開について処方医・薬剤師に確認してください。'),prompt_(m,d,false)].filter(Boolean);
  }
  if(action==='rest'){
    if([0,1,2].some(i=>taken_(m[shift_(d,i)])))return [text_('服薬済みの記録と重なるため変更していません。確認してください。\n'+LIFF_URL)];
    db.save({[y]:withBleed_(m,y,'resting'),[d]:withBleed_(m,d,'resting')});
    return [text_('昨日を休薬1日目、本日を休薬2日目として登録しました。3・4日目は当日に反映します。\n'+LIFF_URL)];
  }
  if(action==='fix'){
    db.save({[y]:withBleed_(m,y,'taken')});fillRest_(db,d,null);
    return [text_(y+' を服薬済みにしました。'),prompt_(m,d,false)].filter(Boolean);
  }
  throw Error('ボタン不正');
}
function render_(msg,d){
  if(!msg.q)return msg;
  const key=Utilities.getUuid();
  props_().setProperty('question',JSON.stringify({d,key,msg}));
  return {type:'template',altText:msg.q,template:{type:'confirm',text:msg.q,actions:[msg.a,msg.b].map(([label],i)=>({type:'postback',label,data:key+':'+i}))}};
}
function line_(path,body){
  const res=UrlFetchApp.fetch('https://api.line.me/v2/bot/message/'+path,{method:'post',contentType:'application/json',headers:{Authorization:'Bearer '+props_().getProperty('LINE_ACCESS_TOKEN')},payload:JSON.stringify(body),muteHttpExceptions:true});
  if(res.getResponseCode()!==200)throw Error('LINE '+path+' HTTP '+res.getResponseCode());
}
// 毎分起動。対象外の時間帯にはシートやプロパティにアクセスしない。
function slot_(now){
  const t=Utilities.formatDate(now,'Asia/Tokyo','HHmm');
  if(t>='0700'&&t<'0710')return 'lastMorning';
  if(t>='2100'&&t<'2110')return 'lastNight';
  return '';
}
function reminderTick(){
  const key=slot_(new Date());
  if(!key)return;
  locked_(()=>{
    if(slot_(new Date())!==key)return;
    const d=getTodayStr(),p=props_(),am=key==='lastMorning';
    const to=p.getProperty('LINE_USER_ID');
    if(!to||fingerprint_(to)!==p.getProperty('OWNER_HASH')||p.getProperty(key)===d)return;
    const db=db_();fillRest_(db,d,p.getProperty('extendOn'));
    const msg=prompt_(db.m,d,am);
    const pending='retry_'+key;
    if(!msg){p.setProperty(key,d);p.deleteProperty(pending);return}
    let job=JSON.parse(p.getProperty(pending)||'null');
    if(!job||job.day!==d){
      job={day:d,id:Utilities.getUuid(),body:{to,messages:[render_(msg,d)]},original:msg};
      p.setProperty(pending,JSON.stringify(job));
    }
    if(JSON.stringify(job.original)!==JSON.stringify(msg)){
      p.deleteProperty(pending);p.setProperty(key,d);return;
    }
    if(job.body.to!==to)return;
    const res=UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push',{
      method:'post',contentType:'application/json',muteHttpExceptions:true,
      headers:{Authorization:'Bearer '+props_().getProperty('LINE_ACCESS_TOKEN'),'X-Line-Retry-Key':job.id},payload:JSON.stringify(job.body)
    });
    const code=res.getResponseCode();
    if(code===200||code===409||(code>=400&&code<500)){
      p.setProperty(key,d);p.deleteProperty(pending);
    }
    if(code!==200&&code!==409)throw Error('LINE push HTTP '+code);
  });
}
function verifyClock(){
  const cases={'06:59':'','07:00':'lastMorning','07:01':'lastMorning','07:09':'lastMorning','07:10':'','20:59':'','21:00':'lastNight','21:09':'lastNight','21:10':'','23:00':''};
  for(const [t,want] of Object.entries(cases)){
    if(slot_(new Date('2030-01-01T'+t+':00+09:00'))!==want)throw Error(t);
  }
  console.log('Clock PASS 10');
}
function postback_(event){
  if(!event.source?.userId||event.source.userId!==props_().getProperty('LINE_USER_ID')||fingerprint_(event.source.userId)!==props_().getProperty('OWNER_HASH'))return;
  if(event.type!=='postback'||event.source?.type!=='user')return;
  locked_(()=>{
    const p=props_(),d=getTodayStr(),saved=JSON.parse(p.getProperty('question')||'null');
    if(!saved||saved.d!==d||![saved.key+':0',saved.key+':1'].includes(event.postback.data))return;
    const db=db_(),q=prompt_(db.m,d,false);
    p.deleteProperty('question');
    const out=JSON.stringify(q)===JSON.stringify(saved.msg)?answer_(db,d,event.postback.data.endsWith(':0')?q.a[1]:q.b[1]):[text_('記録が変更されたため更新していません。\n'+LIFF_URL)];
    SpreadsheetApp.flush();line_('reply',{replyToken:event.replyToken,messages:out.map(x=>render_(x,d))});
  });
}
function json_(obj){return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON)}
function fingerprint_(user){
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,'owner-v1:'+user,Utilities.Charset.UTF_8).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
}
function identify_(body){
  const channel=LIFF_URL.split('/').pop().split('-')[0];
  try{
    if(typeof body.idToken==='string'&&body.idToken){
      const r=UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify',{method:'post',payload:{id_token:body.idToken,client_id:channel},muteHttpExceptions:true});
      if(r.getResponseCode()===200){const v=JSON.parse(r.getContentText());if(v.aud===channel&&v.iss==='https://access.line.me'&&v.exp>Date.now()/1000)return v.sub}
    }
    const token=body.accessToken;
    if(!token||typeof token!=='string'||token.length>1500)return null;
    const r=UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify?access_token='+encodeURIComponent(token),{muteHttpExceptions:true});
    if(r.getResponseCode()!==200)return null;
    const v=JSON.parse(r.getContentText());
    if(v.client_id!==channel||!(v.expires_in>0)||!String(v.scope).split(' ').includes('profile'))return null;
    const profile=UrlFetchApp.fetch('https://api.line.me/v2/profile',{headers:{Authorization:'Bearer '+token},muteHttpExceptions:true});
    if(profile.getResponseCode()===200)return JSON.parse(profile.getContentText()).userId;
  }catch(err){return null}
  return null;
}
function authorize_(body){
  const id=identify_(body);
  if(!/^U[a-f0-9]{32}$/i.test(id||''))return {success:false,error:'login'};
  const hash=fingerprint_(id),owner=props_().getProperty('OWNER_HASH');
  if(owner)return hash===owner?null:{success:false,error:'forbidden'};
  if(id!==props_().getProperty('LINE_USER_ID'))return {success:false,error:'forbidden'};
  const code=hash.slice(0,16).toUpperCase();
  CacheService.getScriptCache().put('pending_'+code,hash,21600);
  return {success:false,error:'pending',code};
}
// 管理者がスクリプトプロパティへ本人から受け取った照合番号を入力後、実行。
function approveOwner(){
  const p=props_();
  approveOwner_((p.getProperty('APPROVAL_CODE')||'').trim().toUpperCase());
  p.deleteProperty('APPROVAL_CODE');
}
function approveOwner_(code){
  if(!/^[0-9A-F]{16}$/.test(code))throw Error('確認番号を確認');
  locked_(()=>{
    const cache=CacheService.getScriptCache(),hash=cache.get('pending_'+code),p=props_();
    if(!hash||hash.slice(0,16).toUpperCase()!==code||p.getProperty('OWNER_HASH'))throw Error('期限切れまたは登録済み');
    p.setProperty('OWNER_HASH',hash);cache.remove('pending_'+code);
    console.log('Owner approved');
  });
}
function doGet(){return json_({success:false,error:'login'})}
function verifyAccess(){
  const p=props_();if(!p.getProperty('LINE_ACCESS_TOKEN'))throw Error('設定なし');
  const checks=[doGet(),...['getRecords','saveRecord','saveBatchRecords'].map(action=>doPost({postData:{contents:JSON.stringify({action})}}))];
  for(const result of checks){const data=JSON.parse(result.getContent());if(data.error!=='login'||data.records||data.success!==false)throw Error('denial failed')}
  if(fingerprint_('test').length!==64)throw Error('hash');
  console.log('Access PASS 4');
}
function records_(){
  return locked_(()=>{
    const {m}=db_(), records={};
    for(const [d,s] of Object.entries(m))records[d]=s==='bleed'||s==='resting_bleed'?{medication:rest_(s)?'resting':null,bleeding:true}:s;
    return json_({success:true,records});
  });
}
function status_(item){
  const {medication:a,bleeding:b,status:s}=item;
  if(a===undefined&&(s===null||marked_(s)||s==='bleed'))return s;
  if(![null,'taken','resting'].includes(a)||typeof b!=='boolean')throw Error('不正な状態');
  return a?(a+(b?'_bleed':'')):(b?'bleed':null);
}
function doPost(e){
  const body=JSON.parse(e.postData.contents);
  if(Array.isArray(body.events)){
    // 署名検証済みの中継サーバーからのリクエストのみ受理。
    const secret=props_().getProperty('RELAY_SECRET');
    if(!secret||secret.length<32||body.relaySecret!==secret)return json_({success:false,error:'forbidden'});
    body.events.forEach(postback_);return ContentService.createTextOutput('OK')}
  const denial=authorize_(body);
  if(denial)return json_(denial);
  if(body.action==='getRecords')return records_();
  return locked_(()=>{
    const items=body.action==='saveRecord'?[body]:body.action==='saveBatchRecords'?body.recordsArray:null;
    if(!Array.isArray(items)||!items.length||items.length>366)return json_({success:false});
    const changes={};
    for(const x of items){if(!valid_(x.date)||x.date in changes)return json_({success:false});changes[x.date]=status_(x)}
    db_().save(changes);return json_({success:true,ok:true,status:'success'});
  });
}
function verifyReminderLogic(){
  const m={},db={m,save:x=>Object.assign(m,x)},d='2030-04-30';
  function check(b){if(!b)throw Error('test failed')}
  for(let i=0;i<120;i++)m[shift_(d,-i)]='taken';
  for(let i=1;i<=4;i++){
    const day=shift_(d,i);fillRest_(db,day,null);check(count_(m,day,rest_)===i);check(!prompt_(m,day,true));
    const q=prompt_(m,day,false);check((q.q||q.text).includes('休薬'+i+'日目'));
  }
  const next=shift_(d,5);check(prompt_(m,next,false).q.includes('服薬1日目'));fillRest_(db,next,next);check(prompt_(m,next,false).q.includes('休薬5日目'));
  m[shift_(d,6)]='taken';check(prompt_(m,shift_(d,8),true).a[1]==='rest');
  check(answer_(db,shift_(d,8),'fix')[1].q.includes('服薬3日目'));
  answer_(db,shift_(d,9),'rest');check(count_(m,shift_(d,9),rest_)===2);
  console.log('PASS');
}
function formatDate(date) {
  return Utilities.formatDate(date, "JST", "yyyy-MM-dd");
}

function getTodayStr() {
  return formatDate(new Date());
}
