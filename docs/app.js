// JadwalPintarHaikel — Update 3.5: Jarak nama dan NIP lebih rapat
    // =========================================================================
    // KONSTANTA & HELPER DASAR
    // =========================================================================
    let IS_ADMIN = false;
    const DAYS_LIST = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const SUBJECT_COLORS = [
      '#2563eb', '#059669', '#d97706', '#7c3aed', '#dc2626',
      '#0891b2', '#be185d', '#4f46e5', '#65a30d', '#ea580c',
      '#0d9488', '#9333ea', '#0284c7', '#b45309', '#475569'
    ];

    let currentTab = 'tab1';
    let currentSubTab = 'classes';
    let viewMode = 'teacherMaster'; // 'class' | 'teacher' | 'master' | 'teacherMaster'
    let selectedClassId = null;
    let selectedTeacherId = null;
    let selectedMasterDay = 'Senin';
    let selectedTeacherMasterDay = 'ALL';
    let filterAssignClassId = 'ALL';
    let editorSelectedSlot = null; // { day, jp }
    let showQuickKopPanel = false;

    let activeWorker = null;
    let workerRunning = false;
    let workerAbortFlag = false;
    let solverProgress = { phase: '', iter: 0, maxIter: 0, hard: 0, soft: 0, score: 0, status: 'idle', message: '' };

    function uid(prefix = 'id') {
      return prefix + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
    }

    function escapeHtml(str) {
      if (str === null || str === undefined) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function parseMinutes(hhmm) {
      const [h, m] = (hhmm || '07:00').split(':').map(Number);
      return (isNaN(h) ? 7 : h) * 60 + (isNaN(m) ? 0 : m);
    }

    function formatMinutes(totalMin) {
      const h = Math.floor(totalMin / 60) % 24;
      const m = totalMin % 60;
      return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    }

    function getActiveDays() {
      return state.days.filter(d => d.active);
    }

    function getDayConfig(dayName) {
      return state.days.find(d => d.name === dayName) || { name: dayName, active: false, jp: 0 };
    }

    function getMaxJP() {
      const active = getActiveDays();
      return active.length ? Math.max(...active.map(d => d.jp)) : 0;
    }

    function isSlotLocked(dayName, jp) {
      return state.lockedSlots.find(s => s.day === dayName && Number(s.jp) === Number(jp)) || null;
    }

    function getDayTimeline(dayName){
      const cfg=getDayConfig(dayName), dur=Math.max(20,Math.min(60,Number(state.school.jpDuration)||40));
      const start=parseMinutes(state.school.startTime), slots={}, byJP={}, errors=[], warnings=[];
      let cursor=start;
      let list=state.breaks.filter(b=>!b.days||b.days==='ALL'||b.days===dayName||(b.days==='NON_JUMAT'&&dayName!=='Jumat')||(b.days==='NON_SENIN'&&dayName!=='Senin')).map(b=>({...b,afterJP:Number(b.afterJP),duration:Math.max(1,Number(b.duration)||15)})).sort((a,b)=>a.afterJP-b.afterJP);
      if(specialOn()&&['Senin','Jumat'].includes(dayName)){
        const rank=dayName==='Senin'?0:1,target=dayName==='Senin'?630:735,duration=dayName==='Senin'?15:45;
        if(rank===1&&!list.length){errors.push('Jumat: atur istirahat pertama sebelum istirahat kedua.');}
        else {
          const prior=list.slice(0,rank),later=list.slice(rank+1),old=list[rank];
          const priorDuration=prior.reduce((s,b)=>s+b.duration,0);
          const afterJP=Math.min(Number(cfg.jp),Math.floor((target-start-priorDuration)/dur));
          if(afterJP<1||prior.some(b=>b.afterJP>afterJP)||later.some(b=>b.afterJP<afterJP)){
            errors.push(dayName+': jam istirahat khusus bertabrakan dengan pengaturan JP/istirahat lain. Sesuaikan jam mulai, durasi JP atau posisi istirahat lain.');
          }else{
            list=[...prior,{...old,id:old?.id||'special-'+dayName,label:old?.label||(rank?'ISTIRAHAT 2':'ISTIRAHAT 1'),afterJP,duration,fixedStart:target},...later];
            if(afterJP===Number(cfg.jp))warnings.push(dayName+': istirahat khusus terletak setelah JP terakhir. Periksa apakah jumlah JP hari ini sesuai.');
          }
        }
      }
      for(let jp=1;jp<=Number(cfg.jp);jp++){
        const s=formatMinutes(cursor);cursor+=dur;slots[jp]={start:s,end:formatMinutes(cursor),label:s+'–'+formatMinutes(cursor)};
        const rows=[];
        for(const b of list.filter(b=>b.afterJP===jp)){
          if(b.fixedStart!==undefined){
            if(cursor>b.fixedStart)errors.push(dayName+': istirahat khusus tidak dapat dimulai tepat '+formatMinutes(b.fixedStart)+'.');
            if(cursor<b.fixedStart){
              const idle=b.fixedStart-cursor;
              rows.push({label:'JEDA TRANSISI',duration:idle,start:formatMinutes(cursor),end:formatMinutes(b.fixedStart),afterJP:jp});
              warnings.push(dayName+': jeda transisi '+idle+' menit sebelum istirahat khusus agar durasi JP tetap.');
              cursor=b.fixedStart;
            }
          }
          const bs=formatMinutes(cursor);cursor+=b.duration;rows.push({...b,start:bs,end:formatMinutes(cursor)});
        }
        byJP[jp]=rows;
      }
      return {slots,byJP,errors,warnings};
    }
    function getBreakAfterJP(jp,dayName=null){
      if(dayName)return getDayTimeline(dayName).byJP[jp]||[];
      const days=getActiveDays(),group=new Map();
      for(const d of days)for(const b of getDayTimeline(d.name).byJP[jp]||[]){
        const k=JSON.stringify([b.label,b.start,b.end,b.duration]);if(!group.has(k))group.set(k,{...b,dayNames:[]});group.get(k).dayNames.push(d.name);
      }
      return [...group.values()].map(b=>({...b,label:(b.dayNames.length===days.length?'':b.dayNames.join(', ')+': ')+b.label+' '+b.start+'–'+b.end}));
    }
    function getTimeSlotsForDay(dayName){return getDayTimeline(dayName).slots;}
    function weeklyTimeLabel(jp,days){
      const group=new Map();
      for(const d of days){const label=getTimeSlotsForDay(d.name)[jp]?.label;if(!label)continue;if(!group.has(label))group.set(label,[]);group.get(label).push(d.name);}
      const times=group.size<=1?escapeHtml([...group.keys()][0]||''):[...group.entries()].map(([time,names])=>'<div>'+escapeHtml(names.map(n=>n.slice(0,3)).join('/')+' '+time)+'</div>').join('');
      // In the weekly grid, a break on one day must not visually split a lesson on another.
      // Show day-specific breaks in the time column instead; daily master keeps full break rows.
      const notes=specialOn()?getBreakAfterJP(jp).map(b=>'<div style="white-space:normal;color:#92400e;font-size:9px;margin-top:2px;">'+escapeHtml(b.label)+'</div>').join(''):'';
      return times+notes;
    }

    // Paket aturan sekolah (opt-in admin; tidak mengubah data ampuan).
    const SPECIAL_OFF = {MR:['Jumat'],RF:['Senin'],SG:['Jumat'],RN:['Rabu'],MD:['Selasa']};
    const EXTRA_OFF={SU:['Senin','Rabu','Kamis','Sabtu'],DD:['Selasa','Rabu','Jumat','Sabtu'],HK:['Jumat']};
    const EXTRA_CLASS={SU:'XITSM',DDXI:'XITSM',DDXII:'XIITSM',HK:'XIITKJ'};
    const EXTRA_DD_JP={Senin:10,Kamis:8};
    function extraOn(){return specialOn()&&state.schoolPolicy?.additionalRules===true;}
    function fairnessMinDays(t){const n=Number(state.rules.minTeacherDays)||4,code=normalizedCode(t?.code);return extraOn()&&code==='SU'?Math.min(n,2):extraOn()&&code==='DD'?Math.min(n,2):n;}
    function classCode(id){return normalizedCode(state.classes.find(c=>c.id===id)?.name);}
    function specialClassAllowed(tid,cid,day){
      if(!extraOn()||normalizedCode(state.teachers.find(t=>t.id===tid)?.code)!=='DD')return true;
      return day==='Senin'?[EXTRA_CLASS.DDXI,EXTRA_CLASS.DDXII].includes(classCode(cid)):day==='Kamis'&&classCode(cid)===EXTRA_CLASS.DDXII;
    }
    function sessionDayLimit(tid,cid,day){
      if(!state.rules.noSameTeacherSameClassSameDay)return Infinity;
      const code=normalizedCode(state.teachers.find(t=>t.id===tid)?.code),cls=classCode(cid);
      if(specialOn()&&DOUBLE_CLASS_CODES[code]===cls)return 2;
      if(!extraOn())return 1;
      return (code==='SU'&&cls===EXTRA_CLASS.SU&&['Selasa','Jumat'].includes(day))||(code==='DD'&&cls===EXTRA_CLASS.DDXII&&day==='Kamis')?2:1;
    }
    const SPECIAL_DUTY = {Senin:['AM','RN'],Selasa:['RF','MT'],Rabu:['MD','MA'],Kamis:['RY','NV'],Jumat:['DT','EM']};
    const FREE_DAY_CODES=['NV','RZ','ND'];
    const MORNING_MTK_CODES=['AM','DA'];
    const NV_MORNING_DAYS=['Senin','Jumat'];
    const NV_OFF_CHOICES=['Selasa','Rabu'];
    const SHORT_MONDAY_CODES=['HK','RZ'];
    const SHORT_MONDAY_SLOTS=[2,3,4,5,6,7];
    // Batas jumlah JP harian; hari yang tidak tercantum mengikuti aturan sebelumnya.
    const SHORT_DAY_CAPS={
      HK:{Senin:6,Selasa:8,Rabu:9,Kamis:9},
      MA:{Senin:9,Selasa:9,Rabu:4,Kamis:9,Jumat:7},
      ND:{Senin:9,Selasa:9,Kamis:9,Jumat:7},
      NV:{Senin:7,Selasa:8,Rabu:8,Kamis:4,Jumat:5},
      RZ:{Senin:6,Selasa:9,Rabu:9,Jumat:6},
      SE:{Senin:9,Selasa:9,Rabu:9,Kamis:9,Jumat:7}
    };
    const DOUBLE_CLASS_CODES={HK:'XIITKJ',MA:'XIDKV',ND:'XIAPHP',RZ:'XIIAPHP'};
    // Pertahankan window yang terbukti layak sehingga HK pulang lebih cepat,
    // NV datang lebih siang pada Selasa, serta RZ selesai sebelum sore Jumat.
    const SHORT_WINDOWS={HK:{Selasa:[1,2,3,4,5,6,7,8]},NV:{Selasa:[3,4,5,6,7,8,9,10],Rabu:[3,4,5,6,7,8,9,10]},RZ:{Jumat:[2,3,4,5,6,7]}};
    // NV: pengecualian 2 JP sesudah Zuhur pada Senin, Jumat tetap sebelum Zuhur.
    function nvSlotAllowed(day,jp){
      return day==='Senin'?jp<=8:morningMtkSlotAllowed(day,jp);
    }
    function isMTK(s){return !!s&&(['MTK','MATEMATIKA'].includes(normalizedCode(s.code))||/^MATEMATIKA(?:\b|$)/i.test(String(s.name||'').trim()));}
    function morningMtkSlotAllowed(day,jp){
      const slot=getDayTimeline(day).slots[jp];
      return !!slot&&parseMinutes(slot.end)<=12*60+15;
    }
    function isMorningRestricted(tid,sid){
      return specialOn()&&MORNING_MTK_CODES.includes(normalizedCode(state.teachers.find(t=>t.id===tid)?.code))&&isMTK(state.subjects.find(s=>s.id===sid));
    }
    function specialOn(){return state.schoolPolicy?.enabled===true;}
    function normalizedCode(s){return String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');}
    function isIPAS(s){return !!s && (normalizedCode(s.code)==='IPAS'||/^(IPAS|ILMU PENGETAHUAN ALAM DAN SOSIAL)(\b|$)/i.test(String(s.name||'').trim()));}
    function isPKN(s){return !!s && (['PKN','PPKN','PENDIDIKANPANCASILA'].includes(normalizedCode(s.code))||/^(PKN|PPKN|PENDIDIKAN PANCASILA|PENDIDIKAN KEWARGANEGARAAN)(\b|$)/i.test(String(s.name||'').trim()));}
    function isXII(c){return /^(XII|12)(?:$|[^A-Z0-9])/i.test(String(c?.grade||'').trim())||/^(XII|12)(?:$|[^A-Z0-9])/i.test(String(c?.name||'').trim());}
    function getSpecialSpec(){
      const errors=[];
      if(!specialOn())return {enabled:false,errors};
      const map={};
      for(const code of new Set([...Object.keys(SPECIAL_OFF),...Object.values(SPECIAL_DUTY).flat(),...FREE_DAY_CODES,...MORNING_MTK_CODES,...SHORT_MONDAY_CODES,...Object.keys(SHORT_DAY_CAPS),...(extraOn()?Object.keys(EXTRA_OFF):[])])){
        const matches=state.teachers.filter(t=>normalizedCode(t.code)===code);
        if(matches.length!==1)errors.push('Kode guru '+code+(matches.length?' ganda.':' belum ditemukan.'));
        else map[code]=matches[0].id;
      }
      const ipas=state.subjects.filter(isIPAS).map(s=>s.id),pkn=state.subjects.filter(isPKN).map(s=>s.id);
      const xii=state.classes.filter(isXII).map(c=>c.id);
      if(!ipas.length)errors.push('Mapel IPAS belum ditemukan (kode/nama IPAS).');
      if(!pkn.length)errors.push('Mapel PKN/PPKn/Pendidikan Pancasila belum ditemukan.');
      if(!xii.length)errors.push('Kelas XII belum ditemukan.');
      const off={};
      for(const [code,days] of Object.entries(SPECIAL_OFF))if(map[code])off[map[code]]=days.slice();
      if(extraOn())for(const [code,days] of Object.entries(EXTRA_OFF))if(map[code])off[map[code]]=days.slice();
      if(map.MR&&state.schoolPolicy.mrOnlyThursday)off[map.MR]=DAYS_LIST.filter(d=>d!=='Kamis');
      const duty={};
      for(const [day,codes] of Object.entries(SPECIAL_DUTY))if(getDayConfig(day).active)duty[day]=codes.map(c=>map[c]).filter(Boolean);
      let extra=null;
      if(extraOn()){
        const find=(key)=>{const matches=state.classes.filter(c=>normalizedCode(c.name)===key);if(matches.length!==1)errors.push('Kelas '+key+' tidak ditemukan atau ganda untuk aturan tambahan.');return matches[0]?.id;};
        const xi=find(EXTRA_CLASS.DDXI),xiiTsm=find(EXTRA_CLASS.DDXII),xiiTkj=find(EXTRA_CLASS.HK);
        extra={su:map.SU,dd:map.DD,hk:map.HK,xi,xiiTsm,xiiTkj,ddJP:{...EXTRA_DD_JP}};
      }
      const mtk=state.subjects.filter(isMTK).map(s=>s.id);
      if(!mtk.length)errors.push('Mapel MTK/Matematika belum ditemukan.');
      const xiiAphp=state.classes.filter(c=>normalizedCode(c.name)==='XIIAPHP');
      if(xiiAphp.length!==1)errors.push('Kelas XII APHP belum ditemukan atau ganda.');
      const morningSlots={};
      for(const d of getActiveDays())morningSlots[d.name]=Array.from({length:d.jp},(_,i)=>i+1).filter(jp=>morningMtkSlotAllowed(d.name,jp));
      const shortDays={},doubleSessions={},nvSlots={},shortWindows={};
      for(const [code,windows] of Object.entries(SHORT_WINDOWS))if(map[code])shortWindows[map[code]]=windows;
      for(const [code,caps] of Object.entries(SHORT_DAY_CAPS))if(map[code])shortDays[map[code]]={...caps};
      for(const [code,cls] of Object.entries(DOUBLE_CLASS_CODES)){
        const matches=state.classes.filter(c=>normalizedCode(c.name)===cls);
        if(matches.length!==1)errors.push('Kelas '+cls+' tidak ditemukan atau ganda untuk aturan sesi.');
        else if(map[code])doubleSessions[map[code]]=matches[0].id;
      }
      for(const d of getActiveDays())nvSlots[d.name]=Array.from({length:d.jp},(_,i)=>i+1).filter(jp=>nvSlotAllowed(d.name,jp));
      return {enabled:true,errors,map,ipas,pkn,xii,mr:map.MR,off,duty,extra,shortDays,doubleSessions,nvSlots,shortWindows,
        freeTeachers:FREE_DAY_CODES.map(c=>map[c]).filter(Boolean),
        morning:{teachers:MORNING_MTK_CODES.map(c=>map[c]).filter(Boolean),subjects:mtk,slots:morningSlots},
        rz:map.RZ,xiiAphp:xiiAphp[0]?.id,nv:map.NV,nvMorningDays:NV_MORNING_DAYS.slice(),nvOffChoices:NV_OFF_CHOICES.slice(),
        shortMonday:{teachers:SHORT_MONDAY_CODES.map(c=>map[c]).filter(Boolean),slots:SHORT_MONDAY_SLOTS.slice()}};
    }
    function specialTeacherOff(t,day){
      if(!specialOn())return false;
      const code=normalizedCode(t?.code);
      return (SPECIAL_OFF[code]||[]).includes(day)||(extraOn()&&(EXTRA_OFF[code]||[]).includes(day))||(code==='MR'&&state.schoolPolicy.mrOnlyThursday&&day!=='Kamis');
    }
    function specialTeacherBlocked(t,day,jp){
      const code=normalizedCode(t?.code);
      return specialTeacherOff(t,day)||(specialOn()&&((code==='MR'&&day==='Kamis'&&jp>4)||(code==='NV'&&NV_MORNING_DAYS.includes(day)&&!nvSlotAllowed(day,jp))||(SHORT_MONDAY_CODES.includes(code)&&day==='Senin'&&!SHORT_MONDAY_SLOTS.includes(jp))||(SHORT_WINDOWS[code]?.[day]&&!SHORT_WINDOWS[code][day].includes(jp))));
    }
    function effectiveTeachers(){
      return state.teachers.map(t=>{
        const requests=teacherRequests(t), unavailableDays=[...new Set([...(t.unavailableDays||[]),...DAYS_LIST.filter(d=>specialTeacherOff(t,d))])];
        if(specialOn()&&normalizedCode(t.code)==='MR'){
          for(let jp=1;jp<=4;jp++)if(!requests.some(r=>r.day==='Kamis'&&r.jp===jp&&r.type==='required'))requests.push({day:'Kamis',jp,type:'required'});
          for(let jp=5;jp<=getDayConfig('Kamis').jp;jp++)if(!requests.some(r=>r.day==='Kamis'&&r.jp===jp&&r.type==='blocked'))requests.push({day:'Kamis',jp,type:'blocked'});
        }
        if(specialOn()&&normalizedCode(t.code)==='NV'){
          for(const day of NV_MORNING_DAYS)for(let jp=1;jp<=getDayConfig(day).jp;jp++){
            if(!nvSlotAllowed(day,jp)&&!requests.some(r=>r.day===day&&r.jp===jp&&r.type==='blocked'))requests.push({day,jp,type:'blocked'});
          }
        }
        if(specialOn()&&SHORT_MONDAY_CODES.includes(normalizedCode(t.code))){
          for(let jp=1;jp<=getDayConfig('Senin').jp;jp++){
            if(!SHORT_MONDAY_SLOTS.includes(jp)&&!requests.some(r=>r.day==='Senin'&&r.jp===jp&&r.type==='blocked'))requests.push({day:'Senin',jp,type:'blocked'});
          }
        }
        if(specialOn())for(const [day,slots] of Object.entries(SHORT_WINDOWS[normalizedCode(t.code)]||{})){
          for(let jp=1;jp<=getDayConfig(day).jp;jp++)if(!slots.includes(jp)&&!requests.some(r=>r.day===day&&r.jp===jp&&r.type==='blocked'))requests.push({day,jp,type:'blocked'});
        }
        return {...t,unavailableDays,slotRequests:requests};
      });
    }
    function assignmentParts(a,sub){
      const jp=Number(a.totalJP)||0;
      if(specialOn()&&isPKN(sub)&&jp>0&&Number.isInteger(jp)&&jp%2===0)return Array(jp/2).fill(2);
      return parsePatternString(a.pattern,a.totalJP,state.rules.noSplitOneJP&&sub?.antiSplit);
    }
    function auditSpecial(schedule){
      const spec=getSpecialSpec(), errors=[], notes=[];
      if(!spec.enabled||!schedule)return {errors,notes};
      const attendance=new Map(), groups=new Map(), dailySessions=new Map();
      const key=(t,d)=>JSON.stringify([t,d]);
      for(const cls of state.classes)for(const d of getActiveDays())for(const [raw,e] of Object.entries(schedule[cls.id]?.[d.name]||{})){
        if(!e)continue;const jp=Number(raw), tid=e.teacherId, code=state.teachers.find(t=>t.id===tid)?.code||tid;
        const k=key(tid,d.name);if(!attendance.has(k))attendance.set(k,new Set());attendance.get(k).add(jp);
        if((spec.off[tid]||[]).includes(d.name))errors.push(code+' tidak boleh mengajar '+d.name+' JP '+jp);
        if(tid===spec.mr&&d.name==='Kamis'&&(jp>4||!spec.xii.includes(cls.id)))errors.push('MR Kamis hanya kelas XII JP 1–4: '+cls.name+' JP '+jp);
        if(spec.extra&&!specialClassAllowed(tid,cls.id,d.name))errors.push('DD '+d.name+': kelas '+cls.name+' tidak diizinkan.');
        if((spec.extra&&[spec.extra.su,spec.extra.dd,spec.extra.hk].includes(tid))||tid===spec.rz||tid===spec.nv||Object.prototype.hasOwnProperty.call(spec.doubleSessions,tid)){
          const k=JSON.stringify([tid,cls.id,d.name]);if(!dailySessions.has(k))dailySessions.set(k,new Set());dailySessions.get(k).add(e.sessionId);
        }
        if(spec.shortWindows[tid]?.[d.name]&&!spec.shortWindows[tid][d.name].includes(jp))errors.push(code+' '+d.name+' JP '+jp+' di luar rentang yang diizinkan.');
        if(spec.shortMonday.teachers.includes(tid)&&d.name==='Senin'&&!spec.shortMonday.slots.includes(jp))errors.push(code+' Senin JP '+jp+' di luar batas JP 2–7 (maksimal 6 JP).');
        if(tid===spec.nv&&spec.nvMorningDays.includes(d.name)&&!(spec.nvSlots[d.name]||[]).includes(jp))errors.push('NV '+cls.name+' '+d.name+' JP '+jp+' di luar batas (Senin sampai JP 8, Jumat sebelum Zuhur).');
        if(spec.morning.teachers.includes(tid)&&spec.morning.subjects.includes(e.subjectId)&&!(spec.morning.slots[d.name]||[]).includes(jp))errors.push(code+' MTK '+cls.name+' '+d.name+' JP '+jp+' harus sebelum Zuhur (12.15).');
        if(spec.ipas.includes(e.subjectId)&&(jp<3||jp>d.jp-2))errors.push('IPAS '+cls.name+' '+d.name+' JP '+jp+' di luar rentang.');
        if(spec.pkn.includes(e.subjectId)){
          const g=JSON.stringify([cls.id,e.assignmentId,e.sessionId]);
          if(!groups.has(g))groups.set(g,[]);
          groups.get(g).push({day:d.name,jp,cls:cls.name});
        }
      }
      if(spec.extra){
        if(spec.extra.dd)for(const [day,n] of Object.entries(spec.extra.ddJP)){
          const count=(attendance.get(key(spec.extra.dd,day))||new Set()).size;if(count!==n)errors.push('DD '+day+': '+count+' JP (wajib '+n+' JP).');
        }
      }
      for(const [k,ids] of dailySessions){const [tid,cid,day]=JSON.parse(k);const limit=sessionDayLimit(tid,cid,day);if(ids.size>limit)errors.push('Sesi '+(state.teachers.find(t=>t.id===tid)?.code||tid)+' '+(state.classes.find(c=>c.id===cid)?.name||cid)+' '+day+': maksimal '+limit+' sesi.');}
      for(const tid of spec.freeTeachers){
        const t=state.teachers.find(t=>t.id===tid),active=getActiveDays();
        if(active.length&&active.every(d=>(attendance.get(key(tid,d.name))||new Set()).size>0))errors.push(t?.code+' harus mempunyai minimal satu hari aktif tanpa mengajar.');
        for(const d of active)if((t?.unavailableDays||[]).includes(d.name)&&(attendance.get(key(tid,d.name))||new Set()).size)errors.push(t?.code+' mengajar pada hari libur '+d.name+'.');
      }
      if(spec.nv){
        const off=spec.nvOffChoices.filter(d=>getDayConfig(d).active&&!(attendance.get(key(spec.nv,d))||new Set()).size);
        if(off.length!==1)errors.push('NV harus kosong tepat satu hari antara Selasa dan Rabu.');
        for(const day of ['Senin','Kamis','Jumat'])if(getDayConfig(day).active&&!(attendance.get(key(spec.nv,day))||new Set()).size)errors.push('NV harus mengajar pada '+day+'.');
      }
      for(const [tid,limits] of Object.entries(spec.shortDays)){
        const code=state.teachers.find(t=>t.id===tid)?.code||tid;
        for(const [day,max] of Object.entries(limits)){
          const n=(attendance.get(key(tid,day))||new Set()).size;
          if(n>max)errors.push(code+' '+day+': '+n+' JP, maksimal '+max+' JP (tidak full).');
        }
      }
      if(spec.mr){const a=attendance.get(key(spec.mr,'Kamis'))||new Set();for(let jp=1;jp<=4;jp++)if(!a.has(jp))errors.push('MR belum mengajar Kamis JP '+jp);}
      for(const list of groups.values()){
        list.sort((a,b)=>a.jp-b.jp);const [a,b]=list;
        if(list.length!==2||a.day!==b.day||b.jp!==a.jp+1||getBreakAfterJP(a.jp,a.day).length)errors.push('PKN '+a.cls+' '+a.day+' JP '+a.jp+': harus satu blok 2 JP tanpa jeda.');
      }
      for(const [day,pair] of Object.entries(spec.duty)){
        for(const tid of pair){
          const a=attendance.get(key(tid,day))||new Set(),code=state.teachers.find(t=>t.id===tid)?.code;
          if(a.size<2||a.size>4)errors.push('Piket '+code+' '+day+': '+a.size+' JP (wajib 2–4).');
        }
        if(pair.length===2){
          const a=attendance.get(key(pair[0],day))||new Set(),b=attendance.get(key(pair[1],day))||new Set();
          const both=[...a].filter(jp=>b.has(jp));if(both.length)errors.push('Piket '+day+' bersamaan pada JP '+both.join(', ')+'.');
        }
      }
      for(const [k,arr] of attendance){
        const [tid,day]=JSON.parse(k),max=getDayConfig(day).jp;
        const available=Array.from({length:max},(_,i)=>i+1).filter(jp=>!isSlotLocked(day,jp));
        if(available.length>4&&arr.size===4&&[...available.slice(0,2),...available.slice(-2)].every(jp=>arr.has(jp)))errors.push('Jeda ekstrem '+(state.teachers.find(t=>t.id===tid)?.code||tid)+' '+day+': hanya JP awal dan akhir.');
      }
      return {errors,notes};
    }
    function specialPreflight(){
      const spec=getSpecialSpec(), errors=[...spec.errors],warnings=[];
      if(!spec.enabled)return {errors,warnings};
      for(const day of DAYS_LIST)if(getDayConfig(day).active){
        const plan=getDayTimeline(day);errors.push(...plan.errors);warnings.push(...plan.warnings);
        if(['Senin','Selasa','Rabu','Kamis','Jumat'].includes(day)){
          const actual=Object.values(plan.byJP).flat().filter(b=>b.label!=='JEDA TRANSISI').map(b=>b.start+'–'+b.end);
          const wanted=[day==='Senin'?'10:30–10:45':'09:45–10:00',day==='Jumat'?'12:15–13:00':'12:15–12:40'];
          if(actual.length!==2||wanted.some((x,i)=>actual[i]!==x))errors.push(day+': jadwal istirahat harus '+wanted.join(' dan ')+'. Periksa pengaturan jam.');
        }
      }
      if(!getDayConfig('Kamis').active||getDayConfig('Kamis').jp<4)errors.push('Kamis wajib aktif dengan minimal 4 JP untuk MR.');
      const mr=state.teachers.find(t=>t.id===spec.mr);
      if(mr){
        if(state.assignments.filter(a=>a.teacherId===mr.id&&spec.xii.includes(a.classId)).reduce((s,a)=>s+Number(a.totalJP||0),0)<4)errors.push('MR memiliki kurang dari 4 JP ampuan kelas XII.');
        for(let jp=1;jp<=4;jp++)if(!isRequestSlotActive('Kamis',jp)||teacherRequestAt(mr,'Kamis',jp)==='blocked'||(mr.unavailableDays||[]).includes('Kamis'))errors.push('MR Kamis JP '+jp+' tidak tersedia karena pengaturan lama.');
      }
      if(spec.extra?.dd){
        const a=state.assignments.filter(a=>a.teacherId===spec.extra.dd);
        const total=cid=>a.filter(a=>a.classId===cid).reduce((sum,a)=>sum+Number(a.totalJP||0),0);
        if(total(spec.extra.xi)!==4||total(spec.extra.xiiTsm)!==14||a.some(a=>a.classId!==spec.extra.xi&&a.classId!==spec.extra.xiiTsm))errors.push('DD: aturan 10/8 JP membutuhkan ampuan XI TSM 4 JP dan XII TSM 14 JP.');
        for(const [day,n] of Object.entries(spec.extra.ddJP)){
          const d=getDayConfig(day), t=state.teachers.find(t=>t.id===spec.extra.dd), cap=d.active?Array.from({length:d.jp},(_,i)=>i+1).filter(jp=>teacherCanTeachSlot(t,day,jp)).length:0;
          if(cap<n)errors.push('DD '+day+': hanya '+cap+' JP tersedia, perlu '+n+' JP.');
        }
      }
      for(const tid of spec.freeTeachers){
        const t=state.teachers.find(t=>t.id===tid);
        if(!getActiveDays().some(d=>(t.unavailableDays||[]).includes(d.name)))errors.push(t.code+': pilih minimal satu hari aktif libur di Data Guru agar generator mempertahankan hari kosong.');
      }
      if(spec.nv){
        const nv=state.teachers.find(t=>t.id===spec.nv),active=getActiveDays();
        const off=active.filter(d=>(nv.unavailableDays||[]).includes(d.name)).map(d=>d.name);
        if(off.length!==1||!spec.nvOffChoices.includes(off[0]))errors.push('NV: pilih tepat satu hari libur aktif, Selasa atau Rabu, di Data Guru.');
        for(const day of ['Senin','Selasa','Rabu','Kamis','Jumat'])if(!getDayConfig(day).active)errors.push('NV: hari '+day+' harus aktif untuk paket aturan ini.');
      }
      for(const tid of spec.morning.teachers){
        const t=state.teachers.find(t=>t.id===tid),asg=state.assignments.filter(a=>a.teacherId===tid&&spec.morning.subjects.includes(a.subjectId));
        const caps=getActiveDays().map(d=>{const n=(spec.morning.slots[d.name]||[]).filter(jp=>teacherCanTeachSlot(t,d.name,jp)).length;return (spec.duty[d.name]||[]).includes(tid)?Math.min(n,4):n;});
        const total=asg.reduce((s,a)=>s+Number(a.totalJP||0),0),cap=caps.reduce((s,n)=>s+n,0);
        if(total>cap)errors.push(t.code+' MTK: '+total+' JP melebihi kapasitas sebelum Zuhur '+cap+' JP.');
        const parts=asg.flatMap(a=>assignmentParts(a,state.subjects.find(s=>s.id===a.subjectId)));
        for(const dur of [...new Set(parts)].sort((a,b)=>b-a)){
          const count=parts.filter(n=>n>=dur).length,fit=caps.reduce((s,n)=>s+Math.floor(n/dur),0);
          if(count>fit){errors.push(t.code+' MTK: '+count+' sesi minimal '+dur+' JP tidak muat sebelum Zuhur ('+fit+' sesi).');break;}
        }
      }
      for(const t of state.teachers)for(const r of teacherRequests(t))if(r.type==='required'&&specialTeacherBlocked(t,r.day,r.jp))errors.push(t.code+' request wajib '+r.day+' JP '+r.jp+' berlawanan dengan aturan khusus.');
      for(const a of state.assignments)if(spec.pkn.includes(a.subjectId)&&Number(a.totalJP)%2!==0)errors.push('PKN '+(state.classes.find(c=>c.id===a.classId)?.name||a.classId)+' memiliki total JP ganjil; tidak dapat dibagi menjadi blok 2 JP.');
      for(const t of state.teachers){
        const asg=state.assignments.filter(a=>a.teacherId===t.id),total=asg.reduce((sum,a)=>sum+Number(a.totalJP||0),0);
        const allIPAS=asg.length>0&&asg.every(a=>spec.ipas.includes(a.subjectId));
        const caps=getActiveDays().map(d=>{
          const valid=Array.from({length:d.jp},(_,i)=>i+1).filter(jp=>teacherCanTeachSlot(t,d.name,jp)&&(!allIPAS||(jp>=3&&jp<=d.jp-2)));
          return {day:d.name,cap:Math.min(valid.length,(spec.duty[d.name]||[]).includes(t.id)?4:Infinity,spec.shortDays[t.id]?.[d.name]??Infinity)};
        });
        const cap=caps.reduce((sum,d)=>sum+d.cap,0);
        if(total>cap)errors.push(t.code+': beban '+total+' JP melebihi kapasitas aturan khusus '+cap+' JP. Cek hari tersedia dan batas piket.');
        const parts=asg.flatMap(a=>assignmentParts(a,state.subjects.find(sub=>sub.id===a.subjectId)));
        for(const d of caps)if((spec.duty[d.day]||[]).includes(t.id)){
          if(total<2||d.cap<2)errors.push('Piket '+t.code+' '+d.day+': tidak mencapai minimal 2 JP, cek ampuan dan request.');
          if(!parts.some(n=>n>=2&&n<=d.cap)&&parts.filter(n=>n===1).length<2)errors.push('Piket '+t.code+' '+d.day+': semua sesi terlalu panjang untuk batas 2–4 JP. Sesuaikan pola sesi tanpa mengurangi total JP.');
        }
        if(allIPAS)for(const dur of [...new Set(parts)].sort((a,b)=>b-a)){
          const count=parts.filter(n=>n>=dur).length, fit=caps.reduce((sum,d)=>sum+Math.floor(d.cap/dur),0);
          if(count>fit){errors.push(t.code+' (IPAS): '+count+' sesi minimal '+dur+' JP tidak muat dalam JP 3 sampai sebelum dua JP terakhir (maksimal '+fit+' sesi). Sesuaikan pola sesi atau hari tersedia.');break;}
        }
      }
      return {errors:[...new Set(errors)],warnings};
    }
    function setSpecialPolicy(value,onlyThursday=false,additionalRules=state.schoolPolicy?.additionalRules===true){
      if(!IS_ADMIN||workerRunning)return;
      openConfirmModal(value?'Aktifkan aturan khusus sekolah':'Nonaktifkan aturan khusus sekolah',value?'Aturan berlaku pada generator berikutnya. Jadwal lama tidak dihapus. Cek validasi sebelum Generate.':'Kembali ke aturan biasa tanpa menghapus data atau request guru.',()=>{
        if(!IS_ADMIN||workerRunning)return;
        state.schoolPolicy={...state.schoolPolicy,enabled:value,mrOnlyThursday:!!onlyThursday,additionalRules:!!additionalRules};saveState();renderTab3();window.lucide?.createIcons();
      });
    }
    function renderSpecialPanel(){
      if(!IS_ADMIN)return '';
      const enabled=specialOn(),pf=specialPreflight(),audit=auditSpecial(state.schedule);
      return `<div class="bg-white rounded-2xl border border-indigo-200 p-5 mb-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2"><h3 class="font-bold text-indigo-900">Aturan Khusus Sekolah &amp; Guru Piket</h3><span class="text-xs font-bold ${enabled?'text-emerald-700':'text-slate-500'}">${enabled?'AKTIF':'NONAKTIF'}</span></div>
        <p class="text-xs text-slate-600">Istirahat 1: Senin 10.30–10.45, Selasa–Jumat 09.45–10.00. Istirahat 2: Senin–Kamis 12.15–12.40, Jumat 12.15–13.00. IPAS JP 3 sampai sebelum 2 JP terakhir; PKN blok utuh 2 JP. MR Kamis JP 1–4 kelas XII, Jumat libur. RF Senin, SG Jumat, RN Rabu, MD Selasa libur. Guru piket mengajar 2–4 JP pada hari piket dan tidak boleh mengajar bersamaan. NV kosong tepat satu hari (Selasa atau Rabu), Senin maksimal sampai JP 8 (tambahan 2 JP setelah Zuhur), Selasa/Rabu maksimal 8 JP, Jumat sebelum Zuhur dan Kamis piket 2–4 JP. RZ dan ND tetap punya minimal satu hari kosong; MTK AM dan DA selesai paling lambat 12.15 (sebelum istirahat Zuhur). RZ (XII APHP), HK (XII TKJ), MA (XI DKV) dan ND (XI APHP) boleh maksimal dua sesi pada hari sama. HK dan RZ Senin hanya JP 2–7. HK, MA, ND, NV, RZ dan SE dibatasi jumlah JP agar tidak full: maksimal 9 JP pada hari 10 JP, 7 JP Jumat; HK Selasa hanya JP 1–8, NV Selasa (atau Rabu ketika liburnya Selasa) hanya JP 3–10, RZ Jumat hanya JP 2–7; batas hari piket dan Senin HK/RZ lebih ketat. Jeda panjang diminimalkan.</p>
        <label class="flex items-center gap-2 text-xs font-semibold"><input id="mrOnlyThursdayPolicy" type="checkbox" ${state.schoolPolicy?.mrOnlyThursday?'checked':''} ${workerRunning?'disabled':''}> MR hanya boleh mengajar hari Kamis (selain Kamis libur)</label>
        <label class="flex items-center gap-2 text-xs font-semibold"><input id="additionalSchoolPolicy" type="checkbox" ${state.schoolPolicy?.additionalRules?'checked':''} ${workerRunning?'disabled':''}> Aktifkan aturan tambahan SU (Selasa/Jumat), DD (Senin XI TSM 4 JP + XII TSM 6 JP, Kamis XII TSM 8 JP), HK (Jumat libur).</label>
        <div class="flex flex-wrap gap-2"><button ${workerRunning?'disabled':''} onclick="setSpecialPolicy(true,document.getElementById('mrOnlyThursdayPolicy').checked,document.getElementById('additionalSchoolPolicy').checked)" class="bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg px-4 py-2 text-xs font-bold">${enabled?'Simpan pilihan aturan':'Aktifkan aturan khusus'}</button>${enabled?'<button onclick="setSpecialPolicy(false)" class="border rounded-lg px-4 py-2 text-xs font-bold">Nonaktifkan</button>':''}</div>
        ${enabled?`<div class="text-xs text-slate-700"><strong>Guru piket:</strong> ${Object.entries(SPECIAL_DUTY).map(([day,p])=>day+' '+p.join('/')).join(' • ')}</div>
        <div class="text-xs text-slate-700"><strong>Hari kosong:</strong> ${FREE_DAY_CODES.map(code=>{const t=state.teachers.find(t=>normalizedCode(t.code)===code);return code+': '+(getActiveDays().filter(d=>(t?.unavailableDays||[]).includes(d.name)).map(d=>d.name).join(', ')||'belum dipilih');}).join(' • ')}</div>
        ${pf.errors.length?`<ul class="text-xs text-rose-700 list-disc pl-5">${pf.errors.map(e=>'<li>'+escapeHtml(e)+'</li>').join('')}</ul>`:''}
        ${pf.warnings.length?`<ul class="text-xs text-amber-800 list-disc pl-5">${pf.warnings.map(e=>'<li>'+escapeHtml(e)+'</li>').join('')}</ul>`:''}
        ${state.schedule?`<div class="text-xs ${audit.errors.length?'text-rose-700':'text-emerald-700'}">${audit.errors.length?'Jadwal saat ini: '+audit.errors.length+' pelanggaran aturan khusus. Generate ulang.':'Jadwal saat ini memenuhi aturan khusus mutlak.'}</div>${audit.errors.length?`<ul class="text-xs text-rose-700 list-disc pl-5">${audit.errors.slice(0,10).map(e=>'<li>'+escapeHtml(e)+'</li>').join('')}</ul>`:''}${audit.notes.length?`<ul class="text-xs text-amber-800 list-disc pl-5">${audit.notes.map(e=>'<li>'+escapeHtml(e)+'</li>').join('')}</ul>`:''}`:''}`:''}
      </div>`;
    }

    function getTotalWeeklyCapacity() {
      let total = 0;
      getActiveDays().forEach(d => {
        for (let jp = 1; jp <= d.jp; jp++) {
          if (!isSlotLocked(d.name, jp)) total++;
        }
      });
      return total;
    }

    // Request per guru disimpan pada JSON state yang sama (tanpa migrasi database).
    const REQUEST_LABEL = { blocked:'Tidak tersedia', required:'Wajib Mengajar', preferred:'Prioritas' };
    const REQUEST_COLOR = {
      blocked:'bg-rose-100 text-rose-800 border-rose-300',
      required:'bg-indigo-100 text-indigo-800 border-indigo-300',
      preferred:'bg-amber-100 text-amber-800 border-amber-300',
      normal:'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
    };
    let requestTeacherId = null;
    let requestMode = 'blocked';
    function teacherRequests(t) {
      const bySlot = new Map();
      for (const r of Array.isArray(t?.slotRequests) ? t.slotRequests : []) {
        const jp = Number(r?.jp);
        if (DAYS_LIST.includes(r?.day) && Number.isInteger(jp) && jp > 0 && Object.hasOwn(REQUEST_LABEL, r.type)) {
          bySlot.set(r.day + ':' + jp, { day:r.day, jp, type:r.type });
        }
      }
      return [...bySlot.values()];
    }
    function teacherRequestAt(t, day, jp) {
      return teacherRequests(t).find(r => r.day === day && r.jp === Number(jp))?.type || 'normal';
    }
    function isRequestSlotActive(day, jp) {
      const d = getDayConfig(day);
      return d.active && jp >= 1 && jp <= Number(d.jp) && !isSlotLocked(day, jp);
    }
    function teacherCanTeachSlot(t, day, jp) {
      return isRequestSlotActive(day,jp) && !(t?.unavailableDays || []).includes(day) &&
        teacherRequestAt(t,day,jp) !== 'blocked' && !specialTeacherBlocked(t,day,jp);
    }
    function teacherRequestReport(schedule = state.schedule) {
      const list = [];
      const attendance = new Set();
      if (schedule) {
        for (const cls of state.classes) {
          for (const [day, slots] of Object.entries(schedule[cls.id] || {})) {
            for (const [jp, entry] of Object.entries(slots || {})) {
              if (entry?.teacherId) attendance.add(JSON.stringify([entry.teacherId, day, Number(jp)]));
            }
          }
        }
      }
      for (const t of effectiveTeachers()) {
        for (const r of teacherRequests(t)) {
          const taught = attendance.has(JSON.stringify([t.id, r.day, r.jp]));
          const active = teacherCanTeachSlot(t,r.day,r.jp);
          const fulfilled = r.type === 'blocked' ? !taught : taught && active;
          list.push({...r, teacherId:t.id, name:t.name, code:t.code, fulfilled, hard:r.type !== 'preferred', active});
        }
      }
      return list;
    }
    function renderRequestSummary(report = teacherRequestReport()) {
      if (!IS_ADMIN || !report.length) return '';
      const hard = report.filter(r => r.hard);
      const soft = report.filter(r => !r.hard);
      const invalid = hard.filter(r => !r.fulfilled);
      const status = state.schedule
        ? `Aturan mutlak: ${hard.length-invalid.length}/${hard.length} terpenuhi • Prioritas: ${soft.filter(r=>r.fulfilled).length}/${soft.length} terpenuhi.`
        : `${hard.length} aturan mutlak • ${soft.length} slot prioritas. Belum ada jadwal yang dievaluasi.`;
      return `<div class="rounded-xl border ${state.schedule && invalid.length?'border-amber-200 bg-amber-50':'border-slate-200 bg-white'} p-3 text-xs text-slate-700">
        <div class="font-bold mb-1">Request Hari &amp; Jam Guru</div><p>${escapeHtml(status)}</p>
        ${state.schedule && invalid.length ? `<p class="text-amber-800 mt-1 font-semibold">Jadwal saat ini belum memenuhi semua request mutlak. Generate ulang setelah memeriksa pengaturan.</p>
        <ul class="list-disc pl-5 mt-1">${invalid.slice(0,8).map(r=>`<li>${escapeHtml(r.name)} • ${r.day} JP ${r.jp} • ${REQUEST_LABEL[r.type]}</li>`).join('')}${invalid.length>8?`<li>... dan ${invalid.length-8} lainnya (lihat tab Keadilan Guru).</li>`:''}</ul>` : ''}
      </div>`;
    }
    function openTeacherRequests(idx) {
      if (!IS_ADMIN || workerRunning || !state.teachers[idx]) return;
      requestTeacherId = state.teachers[idx].id;
      requestMode = 'blocked';
      renderTab2(); window.lucide?.createIcons();
      document.getElementById('teacherRequestPanel')?.scrollIntoView?.({behavior:'smooth',block:'start'});
    }
    function changeRequestMode(mode) {
      if (!IS_ADMIN || !['normal','blocked','required','preferred'].includes(mode)) return;
      requestMode=mode;
      renderTab2();
    }
    function setTeacherRequest(idx, day, jp, type=requestMode) {
      if (!IS_ADMIN || workerRunning || !state.teachers[idx] || !DAYS_LIST.includes(day) ||
          !Number.isInteger(Number(jp)) || Number(jp)<1 || !['normal','blocked','required','preferred'].includes(type)) return false;
      const t=state.teachers[idx];
      if (type !== 'normal' && (!isRequestSlotActive(day,Number(jp)) || (t.unavailableDays || []).includes(day))) {
        showToast('Slot terkunci, hari tidak aktif, atau guru libur sehari penuh.', 'warning');
        return false;
      }
      t.slotRequests=teacherRequests(t).filter(r=>r.day!==day || r.jp!==Number(jp));
      if (type !== 'normal') t.slotRequests.push({day,jp:Number(jp),type});
      saveState();
      renderTab2(); window.lucide?.createIcons();
      return true;
    }
    function clearTeacherRequests(idx) {
      if (!IS_ADMIN || workerRunning || !state.teachers[idx]) return;
      const id=state.teachers[idx].id;
      openConfirmModal('Hapus Semua Request JP','Hapus semua request jam untuk guru ini? Pengaturan libur sehari penuh tetap dipertahankan.',()=>{
        if (!IS_ADMIN || workerRunning) return;
        const teacher=state.teachers.find(t=>t.id===id);
        if (!teacher) return;
        teacher.slotRequests=[];
        saveState(); renderTab2(); window.lucide?.createIcons();
      });
    }
    function renderTeacherRequestPanel() {
      if (!IS_ADMIN) return '';
      const idx=state.teachers.findIndex(t=>t.id===requestTeacherId);
      if (idx < 0) return '';
      const t=state.teachers[idx], activeDays=getActiveDays(), requests=teacherRequests(t);
      const maxJP=getMaxJP();
      const counts=Object.fromEntries(['blocked','required','preferred'].map(k=>[k,requests.filter(r=>r.type===k).length]));
      const times=Object.fromEntries(activeDays.map(d=>[d.name,getTimeSlotsForDay(d.name)]));
      return `<div id="teacherRequestPanel" class="bg-white rounded-2xl border border-blue-200 shadow-xs p-5 mb-5 space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div><h3 class="text-base font-bold text-slate-900">Request Hari &amp; Jam — ${escapeHtml(t.name)}</h3>
          <p class="text-xs text-slate-500 mt-1">Pilih jenis request, lalu klik kotak JP. Perubahan tersimpan seperti pengaturan guru lainnya.</p></div>
          <div class="flex gap-2"><button onclick="clearTeacherRequests(${idx})" class="border border-rose-200 text-rose-700 rounded-lg px-3 py-1.5 text-xs font-semibold">Hapus semua request JP</button>
          <button onclick="requestTeacherId=null;renderTab2()" class="border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold">Tutup</button></div>
        </div>
        <div class="flex flex-wrap gap-2">
          ${[['blocked','Tidak tersedia'],['required','Wajib Mengajar'],['preferred','Prioritas'],['normal','Normal / hapus']].map(([type,label])=>`<button onclick="changeRequestMode('${type}')" aria-pressed="${requestMode===type}" class="rounded-lg px-3 py-2 text-xs font-bold border ${REQUEST_COLOR[type]} ${requestMode===type?'ring-2 ring-blue-500 ring-offset-1':''}">${label}${type==='normal'?'':' ('+counts[type]+')'}</button>`).join('')}
        </div>
        <p class="text-xs text-slate-600"><strong>Wajib:</strong> guru harus mengajar pada setiap JP terpilih (kelas/mapel dipilih generator). <strong>Tidak tersedia:</strong> dilarang dijadwalkan. <strong>Prioritas:</strong> diusahakan, bukan jaminan. Waktu jam mengikuti pengaturan sekolah.</p>
        <div class="overflow-x-auto"><table class="w-full min-w-[680px] text-xs text-center border-collapse">
          <thead class="bg-slate-50"><tr><th class="p-2 text-left border border-slate-200">JP</th>${activeDays.map(d=>`<th class="p-2 border border-slate-200">${escapeHtml(d.name)}${(t.unavailableDays||[]).includes(d.name)?'<span class="block text-rose-600 font-normal">Libur penuh</span>':''}</th>`).join('')}</tr></thead>
          <tbody>${Array.from({length:maxJP},(_,n)=>n+1).map(jp=>`<tr><th class="p-2 border border-slate-200 bg-slate-50 text-left">JP ${jp}</th>${activeDays.map(d=>{
            const type=teacherRequestAt(t,d.name,jp);
            const enabled=jp<=Number(d.jp) && !isSlotLocked(d.name,jp) && !(t.unavailableDays||[]).includes(d.name);
            const time=times[d.name]?.[jp]?.label || '';
            return `<td class="p-1 border border-slate-100"><button ${!enabled || workerRunning?'disabled':''} onclick="setTeacherRequest(${idx}, '${d.name}', ${jp})" class="w-full min-h-[52px] px-1.5 py-1 rounded-lg border font-semibold ${enabled?REQUEST_COLOR[type]:'bg-slate-100 text-slate-400 border-slate-200'}">
              <span class="block">${enabled ? (REQUEST_LABEL[type] || 'Normal') : (jp>Number(d.jp)?'—':isSlotLocked(d.name,jp)?'Terkunci':'Libur')}</span>
              ${time?`<span class="block text-[10px] font-normal mt-0.5">${escapeHtml(time)}</span>`:''}</button></td>`;
          }).join('')}</tr>`).join('')}</tbody></table></div>
        ${requests.length?`<div class="flex flex-wrap gap-1.5"><span class="text-xs font-semibold text-slate-600 w-full">Request tersimpan (klik × untuk hapus, termasuk slot yang sudah nonaktif):</span>${requests.sort((a,b)=>DAYS_LIST.indexOf(a.day)-DAYS_LIST.indexOf(b.day)||a.jp-b.jp).map(r=>`<button onclick="setTeacherRequest(${idx},'${r.day}',${r.jp},'normal')" class="text-[11px] font-semibold px-2 py-1 rounded-full border ${REQUEST_COLOR[r.type]}">${r.day} JP ${r.jp}: ${REQUEST_LABEL[r.type]} ×</button>`).join('')}</div>`:''}
        ${state.schedule?renderRequestSummary(teacherRequestReport().filter(r=>r.teacherId===t.id)):''}
      </div>`;
    }

    function autoSplitPattern(totalJP, antiSplit) {
      const t = Number(totalJP) || 0;
      if (t <= 0) return [];
      if (!antiSplit) {
        if (t <= 3) return [t];
        const parts = [];
        let rem = t;
        while (rem > 0) {
          if (rem >= 3 && rem !== 4) { parts.push(3); rem -= 3; }
          else if (rem === 4) { parts.push(2, 2); rem = 0; }
          else { parts.push(rem); rem = 0; }
        }
        return parts;
      }
      // Anti-pecah 1 JP
      if (t === 1) return [1];
      if (t === 2) return [2];
      if (t === 3) return [3];
      if (t === 4) return [2, 2];
      if (t === 5) return [3, 2];
      if (t === 6) return [3, 3];
      if (t === 7) return [3, 2, 2];
      if (t === 8) return [4, 4];
      const parts = [];
      let rem = t;
      while (rem > 4) { parts.push(3); rem -= 3; }
      if (rem === 4) parts.push(2, 2);
      else if (rem > 0) parts.push(rem);
      return parts;
    }

    function parsePatternString(str, totalJP, antiSplit) {
      if (!str || !str.trim()) return autoSplitPattern(totalJP, antiSplit);
      const nums = str.split(/[+,\s]+/).map(x => parseInt(x, 10)).filter(x => !isNaN(x) && x > 0);
      if (!nums.length) return autoSplitPattern(totalJP, antiSplit);
      const sum = nums.reduce((a, b) => a + b, 0);
      if (sum !== Number(totalJP)) return autoSplitPattern(totalJP, antiSplit);
      return nums;
    }

    // =========================================================================
    // TOAST & MODAL KONFIRMASI (TANPA alert/confirm/prompt)
    // =========================================================================
    function showToast(message, type = 'info') {
      const container = document.getElementById('toastContainer');
      const colors = {
        success: 'bg-emerald-600 text-white border-emerald-500',
        error: 'bg-rose-600 text-white border-rose-500',
        warning: 'bg-amber-500 text-white border-amber-400',
        info: 'bg-slate-900 text-white border-slate-700'
      };
      const icons = {
        success: 'check-circle-2',
        error: 'x-circle',
        warning: 'alert-triangle',
        info: 'info'
      };
      const el = document.createElement('div');
      el.className = `pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs sm:text-sm font-medium transition-all duration-300 ${colors[type] || colors.info}`;
      el.innerHTML = `<i data-lucide="${icons[type] || 'info'}" class="w-4 h-4 shrink-0 mt-0.5"></i><span class="flex-1 leading-snug">${escapeHtml(message)}</span>`;
      container.appendChild(el);
      if (window.lucide) window.lucide?.createIcons({ nodes: [el] });
      setTimeout(() => {
        el.style.opacity = '0';
        el.style.transform = 'translateX(20px)';
        setTimeout(() => el.remove(), 300);
      }, 3600);
    }

    function openConfirmModal(title, message, onConfirm) {
      const modal = document.getElementById('confirmModal');
      document.getElementById('confirmModalTitle').textContent = title;
      document.getElementById('confirmModalMessage').textContent = message;
      modal.classList.remove('hidden');
      modal.classList.add('flex');
      const okBtn = document.getElementById('confirmOkBtn');
      const cancelBtn = document.getElementById('confirmCancelBtn');
      const cleanup = () => {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        okBtn.onclick = null;
        cancelBtn.onclick = null;
      };
      okBtn.onclick = () => { cleanup(); if (onConfirm) onConfirm(); };
      cancelBtn.onclick = () => cleanup();
    }

    // =========================================================================
    // DATA PRESET LENGKAP (SMP, SMA, SMK)
    // =========================================================================
    function createPresetSMP() {
      const classes = [
        { id: 'c_7a', name: '7A', grade: 'VII', homeroom: 'Drs. Ahmad Fauzi, M.Pd.', homeroomNip: '19700412 199512 1 002' },
        { id: 'c_7b', name: '7B', grade: 'VII', homeroom: 'Rina Kusuma, S.Pd.', homeroomNip: '19820519 200902 2 004' },
        { id: 'c_8a', name: '8A', grade: 'VIII', homeroom: 'Budi Santoso, S.Pd.', homeroomNip: '19791103 200501 1 003' },
        { id: 'c_8b', name: '8B', grade: 'VIII', homeroom: 'Siti Aminah, S.Ag.', homeroomNip: '19840821 201001 2 007' },
        { id: 'c_9a', name: '9A', grade: 'IX', homeroom: 'Dedi Pratama, S.Si.', homeroomNip: '19800115 200604 1 005' },
        { id: 'c_9b', name: '9B', grade: 'IX', homeroom: 'Lestari Wulan, S.Pd.', homeroomNip: '19880710 201402 2 001' }
      ];
      const subjects = [
        { id: 's_pai', name: 'Pend. Agama Islam', code: 'PAI', room: '', antiSplit: true, firstPeriodOnly: false, color: '#059669' },
        { id: 's_pkn', name: 'Pendidikan Pancasila', code: 'PPKN', room: '', antiSplit: true, firstPeriodOnly: false, color: '#dc2626' },
        { id: 's_ind', name: 'Bahasa Indonesia', code: 'BIND', room: '', antiSplit: true, firstPeriodOnly: false, color: '#2563eb' },
        { id: 's_mtk', name: 'Matematika', code: 'MTK', room: '', antiSplit: true, firstPeriodOnly: false, color: '#7c3aed' },
        { id: 's_ipa', name: 'Ilmu Pengetahuan Alam', code: 'IPA', room: '', antiSplit: true, firstPeriodOnly: false, color: '#0891b2' },
        { id: 's_ips', name: 'Ilmu Pengetahuan Sosial', code: 'IPS', room: '', antiSplit: true, firstPeriodOnly: false, color: '#d97706' },
        { id: 's_ing', name: 'Bahasa Inggris', code: 'BING', room: '', antiSplit: true, firstPeriodOnly: false, color: '#4f46e5' },
        { id: 's_pjok', name: 'PJOK', code: 'PJOK', room: '', antiSplit: true, firstPeriodOnly: true, color: '#ea580c' },
        { id: 's_inf', name: 'Informatika', code: 'INF', room: 'Lab Komputer', antiSplit: true, firstPeriodOnly: false, color: '#0d9488' },
        { id: 's_sbk', name: 'Seni Budaya', code: 'SBK', room: '', antiSplit: true, firstPeriodOnly: false, color: '#be185d' }
      ];
      const teachers = [
        { id: 't_1', name: 'Siti Aminah, S.Ag.', code: 'SA', unavailableDays: [] },
        { id: 't_2', name: 'Budi Santoso, S.Pd.', code: 'BS', unavailableDays: [] },
        { id: 't_3', name: 'Rina Kusuma, S.Pd.', code: 'RK', unavailableDays: [] },
        { id: 't_4', name: 'Drs. Ahmad Fauzi, M.Pd.', code: 'AF', unavailableDays: [] },
        { id: 't_5', name: 'Dedi Pratama, S.Si.', code: 'DP', unavailableDays: [] },
        { id: 't_6', name: 'Lestari Wulan, S.Pd.', code: 'LW', unavailableDays: [] },
        { id: 't_7', name: 'Rizky Hidayat, S.Pd.', code: 'RH', unavailableDays: [] },
        { id: 't_8', name: 'Eko Wahyudi, S.Pd.', code: 'EW', unavailableDays: [] },
        { id: 't_9', name: 'Hendra Wijaya, S.Pd.', code: 'HW', unavailableDays: [] },
        { id: 't_10', name: 'Nadia Putri, S.Kom.', code: 'NP', unavailableDays: [] },
        { id: 't_11', name: 'Maya Sari, S.Sn.', code: 'MS', unavailableDays: [] }
      ];
      // Total per kelas = 36 JP pas (Senin-Kamis 8 JP = 32, Jumat 5 JP = 37, dikurangi Upacara Senin JP 1 = 36 JP)
      const jpMap = [
        { s: 's_pai', t: 't_1', jp: 3, pat: '3' },
        { s: 's_pkn', t: 't_2', jp: 2, pat: '2' },
        { s: 's_ind', t: 't_3', jp: 6, pat: '3+3' },
        { s: 's_mtk', t: 't_4', jp: 5, pat: '3+2' },
        { s: 's_ipa', t: 't_5', jp: 4, pat: '2+2' },
        { s: 's_ips', t: 't_6', jp: 4, pat: '2+2' },
        { s: 's_ing', t: 't_7', jp: 4, pat: '2+2' },
        { s: 's_inf', t: 't_10', jp: 2, pat: '2' },
        { s: 's_sbk', t: 't_11', jp: 3, pat: '3' }
      ];
      const assignments = [];
      classes.forEach((cls, idx) => {
        jpMap.forEach(item => {
          assignments.push({
            id: uid('a'),
            classId: cls.id,
            subjectId: item.s,
            teacherId: item.t,
            totalJP: item.jp,
            pattern: item.pat
          });
        });
        // 2 Guru PJOK (masing-masing 3 kelas agar layak matematis di 5 hari)
        assignments.push({
          id: uid('a'),
          classId: cls.id,
          subjectId: 's_pjok',
          teacherId: idx < 3 ? 't_8' : 't_9',
          totalJP: 3,
          pattern: '3'
        });
      });

      return {
        school: {
          name: 'SMP Negeri 1 Nusantara',
          level: 'SMP',
          startTime: '07:00',
          jpDuration: 40,
          printTitle: 'JADWAL PELAJARAN SEMESTER GANJIL',
          academicYear: 'Tahun Ajaran 2026/2027',
          signCityDate: 'Pariaman, 13 Juli 2026',
          headmaster: 'Dr. H. Rahmat Hidayat, M.Pd.',
          headmasterNip: '19680512 199403 1 006',
          viceCurriculum: '',
          viceCurriculumNip: ''
        },
        days: [
          { name: 'Senin', active: true, jp: 8 },
          { name: 'Selasa', active: true, jp: 8 },
          { name: 'Rabu', active: true, jp: 8 },
          { name: 'Kamis', active: true, jp: 8 },
          { name: 'Jumat', active: true, jp: 5 },
          { name: 'Sabtu', active: false, jp: 6 }
        ],
        breaks: [
          { id: 'b1', label: 'ISTIRAHAT 1', afterJP: 3, duration: 15 },
          { id: 'b2', label: 'ISTIRAHAT 2', afterJP: 6, duration: 25 }
        ],
        lockedSlots: [
          { id: 'l1', label: 'Upacara Bendera', day: 'Senin', jp: 1 }
        ],
        classes,
        subjects,
        teachers,
        assignments,
        rules: {
          noSplitOneJP: true,
          noSameTeacherSameClassSameDay: true,
          noCrossBreak: false,
          noRoomConflict: true,
          enforceFirstPeriod: true,
          distMode: 'min4', // 'min4' | 'proportional' | 'balanced' | 'compact'
          minTeacherDays: 4,
          weightDays: 8,
          weightFirstPeriod: 8,
          weightLastPeriod: 8,
          weightGap: 5,
          phase2Iter: 12000
        },
        printSettings: { cellMode: 'subject_teacher' },
        schedule: null
      };
    }

    function createPresetSMA() {
      const classes = [
        { id: 'c_x1', name: 'X-1', grade: 'X', homeroom: 'Dra. Hj. Nurhayati', homeroomNip: '19690311 199603 2 001' },
        { id: 'c_x2', name: 'X-2', grade: 'X', homeroom: 'Agus Salim, S.Pd.', homeroomNip: '19810922 200801 1 002' },
        { id: 'c_xiipa', name: 'XI-IPA-1', grade: 'XI', homeroom: 'Dr. Fajar Nugroho, M.Si.', homeroomNip: '19771204 200312 1 004' },
        { id: 'c_xiips', name: 'XI-IPS-1', grade: 'XI', homeroom: 'Dewi Sartika, S.E.', homeroomNip: '19850615 201001 2 005' }
      ];
      const subjects = [
        { id: 's_pai', name: 'PAI & Budi Pekerti', code: 'PAI', room: '', antiSplit: true, firstPeriodOnly: false, color: '#059669' },
        { id: 's_pkn', name: 'Pendidikan Pancasila', code: 'PPKN', room: '', antiSplit: true, firstPeriodOnly: false, color: '#dc2626' },
        { id: 's_ind', name: 'Bahasa Indonesia', code: 'BIND', room: '', antiSplit: true, firstPeriodOnly: false, color: '#2563eb' },
        { id: 's_mtk', name: 'Matematika', code: 'MTK', room: '', antiSplit: true, firstPeriodOnly: false, color: '#7c3aed' },
        { id: 's_ing', name: 'Bahasa Inggris', code: 'BING', room: '', antiSplit: true, firstPeriodOnly: false, color: '#4f46e5' },
        { id: 's_fis', name: 'Fisika', code: 'FIS', room: 'Lab IPA', antiSplit: true, firstPeriodOnly: false, color: '#0891b2' },
        { id: 's_kim', name: 'Kimia', code: 'KIM', room: 'Lab IPA', antiSplit: true, firstPeriodOnly: false, color: '#0d9488' },
        { id: 's_bio', name: 'Biologi', code: 'BIO', room: '', antiSplit: true, firstPeriodOnly: false, color: '#65a30d' },
        { id: 's_sej', name: 'Sejarah', code: 'SEJ', room: '', antiSplit: true, firstPeriodOnly: false, color: '#d97706' },
        { id: 's_eko', name: 'Ekonomi', code: 'EKO', room: '', antiSplit: true, firstPeriodOnly: false, color: '#b45309' },
        { id: 's_inf', name: 'Informatika', code: 'INF', room: 'Lab Komputer', antiSplit: true, firstPeriodOnly: false, color: '#0284c7' },
        { id: 's_pjok', name: 'PJOK', code: 'PJOK', room: 'Lapangan', antiSplit: true, firstPeriodOnly: true, color: '#ea580c' }
      ];
      const teachers = [
        { id: 't_1', name: 'Dra. Hj. Nurhayati', code: 'NH', unavailableDays: [] },
        { id: 't_2', name: 'Agus Salim, S.Pd.', code: 'AS', unavailableDays: [] },
        { id: 't_3', name: 'Dr. Fajar Nugroho, M.Si.', code: 'FN', unavailableDays: [] },
        { id: 't_4', name: 'Dewi Sartika, S.E.', code: 'DS', unavailableDays: [] },
        { id: 't_5', name: 'Rizal Mahendra, S.Pd.', code: 'RM', unavailableDays: [] },
        { id: 't_6', name: 'Tika Rahmawati, S.Kom.', code: 'TR', unavailableDays: [] },
        { id: 't_7', name: 'Yusuf Maulana, S.Pd.', code: 'YM', unavailableDays: [] },
        { id: 't_8', name: 'Ayu Lestari, S.Pd.', code: 'AL', unavailableDays: [] }
      ];
      const assignments = [];
      // 37 JP per kelas (Senin-Kamis 8 JP = 32, Jumat 6 JP = 38, dikurangi Upacara Senin JP 1 = 37)
      const base = [
        { s: 's_pai', t: 't_1', jp: 3, pat: '3' },
        { s: 's_pkn', t: 't_1', jp: 2, pat: '2' },
        { s: 's_ind', t: 't_2', jp: 4, pat: '2+2' },
        { s: 's_mtk', t: 't_5', jp: 4, pat: '2+2' },
        { s: 's_ing', t: 't_8', jp: 3, pat: '3' },
        { s: 's_fis', t: 't_3', jp: 3, pat: '3' },
        { s: 's_kim', t: 't_3', jp: 2, pat: '2' },
        { s: 's_bio', t: 't_8', jp: 3, pat: '3' },
        { s: 's_sej', t: 't_4', jp: 3, pat: '3' },
        { s: 's_eko', t: 't_4', jp: 4, pat: '2+2' },
        { s: 's_inf', t: 't_6', jp: 3, pat: '3' },
        { s: 's_pjok', t: 't_7', jp: 3, pat: '3' }
      ];
      classes.forEach(cls => {
        base.forEach(item => {
          assignments.push({ id: uid('a'), classId: cls.id, subjectId: item.s, teacherId: item.t, totalJP: item.jp, pattern: item.pat });
        });
      });

      return {
        school: {
          name: 'SMA Negeri 1 Cendekia',
          level: 'SMA',
          startTime: '07:00',
          jpDuration: 45,
          printTitle: 'JADWAL PELAJARAN SEMESTER GANJIL',
          academicYear: 'Tahun Ajaran 2026/2027',
          signCityDate: 'Pariaman, 13 Juli 2026',
          headmaster: 'Drs. H. Mulyadi, M.Pd.',
          headmasterNip: '19670218 199303 1 004',
          viceCurriculum: '',
          viceCurriculumNip: ''
        },
        days: [
          { name: 'Senin', active: true, jp: 8 },
          { name: 'Selasa', active: true, jp: 8 },
          { name: 'Rabu', active: true, jp: 8 },
          { name: 'Kamis', active: true, jp: 8 },
          { name: 'Jumat', active: true, jp: 6 },
          { name: 'Sabtu', active: false, jp: 6 }
        ],
        breaks: [
          { id: 'b1', label: 'ISTIRAHAT 1', afterJP: 4, duration: 15 },
          { id: 'b2', label: 'ISTIRAHAT 2', afterJP: 6, duration: 25 }
        ],
        lockedSlots: [
          { id: 'l1', label: 'Upacara Bendera', day: 'Senin', jp: 1 }
        ],
        classes, subjects, teachers, assignments,
        rules: {
          noSplitOneJP: true,
          noSameTeacherSameClassSameDay: true,
          noCrossBreak: false,
          noRoomConflict: true,
          enforceFirstPeriod: true,
          distMode: 'min4',
          minTeacherDays: 4,
          weightDays: 8,
          weightFirstPeriod: 8,
          weightLastPeriod: 8,
          weightGap: 5,
          phase2Iter: 12000
        },
        printSettings: { cellMode: 'subject_teacher' },
        schedule: null
      };
    }

    function createPresetSMK() {
      const classes = [
        { id: 'c_tkj1', name: 'X-TKJ-1', grade: 'X', homeroom: 'Haikel Sansur, S.Kom.', homeroomNip: '19920810 202012 1 003' },
        { id: 'c_tkj2', name: 'X-TKJ-2', grade: 'X', homeroom: 'Andi Saputra, S.T.', homeroomNip: '19870422 201502 1 002' },
        { id: 'c_rpl1', name: 'XI-RPL-1', grade: 'XI', homeroom: 'Dina Mardiana, S.Kom.', homeroomNip: '19891112 201701 2 004' },
        { id: 'c_akl1', name: 'XI-AKL-1', grade: 'XI', homeroom: 'Sri Wahyuni, S.E.', homeroomNip: '19830519 200902 2 006' }
      ];
      const subjects = [
        { id: 's_pai', name: 'PAI & Budi Pekerti', code: 'PAI', room: '', antiSplit: true, firstPeriodOnly: false, color: '#059669' },
        { id: 's_pkn', name: 'Pendidikan Pancasila', code: 'PPKN', room: '', antiSplit: true, firstPeriodOnly: false, color: '#dc2626' },
        { id: 's_ind', name: 'Bahasa Indonesia', code: 'BIND', room: '', antiSplit: true, firstPeriodOnly: false, color: '#2563eb' },
        { id: 's_mtk', name: 'Matematika', code: 'MTK', room: '', antiSplit: true, firstPeriodOnly: false, color: '#7c3aed' },
        { id: 's_ing', name: 'Bahasa Inggris', code: 'BING', room: '', antiSplit: true, firstPeriodOnly: false, color: '#4f46e5' },
        { id: 's_sej', name: 'Sejarah', code: 'SEJ', room: '', antiSplit: true, firstPeriodOnly: false, color: '#d97706' },
        { id: 's_pjok', name: 'PJOK', code: 'PJOK', room: 'Lapangan', antiSplit: true, firstPeriodOnly: true, color: '#ea580c' },
        { id: 's_jarkom', name: 'Jaringan Komputer', code: 'JARKOM', room: 'Lab TKJ', antiSplit: true, firstPeriodOnly: false, color: '#0891b2' },
        { id: 's_pweb', name: 'Pemrograman Web', code: 'PWEB', room: 'Lab RPL', antiSplit: true, firstPeriodOnly: false, color: '#0d9488' },
        { id: 's_akun', name: 'Akuntansi Keuangan', code: 'AKUN', room: 'Lab AKL', antiSplit: true, firstPeriodOnly: false, color: '#be185d' },
        { id: 's_ipas', name: 'Projek IPAS', code: 'IPAS', room: '', antiSplit: true, firstPeriodOnly: false, color: '#65a30d' }
      ];
      const teachers = [
        { id: 't_1', name: 'Haikel Sansur, S.Kom.', code: 'HS', unavailableDays: [] },
        { id: 't_2', name: 'Andi Saputra, S.T.', code: 'AS', unavailableDays: [] },
        { id: 't_3', name: 'Dina Mardiana, S.Kom.', code: 'DM', unavailableDays: [] },
        { id: 't_4', name: 'Sri Wahyuni, S.E.', code: 'SW', unavailableDays: [] },
        { id: 't_5', name: 'Bambang Irawan, S.Pd.', code: 'BI', unavailableDays: [] },
        { id: 't_6', name: 'Ratna Dewi, S.Pd.', code: 'RD', unavailableDays: [] },
        { id: 't_7', name: 'Fauzan Hakim, S.Ag.', code: 'FH', unavailableDays: [] },
        { id: 't_8', name: 'Ilham Pratama, S.Pd.', code: 'IP', unavailableDays: [] }
      ];
      const assignments = [];
      // 37 JP per kelas (Senin-Kamis 8 JP, Jumat 6 JP, Upacara Senin JP 1)
      classes.forEach(cls => {
        const common = [
          { s: 's_pai', t: 't_7', jp: 3, pat: '3' },
          { s: 's_pkn', t: 't_7', jp: 2, pat: '2' },
          { s: 's_ind', t: 't_6', jp: 4, pat: '2+2' },
          { s: 's_mtk', t: 't_5', jp: 4, pat: '2+2' },
          { s: 's_ing', t: 't_6', jp: 4, pat: '2+2' },
          { s: 's_sej', t: 't_5', jp: 2, pat: '2' },
          { s: 's_pjok', t: 't_8', jp: 2, pat: '2' },
          { s: 's_ipas', t: 't_8', jp: 4, pat: '2+2' }
        ];
        common.forEach(i => assignments.push({ id: uid('a'), classId: cls.id, subjectId: i.s, teacherId: i.t, totalJP: i.jp, pattern: i.pat }));
        // Mapel produktif blok 4 JP (total 12 JP)
        if (cls.name.includes('TKJ')) {
          assignments.push({ id: uid('a'), classId: cls.id, subjectId: 's_jarkom', teacherId: cls.name === 'X-TKJ-1' ? 't_1' : 't_2', totalJP: 8, pattern: '4+4' });
          assignments.push({ id: uid('a'), classId: cls.id, subjectId: 's_pweb', teacherId: 't_3', totalJP: 4, pattern: '4' });
        } else if (cls.name.includes('RPL')) {
          assignments.push({ id: uid('a'), classId: cls.id, subjectId: 's_pweb', teacherId: 't_3', totalJP: 8, pattern: '4+4' });
          assignments.push({ id: uid('a'), classId: cls.id, subjectId: 's_jarkom', teacherId: 't_1', totalJP: 4, pattern: '4' });
        } else {
          assignments.push({ id: uid('a'), classId: cls.id, subjectId: 's_akun', teacherId: 't_4', totalJP: 8, pattern: '4+4' });
          assignments.push({ id: uid('a'), classId: cls.id, subjectId: 's_pweb', teacherId: 't_2', totalJP: 4, pattern: '4' });
        }
      });

      return {
        school: {
          name: 'SMKN 1 IV Koto Aur Malintang',
          level: 'SMK',
          startTime: '07:15',
          jpDuration: 45,
          printTitle: 'JADWAL PELAJARAN SEMESTER GANJIL',
          academicYear: 'Tahun Ajaran 2026/2027',
          signCityDate: 'Aur Malintang, 13 Juli 2026',
          headmaster: 'Drs. H. Syahrul, M.Pd.',
          headmasterNip: '19660814 199203 1 005',
          viceCurriculum: '',
          viceCurriculumNip: ''
        },
        days: [
          { name: 'Senin', active: true, jp: 8 },
          { name: 'Selasa', active: true, jp: 8 },
          { name: 'Rabu', active: true, jp: 8 },
          { name: 'Kamis', active: true, jp: 8 },
          { name: 'Jumat', active: true, jp: 6 },
          { name: 'Sabtu', active: false, jp: 6 }
        ],
        breaks: [
          { id: 'b1', label: 'ISTIRAHAT 1', afterJP: 4, duration: 15 },
          { id: 'b2', label: 'ISTIRAHAT 2', afterJP: 6, duration: 25 }
        ],
        lockedSlots: [
          { id: 'l1', label: 'Upacara Bendera', day: 'Senin', jp: 1 }
        ],
        classes, subjects, teachers, assignments,
        rules: {
          noSplitOneJP: true,
          noSameTeacherSameClassSameDay: true,
          noCrossBreak: false,
          noRoomConflict: true,
          enforceFirstPeriod: true,
          distMode: 'min4',
          minTeacherDays: 4,
          weightDays: 8,
          weightFirstPeriod: 8,
          weightLastPeriod: 8,
          weightGap: 5,
          phase2Iter: 12000
        },
        printSettings: { cellMode: 'full' },
        schedule: null
      };
    }

    // =========================================================================
    // STATE & LOCALSTORAGE (AMAN TRY/CATCH + MIGRASI)
    // =========================================================================
    let state = createPresetSMP();

    // Supabase: hanya admin terverifikasi dapat menyimpan state.
    const cloud = window.jadwalCloud || {};
    let adminUser = null;
    let revision = null;
    let _dbSaveTimer = null;
    let pendingSnapshot = null;
    let saving = false;
    let blocked = false;
    let draftKey = null;
    let oldDraft = null;

    function updateCloudStatus(message, tone = 'info') {
      const el = document.getElementById('cloudStatus');
      el.textContent = message;
      el.className = 'font-semibold flex-1 ' + ({
        error: 'text-rose-700', success: 'text-emerald-700',
        warning: 'text-amber-700', info: 'text-slate-600'
      }[tone] || 'text-slate-600');
    }
    function normalizeState(parsed) {
      if (!parsed || !['classes','subjects','teachers','assignments','days'].every(k => Array.isArray(parsed[k]))) {
        throw new Error('Format data jadwal tidak valid.');
      }
      const def = createPresetSMP();
      return {
        ...def, ...parsed,
        teachers: parsed.teachers.map(t => ({...t, slotRequests: teacherRequests(t)})),
        school: { ...def.school, ...(parsed.school || {}) },
        rules: { ...def.rules, ...(parsed.rules || {}) },
        printSettings: { ...def.printSettings, ...(parsed.printSettings || {}) },
        breaks: Array.isArray(parsed.breaks) ? parsed.breaks : def.breaks,
        lockedSlots: Array.isArray(parsed.lockedSlots) ? parsed.lockedSlots : def.lockedSlots
      };
    }
    function stashDraft() {
      if (!draftKey || !pendingSnapshot) return;
      try {
        localStorage.setItem(draftKey, JSON.stringify({ revision, state: pendingSnapshot }));
      } catch (err) {
        console.warn('Draft lokal tidak dapat disimpan:', err);
      }
      document.getElementById('draftButton').hidden = false;
    }
    function downloadPendingDraft() {
      const snapshot = pendingSnapshot || oldDraft?.state;
      if (!snapshot) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2)], {type:'application/json'}));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'JadwalPintarHaikel_draft.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    function saveState() {
      // Pengaturan cetak pengunjung tetap lokal di memorinya, tidak ke database.
      if (!IS_ADMIN || !adminUser) return;
      pendingSnapshot = JSON.parse(JSON.stringify(state));
      stashDraft();
      if (blocked) {
        updateCloudStatus('Sinkronisasi tertahan. Unduh draft, lalu muat ulang dan bandingkan jadwal.', 'error');
        return;
      }
      updateCloudStatus('Perubahan belum tersimpan…', 'warning');
      clearTimeout(_dbSaveTimer);
      _dbSaveTimer = setTimeout(flushSave, 600);
    }
    async function saveNow() {
      if (!IS_ADMIN || blocked) return false;
      if (!pendingSnapshot) saveState();
      return await flushSave();
    }
    async function flushSave() {
      clearTimeout(_dbSaveTimer);
      if (!IS_ADMIN || blocked || !cloud.client) return false;
      if (saving) return false;
      if (!pendingSnapshot) return true;
      saving = true;
      updateCloudStatus('Menyimpan ke Supabase…');
      try {
        while (pendingSnapshot) {
          const snapshot = pendingSnapshot;
          const request = revision === null
            ? cloud.client.from('app_state').insert({id: 1, state_json: snapshot})
            : cloud.client.from('app_state').update({state_json: snapshot}).eq('id', 1).eq('revision', revision);
          const { data, error } = await request.select('revision,updated_at').maybeSingle();
          if (error) {
            if (error.code === '23505') {
              blocked = true;
              throw new Error('Jadwal telah disimpan dari perangkat lain.');
            }
            throw error;
          }
          if (!data) {
            blocked = true;
            throw new Error('Data telah berubah di server atau izin admin dicabut.');
          }
          revision = data.revision;
          if (pendingSnapshot === snapshot) pendingSnapshot = null;
          else stashDraft();
        }
        try { if (draftKey) localStorage.removeItem(draftKey); } catch (_) {}
        oldDraft = null;
        document.getElementById('draftButton').hidden = true;
        document.getElementById('reloadCloudButton').hidden = true;
        updateCloudStatus('Tersimpan di Supabase • ' + new Date().toLocaleTimeString('id-ID'), 'success');
        return true;
      } catch (error) {
        console.warn('Gagal menyimpan:', error);
        stashDraft();
        document.getElementById('reloadCloudButton').hidden = false;
        updateCloudStatus(blocked
          ? 'Data server berubah atau akses ditolak. Unduh draft sebelum memuat ulang.'
          : 'Gagal menyimpan. Coba tombol Simpan ke Server atau unduh draft.', 'error');
        return false;
      } finally {
        saving = false;
      }
    }
    window.addEventListener('beforeunload', event => {
      if (pendingSnapshot || saving) {
        event.preventDefault();
        event.returnValue = '';
      }
    });

    async function initializeCloud() {
      let authWarning = null;
      let loaded = false;
      if (cloud.client) {
        try { adminUser = await cloud.getAdmin(); }
        catch (err) { console.warn('Verifikasi admin gagal:', err); authWarning = 'Verifikasi admin gagal. Login kembali jika diperlukan.'; }
        try {
          const { data, error } = await cloud.client.from('app_state')
            .select('state_json,revision,updated_at').eq('id', 1).maybeSingle();
          if (error) throw error;
          if (data) {
            state = normalizeState(data.state_json);
            revision = data.revision;
            if (state.schedule) solverProgress.hard = getDetailedConflicts().length;
            updateCloudStatus('Jadwal online • diperbarui ' + new Date(data.updated_at).toLocaleString('id-ID'), 'success');
          } else {
            updateCloudStatus('Belum ada data di server. ' + (adminUser ? 'Silakan isi data atau impor backup JSON, lalu simpan.' : 'Menunggu jadwal dari admin.'), 'warning');
          }
          loaded = true;
        } catch (err) {
          console.warn('Gagal membaca jadwal:', err);
          updateCloudStatus('Jadwal online gagal dimuat. Periksa koneksi dan jalankan SQL setup.', 'error');
          document.getElementById('reloadCloudButton').hidden = false;
        }
      } else {
        updateCloudStatus(cloud.error || 'Supabase belum tersedia.', 'warning');
      }
      IS_ADMIN = !!adminUser && loaded;
      if (!IS_ADMIN && revision === null) state = { ...state, classes: [], subjects: [], teachers: [], assignments: [], schedule: null };
      if (authWarning && loaded) updateCloudStatus(authWarning, 'warning');
      document.querySelectorAll('[data-admin-only]').forEach(el => el.hidden = !IS_ADMIN);
      document.querySelectorAll('[data-guest-only]').forEach(el => el.hidden = IS_ADMIN);
      document.getElementById('saveCloudButton').hidden = !IS_ADMIN;
      document.getElementById('navScheduleLabel').textContent = IS_ADMIN ? '4. Jadwal & Editor' : 'Jadwal Pelajaran';
      document.getElementById('navFairnessLabel').textContent = '5. Keadilan Guru';
      applyFairnessAccess();
      if (IS_ADMIN) {
        draftKey = 'JadwalPintarHaikel_draft_' + window.JADWAL_CONFIG.supabaseUrl + '_' + adminUser.id;
        try {
          oldDraft = JSON.parse(localStorage.getItem(draftKey) || 'null');
          if (oldDraft?.state) {
            document.getElementById('draftButton').hidden = false;
            if (oldDraft.revision === revision && window.confirm('Ada draft lokal yang belum tersimpan. Pulihkan draft tersebut?')) {
              state = normalizeState(oldDraft.state);
              pendingSnapshot = JSON.parse(JSON.stringify(state));
              updateCloudStatus('Draft dipulihkan. Klik Simpan ke Server untuk menerbitkannya.', 'warning');
            } else {
              updateCloudStatus('Draft lama tersedia. Unduh dan periksa sebelum mengimpor kembali; data server tidak diubah.', 'warning');
            }
          }
        } catch (err) { console.warn('Draft tidak dapat dipulihkan:', err); }
        document.getElementById('logoutLink').addEventListener('click', async event => {
          event.preventDefault();
          if (saving) { showToast('Tunggu proses penyimpanan selesai.', 'warning'); return; }
          if (pendingSnapshot && !await flushSave()) {
            if (!window.confirm('Perubahan belum tersimpan. Keluar tanpa menerbitkannya? Unduh draft dahulu jika diperlukan.')) return;
          }
          const { error } = await cloud.client.auth.signOut({scope:'local'});
          if (error) { showToast('Logout gagal. Coba lagi.', 'error'); return; }
          // Draft yang gagal disimpan tetap tersedia bagi admin yang sama.
          pendingSnapshot = null;
          window.location.replace('./index.html');
        });
        cloud.client.auth.onAuthStateChange((event) => {
          if (event === 'SIGNED_OUT') {
            IS_ADMIN = false;
            clearTimeout(_dbSaveTimer);
            // Logout dari tab lain: hentikan editor dan pertahankan draft.
            document.querySelectorAll('[data-admin-only]').forEach(el => el.hidden = true);
            document.getElementById('saveCloudButton').hidden = true;
            document.getElementById('navScheduleLabel').textContent='Jadwal Pelajaran';
            applyFairnessAccess();
            updateCloudStatus('Sesi admin berakhir. Unduh draft jika perlu, lalu login kembali.', 'warning');
            document.getElementById('reloadCloudButton').hidden = false;
            document.querySelectorAll('[data-guest-only]').forEach(el => el.hidden = false);
            switchTab('tab4');
          }
        });
      }
      ensureSelections();
      switchTab(IS_ADMIN ? 'tab1' : 'tab4');
      document.getElementById('mainContent').hidden = false;
    }

    function ensureSelections() {
      if (!selectedClassId || !state.classes.some(c => c.id === selectedClassId)) {
        selectedClassId = state.classes[0]?.id || null;
      }
      if (!selectedTeacherId || !state.teachers.some(t => t.id === selectedTeacherId)) {
        selectedTeacherId = state.teachers[0]?.id || null;
      }
      const active = getActiveDays();
      if (!active.some(d => d.name === selectedMasterDay)) {
        selectedMasterDay = active[0]?.name || 'Senin';
      }
      if (selectedTeacherMasterDay !== 'ALL' && !active.some(d=>d.name===selectedTeacherMasterDay)) selectedTeacherMasterDay='ALL';
    }

    function loadPreset(level) {
      openConfirmModal(
        `Muat Preset ${level}`,
        `Seluruh data sekolah, kelas, mapel, guru, penugasan, dan jadwal saat ini akan diganti dengan data contoh ${level}. Lanjutkan?`,
        () => {
          if (level === 'SMP') state = createPresetSMP();
          else if (level === 'SMA') state = createPresetSMA();
          else state = createPresetSMK();
          selectedClassId = null;
          selectedTeacherId = null;
          editorSelectedSlot = null;
          saveState();
          ensureSelections();
          renderAll();
          showToast(`Preset ${level} berhasil dimuat!`, 'success');
        }
      );
    }

    // =========================================================================
    // BACKUP JSON, IMPORT JSON, UNDUH .HTML
    // =========================================================================
    function exportBackupJSON() {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `JadwalPintarHaikel_${(state.school.level || 'SMP')}_${new Date().toISOString().slice(0,10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Backup JSON berhasil diunduh.', 'success');
    }

    function normalizeImportedBackup(parsed,current=state){
      // Only specifically marked schedule-update packages merge print metadata.
      // Ordinary user backups still restore their own saved metadata without surprises.
      if(['NV_V28','HK_RZ_V30','NO_FULL_V32'].includes(parsed?.__jadwalUpdate)){
        const {__jadwalUpdate,...rest}=parsed;
        parsed=rest;
        const currentIds=new Set((current?.classes||[]).map(c=>c.id));
        const incomingClasses=Array.isArray(parsed.classes)?parsed.classes:[];
        const sameIds=incomingClasses.length>0&&incomingClasses.length===currentIds.size&&incomingClasses.every(c=>currentIds.has(c.id));
        const sameName=!!normalizedCode(current?.school?.name)&&normalizedCode(current.school.name)===normalizedCode(parsed.school?.name);
        if(sameName||sameIds){
          const currentSchool=current.school||{},school={...parsed.school};
          for(const k of ['printTitle','academicYear','signCityDate','headmaster','headmasterNip','viceCurriculum','viceCurriculumNip']){
            if(Object.prototype.hasOwnProperty.call(currentSchool,k))school[k]=currentSchool[k];
          }
          const byId=new Map((current.classes||[]).map(c=>[c.id,c]));
          const classes=incomingClasses.map(c=>{
            const before=byId.get(c.id);
            if(!before)return c;
            const x={...c};
            for(const k of ['homeroom','homeroomNip'])if(Object.prototype.hasOwnProperty.call(before,k))x[k]=before[k];
            return x;
          });
          parsed={...parsed,school,classes,printSettings:{...parsed.printSettings,...current.printSettings}};
        }
      }
      return normalizeState(parsed);
    }
    function importBackupJSON(ev) {
      if(!IS_ADMIN||workerRunning)return;
      const file = ev.target.files?.[0];
      ev.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if(!IS_ADMIN||workerRunning)return;
        try {
          const parsed = JSON.parse(reader.result);
          state = normalizeImportedBackup(parsed);
          ensureSelections();
          saveState();
          renderAll();
          showToast('Data JSON berhasil dimuat!', 'success');
        } catch (err) {
          showToast('Gagal membaca file JSON: ' + err.message, 'error');
        }
      };
      reader.readAsText(file);
    }

    function downloadSingleHTML() {
      if (!state.schedule) { showToast('Buat jadwal terlebih dahulu.', 'warning'); return; }
      const styles = document.querySelector('head style').textContent;
      const pages = state.classes.map(c => buildFormalPrintPageHTML(c)).join('');
      const htmlContent = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(state.school.name)} — Jadwal Pelajaran</title><style>${styles} body{padding:1rem} .print-page{background:#fff;margin:1rem auto;max-width:1100px;padding:1.5rem;box-shadow:0 1px 8px #ddd} @media print{body{padding:0}}</style></head><body><div class="no-print" style="text-align:center"><button onclick="window.print()">Cetak / Simpan PDF</button><p>Salinan jadwal (offline, hanya baca)</p></div>${pages}</body></html>`;
      const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'JadwalPintarHaikel.html';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Salinan file JadwalPintarHaikel.html berhasil diunduh.', 'success');
    }

    // =========================================================================
    // NAVIGASI TAB
    // =========================================================================
    // Hanya admin terverifikasi yang melihat menu/panel Keadilan Guru.
    // Dipanggil juga saat startup dan logout agar hasil render lama dibersihkan.
    function applyFairnessAccess(){
      document.querySelectorAll('.nav-tab').forEach(btn=>{
        if(btn.dataset.tab==='tab5')btn.hidden=!IS_ADMIN;
      });
      const panel=document.getElementById('tab5');
      if(panel){
        panel.hidden=!IS_ADMIN;
        if(!IS_ADMIN){panel.innerHTML='';panel.classList.add('hidden');}
      }
    }

    function switchTab(tabId) {
      if(!IS_ADMIN)tabId='tab4';
      if(!['tab1','tab2','tab3','tab4','tab5'].includes(tabId))tabId='tab4';
      applyFairnessAccess();
      currentTab = tabId;
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
      const activePanel = document.getElementById(tabId);
      if (activePanel) activePanel.classList.remove('hidden');

      document.querySelectorAll('.nav-tab').forEach(btn => {
        const isActive = btn.dataset.tab === tabId;
        btn.className = `nav-tab whitespace-nowrap px-3.5 sm:px-5 py-3 text-xs sm:text-sm font-semibold border-b-2 transition flex items-center gap-2 cursor-pointer ${
          isActive
            ? 'border-blue-400 text-white bg-slate-900/50'
            : 'border-transparent text-slate-300 hover:text-white hover:bg-slate-700/40'
        }`;
      });
      renderCurrentTab();
      if (window.lucide) window.lucide?.createIcons();
    }

    function renderCurrentTab() {
      if(!IS_ADMIN&&currentTab!=='tab4'){switchTab('tab4');return;}
      document.getElementById('headerBadgeLevel').textContent = state.school.level || 'SMP';
      if (currentTab === 'tab1') renderTab1();
      else if (currentTab === 'tab2') renderTab2();
      else if (currentTab === 'tab3') renderTab3();
      else if (currentTab === 'tab4') renderTab4();
      else if (currentTab === 'tab5') renderTab5();
      if (window.lucide) window.lucide?.createIcons();
    }

    function renderAll() {
      ensureSelections();
      renderCurrentTab();
    }

    // =========================================================================
    // TAB 1: SEKOLAH & WAKTU
    // =========================================================================
    function renderTab1() {
      const el = document.getElementById('tab1');
      const activeDays = getActiveDays();
      const cap = getTotalWeeklyCapacity();

      el.innerHTML = `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-100">
            <div>
              <h2 class="text-lg font-bold text-slate-900 flex items-center gap-2">
                <i data-lucide="school" class="w-5 h-5 text-blue-600"></i> Profil Sekolah & Preset Cepat
              </h2>
              <p class="text-xs text-slate-500 mt-0.5">Kapasitas slot belajar aktif saat ini: <strong class="text-blue-700">${cap} JP / minggu</strong> (${activeDays.length} hari aktif, dikurangi ${state.lockedSlots.length} slot terkunci)</p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button onclick="loadPreset('SMP')" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 transition cursor-pointer">Muat Preset SMP</button>
              <button onclick="loadPreset('SMA')" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 transition cursor-pointer">Muat Preset SMA</button>
              <button onclick="loadPreset('SMK')" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition cursor-pointer">Muat Preset SMK</button>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div class="md:col-span-2">
              <label class="block text-xs font-semibold text-slate-700 mb-1">Nama Sekolah</label>
              <input type="text" value="${escapeHtml(state.school.name)}" onchange="updateSchoolField('name', this.value)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Jenjang</label>
              <select onchange="updateSchoolField('level', this.value)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-white">
                <option value="SMP" ${state.school.level==='SMP'?'selected':''}>SMP / MTs</option>
                <option value="SMA" ${state.school.level==='SMA'?'selected':''}>SMA / MA</option>
                <option value="SMK" ${state.school.level==='SMK'?'selected':''}>SMK / MAK</option>
              </select>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">Jam Mulai</label>
                <input type="time" value="${escapeHtml(state.school.startTime)}" onchange="updateSchoolField('startTime', this.value)" class="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">Menit / JP</label>
                <input type="number" min="20" max="60" value="${state.school.jpDuration}" onchange="updateSchoolField('jpDuration', Math.max(20, Math.min(60, Number(this.value)||40)))" class="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
              </div>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <!-- Hari Aktif -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
            <h3 class="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
              <i data-lucide="calendar-days" class="w-4 h-4 text-blue-600"></i> Hari Aktif & Jumlah JP
            </h3>
            <div class="space-y-2.5">
              ${state.days.map((d, idx) => `
                <div class="flex items-center justify-between gap-3 p-2.5 rounded-xl border ${d.active ? 'border-blue-200 bg-blue-50/40' : 'border-slate-200 bg-slate-50 opacity-70'}">
                  <label class="flex items-center gap-2.5 text-sm font-semibold text-slate-800 cursor-pointer flex-1">
                    <input type="checkbox" ${d.active ? 'checked' : ''} onchange="toggleDayActive(${idx}, this.checked)" class="w-4 h-4 text-blue-600 rounded focus:ring-blue-500" />
                    ${d.name}
                  </label>
                  <div class="flex items-center gap-1.5">
                    <input type="number" min="1" max="12" value="${d.jp}" ${!d.active?'disabled':''} onchange="updateDayJP(${idx}, this.value)" class="w-16 px-2 py-1 text-center text-sm font-semibold rounded-lg border border-slate-300 bg-white disabled:bg-slate-100" />
                    <span class="text-xs text-slate-500 font-medium">JP</span>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- Jeda Istirahat -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 flex flex-col">
            <div class="flex items-center justify-between mb-3">
              <h3 class="text-sm font-bold text-slate-900 flex items-center gap-2">
                <i data-lucide="coffee" class="w-4 h-4 text-amber-600"></i> Jeda Istirahat
              </h3>
              <button onclick="addBreak()" class="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-semibold cursor-pointer">+ Tambah</button>
            </div>
            ${specialOn()?'<div class="text-xs bg-indigo-50 text-indigo-800 rounded-lg p-2 mb-2">Aturan khusus aktif: istirahat 1 Senin 10.30–10.45; Selasa–Jumat 09.45–10.00. Istirahat 2 Senin–Kamis 12.15–12.40; Jumat 12.15–13.00. Daftar di bawah menunjukkan pengaturan dasar per hari.</div>':''}
            <div class="space-y-2.5 flex-1">
              ${state.breaks.length ? state.breaks.map((b, idx) => `
                <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                  <div class="flex items-center gap-2">
                    <input type="text" value="${escapeHtml(b.label)}" onchange="updateBreak(${idx}, 'label', this.value)" class="flex-1 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold" placeholder="Label" />
                    <button onclick="removeBreak(${idx})" class="p-1 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                  </div>
                  <div class="grid grid-cols-2 gap-2 text-xs">
                    <label class="flex items-center gap-1.5 text-slate-600">
                      Setelah JP:
                      <input type="number" min="1" max="12" value="${b.afterJP}" onchange="updateBreak(${idx}, 'afterJP', Number(this.value))" class="w-12 px-1.5 py-1 rounded border border-slate-300 bg-white text-center font-semibold" />
                    </label>
                    <label class="flex items-center gap-1.5 text-slate-600">
                      Durasi:
                      <input type="number" min="5" max="90" value="${b.duration}" onchange="updateBreak(${idx}, 'duration', Number(this.value))" class="w-12 px-1.5 py-1 rounded border border-slate-300 bg-white text-center font-semibold" /> mnt
                    </label>
                  </div>
                                    <div class="text-xs">
                    <label class="flex items-center gap-1.5 text-slate-600">
                      Berlaku Hari:
                      <select onchange="updateBreak(${idx}, 'days', this.value)" class="flex-1 px-2 py-1 rounded border border-slate-300 bg-white font-semibold">
                        <option value="ALL" ${(!b.days || b.days==='ALL')?'selected':''}>Semua Hari</option>
                        <option value="NON_JUMAT" ${b.days==='NON_JUMAT'?'selected':''}>Selain Jumat (Sen–Kam/Sab)</option>
                        <option value="NON_SENIN" ${b.days==='NON_SENIN'?'selected':''}>Selain Senin (Sel–Sab)</option>
                        <option value="Jumat" ${b.days==='Jumat'?'selected':''}>Khusus Jumat (Sholat Jum'at)</option>
                        ${DAYS_LIST.filter(d => d !== 'Jumat').map(dn => `<option value="${dn}" ${b.days===dn?'selected':''}>Khusus ${dn}</option>`).join('')}
                      </select>
                    </label>
                  </div>

                </div>
              `).join('') : '<p class="text-xs text-slate-400 italic py-4 text-center">Belum ada jeda istirahat.</p>'}
            </div>
          </div>

          <!-- Slot Terkunci -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 flex flex-col">
            <div class="flex items-center justify-between mb-3">
              <h3 class="text-sm font-bold text-slate-900 flex items-center gap-2">
                <i data-lucide="lock" class="w-4 h-4 text-slate-600"></i> Slot Terkunci (Non-Pelajaran)
              </h3>
              <button onclick="addLockedSlot()" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-xs font-semibold cursor-pointer">+ Tambah</button>
            </div>
            <div class="space-y-2.5 flex-1">
              ${state.lockedSlots.length ? state.lockedSlots.map((s, idx) => `
                <div class="p-2.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                  <div class="flex items-center gap-2">
                    <input type="text" value="${escapeHtml(s.label)}" onchange="updateLockedSlot(${idx}, 'label', this.value)" class="flex-1 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold" placeholder="Label (mis: Upacara)" />
                    <button onclick="removeLockedSlot(${idx})" class="p-1 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                  </div>
                  <div class="grid grid-cols-2 gap-2 text-xs">
                    <select onchange="updateLockedSlot(${idx}, 'day', this.value)" class="px-2 py-1 rounded border border-slate-300 bg-white">
                      ${DAYS_LIST.map(dn => `<option value="${dn}" ${s.day===dn?'selected':''}>${dn}</option>`).join('')}
                    </select>
                    <label class="flex items-center gap-1.5 text-slate-600">
                      JP ke-:
                      <input type="number" min="1" max="12" value="${s.jp}" onchange="updateLockedSlot(${idx}, 'jp', Number(this.value))" class="w-12 px-1.5 py-1 rounded border border-slate-300 bg-white text-center font-semibold" />
                    </label>
                  </div>
                </div>
              `).join('') : '<p class="text-xs text-slate-400 italic py-4 text-center">Belum ada slot terkunci.</p>'}
            </div>
          </div>
        </div>

        <!-- Pengaturan Kop, Judul Cetak & Tanda Tangan -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
          <h3 class="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2">
            <i data-lucide="file-signature" class="w-4 h-4 text-blue-600"></i> Pengaturan Kop, Judul Cetak & Tanda Tangan
          </h3>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div class="md:col-span-2">
              <label class="block text-xs font-semibold text-slate-700 mb-1">Judul Jadwal Cetak</label>
              <input type="text" value="${escapeHtml(state.school.printTitle)}" onchange="updateSchoolField('printTitle', this.value)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Tahun Ajaran</label>
              <input type="text" value="${escapeHtml(state.school.academicYear)}" onchange="updateSchoolField('academicYear', this.value)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Kota & Tanggal Tanda Tangan</label>
              <input type="text" value="${escapeHtml(state.school.signCityDate)}" onchange="updateSchoolField('signCityDate', this.value)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Nama Kepala Sekolah</label>
              <input type="text" value="${escapeHtml(state.school.headmaster)}" onchange="updateSchoolField('headmaster', this.value)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">NIP Kepala Sekolah</label>
              <input type="text" value="${escapeHtml(state.school.headmasterNip)}" onchange="updateSchoolField('headmasterNip', this.value)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
            </div>
            <div>
              <label for="viceCurriculumName" class="block text-xs font-semibold text-slate-700 mb-1">Nama Wakil Kepala Sekolah Bidang Kurikulum</label>
              <input id="viceCurriculumName" type="text" value="${escapeHtml(state.school.viceCurriculum)}" onchange="updateSchoolField('viceCurriculum', this.value)" placeholder="Nama lengkap &amp; gelar" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
            </div>
            <div>
              <label for="viceCurriculumNip" class="block text-xs font-semibold text-slate-700 mb-1">NIP Wakil Kurikulum</label>
              <input id="viceCurriculumNip" type="text" value="${escapeHtml(state.school.viceCurriculumNip)}" onchange="updateSchoolField('viceCurriculumNip', this.value)" placeholder="NIP (bila ada)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 outline-none" />
            </div>
          </div>
        </div>
      `;
    }

    function updateSchoolField(field, val) {
      if (!IS_ADMIN) return;
      state.school[field] = val;
      saveState();
      if (field === 'level') document.getElementById('headerBadgeLevel').textContent = val;
    }
    function toggleDayActive(idx, checked) {
      state.days[idx].active = checked;
      ensureSelections();
      saveState();
      renderTab1();
    }
    function updateDayJP(idx, val) {
      state.days[idx].jp = Math.max(1, Math.min(12, Number(val) || 1));
      saveState();
      renderTab1();
    }
    function addBreak() {
      state.breaks.push({ id: uid('b'), label: 'ISTIRAHAT', afterJP: 4, duration: 15 });
      saveState(); renderTab1();
    }
    function updateBreak(idx, field, val) {
      state.breaks[idx][field] = val;
      saveState();
    }
    function removeBreak(idx) {
      state.breaks.splice(idx, 1);
      saveState(); renderTab1();
    }
    function addLockedSlot() {
      state.lockedSlots.push({ id: uid('l'), label: 'Upacara / Literasi', day: 'Senin', jp: 1 });
      saveState(); renderTab1();
    }
    function updateLockedSlot(idx, field, val) {
      state.lockedSlots[idx][field] = val;
      saveState(); renderTab1();
    }
    function removeLockedSlot(idx) {
      state.lockedSlots.splice(idx, 1);
      saveState(); renderTab1();
    }

    // =========================================================================
    // TAB 2: MAPEL, GURU & AMPUAN (4 SUB-TAB)
    // =========================================================================
    function renderTab2() {
      const el = document.getElementById('tab2');
      el.innerHTML = `
        <div class="flex flex-wrap items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
          ${[
            { id: 'classes', label: 'Kelas / Rombel', count: state.classes.length, icon: 'layout-grid' },
            { id: 'subjects', label: 'Mata Pelajaran', count: state.subjects.length, icon: 'book-open' },
            { id: 'teachers', label: 'Guru & Request Hari/Jam', count: state.teachers.length, icon: 'user-check' },
            { id: 'assignments', label: 'Penugasan / Ampuan', count: state.assignments.length, icon: 'link' }
          ].map(st => `
            <button onclick="currentSubTab='${st.id}'; renderTab2(); window.lucide?.createIcons();" class="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${
              currentSubTab === st.id ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }">
              <i data-lucide="${st.icon}" class="w-4 h-4"></i>
              <span>${st.label}</span>
              <span class="px-1.5 py-0.5 text-[10px] rounded-full ${currentSubTab === st.id ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}">${st.count}</span>
            </button>
          `).join('')}
        </div>
        <div id="subTabContent"></div>
      `;
      const container = document.getElementById('subTabContent');
      if (currentSubTab === 'classes') renderSubClasses(container);
      else if (currentSubTab === 'subjects') renderSubSubjects(container);
      else if (currentSubTab === 'teachers') renderSubTeachers(container);
      else renderSubAssignments(container);
    }

    function renderSubClasses(container) {
      const cap = getTotalWeeklyCapacity();
      container.innerHTML = `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 mb-5">
          <h3 class="text-sm font-bold text-slate-900 mb-3">Tambah Kelas / Rombel</h3>
          <form onsubmit="handleAddClass(event)" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input id="clsName" required placeholder="Nama Kelas (mis: 7C)" class="px-3 py-2 rounded-lg border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
            <input id="clsGrade" required placeholder="Tingkat (mis: VII)" class="px-3 py-2 rounded-lg border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
            <input id="clsHomeroom" placeholder="Nama Wali Kelas" class="px-3 py-2 rounded-lg border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
            <input id="clsNip" placeholder="NIP Wali Kelas (opsional)" class="px-3 py-2 rounded-lg border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
            <button type="submit" class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer">+ Tambah Kelas</button>
          </form>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          ${state.classes.map((cls, idx) => {
            const totalJP = state.assignments.filter(a => a.classId === cls.id).reduce((s, a) => s + Number(a.totalJP || 0), 0);
            const badgeClass = totalJP === cap
              ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
              : totalJP < cap
                ? 'bg-amber-100 text-amber-700 border-amber-200'
                : 'bg-rose-100 text-rose-700 border-rose-200';
            const statusText = totalJP === cap ? 'PAS' : totalJP < cap ? `Kurang ${cap - totalJP}` : `Lebih ${totalJP - cap}`;
            return `
              <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <div class="flex items-center gap-2">
                      <h4 class="text-base font-extrabold text-slate-900">${escapeHtml(cls.name)}</h4>
                      <span class="px-2 py-0.5 text-[10px] font-bold rounded bg-slate-100 text-slate-600">Tingkat ${escapeHtml(cls.grade)}</span>
                    </div>
                    <div class="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badgeClass}">
                      ${totalJP} / ${cap} JP &bull; ${statusText}
                    </div>
                  </div>
                  <button onclick="deleteClass('${cls.id}')" class="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer" title="Hapus kelas"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                </div>
                <div class="pt-2 border-t border-slate-100 space-y-2">
                  <div>
                    <label class="block text-[10px] font-semibold text-slate-500 uppercase">Wali Kelas</label>
                    <input type="text" value="${escapeHtml(cls.homeroom)}" onchange="updateClassField(${idx}, 'homeroom', this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                  <div>
                    <label class="block text-[10px] font-semibold text-slate-500 uppercase">NIP Wali Kelas</label>
                    <input type="text" value="${escapeHtml(cls.homeroomNip)}" onchange="updateClassField(${idx}, 'homeroomNip', this.value)" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs font-medium outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    function handleAddClass(e) {
      e.preventDefault();
      const name = document.getElementById('clsName').value.trim();
      const grade = document.getElementById('clsGrade').value.trim();
      const homeroom = document.getElementById('clsHomeroom').value.trim();
      const homeroomNip = document.getElementById('clsNip').value.trim();
      if (!name) return;
      state.classes.push({ id: uid('c'), name, grade, homeroom, homeroomNip });
      ensureSelections(); saveState(); renderTab2(); window.lucide?.createIcons();
      showToast(`Kelas ${name} ditambahkan.`, 'success');
    }
    function updateClassField(idx, field, val) {
      state.classes[idx][field] = val;
      saveState();
    }
    function deleteClass(id) {
      openConfirmModal('Hapus Kelas', 'Menghapus kelas juga akan menghapus penugasan pada kelas tersebut. Lanjutkan?', () => {
        state.classes = state.classes.filter(c => c.id !== id);
        state.assignments = state.assignments.filter(a => a.classId !== id);
        ensureSelections(); saveState(); renderTab2(); window.lucide?.createIcons();
        showToast('Kelas dihapus.', 'info');
      });
    }

    function renderSubSubjects(container) {
      container.innerHTML = `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 mb-5">
          <h3 class="text-sm font-bold text-slate-900 mb-3">Tambah Mata Pelajaran</h3>
          <form onsubmit="handleAddSubject(event)" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-center">
            <input id="subName" required placeholder="Nama Mapel" class="lg:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
            <input id="subCode" required placeholder="Kode (MTK)" class="px-3 py-2 rounded-lg border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
            <input id="subRoom" placeholder="Ruang Khusus (opsional)" class="px-3 py-2 rounded-lg border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
            <div class="flex flex-col gap-1 text-xs text-slate-700">
              <label class="flex items-center gap-1.5 cursor-pointer"><input id="subAntiSplit" type="checkbox" checked class="rounded text-blue-600" /> Anti Pecah 1 JP</label>
              <label class="flex items-center gap-1.5 cursor-pointer"><input id="subFirst" type="checkbox" class="rounded text-orange-600" /> Wajib Jam ke-1</label>
            </div>
            <button type="submit" class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer">+ Tambah</button>
          </form>
        </div>

        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
              <tr>
                <th class="px-4 py-3">Kode</th>
                <th class="px-4 py-3">Nama Mata Pelajaran</th>
                <th class="px-4 py-3">Ruang Khusus</th>
                <th class="px-4 py-3 text-center">Anti Pecah 1 JP</th>
                <th class="px-4 py-3 text-center">Wajib Jam Pertama</th>
                <th class="px-4 py-3 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${state.subjects.map((s, idx) => `
                <tr class="hover:bg-slate-50">
                  <td class="px-4 py-2.5"><span class="inline-block px-2 py-0.5 rounded text-xs font-bold text-white" style="background:${s.color || '#2563eb'}">${escapeHtml(s.code)}</span></td>
                  <td class="px-4 py-2.5 font-semibold text-slate-800">${escapeHtml(s.name)}</td>
                  <td class="px-4 py-2.5">
                    <input type="text" value="${escapeHtml(s.room || '')}" placeholder="Kelas Reguler" onchange="state.subjects[${idx}].room=this.value.trim(); saveState();" class="px-2 py-1 rounded border border-slate-200 text-xs w-36 bg-slate-50 focus:bg-white" />
                  </td>
                  <td class="px-4 py-2.5 text-center">
                    <button onclick="state.subjects[${idx}].antiSplit=!state.subjects[${idx}].antiSplit; saveState(); renderTab2(); window.lucide?.createIcons();" class="px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${s.antiSplit ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-500'}">
                      ${s.antiSplit ? 'Aktif (Min 2 JP)' : 'Bebas'}
                    </button>
                  </td>
                  <td class="px-4 py-2.5 text-center">
                    <button onclick="state.subjects[${idx}].firstPeriodOnly=!state.subjects[${idx}].firstPeriodOnly; saveState(); renderTab2(); window.lucide?.createIcons();" class="px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${s.firstPeriodOnly ? 'bg-orange-100 text-orange-700' : 'bg-slate-100 text-slate-500'}">
                      ${s.firstPeriodOnly ? 'Wajib Jam ke-1' : 'Bebas'}
                    </button>
                  </td>
                  <td class="px-4 py-2.5 text-center">
                    <button onclick="deleteSubject('${s.id}')" class="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    function handleAddSubject(e) {
      e.preventDefault();
      const name = document.getElementById('subName').value.trim();
      const code = document.getElementById('subCode').value.trim().toUpperCase();
      const room = document.getElementById('subRoom').value.trim();
      const antiSplit = document.getElementById('subAntiSplit').checked;
      const firstPeriodOnly = document.getElementById('subFirst').checked;
      const color = SUBJECT_COLORS[state.subjects.length % SUBJECT_COLORS.length];
      state.subjects.push({ id: uid('s'), name, code, room, antiSplit, firstPeriodOnly, color });
      saveState(); renderTab2(); window.lucide?.createIcons();
      showToast(`Mapel ${name} ditambahkan.`, 'success');
    }
    function deleteSubject(id) {
      openConfirmModal('Hapus Mapel', 'Penugasan yang memakai mapel ini juga akan dihapus. Lanjutkan?', () => {
        state.subjects = state.subjects.filter(s => s.id !== id);
        state.assignments = state.assignments.filter(a => a.subjectId !== id);
        saveState(); renderTab2(); window.lucide?.createIcons();
      });
    }

    function renderSubTeachers(container) {
      if (!IS_ADMIN) return;
      const activeDays = getActiveDays();
      container.innerHTML = `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 mb-5">
          <h3 class="text-sm font-bold text-slate-900 mb-3">Tambah Guru</h3>
          <form onsubmit="handleAddTeacher(event)" class="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input id="tchName" required placeholder="Nama Lengkap & Gelar" class="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
            <input id="tchCode" required placeholder="Kode Guru (mis: HS)" class="px-3 py-2 rounded-lg border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
            <button type="submit" class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer">+ Tambah Guru</button>
          </form>
        </div>

        ${renderTeacherRequestPanel()}
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
              <tr>
                <th class="px-4 py-3">Kode</th>
                <th class="px-4 py-3">Nama Guru</th>
                <th class="px-4 py-3">Beban & Mapel</th>
                <th class="px-4 py-3">Hari Tersedia (klik untuk ubah)</th>
                <th class="px-4 py-3">Request JP</th>
                <th class="px-4 py-3 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${state.teachers.map((t, idx) => {
                const tAssigns = state.assignments.filter(a => a.teacherId === t.id);
                const totalJP = tAssigns.reduce((s, a) => s + Number(a.totalJP || 0), 0);
                const codes = [...new Set(tAssigns.map(a => state.subjects.find(s => s.id === a.subjectId)?.code).filter(Boolean))];
                const unavail = t.unavailableDays || [];
                return `
                  <tr class="hover:bg-slate-50">
                    <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded bg-slate-800 text-white text-xs font-bold">${escapeHtml(t.code)}</span></td>
                    <td class="px-4 py-2.5 font-semibold text-slate-800">${escapeHtml(t.name)}</td>
                    <td class="px-4 py-2.5 text-xs">
                      <span class="font-bold text-blue-700">${totalJP} JP</span>
                      <span class="text-slate-500 ml-1">${codes.length ? '(' + codes.join(', ') + ')' : '(Belum ada)'}</span>
                    </td>
                    <td class="px-4 py-2.5">
                      <div class="flex flex-wrap gap-1">
                        ${activeDays.map(d => {
                          const isOff = unavail.includes(d.name);
                          return `<button onclick="toggleTeacherDay(${idx}, '${d.name}')" class="px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer border transition ${
                            isOff ? 'bg-rose-50 text-rose-600 border-rose-200 line-through' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }">${d.name.slice(0,3)}</button>`;
                        }).join('')}
                      </div>
                    </td>
                    <td class="px-4 py-2.5">
                      <button onclick="openTeacherRequests(${idx})" class="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-bold whitespace-nowrap">Atur Request ${teacherRequests(t).length ? '('+teacherRequests(t).length+')' : ''}</button>
                    </td>
                    <td class="px-4 py-2.5 text-center">
                      <button onclick="deleteTeacher('${t.id}')" class="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    function handleAddTeacher(e) {
      e.preventDefault();
      if (!IS_ADMIN) return;
      const name = document.getElementById('tchName').value.trim();
      const code = document.getElementById('tchCode').value.trim().toUpperCase();
      state.teachers.push({ id: uid('t'), name, code, unavailableDays: [], slotRequests: [] });
      ensureSelections(); saveState(); renderTab2(); window.lucide?.createIcons();
      showToast(`Guru ${name} ditambahkan.`, 'success');
    }
    function toggleTeacherDay(idx, dayName) {
      if (!IS_ADMIN || workerRunning || !state.teachers[idx]) return;
      const t = state.teachers[idx];
      if (!(t.unavailableDays || []).includes(dayName) && teacherRequests(t).some(r=>r.day===dayName && r.type==='required')) {
        showToast('Hari ini memiliki request Wajib Mengajar. Hapus request wajib dahulu.', 'warning'); return;
      }
      if (!t.unavailableDays) t.unavailableDays = [];
      const pos = t.unavailableDays.indexOf(dayName);
      if (pos >= 0) t.unavailableDays.splice(pos, 1);
      else t.unavailableDays.push(dayName);
      saveState(); renderTab2(); window.lucide?.createIcons();
    }
    function deleteTeacher(id) {
      openConfirmModal('Hapus Guru', 'Penugasan milik guru ini juga akan dihapus. Lanjutkan?', () => {
        state.teachers = state.teachers.filter(t => t.id !== id);
        state.assignments = state.assignments.filter(a => a.teacherId !== id);
        ensureSelections(); saveState(); renderTab2(); window.lucide?.createIcons();
      });
    }

    function renderSubAssignments(container) {
      const filtered = filterAssignClassId === 'ALL'
        ? state.assignments
        : state.assignments.filter(a => a.classId === filterAssignClassId);
      const sumJP = filtered.reduce((s, a) => s + Number(a.totalJP || 0), 0);

      container.innerHTML = `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 mb-5">
          <h3 class="text-sm font-bold text-slate-900 mb-3">Tambah Penugasan / Ampuan (Multi-Kelas Sekaligus)</h3>
          <form onsubmit="handleAddAssignment(event)" class="space-y-3">
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <select id="asgTeacher" required class="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">
                ${state.teachers.map(t => `<option value="${t.id}">${escapeHtml(t.name)} (${escapeHtml(t.code)})</option>`).join('')}
              </select>
              <select id="asgSubject" required class="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">
                ${state.subjects.map(s => `<option value="${s.id}">${escapeHtml(s.name)} (${escapeHtml(s.code)})</option>`).join('')}
              </select>
              <input id="asgJP" type="number" min="1" max="16" value="4" required placeholder="Total JP/minggu" class="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <input id="asgPattern" placeholder="Pola Sesi (opsional, mis: 3+2)" class="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <div class="flex items-center justify-between mb-1.5">
                <span class="text-xs font-semibold text-slate-600">Pilih Kelas (bisa lebih dari satu):</span>
                <div class="flex gap-2 text-xs">
                  <button type="button" onclick="document.querySelectorAll('.asg-cls-cb').forEach(c=>c.checked=true)" class="text-blue-600 hover:underline cursor-pointer">Pilih Semua</button>
                  <button type="button" onclick="document.querySelectorAll('.asg-cls-cb').forEach(c=>c.checked=false)" class="text-slate-500 hover:underline cursor-pointer">Kosongkan</button>
                </div>
              </div>
              <div class="flex flex-wrap gap-2">
                ${state.classes.map(c => `
                  <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 text-xs font-semibold cursor-pointer">
                    <input type="checkbox" value="${c.id}" class="asg-cls-cb rounded text-blue-600" />
                    ${escapeHtml(c.name)}
                  </label>
                `).join('')}
              </div>
            </div>
            <button type="submit" class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer">+ Simpan Penugasan</button>
          </form>
        </div>

        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div class="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 text-xs">
              <span class="font-semibold text-slate-600">Filter Kelas:</span>
              <select onchange="filterAssignClassId=this.value; renderTab2(); window.lucide?.createIcons();" class="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-semibold">
                <option value="ALL" ${filterAssignClassId==='ALL'?'selected':''}>Semua Kelas</option>
                ${state.classes.map(c => `<option value="${c.id}" ${filterAssignClassId===c.id?'selected':''}>${escapeHtml(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="text-xs font-semibold text-slate-600">
              Menampilkan <strong class="text-slate-900">${filtered.length}</strong> penugasan &bull; Total <strong class="text-blue-700">${sumJP} JP</strong>
            </div>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-sm text-left">
              <thead class="bg-white text-slate-600 text-xs uppercase border-b border-slate-200">
                <tr>
                  <th class="px-4 py-2.5">Kelas</th>
                  <th class="px-4 py-2.5">Mata Pelajaran</th>
                  <th class="px-4 py-2.5">Guru</th>
                  <th class="px-4 py-2.5 text-center">Total JP</th>
                  <th class="px-4 py-2.5 text-center">Pola Sesi</th>
                  <th class="px-4 py-2.5 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${filtered.map(a => {
                  const cls = state.classes.find(c => c.id === a.classId);
                  const sub = state.subjects.find(s => s.id === a.subjectId);
                  const tch = state.teachers.find(t => t.id === a.teacherId);
                  const pat = parsePatternString(a.pattern, a.totalJP, sub?.antiSplit).join('+');
                  return `
                    <tr class="hover:bg-slate-50">
                      <td class="px-4 py-2 font-bold text-slate-800">${escapeHtml(cls?.name || '-')}</td>
                      <td class="px-4 py-2">
                        <span class="inline-block w-2.5 h-2.5 rounded-full mr-1.5" style="background:${sub?.color || '#2563eb'}"></span>
                        <span class="font-medium">${escapeHtml(sub?.name || '-')}</span>
                      </td>
                      <td class="px-4 py-2 text-slate-700">${escapeHtml(tch?.name || '-')} <span class="text-xs text-slate-400">(${escapeHtml(tch?.code || '')})</span></td>
                      <td class="px-4 py-2 text-center font-bold text-blue-700">${a.totalJP}</td>
                      <td class="px-4 py-2 text-center"><span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-mono font-bold">${pat}</span></td>
                      <td class="px-4 py-2 text-center">
                        <button onclick="deleteAssignment('${a.id}')" class="p-1 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    function handleAddAssignment(e) {
      e.preventDefault();
      const teacherId = document.getElementById('asgTeacher').value;
      const subjectId = document.getElementById('asgSubject').value;
      const totalJP = Number(document.getElementById('asgJP').value) || 2;
      const patRaw = document.getElementById('asgPattern').value.trim();
      const checked = [...document.querySelectorAll('.asg-cls-cb:checked')].map(c => c.value);
      if (!checked.length) {
        showToast('Pilih minimal satu kelas terlebih dahulu.', 'warning');
        return;
      }
      const sub = state.subjects.find(s => s.id === subjectId);
      const pattern = parsePatternString(patRaw, totalJP, sub?.antiSplit).join('+');
      checked.forEach(classId => {
        state.assignments.push({ id: uid('a'), classId, subjectId, teacherId, totalJP, pattern });
      });
      saveState(); renderTab2(); window.lucide?.createIcons();
      showToast(`${checked.length} penugasan berhasil ditambahkan (pola ${pattern}).`, 'success');
    }
    function deleteAssignment(id) {
      state.assignments = state.assignments.filter(a => a.id !== id);
      saveState(); renderTab2(); window.lucide?.createIcons();
    }

    // =========================================================================
    // VALIDASI PRA-GENERATE (PRE-FLIGHT CHECK)
    // =========================================================================
    function runPreFlightCheck() {
      const policyCheck=specialPreflight();
      const errors = [...policyCheck.errors];
      const warnings = [...policyCheck.warnings];
      const activeDays = getActiveDays();
      const cap = getTotalWeeklyCapacity();
      if (!activeDays.length) errors.push('Tidak ada hari belajar aktif.');
      if (!state.classes.length) errors.push('Belum ada kelas.');
      const mandatoryPerSlot = new Map();

      // Cek tiap kelas
      state.classes.forEach(cls => {
        const jp = state.assignments.filter(a => a.classId === cls.id).reduce((s, a) => s + Number(a.totalJP || 0), 0);
        if (jp > cap) errors.push(`Kelas ${cls.name}: total ${jp} JP melebihi kapasitas mingguan (${cap} JP).`);
        else if (jp < cap) warnings.push(`Kelas ${cls.name}: total ${jp} JP kurang ${cap - jp} JP dari kapasitas (${cap} JP).`);
      });

      // Cek tiap guru
      effectiveTeachers().forEach(t => {
        const requests=teacherRequests(t);
        const availDays = activeDays.filter(d => Array.from({length:Number(d.jp)},(_,n)=>n+1).some(jp=>teacherCanTeachSlot(t,d.name,jp)));
        let maxTeacherJP = 0;
        availDays.forEach(d => {
          for (let jp = 1; jp <= d.jp; jp++) {
            if (teacherCanTeachSlot(t,d.name,jp)) maxTeacherJP++;
          }
        });
        const tAsg = state.assignments.filter(a => a.teacherId === t.id);
        const totalJP = tAsg.reduce((s, a) => s + Number(a.totalJP || 0), 0);
        const sessionDurations=tAsg.flatMap(a=>{
          const sub=state.subjects.find(x=>x.id===a.subjectId);
          return assignmentParts(a,sub);
        });
        const totalSessions=sessionDurations.length;
        const dayCapacities=availDays.map(d=>Array.from({length:Number(d.jp)},(_,i)=>i+1).filter(jp=>teacherCanTeachSlot(t,d.name,jp)).length);
        for(const duration of [...new Set(sessionDurations)].filter(n=>n>1).sort((a,b)=>b-a)){
          const count=sessionDurations.filter(n=>n>=duration).length;
          const possible=dayCapacities.reduce((n,cap)=>n+Math.floor(cap/duration),0);
          if(count>possible){
            errors.push(`Guru ${t.name}: ${count} sesi berdurasi minimal ${duration} JP tidak muat; kapasitas maksimal ${possible} sesi pada hari/JP tersedia. Sesuaikan pola sesi, jumlah ampuan, atau request.`);
            break;
          }
        }

        const mandatory=requests.filter(r=>r.type==='required');
        if (mandatory.length>totalJP) errors.push(`Guru ${t.name}: ${mandatory.length} JP wajib melebihi beban ${totalJP} JP.`);
        for (const r of requests) {
          if (r.type==='required') {
            if (!teacherCanTeachSlot(t,r.day,r.jp)) errors.push(`Guru ${t.name}: request wajib ${r.day} JP ${r.jp} tidak tersedia / terkunci / tidak aktif.`);
            const k=r.day+':'+r.jp;
            mandatoryPerSlot.set(k,(mandatoryPerSlot.get(k)||0)+1);
          } else if (r.type==='preferred' && !teacherCanTeachSlot(t,r.day,r.jp)) {
            warnings.push(`Guru ${t.name}: prioritas ${r.day} JP ${r.jp} saat ini tidak aktif atau libur.`);
          }
        }
        if (totalJP > maxTeacherJP) {
          errors.push(`Guru ${t.name}: beban ${totalJP} JP melebihi slot hari tersedianya (${maxTeacherJP} JP).`);
        }
        if (state.rules.distMode === 'min4' && totalSessions > 0 && totalSessions < fairnessMinDays(t)) {
          warnings.push(`Guru ${t.name}: hanya memiliki ${totalSessions} sesi, tidak mungkin memenuhi target minimal ${fairnessMinDays(t)} hari masuk.`);
        } else if (totalSessions > 0 && totalSessions < availDays.length && state.rules.distMode === 'proportional') {
          warnings.push(`Guru ${t.name}: hanya memiliki ${totalSessions} sesi untuk ${availDays.length} hari aktif.`);
        }

        // Cek anti-2x di kelas sama
        if (state.rules.noSameTeacherSameClassSameDay) {
          state.classes.forEach(cls => {
            const clsSess = tAsg.filter(a => a.classId === cls.id).reduce((s, a) => {
              const sub = state.subjects.find(x => x.id === a.subjectId);
              return s + assignmentParts(a,sub).length;
            }, 0);
            const maxClassSessions=availDays.filter(d=>specialClassAllowed(t.id,cls.id,d.name)).reduce((sum,d)=>sum+sessionDayLimit(t.id,cls.id,d.name),0);
            if (clsSess > maxClassSessions) {
              errors.push(`Guru ${t.name} di kelas ${cls.name}: ${clsSess} sesi melebihi kapasitas ${maxClassSessions} sesi berdasarkan hari dan aturan kelas.`);
            }
          });
        }

        // Cek Wajib Jam Pertama per guru
        if (state.rules.enforceFirstPeriod) {
          const firstSess = tAsg.filter(a => state.subjects.find(s => s.id === a.subjectId)?.firstPeriodOnly)
            .reduce((s, a) => {
              const sub = state.subjects.find(x => x.id === a.subjectId);
              return s + assignmentParts(a,sub).length;
            }, 0);
          const firstAvail=availDays.filter(d=>{
            let firstJP=1;
            while(firstJP<=d.jp && isSlotLocked(d.name,firstJP))firstJP++;
            return teacherCanTeachSlot(t,d.name,firstJP);
          }).length;
          if (firstSess > firstAvail) {
            errors.push(`Guru ${t.name}: memiliki ${firstSess} sesi Wajib Jam ke-1, melebihi ${firstAvail} hari dengan JP pertama tersedia.`);
          }
        }
      });

      for (const [slot,count] of mandatoryPerSlot) {
        if (count>state.classes.length) errors.push(`Request wajib ${slot.replace(':',' JP ')}: ${count} guru melebihi ${state.classes.length} kelas yang tersedia.`);
      }
      // Cek Wajib Jam Pertama per ruang khusus
      if (state.rules.enforceFirstPeriod && state.rules.noRoomConflict) {
        const roomFirstCount = {};
        state.assignments.forEach(a => {
          const sub = state.subjects.find(s => s.id === a.subjectId);
          if (sub?.firstPeriodOnly && sub?.room) {
            const sc = assignmentParts(a,sub).length;
            roomFirstCount[sub.room] = (roomFirstCount[sub.room] || 0) + sc;
          }
        });
        Object.entries(roomFirstCount).forEach(([room, cnt]) => {
          if (cnt > activeDays.length) {
            errors.push(`Ruang "${room}" dipakai ${cnt} sesi Wajib Jam ke-1, melebihi ${activeDays.length} hari aktif.`);
          }
        });
      }

      return { errors, warnings, status: errors.length ? 'ERROR' : warnings.length ? 'CATATAN' : 'SIAP' };
    }

    // =========================================================================
    // TAB 3: ATURAN & GENERATOR
    // =========================================================================
    function renderTab3() {
      const el = document.getElementById('tab3');
      const pf = runPreFlightCheck();
      const statusBadge = pf.status === 'ERROR'
        ? '<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-700">ERROR</span>'
        : pf.status === 'CATATAN'
          ? '<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-700">CATATAN</span>'
          : '<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">SIAP</span>';

      el.innerHTML = `
        ${renderSpecialPanel()}
        ${renderRequestSummary()}
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <!-- Hard Constraints -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-3">
            <h3 class="text-sm font-bold text-slate-900 flex items-center gap-2">
              <i data-lucide="shield-check" class="w-4 h-4 text-blue-600"></i> Hard Constraints (Aturan Mutlak)
            </h3>
            <label class="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200 opacity-80">
              <input type="checkbox" checked disabled class="mt-0.5 rounded text-blue-600" />
              <span class="text-xs font-medium text-slate-700"><strong>Anti-bentrok guru & kelas</strong> lintas kelas paralel (selalu aktif).</span>
            </label>
            <label class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
              <input type="checkbox" ${state.rules.noSplitOneJP?'checked':''} onchange="state.rules.noSplitOneJP=this.checked; saveState(); renderTab3(); window.lucide?.createIcons();" class="mt-0.5 rounded text-blue-600" />
              <span class="text-xs font-medium text-slate-700"><strong>Larangan pecah 1 JP</strong> pada mapel bertanda Anti Pecah.</span>
            </label>
            <label class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
              <input type="checkbox" ${state.rules.noSameTeacherSameClassSameDay?'checked':''} onchange="state.rules.noSameTeacherSameClassSameDay=this.checked; saveState(); renderTab3(); window.lucide?.createIcons();" class="mt-0.5 rounded text-blue-600" />
              <span class="text-xs font-medium text-slate-700"><strong>Guru tidak boleh mengajar 2x di kelas sama</strong> pada hari yang sama meskipun beda mapel.</span>
            </label>
            <label class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
              <input type="checkbox" ${state.rules.noCrossBreak?'checked':''} onchange="state.rules.noCrossBreak=this.checked; saveState(); renderTab3(); window.lucide?.createIcons();" class="mt-0.5 rounded text-blue-600" />
              <span class="text-xs font-medium text-slate-700"><strong>Blok sesi tidak boleh terpotong istirahat</strong> (default nonaktif agar kelas penuh mudah disusun).</span>
            </label>
            <label class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
              <input type="checkbox" ${state.rules.noRoomConflict?'checked':''} onchange="state.rules.noRoomConflict=this.checked; saveState(); renderTab3(); window.lucide?.createIcons();" class="mt-0.5 rounded text-blue-600" />
              <span class="text-xs font-medium text-slate-700"><strong>Anti-bentrok ruang khusus</strong> (Lab / Bengkel / Lapangan).</span>
            </label>
            <label class="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
              <input type="checkbox" ${state.rules.enforceFirstPeriod?'checked':''} onchange="state.rules.enforceFirstPeriod=this.checked; saveState(); renderTab3(); window.lucide?.createIcons();" class="mt-0.5 rounded text-blue-600" />
              <span class="text-xs font-medium text-slate-700"><strong>Mapel Khusus Wajib di Jam Pertama</strong> (Pagi), misal PJOK.</span>
            </label>
          </div>

          <!-- Soft Constraints -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <h3 class="text-sm font-bold text-slate-900 flex items-center gap-2">
              <i data-lucide="sliders" class="w-4 h-4 text-indigo-600"></i> Soft Constraints (Keseimbangan & Keadilan Guru)
            </h3>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Mode Distribusi Hari Mengajar</label>
              <select onchange="state.rules.distMode=this.value; saveState();" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white font-medium">
                <option value="min4" ${state.rules.distMode==='min4'?'selected':''}>Wajib masuk minimal 4 hari per guru (sekolah tetap 5 hari)</option>
                <option value="proportional" ${state.rules.distMode==='proportional'?'selected':''}>Semua guru masuk setiap hari (proporsional dengan jumlah sesi)</option>
                <option value="balanced" ${state.rules.distMode==='balanced'?'selected':''}>Jumlah hari mengajar seimbang antar semua guru</option>
                <option value="compact" ${state.rules.distMode==='compact'?'selected':''}>Padatkan hari mengajar guru</option>
              </select>
            </div>
            <div class="space-y-3">
              ${[
                { k: 'weightDays', label: 'Bobot Hari Mengajar' },
                { k: 'weightFirstPeriod', label: 'Pemerataan Masuk Pagi / Jam ke-1' },
                { k: 'weightLastPeriod', label: 'Pemerataan Mengajar Paling Akhir / JP Terakhir' },
                { k: 'weightGap', label: 'Minimalisasi Jam Kosong / Gap Guru' }
              ].map(s => `
                <div>
                  <div class="flex justify-between text-xs font-semibold text-slate-700 mb-1">
                    <span>${s.label}</span>
                    <span class="text-blue-700">${state.rules[s.k]} / 10</span>
                  </div>
                  <input type="range" min="0" max="10" value="${state.rules[s.k]}" oninput="state.rules.${s.k}=Number(this.value); this.previousElementSibling.lastElementChild.textContent=this.value+' / 10'; saveState();" class="w-full accent-blue-600" />
                </div>
              `).join('')}
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">Durasi / Iterasi Optimasi Fase 2</label>
              <div class="grid grid-cols-3 gap-2">
                ${[
                  { v: 4000, label: 'Cepat (4.000)' },
                  { v: 12000, label: 'Seimbang (12.000)' },
                  { v: 30000, label: 'Maksimal (30.000)' }
                ].map(opt => `
                  <button onclick="state.rules.phase2Iter=${opt.v}; saveState(); renderTab3(); window.lucide?.createIcons();" class="px-2 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                    Number(state.rules.phase2Iter) === opt.v ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }">${opt.label}</button>
                `).join('')}
              </div>
            </div>
          </div>
        </div>

        <!-- Pre-Flight Check -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-bold text-slate-900 flex items-center gap-2">
              <i data-lucide="clipboard-check" class="w-4 h-4 text-emerald-600"></i> Validasi Pra-Generate (Pre-Flight Check)
            </h3>
            ${statusBadge}
          </div>
          ${pf.errors.length ? `
            <div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
              <div class="font-bold">Kesalahan yang wajib diperbaiki:</div>
              <ul class="list-disc pl-4 space-y-0.5">${pf.errors.map(e => `<li>${escapeHtml(e)}</li>`).join('')}</ul>
            </div>
          ` : ''}
          ${pf.warnings.length ? `
            <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
              <div class="font-bold">Catatan:</div>
              <ul class="list-disc pl-4 space-y-0.5">${pf.warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
            </div>
          ` : ''}
          ${!pf.errors.length && !pf.warnings.length ? '<p class="text-xs text-emerald-700 font-medium">Semua validasi terpenuhi. Jadwal siap disusun!</p>' : ''}
        </div>

        <!-- Panel Kontrol Generator -->
        <div class="bg-slate-900 text-white rounded-2xl shadow-lg p-6 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 class="text-base font-bold flex items-center gap-2">
                <i data-lucide="cpu" class="w-5 h-5 text-blue-400"></i> Mesin Penjadwalan 2-Fase (Web Worker)
              </h3>
              <p class="text-xs text-slate-400 mt-0.5">Fase 1A: Partisi Hari &bull; Fase 1B: Simulated Annealing Anti-Bentrok &bull; Fase 2: Optimasi Keadilan Guru</p>
            </div>
            <div class="flex gap-2">
              ${workerRunning ? `
                <button onclick="stopGenerator()" class="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold flex items-center gap-2 cursor-pointer">
                  <i data-lucide="square" class="w-4 h-4"></i> Hentikan
                </button>
              ` : `
                <button onclick="startGenerator()" class="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold flex items-center gap-2 shadow-md cursor-pointer">
                  <i data-lucide="play" class="w-4 h-4"></i> Mulai Susun Jadwal
                </button>
              `}
            </div>
          </div>

          <div class="space-y-2">
            <div class="flex justify-between text-xs font-medium text-slate-300">
              <span id="genStatusText">${escapeHtml(solverProgress.message || 'Siap dijalankan.')}</span>
              <span id="genScoreText">Skor Keseimbangan: <strong>${solverProgress.score || 0}</strong>/100</span>
            </div>
            <div class="w-full h-3 bg-slate-800 rounded-full overflow-hidden">
              <div id="genProgressBar" class="h-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-150" style="width: ${solverProgress.maxIter ? Math.min(100, Math.round(solverProgress.iter / solverProgress.maxIter * 100)) : 0}%"></div>
            </div>
            <div class="flex justify-between text-[11px] text-slate-400">
              <span id="genPhaseText">Fase: ${solverProgress.phase || '-'}</span>
              <span id="genHardText">Bentrok Hard: ${solverProgress.hard}</span>
              <span id="genIterText">Iterasi: ${solverProgress.iter.toLocaleString('id-ID')}</span>
            </div>
          </div>
        </div>
      `;
    }

    // =========================================================================
    // MESIN PENJADWALAN 2-FASE (INLINE BLOB WEB WORKER + FALLBACK)
    // =========================================================================
    function quickGenerateFromHeader() {
      if (!IS_ADMIN) return;
      switchTab('tab3');
      setTimeout(() => startGenerator(), 120);
    }

    function buildSessionsData() {
      const sessions = [];
      let sid = 0;
      state.assignments.forEach(a => {
        const sub = state.subjects.find(s => s.id === a.subjectId);
        const tch = state.teachers.find(t => t.id === a.teacherId);
        if (!sub || !tch) return;
        const parts = assignmentParts(a,sub);
        parts.forEach(dur => {
          sessions.push({
            sid: sid++,
            assignmentId: a.id,
            classId: a.classId,
            subjectId: a.subjectId,
            teacherId: a.teacherId,
            duration: dur,
            room: sub.room || '',
            firstPeriodOnly: !!(state.rules.enforceFirstPeriod && sub.firstPeriodOnly),
            pkn: specialOn()&&isPKN(sub), ipas: specialOn()&&isIPAS(sub), morningMtk:isMorningRestricted(tch.id,sub.id)
          });
        });
      });
      return sessions;
    }

    function getSolverWorkerCode() {
      return `
        self.onmessage = function(e) {
          const payload = e.data;
          const result = solveSchedule(payload, (prog) => {
            self.postMessage({ type: 'progress', data: prog });
          });
          self.postMessage({ type: 'done', data: result });
        };

        function solveSchedule(payload, onProgress) {
          const { classes, activeDays, lockedMap, sessions, teachers, rules, breaksAfter } = payload;
          const policy=payload.policy||{enabled:false}, perDayBreaks=payload.dayBreaks||{};
          const breakAt=(di,jp)=>perDayBreaks[activeDays[di].name]?!!perDayBreaks[activeDays[di].name][jp]:!!breaksAfter?.[jp];
          const duty=(tid,di)=>policy.enabled&&(policy.duty[activeDays[di].name]||[]).includes(tid);
          const extra=policy.enabled?policy.extra:null;
          const classAllowed=(s,di)=>!extra||s.teacherId!==extra.dd||
            (activeDays[di].name==='Senin'?[extra.xi,extra.xiiTsm].includes(s.classId):activeDays[di].name==='Kamis'&&s.classId===extra.xiiTsm);
          const maxSessions=(s,di)=>!rules.noSameTeacherSameClassSameDay?Infinity:
            ((policy.enabled&&policy.doubleSessions?.[s.teacherId]===s.classId)||(extra&&(
            (s.teacherId===extra.su&&s.classId===extra.xi&&['Selasa','Jumat'].includes(activeDays[di].name))||
            (s.teacherId===extra.dd&&s.classId===extra.xiiTsm&&activeDays[di].name==='Kamis'))))?2:1;
          const dailyBounds=(tid,di)=>{const day=activeDays[di].name;if(extra&&tid===extra.dd){const n=extra.ddJP[day]||0;return [n,n];}const cap=policy.enabled?(policy.shortDays?.[tid]?.[day]??Infinity):Infinity;return duty(tid,di)?[2,Math.min(4,cap)]:[0,cap];};
          const specialSlot=(s,di,jp)=>!policy.enabled||(classAllowed(s,di)&&(!s.ipas||(jp>=3&&jp<=activeDays[di].jp-2))&&
            (s.teacherId!==policy.mr||activeDays[di].name!=='Kamis'||(jp<=4&&policy.xii.includes(s.classId)))&&(!s.morningMtk||(policy.morning?.slots[activeDays[di].name]||[]).includes(jp))&&(s.teacherId!==policy.nv||!(policy.nvMorningDays||[]).includes(activeDays[di].name)||(policy.nvSlots?.[activeDays[di].name]||[]).includes(jp))&&(!policy.shortMonday?.teachers.includes(s.teacherId)||activeDays[di].name!=='Senin'||policy.shortMonday.slots.includes(jp))&&(!policy.shortWindows?.[s.teacherId]?.[activeDays[di].name]||policy.shortWindows[s.teacherId][activeDays[di].name].includes(jp)));
          const extremeGap=(arr,di)=>{
            const d=activeDays[di],avail=Array.from({length:d.jp},(_,i)=>i+1).filter(jp=>!lockedMap[d.name+'_'+jp]);
            return avail.length>4&&arr.length===4&&[...avail.slice(0,2),...avail.slice(-2)].every(jp=>arr.includes(jp));
          };
          const numDays = activeDays.length;
          const teacherUnavail = {};
          teachers.forEach(t => { teacherUnavail[t.id] = new Set(t.unavailableDays || []); });
          const requestMap = new Map();
          const requiredSlots = [], preferredSlots=[];
          const reqKey=(tid,di,jp)=>tid+'|'+di+'|'+jp;
          for (const t of teachers) {
            for(const r of Array.isArray(t.slotRequests)?t.slotRequests:[]) {
              const di=activeDays.findIndex(d=>d.name===r.day), jp=Number(r.jp);
              if (!Number.isInteger(jp)||jp<1||!['blocked','required','preferred'].includes(r.type)) continue;
              requestMap.set(reqKey(t.id,di,jp),r.type);
              if(r.type==='required')requiredSlots.push({tid:t.id,di,jp});
              if(r.type==='preferred')preferredSlots.push({tid:t.id,di,jp});
            }
          }
          const useRequests=requestMap.size>0||policy.enabled;
          const hasAssignments=new Set(sessions.map(s=>s.teacherId));
          const isBlocked=(tid,di,jp)=>requestMap.get(reqKey(tid,di,jp))==='blocked';
          // Kapasitas belajar per hari
          const dayCap = activeDays.map((d, di) => {
            let c = 0;
            for (let jp = 1; jp <= d.jp; jp++) {
              if (!lockedMap[d.name + '_' + jp]) c++;
            }
            return c;
          });

          // Urutkan sesi di 1 hari: Wajib Jam Pertama di paling awal
          function packDay(sessList, dayIdx) {
            const d = activeDays[dayIdx];
            const locked = [];
            for (let jp = 1; jp <= d.jp; jp++) {
              if (lockedMap[d.name + '_' + jp]) locked.push(jp);
            }
            const first = sessList.filter(s => s.firstPeriodOnly);
            const rest = sessList.filter(s => !s.firstPeriodOnly);
            const ordered = first.concat(rest);
            const placements = [];
            let jpCursor = 1;
            for (const s of ordered) {
              while (jpCursor <= d.jp && lockedMap[d.name + '_' + jpCursor]) jpCursor++;
              let placed = 0;
              const startJP = jpCursor;
              const jps = [];
              while (placed < s.duration && jpCursor <= d.jp) {
                if (!lockedMap[d.name + '_' + jpCursor]) {
                  jps.push(jpCursor);
                  placed++;
                }
                jpCursor++;
              }
              placements.push({ session: s, dayIdx, startJP, jps });
            }
            return placements;
          }

          // Exact-cover style search untuk seed request. Menempatkan sesi utuh di JP
          // yang sebenarnya (termasuk slot kosong). Jika batas pencarian tercapai,
          // mesin optimasi lama tetap menjadi fallback.
          function seedWithRequests(){
            if(!useRequests || !classes.length || !sessions.length || !numDays)return null;
            const stride=Math.max(...activeDays.map(d=>Number(d.jp)))+1;
            const slotCount=stride*numDays;
            const ciById=new Map(classes.map((c,i)=>[c.id,i]));
            const tiById=new Map(teachers.map((t,i)=>[t.id,i]));
            const roomIds=[...new Set(sessions.map(s=>(s.room||'').trim().toLowerCase()).filter(Boolean))];
            const roomIndex=new Map(roomIds.map((r,i)=>[r,i]));
            const co=classes.map(()=>new Uint8Array(slotCount));
            const to=teachers.map(()=>new Uint8Array(slotCount));
            const ro=roomIds.map(()=>new Uint8Array(slotCount));
            const ctd=new Map(), used=new Uint8Array(sessions.length), chosen=[];
            const daily=teachers.map(()=>new Uint16Array(numDays)), dutyRefs=[];
            if(policy.enabled) for(let di=0;di<numDays;di++)for(const t of teachers){const [min]=dailyBounds(t.id,di);if(min>0)dutyRefs.push({ti:tiById.get(t.id),di,min,options:[]});}
            const requiredRefs=requiredSlots.map(r=>({...r,ti:tiById.get(r.tid),pos:r.di*stride+r.jp}));
            const mandatoryBySlot=new Map(), preferredBySlot=new Set();
            for(const r of requiredRefs) mandatoryBySlot.set(reqKey(r.tid,r.di,r.jp),true);
            for(const r of preferredSlots) preferredBySlot.add(reqKey(r.tid,r.di,r.jp));
            const daySlots=activeDays.map((d,di)=>Array.from({length:Number(d.jp)},(_,i)=>i+1).filter(jp=>!lockedMap[d.name+'_'+jp]));
            const classDemand=classes.map(c=>sessions.filter(s=>s.classId===c.id).reduce((sum,s)=>sum+s.duration,0));
            const totalCap=dayCap.reduce((a,b)=>a+b,0);
            const fullClass=classDemand.map(n=>n===totalCap);
            const fullRefs=[];
            for(let ci=0;ci<classes.length;ci++)if(fullClass[ci]){
              for(let di=0;di<numDays;di++)for(const jp of daySlots[di])fullRefs.push({ci,di,pos:di*stride+jp,options:[]});
            }
            const classSlotRefs=new Map(fullRefs.map(r=>[r.ci+'_'+r.pos,r]));
            const candidates=sessions.map((s,si)=>{
              const ci=ciById.get(s.classId), ti=tiById.get(s.teacherId);
              const ri=rules.noRoomConflict&&s.room?roomIndex.get(s.room.trim().toLowerCase()):undefined;
              const arr=[];
              if(ci===undefined||ti===undefined)return arr;
              for(let di=0;di<numDays;di++){
                if(teacherUnavail[s.teacherId]?.has(activeDays[di].name))continue;
                const available=daySlots[di];
                for(let k=0;k+s.duration<=available.length;k++){
                  if(s.firstPeriodOnly&&k!==0)continue;
                  const jps=available.slice(k,k+s.duration);
                  if(jps.some(jp=>isBlocked(s.teacherId,di,jp)||!specialSlot(s,di,jp)))continue;
                  if(s.duration>dailyBounds(s.teacherId,di)[1])continue;
                  if((rules.noCrossBreak||s.pkn)&&jps.slice(0,-1).some((jp,i)=>breakAt(di,jp)||(s.pkn&&jps[i+1]!==jp+1)))continue;
                  const pos=jps.map(jp=>di*stride+jp);
                  let merit=0;
                  for(const jp of jps){
                    const key=reqKey(s.teacherId,di,jp);
                    if(mandatoryBySlot.has(key))merit+=100;
                    if(preferredBySlot.has(key))merit+=12;
                  }
                  const cand={si,ci,ti,ri,di,pos,jps,merit,ctd:ci+'_'+ti+'_'+di};
                  for(const r of dutyRefs)if(r.ti===ti&&r.di===di)r.options.push(cand);
                  arr.push(cand);
                  for(const slot of pos){const ref=classSlotRefs.get(ci+'_'+slot);if(ref)ref.options.push(cand);}
                }
              }
              return arr;
            });
            if(candidates.some(a=>!a.length))return null;
            for(const r of requiredRefs){
              r.options=candidates.flatMap(a=>a.filter(c=>c.ti===r.ti&&c.di===r.di&&c.pos.includes(r.pos)));
              if(!r.options.length)return null;
            }
            // Sesi identik diproses secara deterministik supaya permutasi yang sama
            // tidak diulang. Kunci assignment ditahan agar pemetaan sesi tetap asli.
            const prior=sessions.map((s,i)=>{
              for(let j=i-1;j>=0;j--){
                const t=sessions[j];
                if(t.assignmentId===s.assignmentId&&t.classId===s.classId&&t.teacherId===s.teacherId&&t.duration===s.duration&&t.firstPeriodOnly===s.firstPeriodOnly&&t.room===s.room)return j;
              }
              return -1;
            });
            function valid(c){
              if(used[c.si])return false;
              if(daily[c.ti][c.di]+c.jps.length>dailyBounds(sessions[c.si].teacherId,c.di)[1])return false;
              if(prior[c.si]>=0&&!used[prior[c.si]])return false;
              if((ctd.get(c.ctd)||0)>=maxSessions(sessions[c.si],c.di))return false;
              for(const p of c.pos)if(co[c.ci][p]||to[c.ti][p]||(c.ri!==undefined&&ro[c.ri][p]))return false;
              const pair=policy.enabled?(policy.duty[activeDays[c.di].name]||[]):[];
              const partner=pair.includes(sessions[c.si].teacherId)?pair.find(tid=>tid!==sessions[c.si].teacherId):undefined;
              if(partner&&c.pos.some(p=>to[tiById.get(partner)]?.[p]))return false;
              return true;
            }
            function apply(c,flag){
              used[c.si]=flag;
              daily[c.ti][c.di]+=(flag?1:-1)*c.jps.length;
              for(const p of c.pos){co[c.ci][p]=flag;to[c.ti][p]=flag;if(c.ri!==undefined)ro[c.ri][p]=flag;}
              if(rules.noSameTeacherSameClassSameDay){const count=(ctd.get(c.ctd)||0)+(flag?1:-1);if(count)ctd.set(c.ctd,count);else ctd.delete(c.ctd);}
            }
            let nodes=0;
            const started=Date.now(), maxMs=3800;
            function search(){
              if(chosen.length===sessions.length){
                if(!requiredRefs.every(r=>to[r.ti]?.[r.pos])||!dutyRefs.every(r=>daily[r.ti]?.[r.di]>=r.min))return false;
                if(policy.enabled) for(let ti=0;ti<teachers.length;ti++)for(let di=0;di<numDays;di++){
                  const arr=daySlots[di].filter(jp=>to[ti][di*stride+jp]);
                  if(extremeGap(arr,di))return false;
                }
                return true;
              }
              if(++nodes>30000 || Date.now()-started>maxMs)return false;
              let best=null;
              for(const r of dutyRefs){
                if(daily[r.ti]?.[r.di]>=r.min)continue;
                const opts=r.options.filter(valid);
                if(!opts.length)return false;
                if(!best||opts.length<best.length)best=opts;
              }
              // Prioritas atas JP wajib dan slot kelas yang harus penuh.
              for(const r of requiredRefs){
                if(to[r.ti]?.[r.pos])continue;
                const opts=r.options.filter(valid);
                // Sesi kembar bisa belum aktif. Selalu ada representatif yang sama
                // dengan opsi identik, sehingga pembatas simetri tidak hilangkan solusi.
                if(!opts.length)return false;
                if(!best||opts.length<best.length)best=opts;
                if(best.length===1)break;
              }
              if(!best || best.length>1){
                for(const r of fullRefs){
                  if(co[r.ci][r.pos])continue;
                  const opts=r.options.filter(valid);
                  if(!opts.length)return false;
                  if(!best||opts.length<best.length)best=opts;
                  if(best.length===1)break;
                }
              }
              if(!best || best.length>1)for(let si=0;si<sessions.length;si++){
                if(used[si]||(prior[si]>=0&&!used[prior[si]]))continue;
                const opts=candidates[si].filter(valid);
                if(!opts.length)return false;
                if(!best||opts.length<best.length)best=opts;
                if(best.length===1)break;
              }
              if(!best)return false;
              const options=best.map(c=>({c,w:c.merit+Math.random()*4})).sort((a,b)=>b.w-a.w);
              for(const {c} of options){
                apply(c,1);chosen.push(c);
                if(search())return true;
                chosen.pop();apply(c,0);
                if(nodes>30000||Date.now()-started>maxMs)break;
              }
              return false;
            }
            if(!search())return null;
            const seed={};
            for(let ci=0;ci<classes.length;ci++){
              seed[classes[ci].id]=daySlots.map((jps,di)=>{
                const starts=new Map(chosen.filter(c=>c.ci===ci&&c.di===di).map(c=>[c.jps[0],c]));
                const list=[];
                for(let k=0;k<jps.length;){
                  const c=starts.get(jps[k]);
                  if(c){list.push(sessions[c.si]);k+=c.jps.length;}
                  else {list.push({gap:true,duration:1,firstPeriodOnly:false});k++;}
                }
                return list;
              });
            }
            return seed;
          }

          // Jadwal lama yang strukturnya masih cocok dapat menjadi seed untuk
          // optimasi ulang, tanpa kehilangan solusi yang sudah valid.
          function seedFromPrevious(){
            const before=payload.previousSchedule;
            if(!before||!policy.enabled)return null;
            const used=new Set(),seed={};
            for(const cls of classes){
              seed[cls.id]=[];
              for(let di=0;di<numDays;di++){
                const day=activeDays[di], slots=before[cls.id]?.[day.name]||{};
                const keys=Array.from({length:day.jp},(_,i)=>i+1).filter(jp=>!lockedMap[day.name+'_'+jp]);
                const list=[];
                for(let k=0;k<keys.length;){
                  const e=slots[keys[k]];
                  if(!e){list.push({gap:true,duration:1,firstPeriodOnly:false});k++;continue;}
                  let end=k+1;
                  while(end<keys.length&&slots[keys[end]]?.sessionId===e.sessionId&&slots[keys[end]]?.assignmentId===e.assignmentId)end++;
                  const cand=sessions.find(c=>!used.has(c.sid)&&c.classId===cls.id&&c.assignmentId===e.assignmentId&&c.teacherId===e.teacherId&&c.subjectId===e.subjectId&&c.duration===end-k);
                  if(!cand)return null;
                  used.add(cand.sid);list.push(cand);k=end;
                }
                seed[cls.id].push(list);
              }
            }
            return used.size===sessions.length?seed:null;
          }
          // Fase 1A: Partisi Hari per Kelas
          const seeded=seedFromPrevious()||seedWithRequests();
          const classDays = seeded || {}; // classId -> array of numDays arrays of sessions
          for (const cls of (seeded?[]:classes)) {
            const clsSess = sessions.filter(s => s.classId === cls.id).sort((a, b) => (b.firstPeriodOnly - a.firstPeriodOnly) || (b.duration - a.duration));
            const buckets = Array.from({ length: numDays }, () => []);
            const used = new Array(numDays).fill(0);

            let searchNodes=0;
            function backtrack(idx) {
              if (++searchNodes>50000) return false;
              if (idx >= clsSess.length) return true;
              const s = clsSess[idx];
              const reqDayScore=di=>requiredSlots.filter(r=>r.tid===s.teacherId&&r.di===di).length*10+preferredSlots.filter(r=>r.tid===s.teacherId&&r.di===di).length*2;
              const dayOrder = Array.from({ length: numDays }, (_, i) => i)
                .sort((a, b) => (Math.random() - 0.5) + ((dayCap[b] - used[b]) - (dayCap[a] - used[a])) * 0.2 + (useRequests?reqDayScore(b)-reqDayScore(a):0));

              for (const di of dayOrder) {
                if (used[di] + s.duration > dayCap[di]) continue;
                if (teacherUnavail[s.teacherId] && teacherUnavail[s.teacherId].has(activeDays[di].name)) continue;
                if (useRequests) {
                  const d=activeDays[di];
                  let avail=0;
                  for(let jp=1;jp<=d.jp;jp++)if(!lockedMap[d.name+'_'+jp]&&!isBlocked(s.teacherId,di,jp)&&specialSlot(s,di,jp))avail++;
                  if(avail<s.duration)continue;
                }
                if (!classAllowed(s,di)||buckets[di].filter(x=>x.teacherId===s.teacherId).length>=maxSessions(s,di)) continue;
                if (!rules.noSameTeacherSameClassSameDay && buckets[di].some(x => x.assignmentId === s.assignmentId)) continue;
                if (s.firstPeriodOnly && buckets[di].some(x => x.firstPeriodOnly)) continue;

                buckets[di].push(s);
                used[di] += s.duration;
                if (backtrack(idx + 1)) return true;
                buckets[di].pop();
                used[di] -= s.duration;
              }
              return false;
            }

            if (!backtrack(0)) {
              // Fallback greedy jika ketat
              buckets.forEach(b => b.length = 0);
              used.fill(0);
              for (const s of clsSess) {
                let best = 0;
                for (let di = 1; di < numDays; di++) {
                  if (dayCap[di] - used[di] > dayCap[best] - used[best]) best = di;
                }
                buckets[best].push(s);
                used[best] += s.duration;
              }
            }
            if (useRequests) {
              for(let di=0;di<numDays;di++){
                const filled=buckets[di].reduce((sum,s)=>sum+s.duration,0);
                for(let j=filled;j<dayCap[di];j++)buckets[di].push({gap:true,duration:1,firstPeriodOnly:false});
              }
            }
            classDays[cls.id] = buckets;
          }

          // Evaluasi Hard & Soft Penalties
          function evaluate(computeSoft) {
            let hard = 0;
            const conflictSlots = [];
            let requestHard=0, requestPreferredMiss=0, policySoft=0;
            const requestAttendance=new Set();
            const tSlot = {}; // teacher_day_jp -> count
            const rSlot = {}; // room_day_jp -> count
            const tDays = {};
            const tFirst = {};
            const tLast = {};
            const tDayJPs = {};

            for (const cls of classes) {
              for (let di = 0; di < numDays; di++) {
                const list = classDays[cls.id][di];
                // Cek anti-2x di kelas sama & hari tidak tersedia
                const seenT = {};
                let firstCount = 0;
                for (const s of list) {
                  if(s.gap) continue;
                  if (teacherUnavail[s.teacherId] && teacherUnavail[s.teacherId].has(activeDays[di].name)) {
                    hard += 10;
                    conflictSlots.push({ classId: cls.id, di });
                  }
                  if ((seenT[s.teacherId]||0)>=maxSessions(s,di)) {
                    hard += 5;
                    conflictSlots.push({ classId: cls.id, di });
                  }
                  seenT[s.teacherId] = (seenT[s.teacherId]||0)+1;
                  if (s.firstPeriodOnly) firstCount++;
                }
                if (firstCount > 1) {
                  hard += (firstCount - 1) * 8;
                  conflictSlots.push({ classId: cls.id, di });
                }

                const placed = packDay(list, di);
                const djpMax = activeDays[di].jp;
                let firstLearningJP = 1;
                while (firstLearningJP <= djpMax && lockedMap[activeDays[di].name + '_' + firstLearningJP]) firstLearningJP++;

                for (const p of placed) {
                  const s = p.session;
                  if (s.gap) continue;
                  if (p.jps.length !== s.duration) {
                    hard += (s.duration-p.jps.length)*10;
                    conflictSlots.push({classId:cls.id,di});
                  }
                  if (s.firstPeriodOnly && p.jps[0] !== firstLearningJP) {
                    hard += 8;
                    conflictSlots.push({ classId: cls.id, di });
                  }
                  if (rules.noCrossBreak||s.pkn) {
                    for (let i = 0; i < p.jps.length - 1; i++) {
                      if (breakAt(di,p.jps[i])||(s.pkn&&p.jps[i+1]!==p.jps[i]+1)) {
                        hard += 3;
                        conflictSlots.push({ classId: cls.id, di });
                      }
                    }
                  }
                  for (const jp of p.jps) {
                    if(!specialSlot(s,di,jp)){hard+=8;conflictSlots.push({classId:cls.id,di});}
                    if(useRequests){
                      requestAttendance.add(reqKey(s.teacherId,di,jp));
                      if(isBlocked(s.teacherId,di,jp)){ requestHard++; hard+=8; conflictSlots.push({classId:cls.id,di}); }
                    }
                    const tk = s.teacherId + '_' + di + '_' + jp;
                    if (tSlot[tk]) { hard += 1; conflictSlots.push({ classId: cls.id, di }); }
                    tSlot[tk] = (tSlot[tk] || 0) + 1;
                    if (rules.noRoomConflict && s.room) {
                      const rk = s.room + '_' + di + '_' + jp;
                      if (rSlot[rk]) { hard += 1; conflictSlots.push({ classId: cls.id, di }); }
                      rSlot[rk] = (rSlot[rk] || 0) + 1;
                    }
                    if (computeSoft||policy.enabled) {
                      if (!tDays[s.teacherId]) tDays[s.teacherId] = new Set();
                      tDays[s.teacherId].add(di);
                      if (jp === firstLearningJP) tFirst[s.teacherId] = (tFirst[s.teacherId] || 0) + 1;
                      if (jp === djpMax) tLast[s.teacherId] = (tLast[s.teacherId] || 0) + 1;
                      const djk = s.teacherId + '_' + di;
                      if (!tDayJPs[djk]) tDayJPs[djk] = [];
                      tDayJPs[djk].push(jp);
                    }
                  }
                }
              }
            }

            if(useRequests){
              for(const r of requiredSlots){
                if(r.di<0 || !requestAttendance.has(reqKey(r.tid,r.di,r.jp))){
                  requestHard++;hard+=8;
                  // Arahkan pencarian ke kelas guru tersebut dan hari yang diwajibkan.
                  if(r.di>=0 && hasAssignments.has(r.tid)){
                    for(const cls of classes){
                      if(classDays[cls.id].some(l=>l.some(s=>!s.gap&&s.teacherId===r.tid)))conflictSlots.push({classId:cls.id,di:r.di});
                    }
                  }
                }
              }
              if(computeSoft) for(const r of preferredSlots) if(!requestAttendance.has(reqKey(r.tid,r.di,r.jp))) requestPreferredMiss++;
            }
            if(policy.enabled){
              const target=(tid,di)=>{for(const cls of classes)if(classDays[cls.id].some(l=>l.some(s=>!s.gap&&s.teacherId===tid)))conflictSlots.push({classId:cls.id,di});};
              for(const tid of policy.freeTeachers||[])if((tDays[tid]?.size||0)>=numDays){hard+=8;for(let di=0;di<numDays;di++)target(tid,di);}
              for(let di=0;di<numDays;di++){
                const pair=policy.duty[activeDays[di].name]||[];
                const arr=tid=>[...new Set(tDayJPs[tid+'_'+di]||[])].sort((a,b)=>a-b);
                for(const t of teachers){const [min,max]=dailyBounds(t.id,di),n=arr(t.id).length;if(n<min||n>max){hard+=8*(n<min?min-n:n-max);target(t.id,di);}}
                if(pair.length===2){const b=arr(pair[1]),overlap=arr(pair[0]).filter(jp=>b.includes(jp)).length;if(overlap){hard+=8*overlap;target(pair[0],di);target(pair[1],di);}}
                for(const t of teachers){
                  const a=arr(t.id);
                  if(extremeGap(a,di)){hard+=8;target(t.id,di);}
                  if(computeSoft)for(let i=1;i<a.length;i++)policySoft+=25*Math.max(0,a[i]-a[i-1]-2);
                }
              }
            }
            let soft = 0;
            if (computeSoft) {
              const firstArr = [];
              const lastArr = [];
              const dayCountArr = [];
              let totalGap = 0;
              for (const t of teachers) {
                const dc = tDays[t.id] ? tDays[t.id].size : 0;
                dayCountArr.push(dc);
                firstArr.push(tFirst[t.id] || 0);
                lastArr.push(tLast[t.id] || 0);
                for (let di = 0; di < numDays; di++) {
                  const arr = tDayJPs[t.id + '_' + di];
                  if (arr && arr.length > 1) {
                    arr.sort((a, b) => a - b);
                    for (let i = 0; i < arr.length - 1; i++) {
                      const diff = arr[i + 1] - arr[i] - 1;
                      if (diff > 0) totalGap += diff;
                    }
                  }
                }
              }
              const range = (arr) => arr.length ? Math.max(...arr) - Math.min(...arr) : 0;
              const varOf = (arr) => {
                if (!arr.length) return 0;
                const m = arr.reduce((a, b) => a + b, 0) / arr.length;
                return arr.reduce((a, b) => a + (b - m) * (b - m), 0) / arr.length;
              };
              const firstPen = range(firstArr) * 2 + varOf(firstArr);
              const lastPen = range(lastArr) * 2 + varOf(lastArr);
              let dayPen = 0;
              const minTarget = Number(rules.minTeacherDays) || 4;
              if (rules.distMode === 'min4') {
                dayPen = dayCountArr.reduce((s, d, i) => {
                  if (d === 0) return s;
                  const target=extra&&teachers[i].id===extra.su?Math.min(minTarget,2):extra&&teachers[i].id===extra.dd?Math.min(minTarget,2):minTarget;
                  return s + (d < target ? (target - d) * 6 : 0);
                }, 0);
              } else if (rules.distMode === 'proportional') {
                dayPen = dayCountArr.reduce((s, d) => s + (numDays - d), 0) * 2;
              } else if (rules.distMode === 'balanced') {
                dayPen = range(dayCountArr) * 3 + varOf(dayCountArr);
              } else {
                dayPen = dayCountArr.reduce((s, d) => s + d, 0) * 2;
              }
              soft = dayPen * (rules.weightDays || 0)
                   + firstPen * (rules.weightFirstPeriod || 0)
                   + lastPen * (rules.weightLastPeriod || 0)
                   + totalGap * (rules.weightGap || 0)
                   + requestPreferredMiss * 30 + policySoft;
            }
            return { hard, soft, conflictSlots, requestHard, requestPreferredMiss };
          }

          // Helper clone & move
          function applyRandomMove(conflictSlots) {
            const useConflict = conflictSlots && conflictSlots.length && Math.random() < 0.7;
            if(!classes.length || !numDays)return null;
            const target=useConflict?conflictSlots[Math.floor(Math.random()*conflictSlots.length)]:null;
            const clsId = target ? target.classId : classes[Math.floor(Math.random()*classes.length)].id;
            const d1 = target ? target.di : Math.floor(Math.random()*numDays);
            const list1 = classDays[clsId][d1];
            if (!list1 || !list1.length) return null;

            const moveType = Math.random();
            if (moveType < 0.25 && list1.length >= 2) {
              // Move 1: tukar urutan sesi intra-hari
              const i = Math.floor(Math.random() * list1.length);
              const j = Math.floor(Math.random() * list1.length);
              if (i === j) return null;
              const tmp = list1[i]; list1[i] = list1[j]; list1[j] = tmp;
              return () => { const t = list1[i]; list1[i] = list1[j]; list1[j] = t; };
            } else {
              const d2 = Math.floor(Math.random() * numDays);
              if (d1 === d2) return null;
              const list2 = classDays[clsId][d2];
              if(useRequests && moveType>=0.88) {
                // Pindah satu sesi utuh ke slot kosong hari lain dengan menukar sejumlah token kosong.
                const real=list1.map((s,i)=>s.gap?-1:i).filter(i=>i>=0);
                if(!real.length)return null;
                const i=real[Math.floor(Math.random()*real.length)], a=list1[i];
                const gaps=list2.map((s,i)=>s.gap?i:-1).filter(i=>i>=0);
                if(gaps.length<a.duration)return null;
                const old1=list1.slice(),old2=list2.slice();
                const pick=gaps.slice(0,a.duration);
                list1.splice(i,1,...Array.from({length:a.duration},()=>({gap:true,duration:1,firstPeriodOnly:false})));
                for(let j=pick.length-1;j>0;j--)list2.splice(pick[j],1);
                list2.splice(pick[0],1,a);
                return ()=>{classDays[clsId][d1]=old1;classDays[clsId][d2]=old2;};
              }
              const used1 = list1.reduce((s, x) => s + x.duration, 0);
              const used2 = list2.reduce((s, x) => s + x.duration, 0);

              if (moveType < 0.70 && list2.length > 0) {
                // Move 2: tukar 1-lawan-1 lintas hari
                const i = Math.floor(Math.random() * list1.length);
                const j = Math.floor(Math.random() * list2.length);
                const a = list1[i], b = list2[j];
                if (used1 - a.duration + b.duration > dayCap[d1]) return null;
                if (used2 - b.duration + a.duration > dayCap[d2]) return null;
                list1[i] = b; list2[j] = a;
                return () => { list1[i] = a; list2[j] = b; };
              } else if (moveType < 0.88 && list2.length >= 2) {
                // Move 3: tukar 1 sesi dengan 2 sesi berdurasi sama
                const i = Math.floor(Math.random() * list1.length);
                const a = list1[i];
                const j1 = Math.floor(Math.random() * list2.length);
                let j2 = Math.floor(Math.random() * list2.length);
                if (j1 === j2) j2 = (j1 + 1) % list2.length;
                const b1 = list2[j1], b2 = list2[j2];
                if (b1.duration + b2.duration !== a.duration) return null;
                const hi = Math.max(j1, j2), lo = Math.min(j1, j2);
                const old1 = list1.slice(), old2 = list2.slice();
                list1.splice(i, 1, b1, b2);
                list2.splice(hi, 1); list2.splice(lo, 1);
                list2.push(a);
                return () => { classDays[clsId][d1] = old1; classDays[clsId][d2] = old2; };
              } else {
                // Move 4: relokasi jika ada slot kosong
                const i = Math.floor(Math.random() * list1.length);
                const a = list1[i];
                if (used2 + a.duration > dayCap[d2]) return null;
                list1.splice(i, 1);
                list2.push(a);
                return () => { list2.pop(); list1.splice(i, 0, a); };
              }
            }
          }

          // Fase 1B: Penyelesaian Bentrok Murni
          let cur = evaluate(false);
          const snapshot=()=>Object.fromEntries(Object.entries(classDays).map(([k,v])=>[k,v.map(l=>l.slice())]));
          const restore=copy=>{for(const [k,v] of Object.entries(copy))classDays[k]=v.map(l=>l.slice());};
          let bestHard = cur.hard;
          let bestHardState=snapshot();
          let temp = 8.0;
          const phase1Max = 25000;
          let iter1 = 0;
          let stagnation = 0;
          for (iter1 = 1; iter1 <= phase1Max && cur.hard > 0; iter1++) {
            const undo = applyRandomMove(cur.conflictSlots);
            if (!undo) continue;
            const next = evaluate(false);
            const delta = next.hard - cur.hard;
            if (delta <= 0 || Math.random() < Math.exp(-delta / temp)) {
              cur = next;
              if (cur.hard < bestHard) { bestHard = cur.hard; bestHardState=snapshot(); stagnation = 0; }
              else stagnation++;
            } else {
              undo();
              stagnation++;
            }
            temp = Math.max(0.25, temp * 0.9994);
            if (stagnation > 2500) { temp = 6.0; stagnation = 0; }
            if (iter1 % 1000 === 0) {
              onProgress({ phase: '1B - Anti-Bentrok', iter: iter1, maxIter: phase1Max, hard: cur.hard, soft: 0, score: 0, message: 'Menyelesaikan bentrok... sisa ' + cur.hard });
            }
          }

          // Fase 2: Optimasi Keadilan Guru (hanya pada hard === 0)
          const phase2Max = Number(rules.phase2Iter) || 12000;
          restore(bestHardState);
          cur = evaluate(true);
          let bestSoft=cur.soft,bestSoftState=snapshot();
          let softTemp = 25.0;
          let initialSoft = Math.max(1, cur.soft);
          if (cur.hard === 0) {
            for (let iter2 = 1; iter2 <= phase2Max; iter2++) {
              const undo = applyRandomMove(null);
              if (!undo) continue;
              const next = evaluate(true);
              if (next.hard > 0) { undo(); continue; }
              const delta = next.soft - cur.soft;
              if (delta <= 0 || Math.random() < Math.exp(-delta / softTemp)) {
                cur = next;
                if(cur.soft<bestSoft){bestSoft=cur.soft;bestSoftState=snapshot();}
              } else {
                undo();
              }
              softTemp = Math.max(0.5, softTemp * 0.9992);
              if (iter2 % 1000 === 0 || iter2 === phase2Max) {
                const score = Math.max(60, Math.min(100, Math.round(100 - (cur.soft / (initialSoft + 80)) * 35)));
                onProgress({ phase: '2 - Optimasi Keadilan', iter: iter2, maxIter: phase2Max, hard: 0, soft: Math.round(cur.soft), score, message: 'Mengoptimalkan keadilan guru...' });
              }
            }
          }

          if(cur.hard===0){restore(bestSoftState);cur=evaluate(true);}
          // Konversi hasil ke grid schedule
          const schedule = {};
          for (const cls of classes) {
            schedule[cls.id] = {};
            for (let di = 0; di < numDays; di++) {
              const dName = activeDays[di].name;
              schedule[cls.id][dName] = {};
              const placed = packDay(classDays[cls.id][di], di);
              for (const p of placed) {
                if(p.session.gap)continue;
                for (const jp of p.jps) {
                  schedule[cls.id][dName][jp] = {
                    assignmentId: p.session.assignmentId,
                    subjectId: p.session.subjectId,
                    teacherId: p.session.teacherId,
                    room: p.session.room || '',
                    duration: p.session.duration,
                    sessionId: p.session.sid
                  };
                }
              }
            }
          }
          const finalScore = cur.hard === 0 ? Math.max(65, Math.min(100, Math.round(100 - (cur.soft / (initialSoft + 80)) * 35))) : Math.max(0, 50 - cur.hard * 5);
          return { schedule, hard: cur.hard, soft: Math.round(cur.soft), score: finalScore, requestHard:cur.requestHard, requestPreferredMiss:cur.requestPreferredMiss };
        }
      `;
    }

    function schedulingFingerprint() {
      return JSON.stringify([state.classes,state.subjects,state.teachers,state.assignments,state.days,state.lockedSlots,state.breaks,state.rules,state.schedule,state.schoolPolicy,state.school.startTime,state.school.jpDuration]);
    }
    function applyGeneratorResult(res,fingerprint) {
      workerRunning=false;
      if (!IS_ADMIN || workerAbortFlag) return false;
      let message='';
      if (schedulingFingerprint()!==fingerprint) {
        message='Data pengaturan/jadwal berubah saat generator berjalan. Jadwal lama dipertahankan; jalankan ulang.';
      } else if (!res || !res.schedule) {
        message='Generator tidak menghasilkan jadwal. Jadwal lama dipertahankan.';
      } else {
        const report=teacherRequestReport(res.schedule);
        const rejected=report.filter(r=>r.hard&&!r.fulfilled);
        const generatedEntries=Object.values(res.schedule).flatMap(dayMap=>Object.values(dayMap||{})).flatMap(slots=>Object.values(slots||{})).filter(Boolean);
        const actualByAssignment=new Map();
        for(const entry of generatedEntries)actualByAssignment.set(entry.assignmentId,(actualByAssignment.get(entry.assignmentId)||0)+1);
        const expectedJP=state.assignments.reduce((sum,a)=>sum+Number(a.totalJP||0),0);
        const incomplete=generatedEntries.length!==expectedJP || state.assignments.some(a=>(actualByAssignment.get(a.id)||0)!==Number(a.totalJP||0));
        const policyAudit=auditSpecial(res.schedule);
        if(rejected.length || incomplete || policyAudit.errors.length || ((report.length>0||specialOn()) && res.hard>0)) {
          message=incomplete?'Generator belum menempatkan semua JP ampuan. Jadwal lama dipertahankan.':'Tidak ditemukan jadwal yang memenuhi semua aturan mutlak. Jadwal lama dipertahankan.';
          if(policyAudit.errors.length)message+=' Aturan khusus: '+policyAudit.errors.slice(0,3).join('; ')+'.';
          if(rejected.length)message+=' Request belum terpenuhi: '+rejected.slice(0,3).map(r=>r.name+' '+r.day+' JP '+r.jp+' ('+REQUEST_LABEL[r.type]+')').join('; ')+(rejected.length>3?' + '+(rejected.length-3)+' lainnya.':'.');
        } else {
          state.schedule=res.schedule;
          const preferred=report.filter(r=>!r.hard);
          const priorityNote=preferred.length?' Prioritas '+preferred.filter(r=>r.fulfilled).length+'/'+preferred.length+' terpenuhi.':'';
          solverProgress={phase:'Selesai',iter:state.rules.phase2Iter,maxIter:state.rules.phase2Iter,hard:res.hard,soft:res.soft,score:res.score,status:'done',
            message:(res.hard===0?'Berhasil! 0 bentrok (Skor Keseimbangan '+res.score+'/100).':'Selesai dengan '+res.hard+' bentrok tersisa.')+priorityNote};
          saveState();
          renderCurrentTab(); window.lucide?.createIcons();
          showToast(solverProgress.message,res.hard===0?'success':'warning');
          return true;
        }
      }
      solverProgress={...solverProgress,phase:'Perlu penyesuaian',status:'failed',hard:res?.hard||0,message};
      renderCurrentTab(); window.lucide?.createIcons(); showToast(message,'warning');
      return false;
    }
    function startGenerator() {
      if (!IS_ADMIN || workerRunning) return;
      const pf = runPreFlightCheck();
      if (pf.errors.length) {
        showToast('Ada ERROR pada Validasi Pra-Generate. Perbaiki dulu sebelum menyusun jadwal.', 'error');
        return;
      }
      workerRunning = true;
      workerAbortFlag = false;
      const fingerprint=schedulingFingerprint();
      solverProgress = { phase: '1A - Partisi Hari', iter: 0, maxIter: 12000, hard: 0, soft: 0, score: 0, status: 'running', message: 'Memulai mesin penjadwalan...' };
      renderTab3(); window.lucide?.createIcons();

      const activeDays = getActiveDays();
      const lockedMap = {};
      state.lockedSlots.forEach(s => { lockedMap[s.day + '_' + s.jp] = true; });
      const breaksAfter = {},dayBreaks={};
      for(const d of activeDays){dayBreaks[d.name]={};for(const [jp,rows] of Object.entries(getDayTimeline(d.name).byJP))if(rows.length){dayBreaks[d.name][jp]=true;breaksAfter[jp]=true;}}
      // Deep-copy agar perubahan admin saat generator berjalan tidak mengubah payload fallback.
      const payload = JSON.parse(JSON.stringify({
        classes: state.classes, activeDays, lockedMap, sessions: buildSessionsData(),
        teachers: effectiveTeachers(),
        rules: state.rules, breaksAfter, dayBreaks, policy:getSpecialSpec(), previousSchedule:state.schedule
      }));

      let workerUrl=null;
      try {
        const blob = new Blob([getSolverWorkerCode()], { type: 'application/javascript' });
        workerUrl = URL.createObjectURL(blob);
        const worker = new Worker(workerUrl);
        activeWorker=worker;
        worker.onmessage = (e) => {
          if(activeWorker!==worker || workerAbortFlag)return;
          if (e.data.type === 'progress') {
            solverProgress = { ...solverProgress, ...e.data.data };
            updateProgressUI();
          } else if (e.data.type === 'done') {
            worker.terminate();
            URL.revokeObjectURL(workerUrl);
            activeWorker = null;
            applyGeneratorResult(e.data.data,fingerprint);
          }
        };
        worker.onerror = () => {
          if(activeWorker!==worker)return;
          worker.terminate();
          URL.revokeObjectURL(workerUrl);
          activeWorker = null;
          runSyncFallback(payload,fingerprint);
        };
        worker.postMessage(payload);
      } catch (err) {
        if(workerUrl)URL.revokeObjectURL(workerUrl);
        if(activeWorker){activeWorker.terminate();activeWorker=null;}
        runSyncFallback(payload,fingerprint);
      }
    }

    function runSyncFallback(payload,fingerprint) {
      showToast('Web Worker tidak tersedia, menjalankan mode sinkron...', 'info');
      setTimeout(() => {
        if(workerAbortFlag||!IS_ADMIN||!workerRunning)return;
        try{
          const fn = new Function('payload','onProgress','const self={};'+getSolverWorkerCode()+';return solveSchedule(payload,onProgress);');
          const res=fn(payload,()=>{});
          applyGeneratorResult(res,fingerprint);
        }catch(err){
          console.warn('Generator gagal:',err);
          applyGeneratorResult(null,fingerprint);
        }
      },50);
    }

    function stopGenerator() {
      workerAbortFlag=true;
      if (activeWorker) {
        activeWorker.terminate();
        activeWorker = null;
      }
      workerRunning = false;
      solverProgress.message = 'Dihentikan oleh pengguna.';
      renderTab3(); window.lucide?.createIcons();
      showToast('Generator dihentikan.', 'info');
    }

    function updateProgressUI() {
      const bar = document.getElementById('genProgressBar');
      const st = document.getElementById('genStatusText');
      const sc = document.getElementById('genScoreText');
      const ph = document.getElementById('genPhaseText');
      const hd = document.getElementById('genHardText');
      const it = document.getElementById('genIterText');
      if (bar) bar.style.width = `${solverProgress.maxIter ? Math.min(100, Math.round(solverProgress.iter / solverProgress.maxIter * 100)) : 0}%`;
      if (st) st.textContent = solverProgress.message || '';
      if (sc) sc.innerHTML = `Skor Keseimbangan: <strong>${solverProgress.score || 0}</strong>/100`;
      if (ph) ph.textContent = `Fase: ${solverProgress.phase || '-'}`;
      if (hd) hd.textContent = `Bentrok Hard: ${solverProgress.hard}`;
      if (it) it.textContent = `Iterasi: ${solverProgress.iter.toLocaleString('id-ID')}`;
    }

    // =========================================================================
    // ATURAN WAJIB PEMECAHAN BARIS ISTIRAHAT: buildSplitCellMaps()
    // =========================================================================
    function buildSplitCellMaps(getEntryFn, activeDays, maxJP) {
      // getEntryFn(dayName, jp) -> { sessionKey, subjectId, teacherId, classId, room, ... } | null
      const cellMap = {}; // dayName -> jp -> { entry, rowspan, segIdx, segTotal, skip }
      const combinedBreakSet = new Set(activeDays.flatMap(d=>Object.entries(getDayTimeline(d.name).byJP).filter(([jp,rows])=>rows.length).map(([jp])=>Number(jp))));

      for (const d of activeDays) {
        const dayName = d.name;
        cellMap[dayName] = {};
        const dayJP = d.jp;
        const breakSet=specialOn()?new Set(Object.entries(getDayTimeline(d.name).byJP).filter(([jp,rows])=>rows.length).map(([jp])=>Number(jp))):combinedBreakSet;

        // Kumpulkan semua segmen per sessionKey dalam hari yang sama (untuk label 1/2, 2/2)
        const segments = [];
        let jp = 1;
        while (jp <= dayJP) {
          const entry = getEntryFn(dayName, jp);
          if (!entry || isSlotLocked(dayName, jp)) {
            cellMap[dayName][jp] = { entry: null, rowspan: 1, skip: false };
            jp++;
            continue;
          }
          const key = entry.sessionId !== undefined ? entry.sessionId : (entry.subjectId + '_' + entry.teacherId + '_' + (entry.classId || ''));
          let endJP = jp;
          while (endJP < dayJP) {
            if (breakSet.has(endJP)) break; // WAJIB PECAH DI BARIS ISTIRAHAT!
            const next = getEntryFn(dayName, endJP + 1);
            if (!next || isSlotLocked(dayName, endJP + 1)) break;
            const nextKey = next.sessionId !== undefined ? next.sessionId : (next.subjectId + '_' + next.teacherId + '_' + (next.classId || ''));
            if (nextKey !== key) break;
            endJP++;
          }
          segments.push({ key, startJP: jp, endJP, rowspan: endJP - jp + 1, entry });
          jp = endJP + 1;
        }

        // Hitung total segmen per key
        const countByKey = {};
        segments.forEach(seg => { countByKey[seg.key] = (countByKey[seg.key] || 0) + 1; });
        const idxByKey = {};
        segments.forEach(seg => {
          idxByKey[seg.key] = (idxByKey[seg.key] || 0) + 1;
          cellMap[dayName][seg.startJP] = {
            entry: seg.entry,
            rowspan: seg.rowspan,
            segIdx: idxByKey[seg.key],
            segTotal: countByKey[seg.key],
            skip: false
          };
          for (let k = seg.startJP + 1; k <= seg.endJP; k++) {
            cellMap[dayName][k] = { skip: true };
          }
        });
      }
      return cellMap;
    }

    // =========================================================================
    // VALIDASI PINDAH / TUKAR MANUAL (EDITOR INTERAKTIF)
    // =========================================================================
    function checkManualSwapSafety(classId, day1, jp1, day2, jp2) {
      if (day1 === day2 && jp1 === jp2) return { safe: true, reason: 'Slot terpilih' };
      if (isSlotLocked(day2, jp2)) return { safe: false, reason: 'Slot terkunci' };
      const e1 = state.schedule?.[classId]?.[day1]?.[jp1] || null;
      const e2 = state.schedule?.[classId]?.[day2]?.[jp2] || null;
      if (!e1) return { safe: false, reason: 'Tidak ada mapel dipilih' };

      const tch1 = state.teachers.find(t => t.id === e1.teacherId);
      const sub1 = state.subjects.find(s => s.id === e1.subjectId);
      if ((tch1?.unavailableDays || []).includes(day2)) {
        return { safe: false, reason: `${tch1.name} tidak tersedia hari ${day2}` };
      }

      if(isMorningRestricted(e1.teacherId,e1.subjectId)&&!morningMtkSlotAllowed(day2,jp2))return {safe:false,reason:'MTK AM/DA harus sebelum Zuhur (12.15).'};
      if (!teacherCanTeachSlot(tch1,day2,jp2)) return {safe:false,reason:`${tch1?.name||'Guru'} tidak tersedia pada ${day2} JP ${jp2}`};
      if (teacherRequestAt(tch1,day1,jp1)==='required' && e2?.teacherId!==e1.teacherId) return {safe:false,reason:`${tch1?.name||'Guru'} wajib mengajar pada ${day1} JP ${jp1}`};
      // Cek bentrok guru & ruang di slot tujuan
      for (const cls of state.classes) {
        if (cls.id === classId) continue;
        const other = state.schedule?.[cls.id]?.[day2]?.[jp2];
        if (!other) continue;
        if (other.teacherId === e1.teacherId) {
          return { safe: false, reason: `Bentrok guru ${tch1?.code} di kelas ${cls.name}` };
        }
        if (state.rules.noRoomConflict && sub1?.room && other.room === sub1.room) {
          return { safe: false, reason: `Bentrok ruang ${sub1.room} di kelas ${cls.name}` };
        }
      }

      // Cek Wajib Jam ke-1
      if (state.rules.enforceFirstPeriod && sub1?.firstPeriodOnly) {
        const dCfg = getDayConfig(day2);
        let firstJP = 1;
        while (firstJP <= dCfg.jp && isSlotLocked(day2, firstJP)) firstJP++;
        if (jp2 !== firstJP) {
          return { safe: false, reason: `${sub1.code} wajib di jam pertama (${firstJP})` };
        }
      }

      // Cek anti-2x guru di kelas sama pada hari berbeda
      if (state.rules.noSameTeacherSameClassSameDay && day1 !== day2) {
        const dayObj = state.schedule?.[classId]?.[day2] || {};
        const sessionIds=new Set(Object.entries(dayObj).filter(([key,val])=>Number(key)!==jp2&&val?.teacherId===e1.teacherId).map(([key,val])=>val.sessionId));sessionIds.add(e1.sessionId);
        if(sessionIds.size>sessionDayLimit(e1.teacherId,classId,day2))return {safe:false,reason:`${tch1?.code} melebihi batas sesi di kelas ini hari ${day2}`};
      }

      if (e2) {
        const tch2 = state.teachers.find(t => t.id === e2.teacherId);
        if ((tch2?.unavailableDays || []).includes(day1)) {
          return { safe: false, reason: `${tch2.name} tidak tersedia hari ${day1}` };
        }
        if(isMorningRestricted(e2.teacherId,e2.subjectId)&&!morningMtkSlotAllowed(day1,jp1))return {safe:false,reason:'MTK AM/DA harus sebelum Zuhur (12.15).'};
        if (!teacherCanTeachSlot(tch2,day1,jp1)) return {safe:false,reason:`${tch2?.name||'Guru'} tidak tersedia pada ${day1} JP ${jp1}`};
        if (teacherRequestAt(tch2,day2,jp2)==='required' && e1.teacherId!==e2.teacherId) return {safe:false,reason:`${tch2?.name||'Guru'} wajib mengajar pada ${day2} JP ${jp2}`};
        for (const cls of state.classes) {
          if (cls.id === classId) continue;
          const other = state.schedule?.[cls.id]?.[day1]?.[jp1];
          if (!other) continue;
          if (other.teacherId === e2.teacherId) {
            return { safe: false, reason: `Tukar memicu bentrok ${tch2?.code} di kelas ${cls.name}` };
          }
        }
      }

      if(specialOn()){
        if(isPKN(sub1)||isPKN(state.subjects.find(s=>s.id===e2?.subjectId)))return {safe:false,reason:'PKN harus dipindah sebagai blok 2 JP melalui Generate ulang.'};
        const orig=state.schedule, copy={...orig,[classId]:{...orig[classId],[day1]:{...orig[classId][day1]},[day2]:{...orig[classId][day2]}}};
        copy[classId][day2][jp2]=e1;if(e2)copy[classId][day1][jp1]=e2;else delete copy[classId][day1][jp1];
        const previous=new Set(auditSpecial(orig).errors), added=auditSpecial(copy).errors.find(e=>!previous.has(e));
        if(added)return {safe:false,reason:added};
      }
      return { safe: true, reason: e2 ? 'Aman untuk ditukar' : 'Aman untuk dipindah' };
    }

    function handleSlotClick(dayName, jp) {
      if (!IS_ADMIN) return;
      if (!state.schedule || !selectedClassId) return;
      if (isSlotLocked(dayName, jp)) return;

      if (!editorSelectedSlot) {
        const entry = state.schedule[selectedClassId]?.[dayName]?.[jp];
        if (!entry) return;
        editorSelectedSlot = { day: dayName, jp };
        renderTab4(); window.lucide?.createIcons();
        return;
      }

      if (editorSelectedSlot.day === dayName && editorSelectedSlot.jp === jp) {
        editorSelectedSlot = null;
        renderTab4(); window.lucide?.createIcons();
        return;
      }

      const check = checkManualSwapSafety(selectedClassId, editorSelectedSlot.day, editorSelectedSlot.jp, dayName, jp);
      if (!check.safe) {
        showToast(check.reason, 'error');
        return;
      }

      const s1 = state.schedule[selectedClassId][editorSelectedSlot.day]?.[editorSelectedSlot.jp] || null;
      const s2 = state.schedule[selectedClassId][dayName]?.[jp] || null;
      if (!state.schedule[selectedClassId][dayName]) state.schedule[selectedClassId][dayName] = {};
      if (!state.schedule[selectedClassId][editorSelectedSlot.day]) state.schedule[selectedClassId][editorSelectedSlot.day] = {};

      if (s2) state.schedule[selectedClassId][editorSelectedSlot.day][editorSelectedSlot.jp] = s2;
      else delete state.schedule[selectedClassId][editorSelectedSlot.day][editorSelectedSlot.jp];

      if (s1) state.schedule[selectedClassId][dayName][jp] = s1;
      else delete state.schedule[selectedClassId][dayName][jp];

      editorSelectedSlot = null;
      saveState();
      renderTab4(); window.lucide?.createIcons();
      showToast('Slot berhasil diperbarui!', 'success');
    }

    // =========================================================================
    // TAB 4: JADWAL & EDITOR
    // =========================================================================
    function renderTab4() {
      const el = document.getElementById('tab4');
      ensureSelections();
      const activeDays = getActiveDays();
      const activeCls = state.classes.find(c => c.id === selectedClassId);

      el.innerHTML = `
        ${renderRequestSummary()}
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2">
              <div class="inline-flex rounded-xl bg-slate-100 p-1">
                ${[
                  { id: 'class', label: 'Per Kelas' },
                  { id: 'teacher', label: 'Per Guru' },
                  { id: 'master', label: 'Master Kelas' },
                  { id: 'teacherMaster', label: 'Master Guru' }
                ].map(m => `
                  <button onclick="viewMode='${m.id}'; editorSelectedSlot=null; renderTab4(); window.lucide?.createIcons();" class="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    viewMode === m.id ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }">${m.label}</button>
                `).join('')}
              </div>

              ${viewMode === 'class' ? `
                <select onchange="selectedClassId=this.value; editorSelectedSlot=null; renderTab4(); window.lucide?.createIcons();" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold">
                  ${state.classes.map(c => `<option value="${c.id}" ${c.id===selectedClassId?'selected':''}>Kelas ${escapeHtml(c.name)}</option>`).join('')}
                </select>
              ` : viewMode === 'teacher' ? `
                <select onchange="selectedTeacherId=this.value; renderTab4(); window.lucide?.createIcons();" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold">
                  ${state.teachers.map(t => `<option value="${t.id}" ${t.id===selectedTeacherId?'selected':''}>${escapeHtml(t.name)} (${escapeHtml(t.code)})</option>`).join('')}
                </select>
              ` : viewMode === 'teacherMaster' ? `
                <select aria-label="Filter hari Master Guru" onchange="selectedTeacherMasterDay=this.value; renderTab4(); window.lucide?.createIcons();" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold">
                  <option value="ALL" ${selectedTeacherMasterDay==='ALL'?'selected':''}>Semua Hari</option>
                  ${activeDays.map(d=>`<option value="${d.name}" ${selectedTeacherMasterDay===d.name?'selected':''}>${escapeHtml(d.name)}</option>`).join('')}
                </select>
              ` : `
                <select onchange="selectedMasterDay=this.value; renderTab4(); window.lucide?.createIcons();" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold">
                  ${activeDays.map(d => `<option value="${d.name}" ${d.name===selectedMasterDay?'selected':''}>${d.name}</option>`).join('')}
                </select>
              `}
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              ${IS_ADMIN ? `<button onclick="showQuickKopPanel=!showQuickKopPanel; renderTab4(); window.lucide?.createIcons();" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer">
                <i data-lucide="settings-2" class="w-3.5 h-3.5"></i> Atur Kop & TTD
              </button>` : ''}
              ${viewMode==='teacherMaster'? `
              <button onclick="exportTeacherMasterXlsx()" class="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold cursor-pointer"><i data-lucide="file-spreadsheet" class="w-4 h-4"></i> Unduh Excel (.xlsx)</button>
              <button onclick="exportTeacherMasterPDF()" class="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"><i data-lucide="file-down" class="w-4 h-4"></i> Unduh PDF</button>
              <button onclick="executePrintTeacherMaster()" class="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold cursor-pointer"><i data-lucide="printer" class="w-4 h-4"></i> Cetak / Simpan PDF</button>
              ` : `
              <button onclick="exportCSV()" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer">
                <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> Ekspor CSV/Excel
              </button>

              <select onchange="changePrintCellMode(this.value)" class="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium">
                <option value="subject" ${state.printSettings.cellMode==='subject'?'selected':''}>Nama Mapel Saja</option>
                <option value="subject_teacher" ${state.printSettings.cellMode==='subject_teacher'?'selected':''}>Nama Mapel + Guru</option>
                <option value="full" ${state.printSettings.cellMode==='full'?'selected':''}>Lengkap (Mapel + Guru + JP & Ruang)</option>
              </select>
              <button onclick="openPreviewModal()" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer">
                <i data-lucide="eye" class="w-3.5 h-3.5"></i> Pratinjau Cetak
              </button>
              <button onclick="executePrintSingleClass()" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer">
                <i data-lucide="printer" class="w-3.5 h-3.5"></i> Cetak / PDF
              </button>
              <button onclick="executePrintAll()" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer">
                <i data-lucide="files" class="w-3.5 h-3.5"></i> Cetak Semua Kelas
              </button>
                            <button onclick="executePrintMasterAllDays()" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer">
                <i data-lucide="layout-grid" class="w-3.5 h-3.5"></i> Cetak Master Kelas
              </button>
              `}
            </div>
          </div>

          ${IS_ADMIN && showQuickKopPanel ? `
            <div class="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 bg-slate-50 p-3 rounded-xl">
              <input value="${escapeHtml(state.school.printTitle)}" onchange="updateSchoolField('printTitle', this.value)" placeholder="Judul Cetak" class="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs" />
              <input value="${escapeHtml(state.school.academicYear)}" onchange="updateSchoolField('academicYear', this.value)" placeholder="Tahun Ajaran" class="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs" />
              <input value="${escapeHtml(state.school.signCityDate)}" onchange="updateSchoolField('signCityDate', this.value)" placeholder="Kota & Tanggal" class="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs" />
              <input value="${escapeHtml(state.school.headmaster)}" onchange="updateSchoolField('headmaster', this.value)" placeholder="Nama Kepsek" class="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs" />
              <input value="${escapeHtml(state.school.headmasterNip)}" onchange="updateSchoolField('headmasterNip', this.value)" placeholder="NIP Kepsek" class="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs" />
              <label class="text-xs font-semibold text-slate-700 flex flex-col gap-1">Nama Wakil Kurikulum
                <input value="${escapeHtml(state.school.viceCurriculum)}" onchange="updateSchoolField('viceCurriculum', this.value)" placeholder="Nama lengkap &amp; gelar" class="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs" />
              </label>
              <label class="text-xs font-semibold text-slate-700 flex flex-col gap-1">NIP Wakil Kurikulum
                <input value="${escapeHtml(state.school.viceCurriculumNip)}" onchange="updateSchoolField('viceCurriculumNip', this.value)" placeholder="NIP (bila ada)" class="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs" />
              </label>
              ${activeCls&&viewMode==='class'?`
              <input value="${escapeHtml(activeCls.homeroom)}" onchange="activeClsHomeroom('homeroom', this.value)" placeholder="Wali Kelas ${escapeHtml(activeCls.name)}" class="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs" />
              <input value="${escapeHtml(activeCls.homeroomNip)}" onchange="activeClsHomeroom('homeroomNip', this.value)" placeholder="NIP Wali Kelas" class="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs" />
              `:''}
            </div>
          ` : ''}

          ${IS_ADMIN && viewMode === 'class' && state.schedule ? `
            <div class="text-xs text-slate-500 flex flex-wrap items-center gap-3">
              <span><i data-lucide="mouse-pointer-click" class="w-3.5 h-3.5 inline text-blue-600"></i> <strong>Editor Manual:</strong> Klik 1 kotak mapel, lalu klik slot <span class="text-emerald-700 font-bold">HIJAU</span> untuk memindah/menukar.</span>
              ${editorSelectedSlot ? `<button onclick="editorSelectedSlot=null; renderTab4(); window.lucide?.createIcons();" class="text-rose-600 font-semibold hover:underline cursor-pointer">Batalkan pilihan</button>` : ''}
            </div>
          ` : ''}
        </div>

        ${!state.schedule ? `
          <div class="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
            <i data-lucide="calendar-off" class="w-12 h-12 mx-auto text-slate-300"></i>
            <h3 class="text-base font-bold text-slate-800">Belum Ada Jadwal yang Disusun</h3>
            ${IS_ADMIN ? `<p class="text-xs text-slate-500">Klik tombol <strong>Buat Jadwal</strong> di header untuk menyusun jadwal otomatis.</p>
            <button onclick="quickGenerateFromHeader()" class="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer">Buat Jadwal Sekarang</button>` : '<p class="text-xs text-slate-500">Jadwal belum diterbitkan oleh admin.</p>'}
          </div>
        ` : viewMode === 'class' ? renderScheduleTableClass() : viewMode === 'teacher' ? renderScheduleTableTeacher() : viewMode==='teacherMaster' ? renderScheduleTeacherMaster() : renderScheduleTableMaster()}
      `;
    }

    function activeClsHomeroom(field, val) {
      if (!IS_ADMIN) return;
      const cls = state.classes.find(c => c.id === selectedClassId);
      if (cls) { cls[field] = val; saveState(); }
    }

    function renderScheduleTableClass() {
      const activeDays = getActiveDays();
      const maxJP = getMaxJP();
      const refTimes = getTimeSlotsForDay(activeDays[0]?.name || 'Senin');
      const getEntry = (dayName, jp) => state.schedule?.[selectedClassId]?.[dayName]?.[jp] || null;
      const cellMap = buildSplitCellMaps(getEntry, activeDays, maxJP);

      let rowsHtml = '';
      for (let jp = 1; jp <= maxJP; jp++) {
        const timeStr = weeklyTimeLabel(jp,activeDays);
        rowsHtml += `<tr>
          <td class="border border-slate-200 bg-slate-50 text-center font-bold text-xs px-2 py-2 w-12">${jp}</td>
          <td class="border border-slate-200 bg-slate-50 text-center text-[10px] text-slate-500 px-1.5 py-2 w-24 whitespace-nowrap">${timeStr}</td>
        `;
        for (const d of activeDays) {
          if (jp > d.jp) {
            rowsHtml += `<td class="border border-slate-200 bg-slate-100/70"></td>`;
            continue;
          }
          const locked = isSlotLocked(d.name, jp);
          if (locked) {
            rowsHtml += `<td class="border border-slate-200 bg-slate-200/80 text-center text-[11px] font-bold text-slate-700 p-2">${escapeHtml(locked.label)}</td>`;
            continue;
          }
          const info = cellMap[d.name][jp];
          if (info?.skip) continue;

          let hlClass = '';
          let titleTip = '';
          if (editorSelectedSlot) {
            if (editorSelectedSlot.day === d.name && editorSelectedSlot.jp === jp) {
              hlClass = 'slot-selected';
            } else {
              const chk = checkManualSwapSafety(selectedClassId, editorSelectedSlot.day, editorSelectedSlot.jp, d.name, jp);
              hlClass = chk.safe ? 'slot-valid' : 'slot-invalid';
              titleTip = chk.reason;
            }
          }

          if (!info?.entry) {
            rowsHtml += `<td ${IS_ADMIN ? `onclick="handleSlotClick('${d.name}', ${jp})"` : ''} title="${escapeHtml(titleTip)}" class="border border-slate-200 p-2 text-center text-[11px] text-slate-300 cursor-pointer hover:bg-blue-50/40 ${hlClass}">&mdash;</td>`;
            continue;
          }
          const sub = state.subjects.find(s => s.id === info.entry.subjectId);
          const tch = state.teachers.find(t => t.id === info.entry.teacherId);
          const segLabel = info.segTotal > 1 ? ` (${info.segIdx}/${info.segTotal})` : '';
          rowsHtml += `
            <td rowspan="${info.rowspan}" ${IS_ADMIN ? `onclick="handleSlotClick('${d.name}', ${jp})"` : ''} title="${escapeHtml(titleTip || (sub?.name + ' - ' + tch?.name))}" class="border border-slate-200 p-1.5 align-middle cursor-pointer transition ${hlClass}">
              <div class="rounded-lg p-2 h-full border-l-4 bg-white shadow-2xs" style="border-left-color:${sub?.color || '#2563eb'}">
                <div class="text-xs font-extrabold text-slate-900 leading-tight">${escapeHtml(sub?.code || '')}${segLabel}</div>
                <div class="text-[10px] text-slate-600 leading-tight mt-0.5 truncate">${escapeHtml(tch?.name || '')}</div>
                ${info.entry.room ? `<div class="text-[9px] text-blue-700 font-semibold mt-0.5">${escapeHtml(info.entry.room)}</div>` : ''}
              </div>
            </td>
          `;
        }
        rowsHtml += `</tr>`;

        // Baris Istirahat sejajar penuh
        const brks = specialOn()?[]:getBreakAfterJP(jp);
        brks.forEach(b => {
          rowsHtml += `<tr class="bg-amber-50/90">
            <td colspan="${activeDays.length + 2}" class="border border-amber-200 text-center text-[11px] font-bold text-amber-800 py-1.5 tracking-wide">
              ${escapeHtml(b.label)}${b.dayNames?'':' '+escapeHtml((b.start||'')+'–'+(b.end||''))} (${b.duration} menit)
            </td>
          </tr>`;
        });
      }

      return `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
          <table class="w-full border-collapse min-w-[780px] table-fixed">
            <thead class="bg-slate-800 text-white text-xs">
              <tr>
                <th class="border border-slate-700 py-2.5 w-12">JP</th>
                <th class="border border-slate-700 py-2.5 w-24">Waktu</th>
                ${activeDays.map(d => `<th class="border border-slate-700 py-2.5">${d.name}</th>`).join('')}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      `;
    }

    function renderScheduleTableTeacher() {
      const activeDays = getActiveDays();
      const maxJP = getMaxJP();
      const refTimes = getTimeSlotsForDay(activeDays[0]?.name || 'Senin');
      const getEntry = (dayName, jp) => {
        for (const cls of state.classes) {
          const e = state.schedule?.[cls.id]?.[dayName]?.[jp];
          if (e && e.teacherId === selectedTeacherId) return { ...e, classId: cls.id, className: cls.name };
        }
        return null;
      };
      const cellMap = buildSplitCellMaps(getEntry, activeDays, maxJP);

      let rowsHtml = '';
      for (let jp = 1; jp <= maxJP; jp++) {
        rowsHtml += `<tr>
          <td class="border border-slate-200 bg-slate-50 text-center font-bold text-xs py-2 w-12">${jp}</td>
          <td class="border border-slate-200 bg-slate-50 text-center text-[10px] text-slate-500 py-2 w-24">${weeklyTimeLabel(jp,activeDays)}</td>
        `;
        for (const d of activeDays) {
          if (jp > d.jp) { rowsHtml += `<td class="border border-slate-200 bg-slate-100/70"></td>`; continue; }
          const locked = isSlotLocked(d.name, jp);
          if (locked) { rowsHtml += `<td class="border border-slate-200 bg-slate-200/80 text-center text-[11px] font-bold text-slate-700">${escapeHtml(locked.label)}</td>`; continue; }
          const info = cellMap[d.name][jp];
          if (info?.skip) continue;
          if (!info?.entry) { rowsHtml += `<td class="border border-slate-200 p-2 text-center text-slate-300 text-xs">&mdash;</td>`; continue; }
          const sub = state.subjects.find(s => s.id === info.entry.subjectId);
          const segLabel = info.segTotal > 1 ? ` (${info.segIdx}/${info.segTotal})` : '';
          rowsHtml += `
            <td rowspan="${info.rowspan}" class="border border-slate-200 p-1.5">
              <div class="rounded-lg p-2 border-l-4 bg-blue-50/50" style="border-left-color:${sub?.color || '#2563eb'}">
                <div class="text-xs font-extrabold text-slate-900">Kelas ${escapeHtml(info.entry.className)}${segLabel}</div>
                <div class="text-[10px] text-slate-600">${escapeHtml(sub?.code || '')} ${info.entry.room ? '• ' + escapeHtml(info.entry.room) : ''}</div>
              </div>
            </td>
          `;
        }
        rowsHtml += `</tr>`;
        (specialOn()?[]:getBreakAfterJP(jp)).forEach(b => {
          rowsHtml += `<tr class="bg-amber-50/90"><td colspan="${activeDays.length + 2}" class="border border-amber-200 text-center text-[11px] font-bold text-amber-800 py-1.5">${escapeHtml(b.label)}${b.dayNames?'':' '+escapeHtml((b.start||'')+'–'+(b.end||''))} (${b.duration} menit)</td></tr>`;
        });
      }

      return `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
          <table class="w-full border-collapse min-w-[780px] table-fixed">
            <thead class="bg-slate-800 text-white text-xs">
              <tr>
                <th class="border border-slate-700 py-2.5 w-12">JP</th>
                <th class="border border-slate-700 py-2.5 w-24">Waktu</th>
                ${activeDays.map(d => `<th class="border border-slate-700 py-2.5">${d.name}</th>`).join('')}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      `;
    }

    function renderScheduleTableMaster() {
      const dCfg = getDayConfig(selectedMasterDay);
      const times = getTimeSlotsForDay(selectedMasterDay);
      let rowsHtml = '';
      for (let jp = 1; jp <= dCfg.jp; jp++) {
        rowsHtml += `<tr>
          <td class="border border-slate-200 bg-slate-50 text-center font-bold text-xs py-2 w-12">${jp}</td>
          <td class="border border-slate-200 bg-slate-50 text-center text-[10px] text-slate-500 py-2 w-24">${times[jp]?.label || ''}</td>
        `;
        for (const cls of state.classes) {
          const locked = isSlotLocked(selectedMasterDay, jp);
          if (locked) {
            rowsHtml += `<td class="border border-slate-200 bg-slate-200/80 text-center text-[10px] font-bold text-slate-700 p-1.5">${escapeHtml(locked.label)}</td>`;
            continue;
          }
          const e = state.schedule?.[cls.id]?.[selectedMasterDay]?.[jp];
          if (!e) { rowsHtml += `<td class="border border-slate-200 text-center text-slate-300 text-xs">&mdash;</td>`; continue; }
          const sub = state.subjects.find(s => s.id === e.subjectId);
          const tch = state.teachers.find(t => t.id === e.teacherId);
          rowsHtml += `<td class="border border-slate-200 p-1.5 text-center">
            <div class="text-[11px] font-bold text-slate-900">${escapeHtml(sub?.code || '')}</div>
            <div class="text-[10px] text-slate-500">${escapeHtml(tch?.code || '')}</div>
          </td>`;
        }
        rowsHtml += `</tr>`;
        getBreakAfterJP(jp, selectedMasterDay).forEach(b => {
          rowsHtml += `<tr class="bg-amber-50/90"><td colspan="${state.classes.length + 2}" class="border border-amber-200 text-center text-[11px] font-bold text-amber-800 py-1.5">${escapeHtml(b.label)}${b.dayNames?'':' '+escapeHtml((b.start||'')+'–'+(b.end||''))} (${b.duration} menit)</td></tr>`;
        });
      }
      return `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
          <table class="w-full border-collapse min-w-[700px]">
            <thead class="bg-slate-800 text-white text-xs">
              <tr>
                <th class="border border-slate-700 py-2.5 w-12">JP</th>
                <th class="border border-slate-700 py-2.5 w-24">Waktu</th>
                ${state.classes.map(c => `<th class="border border-slate-700 py-2.5">${escapeHtml(c.name)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      `;
    }

    // =========================================================================
    // MASTER GURU — satu matriks data untuk tampilan, PDF dan unduhan Excel.
    // Tidak mengubah jadwal, permintaan guru, atau data Supabase.
    // =========================================================================
    function getTeacherMasterModel(dayFilter=selectedTeacherMasterDay) {
      const teachers=state.teachers.slice().sort((a,b)=>String(a.code||a.name||'').localeCompare(String(b.code||b.name||''),'id',{numeric:true,sensitivity:'base'})||String(a.name||'').localeCompare(String(b.name||''),'id'));
      const subjects=new Map(state.subjects.map(s=>[s.id,s]));
      const days=getActiveDays().filter(d=>dayFilter==='ALL'||d.name===dayFilter).map(d=>{
        const timeline=getDayTimeline(d.name), rows=[];
        for(let jp=1;jp<=Number(d.jp);jp++){
          const locked=isSlotLocked(d.name,jp);
          const byTeacher=new Map();
          if(!locked)for(const cls of state.classes){
            const entry=state.schedule?.[cls.id]?.[d.name]?.[jp];
            if(!entry)continue;
            const sub=subjects.get(entry.subjectId);
            const value={subject:String(sub?.code||sub?.name||entry.subjectId||'?'),className:String(cls.name||cls.id),subjectName:String(sub?.name||''),room:String(entry.room||'')};
            if(!byTeacher.has(entry.teacherId))byTeacher.set(entry.teacherId,[]);
            byTeacher.get(entry.teacherId).push(value);
          }
          rows.push({type:locked?'locked':'lesson',jp,time:timeline.slots[jp]?.label||'',locked:locked?String(locked.label||'Kegiatan sekolah'):'',cells:teachers.map(t=>byTeacher.get(t.id)||[])});
          for(const b of timeline.byJP[jp]||[])rows.push({type:'break',time:b.start+'–'+b.end,label:String(b.label||'ISTIRAHAT')+' — '+b.start+'–'+b.end+' ('+b.duration+' menit)'});
        }
        return {name:d.name,rows,warnings:timeline.errors};
      });
      return {teachers,days};
    }

    // Pengaturan nama/NIP resmi saja; tempat tanda tangan dibiarkan kosong.
    function scheduleSignatories(){
      const school=state.school||{},dash='........................................',date=String(school.signCityDate||'........................');
      return [
        {intro:'Mengetahui,',role:'Kepala Sekolah',name:String(school.headmaster||dash),nip:String(school.headmasterNip||'-')},
        {intro:date,role:'Wakil Kepala Sekolah Bidang Kurikulum',name:String(school.viceCurriculum||dash),nip:String(school.viceCurriculumNip||'-')}
      ];
    }
    function buildPrintSignatureHTML(compact=false){
      const [head,vice]=scheduleSignatories();
      // Kolom kiri/kanan sejajar, kolom tengah kosong. Seluruh blok tidak terbelah
      // saat cetak; teks panjang dapat membungkus tanpa menabrak penandatangan lain.
      const cell=(value,css='')=>`<td style="box-sizing:border-box;border:0;padding:0 5px;vertical-align:top;white-space:normal;overflow-wrap:anywhere;${css}">${escapeHtml(value)}</td>`;
      const row=(field,css='')=>`<tr>${cell(head[field],css)}<td aria-hidden="true" style="border:0;padding:0;"></td>${cell(vice[field],css)}</tr>`;
      return `<div class="print-ttd" style="display:block;width:100%;box-sizing:border-box;margin-top:${compact?18:16}px;padding:0;break-inside:avoid;page-break-inside:avoid;text-align:center;font-size:11px;line-height:1.3;">
        <table class="signature-table" aria-label="Tanda tangan Kepala Sekolah dan Wakil Kurikulum" style="width:100%;table-layout:fixed;border-collapse:collapse;border:0;text-align:center;break-inside:avoid;page-break-inside:avoid;color:inherit;">
          <colgroup><col style="width:36%"><col style="width:28%"><col style="width:36%"></colgroup>
          <tbody>
            ${row('intro','padding-bottom:2px;')}
            ${row('role','font-weight:600;min-height:28px;')}
            <tr><td colspan="3" class="ttd-space" style="border:0;height:${compact?48:54}px;padding:0;"></td></tr>
            ${row('name','font-size:14px;line-height:1.18;font-weight:700;text-decoration:underline;')}
            <tr>${cell('NIP. '+head.nip,'font-size:14px;line-height:1.18;font-weight:400;padding-top:0;')}<td aria-hidden="true" style="border:0;padding:0;"></td>${cell('NIP. '+vice.nip,'font-size:14px;line-height:1.18;font-weight:400;padding-top:0;')}</tr>
          </tbody>
        </table>
      </div>`;
    }

    function teacherMasterStyles(){
      return `<style>
        #mainContent:has(#tab4:not(.hidden) .teacher-master-view){max-width:none}
        .teacher-master-view{background:#fff;border:1px solid #d4dce6;border-radius:12px;padding:12px;min-width:0}
        .teacher-master-scroller{overflow:auto;max-height:76vh;isolation:isolate;overscroll-behavior:contain}
        .teacher-master-day{margin-bottom:16px}
        .teacher-master-day:last-child{margin-bottom:0}
        .teacher-master-day h3{font:700 14px/1.3 Arial,sans-serif;color:#172033;margin:0 0 5px}
        .teacher-master-table{border-collapse:separate;border-spacing:0;table-layout:fixed;width:100%;font:11px/1.25 Arial,sans-serif;color:#182232;background:#fff;border-left:1px solid #bfc6d0;border-top:1px solid #bfc6d0}
        .teacher-master-table th,.teacher-master-table td{box-sizing:border-box;text-align:center;vertical-align:middle;white-space:normal;overflow-wrap:anywhere;border:0;border-right:1px solid #bfc6d0;border-bottom:1px solid #bfc6d0;padding:4px 3px}
        .teacher-master-table th{background:#253347;color:#fff;font-weight:700;position:sticky;top:0;z-index:2;padding:4px 3px;height:25px}
        .teacher-master-table td{height:35px}
        .teacher-master-table .tm-jp,.teacher-master-table .tm-time{position:sticky;background:#f7f9fc;z-index:1;color:#253347}
        .teacher-master-table .tm-jp{left:0;font-weight:700}
        .teacher-master-table .tm-time{left:32px;white-space:nowrap;font-size:10px;box-shadow:1px 0 #bac5d3}
        .teacher-master-table th.tm-jp,.teacher-master-table th.tm-time{background:#253347;color:#fff;z-index:3}
        .teacher-master-table .tm-break td{background:#fff0c7;color:#65470d;text-align:center;font-weight:600;height:22px;padding:3px}
        .teacher-master-table .tm-locked td:not(.tm-jp):not(.tm-time){background:#f4f5f7;color:#465264}
        .teacher-master-table .tm-subject{display:block;font-weight:600}
        .teacher-master-table .tm-class{display:block}
        .teacher-master-table .tm-clash{background:#fee2e2;color:#991b1b}
        .teacher-master-table .tm-clash div+div{border-top:1px solid #ef9a9a;margin-top:2px;padding-top:2px}
        .teacher-master-print{font-family:Arial,sans-serif;color:#182232;background:#fff}
        .teacher-master-print h2{font-size:14pt;line-height:1.15;margin:0 0 2mm;text-align:center}
        .teacher-master-print .tm-print-meta{font-size:9pt;text-align:center;margin:0 0 4mm}
        @media print{
          @page teacherMaster{size:A3 landscape;margin:8mm}
          .teacher-master-print{page:teacherMaster;break-after:page;page-break-after:always}
          .teacher-master-print:last-child{break-after:auto;page-break-after:auto}
          .teacher-master-print .teacher-master-day{margin:0}
          .teacher-master-print .teacher-master-table{min-width:0!important;width:100%;font-size:8.5pt;line-height:1.2}
          .teacher-master-print .teacher-master-table th,.teacher-master-print .teacher-master-table td{position:static!important;box-shadow:none!important;print-color-adjust:exact;-webkit-print-color-adjust:exact;border-color:#a6adb7;padding:1.1mm 0.65mm;break-inside:avoid}
          .teacher-master-print .teacher-master-table th{height:7mm;background:#253347!important;color:#fff!important}
          .teacher-master-print .teacher-master-table td{height:9mm}
          .teacher-master-print .teacher-master-table .tm-time{font-size:7.5pt}
          .teacher-master-print .teacher-master-table .tm-break td{height:6mm;background:#fff0c7!important}
          .teacher-master-print .teacher-master-table .tm-locked td:not(.tm-jp):not(.tm-time){background:#f4f5f7!important}
          .teacher-master-print .teacher-master-day h3{font-size:12pt;margin-bottom:2mm}
        }
      </style>`;
    }

    function teacherMasterDayHTML(day,teachers,isPrint=false,groupLabel=''){
      const cols=teachers.length+2;
      const columnWidths=isPrint?`<col style="width:3%"><col style="width:7%">`:`<col style="width:32px"><col style="width:90px">`;
      const head=`<thead><tr><th class="tm-jp" scope="col">JP</th><th class="tm-time" scope="col">Waktu</th>${teachers.map(t=>`<th scope="col" title="${escapeHtml(t.name||'')}">${escapeHtml(t.code||t.name||'—')}</th>`).join('')}</tr></thead>`;
      const rows=day.rows.map(r=>{
        if(r.type==='break')return `<tr class="tm-break"><td colspan="${cols}">${escapeHtml(r.label)}</td></tr>`;
        return `<tr class="${r.type==='locked'?'tm-locked':''}">
          <td class="tm-jp">${r.jp}</td><td class="tm-time">${escapeHtml(r.time)}</td>
          ${r.cells.map(entries=>{
            if(r.type==='locked')return `<td>${escapeHtml(r.locked)}</td>`;
            if(!entries.length)return '<td></td>';
            return `<td${entries.length>1?' class="tm-clash"':''}>${entries.map(e=>`<div title="${escapeHtml([e.subjectName,e.className,e.room].filter(Boolean).join(' • '))}"><span class="tm-subject">${escapeHtml(e.subject)}</span><span class="tm-class">${escapeHtml(e.className)}</span></div>`).join('')}</td>`;
          }).join('')}</tr>`;
      }).join('');
      return `<section class="teacher-master-day">
        <h3>${escapeHtml(day.name.toUpperCase())}${groupLabel?' — '+escapeHtml(groupLabel):''}</h3>
        ${day.warnings.length?`<div style="color:#b91c1c;font-size:11px;padding:4px 0;">${escapeHtml(day.warnings.join(' • '))}</div>`:''}
        <table class="teacher-master-table" aria-label="Jadwal guru hari ${escapeHtml(day.name)}" style="${isPrint?'':'min-width:'+Math.max(240,122+70*teachers.length)+'px'}">
          <colgroup>${columnWidths}${teachers.map(()=>'<col>').join('')}</colgroup>${head}<tbody>${rows}</tbody>
        </table>
      </section>`;
    }

    function renderScheduleTeacherMaster(){
      const model=getTeacherMasterModel();
      if(!model.teachers.length||!model.days.length)return '<div class="bg-white rounded-xl border border-slate-200 p-6 text-sm text-slate-600">Data guru atau hari aktif belum tersedia.</div>';
      return `${teacherMasterStyles()}<div class="teacher-master-view">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div><h2 class="text-sm font-bold text-slate-900">Rekap Jadwal Semua Guru</h2><p class="text-xs text-slate-500">${model.teachers.length} guru • ${model.days.length} hari • Kode mapel / kelas</p></div>
          <span class="text-xs text-slate-500">Geser tabel ke samping untuk melihat semua guru.</span>
        </div>
        <div class="teacher-master-scroller" tabindex="0" role="region" aria-label="Rekap jadwal semua guru">${model.days.map(d=>teacherMasterDayHTML(d,model.teachers)).join('')}</div>
      </div>`;
    }

    function buildTeacherMasterPrintHTML(){
      const model=getTeacherMasterModel(),parts=[];
      // A3: maksimal 24 guru per halaman, agar kode dan kelas tetap terbaca.
      for(const day of model.days){
        for(let i=0;i<model.teachers.length;i+=24){
          const teachers=model.teachers.slice(i,i+24);
          const section={...day,rows:day.rows.map(r=>r.cells?{...r,cells:r.cells.slice(i,i+24)}:r)};
          const label=model.teachers.length>24?`Guru ${i+1}–${i+teachers.length} dari ${model.teachers.length}`:'';
          parts.push(`<div class="teacher-master-print"><h2>${escapeHtml(state.school.printTitle||'JADWAL PELAJARAN')} — MASTER GURU</h2>
            <div class="tm-print-meta">${escapeHtml(state.school.name||'')} | ${escapeHtml(state.school.academicYear||'')} | ${escapeHtml(state.school.jpDuration)} menit/JP</div>
            ${teacherMasterDayHTML(section,teachers,true,label)}
            ${buildPrintSignatureHTML(true)}</div>`);
        }
      }
      return teacherMasterStyles()+parts.join('');
    }

    function executePrintTeacherMaster(){
      if(!state.schedule){showToast('Buat jadwal terlebih dahulu.','warning');return;}
      const model=getTeacherMasterModel();
      if(!model.teachers.length||!model.days.length){showToast('Data guru atau hari aktif belum tersedia.','warning');return;}
      document.getElementById('printArea').innerHTML=buildTeacherMasterPrintHTML();
      window.print();
    }

    // Excel Open XML (.xlsx), mandiri di browser tanpa CDN/perpustakaan luar.
    // Sel teks memakai inlineStr: bukan formula (aman dari formula injection).
    function tmXML(s){
      return String(s??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
    }
    function tmColumn(n){let s='';while(n>0){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;}
    function tmMakeSheet(days,teachers){
      const last=tmColumn(teachers.length+2),rows=[],merges=[];
      let row=0;
      const cell=(col,value,style,numeric=false)=>{
        const addr=tmColumn(col)+row;
        return numeric?`<c r="${addr}" s="${style}" t="n"><v>${Number(value)}</v></c>`:`<c r="${addr}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${tmXML(value)}</t></is></c>`;
      };
      const push=(height,fn)=>{row++;rows.push(`<row r="${row}" ht="${height}" customHeight="1">${fn()}</row>`);};
      const merged=(value,style,height)=>{
        push(height,()=>cell(1,value,style)+Array.from({length:teachers.length+1},(_,i)=>cell(i+2,'',style)).join(''));
        merges.push(`A${row}:${last}${row}`);
      };
      merged((state.school.printTitle||'JADWAL PELAJARAN')+' — MASTER GURU',5,23);
      merged([state.school.name,state.school.academicYear].filter(Boolean).join(' | '),6,20);
      for(const day of days){
        merged(day.name.toUpperCase(),5,20);
        push(20,()=>cell(1,'JP',1)+cell(2,'Waktu',1)+teachers.map((t,i)=>cell(i+3,t.code||t.name||'—',1)).join(''));
        for(const r of day.rows){
          if(r.type==='break'){merged(r.label,3,19);continue;}
          // Extra height prevents clipping when multiple entries or long labels exist.
          const lineCount=Math.max(2,...r.cells.map(a=>a.length*2));
          const rowHeight=r.type==='locked'?36:Math.max(32,lineCount*14+6);
          push(rowHeight,()=>cell(1,r.jp,2,true)+cell(2,r.time,2)+r.cells.map((a,i)=>cell(i+3,r.type==='locked'?r.locked:a.map(e=>e.subject+'\n'+e.className).join('\n'),r.type==='locked'?4:a.length>1?7:0)).join(''));
        }
        if(day!==days[days.length-1])push(9,()=> '');
      }
      const signs=scheduleSignatories(),cols=teachers.length+2,mid=Math.floor(cols/2);
      function signatureRow(a,b,height,style=6){
        push(height,()=>cell(1,a,style)+cell(mid+1,b,style));
        if(mid>1)merges.push('A'+row+':'+tmColumn(mid)+row);
        if(cols-mid>1)merges.push(tmColumn(mid+1)+row+':'+last+row);
      }
      push(12,()=> '');
      signatureRow(signs[0].intro,signs[1].intro,20);
      signatureRow(signs[0].role,signs[1].role,30,5);
      signatureRow('','',45);
      signatureRow(signs[0].name,signs[1].name,26,5);
      signatureRow('NIP. '+signs[0].nip,'NIP. '+signs[1].nip,20);
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${last}${row}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane xSplit="2" ySplit="4" topLeftCell="C5" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="C5" sqref="C5"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="16"/><cols><col min="1" max="1" width="5" customWidth="1"/><col min="2" max="2" width="17" customWidth="1"/><col min="3" max="${teachers.length+2}" width="12" customWidth="1"/></cols><sheetData>${rows.join('')}</sheetData><mergeCells count="${merges.length}">${merges.map(x=>`<mergeCell ref="${x}"/>`).join('')}</mergeCells><printOptions horizontalCentered="1"/><pageMargins left="0.2" right="0.2" top="0.3" bottom="0.3" header="0.1" footer="0.1"/><pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="${days.length===1?1:0}"/></worksheet>`;
    }

    function tmXlsxStyles(){
      const fonts=[['182232',10,false],['FFFFFF',10,true],['65470D',10,true],['182232',13,true],['465264',10,false],['991B1B',10,true]];
      const fills=['253347','F7F9FC','FFF0C7','F4F5F7','FEE2E2'];
      const xfs=[[0,0,1],[1,2,1],[0,3,1],[2,4,1],[4,5,1],[3,0,0],[4,0,0],[5,6,1]];
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.map(([c,s,b])=>`<font>${b?'<b/>':''}<sz val="${s}"/><color rgb="FF${c}"/><name val="Arial"/><family val="2"/></font>`).join('')}</fonts><fills count="${fills.length+2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills.map(c=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join('')}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${['left','right','top','bottom'].map(s=>`<${s} style="thin"><color rgb="FFBFC6D0"/></${s}>`).join('')}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.map(([f,fill,border])=>`<xf numFmtId="0" fontId="${f}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    }

    function tmZipStore(files){
      const encoder=new TextEncoder(),chunks=[],central=[],table=new Uint32Array(256);
      for(let i=0;i<256;i++){let c=i;for(let j=0;j<8;j++)c=c&1?0xEDB88320^(c>>>1):c>>>1;table[i]=c>>>0;}
      const crc32=bytes=>{let c=0xFFFFFFFF;for(const b of bytes)c=table[(c^b)&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;};
      const header=len=>{const a=new Uint8Array(len),v=new DataView(a.buffer);return {a,u16:(p,n)=>v.setUint16(p,n,true),u32:(p,n)=>v.setUint32(p,n,true)};};
      let offset=0,centralLength=0;
      for(const [path,value] of Object.entries(files)){
        const name=encoder.encode(path),data=encoder.encode(value),crc=crc32(data);
        const l=header(30);l.u32(0,0x04034b50);l.u16(4,20);l.u16(6,0x0800);l.u16(12,33);l.u32(14,crc);l.u32(18,data.length);l.u32(22,data.length);l.u16(26,name.length);
        chunks.push(l.a,name,data);
        const c=header(46);c.u32(0,0x02014b50);c.u16(4,20);c.u16(6,20);c.u16(8,0x0800);c.u16(14,33);c.u32(16,crc);c.u32(20,data.length);c.u32(24,data.length);c.u16(28,name.length);c.u32(42,offset);
        central.push(c.a,name);offset+=30+name.length+data.length;centralLength+=46+name.length;
      }
      const e=header(22);e.u32(0,0x06054b50);e.u16(8,Object.keys(files).length);e.u16(10,Object.keys(files).length);e.u32(12,centralLength);e.u32(16,offset);
      return new Blob([...chunks,...central,e.a],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    }

    function buildTeacherMasterXlsx(model=getTeacherMasterModel()){
      const sheets=model.days.length>1?[{name:'Semua Hari',days:model.days},...model.days.map(d=>({name:d.name,days:[d]}))]:model.days.map(d=>({name:d.name,days:[d]}));
      const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships';
      const files={
        '[Content_Types].xml':`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
        '_rels/.rels':`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
        'xl/workbook.xml':`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${main}" xmlns:r="${rel}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s,i)=>`<sheet name="${tmXML(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets><calcPr calcMode="auto" fullCalcOnLoad="1"/></workbook>`,
        'xl/_rels/workbook.xml.rels':`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${pkg}">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${rel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length+1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
        'xl/styles.xml':tmXlsxStyles()
      };
      sheets.forEach((s,i)=>{files['xl/worksheets/sheet'+(i+1)+'.xml']=tmMakeSheet(s.days,model.teachers);});
      return tmZipStore(files);
    }

    function exportTeacherMasterXlsx(){
      if(!state.schedule){showToast('Buat jadwal terlebih dahulu.','warning');return;}
      const model=getTeacherMasterModel();
      if(!model.days.length||!model.teachers.length){showToast('Data guru atau hari aktif belum tersedia.','warning');return;}
      try{
        const blob=buildTeacherMasterXlsx(model),url=URL.createObjectURL(blob);
        const a=document.createElement('a');a.href=url;
        a.download='Master_Guru_'+(selectedTeacherMasterDay==='ALL'?'Semua_Hari':selectedTeacherMasterDay)+'.xlsx';
        document.body.appendChild(a);a.click();a.remove();
        setTimeout(()=>URL.revokeObjectURL(url),30000);
        showToast('Unduhan Excel Master Guru disiapkan.','success');
      }catch(err){console.error(err);showToast('Gagal menyiapkan Excel: '+err.message,'error');}
    }

    // PDF vektor A3 lanskap, langsung diunduh tanpa server/CDN. Format sama dengan matriks.
    // Font standar PDF WinAnsi mencakup bahasa Indonesia dan tanda baca umum.
    function buildTeacherMasterPDF(model=getTeacherMasterModel()){
      const W=1190.55,H=841.89,M=24,objects=[''];
      const add=s=>{objects.push(s);return objects.length-1;};
      const catalog=add(''),pagesObj=add('');
      const regular=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      const bold=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      const ids=[];
      const cp1252=new Map([...('€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ')].map((c,i)=>[c,i+128]));
      const bytes=s=>Array.from(String(s??''),ch=>{
        const n=ch.codePointAt(0);
        return n>=32&&n<=126||n>=160&&n<=255?n:cp1252.get(ch)||63;
      });
      const literal=s=>'('+bytes(s).map(n=>n===40||n===41||n===92?'\\'+String.fromCharCode(n):n<32||n>126?'\\'+n.toString(8).padStart(3,'0'):String.fromCharCode(n)).join('')+')';
      // Conservative text-width estimation, so long codes wrap instead of overlapping.
      function units(s,isBold=false){return Array.from(String(s)).reduce((total,c)=>total+(/[ilI1.,:;!|]/.test(c)?0.31:/[MW@%]/.test(c)?0.91:c===' '?0.30:/[A-Z0-9]/.test(c)?0.69:0.57),0)*(isBold?1.025:1);}
      function wrap(value,maxWidth,size,isBold=false){
        const result=[];
        for(const raw of String(value??'').split('\n')){
          if(raw===''){result.push('');continue;}
          let line='';
          for(const word of raw.trim().split(/\s+/)){
            const next=line?line+' '+word:word;
            if(units(next,isBold)*size<=maxWidth){line=next;continue;}
            if(line){result.push(line);line='';}
            for(const c of word){
              if(line&&units(line+c,isBold)*size>maxWidth){result.push(line);line='';}
              line+=c;
            }
          }
          if(line)result.push(line);
        }
        return result.length?result:[''];
      }
      const fmt=n=>Number(n.toFixed(3)).toString();
      const colors={ink:'0.094 0.133 0.196',header:'0.145 0.200 0.278',white:'1 1 1',light:'0.969 0.976 0.988',grid:'0.70 0.74 0.79',amber:'1 0.941 0.78',amberInk:'0.40 0.28 0.052',lock:'0.955 0.96 0.97',red:'0.99 0.88 0.88',redInk:'0.60 0.10 0.10'};
      for(const d of model.days) for(let start=0;start<model.teachers.length;start+=24){
        const teachers=model.teachers.slice(start,start+24),ops=[];
        const first=26,time=76,tableW=W-M*2,cw=(tableW-first-time)/teachers.length;
        function rect(x,y,w,h,fill=colors.white,stroke=true){
          ops.push(fill+' rg '+colors.grid+' RG 0.45 w '+[x,H-y-h,w,h].map(fmt).join(' ')+' re '+(stroke?'B':'f'));
        }
        function cellText(value,x,y,w,h,size=8.5,isBold=false,color=colors.ink){
          if(value==='')return;
          let lines=wrap(value,w-5,size,isBold),leading=size*1.24;
          while(lines.length*leading>h-4&&size>5){size-=0.4;lines=wrap(value,w-5,size,isBold);leading=size*1.24;}
          const firstBaseline=y+(h-lines.length*leading)/2+size;
          for(let i=0;i<lines.length;i++){
            const l=lines[i],tw=Math.min(w-4,units(l,isBold)*size);
            const tx=x+(w-tw)/2;
            ops.push('BT /'+(isBold?'F2':'F1')+' '+fmt(size)+' Tf '+color+' rg 1 0 0 1 '+fmt(tx)+' '+fmt(H-firstBaseline-i*leading)+' Tm '+literal(l)+' Tj ET');
          }
        }
        cellText((state.school.printTitle||'JADWAL PELAJARAN')+' — MASTER GURU',M,18,tableW,24,15,true);
        cellText([state.school.name,state.school.academicYear].filter(Boolean).join(' | '),M,43,tableW,19,10.5,false);
        const dayLabel=d.name.toUpperCase()+(model.teachers.length>24?' — GURU '+(start+1)+'–'+(start+teachers.length):'');
        cellText(dayLabel,M,65,tableW,20,13,true);
        if(d.warnings.length)cellText(d.warnings.join(' • '),M,85,tableW,18,8,false,colors.redInk);
        let y=d.warnings.length?106:92;
        const heads=[['JP',first],['Waktu',time],...teachers.map(t=>[t.code||t.name||'—',cw])];
        let x=M;
        for(const [txt,width] of heads){rect(x,y,width,25,colors.header);cellText(txt,x,y,width,25,9.1,true,colors.white);x+=width;}
        y+=25;
        const n=d.rows.filter(r=>r.type!=='break').length,breaks=d.rows.length-n,brh=22;
        // Cadangkan cukup tinggi agar NIP 12 pt tidak diperkecil oleh cellText.
        const signatureHeight=142;
        const rh=Math.min(49,(H-M-signatureHeight-y-breaks*brh)/Math.max(1,n));
        for(const r of d.rows){
          if(r.type==='break'){
            rect(M,y,tableW,brh,colors.amber);
            cellText(r.label,M,y,tableW,brh,9.4,true,colors.amberInk);y+=brh;continue;
          }
          x=M;
          rect(x,y,first,rh,colors.light);cellText(String(r.jp),x,y,first,rh,8.5,true);x+=first;
          rect(x,y,time,rh,colors.light);cellText(r.time,x,y,time,rh,8.1,false);x+=time;
          for(const entries of r.cells.slice(start,start+teachers.length)){
            const conflict=entries.length>1,locked=r.type==='locked';
            rect(x,y,cw,rh,locked?colors.lock:conflict?colors.red:colors.white);
            cellText(locked?r.locked:entries.map(e=>e.subject+'\n'+e.className).join('\n'),x,y,cw,rh,8.1,false,conflict?colors.redInk:colors.ink);x+=cw;
          }
          y+=rh;
        }
        const signs=scheduleSignatories(),sigY=y+10,sigW=Math.min(360,tableW*0.36-16);
        for(let i=0;i<signs.length;i++){
          const sig=signs[i],sx=M+tableW*(i===0?0.18:0.82)-sigW/2;
          cellText(sig.intro,sx,sigY,sigW,17,10.5);
          cellText(sig.role,sx,sigY+17,sigW,22,11,true);
          // A blank area of 39pt is left for the authorized person's actual signature.
          cellText(sig.name,sx,sigY+78,sigW,20,12,true);
          cellText('NIP. '+sig.nip,sx,sigY+95,sigW,20,12);
        }
        const stream=ops.join('\n')+'\n',contents=add('<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
        const page=add('<< /Type /Page /Parent '+pagesObj+' 0 R /MediaBox [0 0 '+W+' '+H+'] /Resources << /Font << /F1 '+regular+' 0 R /F2 '+bold+' 0 R >> >> /Contents '+contents+' 0 R >>');
        ids.push(page);
      }
      objects[catalog]='<< /Type /Catalog /Pages '+pagesObj+' 0 R >>';
      objects[pagesObj]='<< /Type /Pages /Count '+ids.length+' /Kids ['+ids.map(i=>i+' 0 R').join(' ')+'] >>';
      let pdf='%PDF-1.4\n',offsets=[0];
      for(let i=1;i<objects.length;i++){offsets[i]=pdf.length;pdf+=i+' 0 obj\n'+objects[i]+'\nendobj\n';}
      const xref=pdf.length;
      pdf+='xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+objects.length+' /Root '+catalog+' 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
      return new Blob([pdf],{type:'application/pdf'});
    }
    function exportTeacherMasterPDF(){
      if(!state.schedule){showToast('Buat jadwal terlebih dahulu.','warning');return;}
      const model=getTeacherMasterModel();
      if(!model.days.length||!model.teachers.length){showToast('Data guru atau hari aktif belum tersedia.','warning');return;}
      try{
        const blob=buildTeacherMasterPDF(model),url=URL.createObjectURL(blob),a=document.createElement('a');
        a.href=url;a.download='Master_Guru_'+(selectedTeacherMasterDay==='ALL'?'Semua_Hari':selectedTeacherMasterDay)+'.pdf';
        document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
        showToast('Unduhan PDF Master Guru disiapkan.','success');
      }catch(err){console.error(err);showToast('Gagal menyiapkan PDF: '+err.message,'error');}
    }

    // =========================================================================
    // FORMAT TABEL CETAK RAPI FORMAL (SINGLE, PREVIEW, ALL)
    // =========================================================================
    function buildFormalPrintPageHTML(cls) {
      const activeDays = getActiveDays();
      const maxJP = getMaxJP();
      const refTimes = getTimeSlotsForDay(activeDays[0]?.name || 'Senin');
      const mode = state.printSettings.cellMode || 'subject_teacher';
      const getEntry = (dayName, jp) => state.schedule?.[cls.id]?.[dayName]?.[jp] || null;
      const cellMap = buildSplitCellMaps(getEntry, activeDays, maxJP);

      let tbody = '';
      for (let jp = 1; jp <= maxJP; jp++) {
        tbody += `<tr>
          <td style="text-align:center;font-weight:700;width:40px;">${jp}</td>
          <td style="text-align:center;font-size:10px;width:82px;white-space:nowrap;">${weeklyTimeLabel(jp,activeDays)}</td>
        `;
        for (const d of activeDays) {
          if (jp > d.jp) { tbody += `<td style="background:#f8fafc;"></td>`; continue; }
          const locked = isSlotLocked(d.name, jp);
          if (locked) { tbody += `<td class="locked-cell">${escapeHtml(locked.label)}</td>`; continue; }
          const info = cellMap[d.name][jp];
          if (info?.skip) continue;
          if (!info?.entry) { tbody += `<td style="text-align:center;color:#94a3b8;">-</td>`; continue; }

          const sub = state.subjects.find(s => s.id === info.entry.subjectId);
          const tch = state.teachers.find(t => t.id === info.entry.teacherId);
          const cont = info.segIdx > 1 ? ' <span style="font-weight:400;font-style:italic;">(Lanjutan)</span>' : '';
          let cellContent = `<div style="font-weight:700;">${escapeHtml(sub?.name || sub?.code || '')}${cont}</div>`;
          if (mode === 'subject_teacher' || mode === 'full') {
            cellContent += `<div style="font-size:10px;color:#334155;margin-top:2px;">${escapeHtml(tch?.name || '')}</div>`;
          }
          if (mode === 'full') {
            const extra = [`${info.rowspan} JP`, info.entry.room].filter(Boolean).join(' • ');
            cellContent += `<div style="font-size:9px;color:#475569;margin-top:1px;">${escapeHtml(extra)}</div>`;
          }
          tbody += `<td rowspan="${info.rowspan}" style="text-align:center;">${cellContent}</td>`;
        }
        tbody += `</tr>`;
        (specialOn()?[]:getBreakAfterJP(jp)).forEach(b => {
          tbody += `<tr class="break-row"><td colspan="${activeDays.length + 2}">${escapeHtml(b.label)}${b.dayNames?'':' '+escapeHtml((b.start||'')+'–'+(b.end||''))} (${b.duration} menit)</td></tr>`;
        });
      }

      return `
        <div class="print-page">
          <div class="print-kop">
            <div style="font-size:16px;font-weight:800;letter-spacing:0.03em;text-transform:uppercase;">${escapeHtml(state.school.printTitle)}</div>
            <div style="font-size:15px;font-weight:700;margin-top:2px;">${escapeHtml(state.school.name)}</div>
            <div style="font-size:11px;color:#334155;margin-top:2px;">${escapeHtml(state.school.academicYear)} &bull; Jenjang ${escapeHtml(state.school.level)} &bull; ${state.school.jpDuration} menit/JP</div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:8px;font-weight:600;">
            <div>Kelas / Rombel: <span style="font-weight:800;">${escapeHtml(cls.name)}</span> (Tingkat ${escapeHtml(cls.grade)})</div>
            <div>Wali Kelas: ${escapeHtml(cls.homeroom || '-')}</div>
          </div>
          <table class="print-table">
            <thead>
              <tr>
                <th style="width:40px;">Jam</th>
                <th style="width:82px;">Waktu</th>
                ${activeDays.map(d => `<th>${d.name}</th>`).join('')}
              </tr>
            </thead>
            <tbody>${tbody}</tbody>
          </table>
          ${buildPrintSignatureHTML()}
        </div>
      `;
    }

    function changePrintCellMode(val) {
      state.printSettings.cellMode = val;
      saveState();
      const pv = document.getElementById('previewCellMode');
      if (pv) pv.value = val;
      const modal = document.getElementById('previewModal');
      if (!modal.classList.contains('hidden')) {
        document.getElementById('previewModalBody').innerHTML = state.classes.map(c => buildFormalPrintPageHTML(c)).join('');
      }
    }

    function openPreviewModal() {
      if (!state.schedule) { showToast('Buat jadwal terlebih dahulu.', 'warning'); return; }
      const modal = document.getElementById('previewModal');
      document.getElementById('previewCellMode').value = state.printSettings.cellMode || 'subject_teacher';
      document.getElementById('previewModalBody').innerHTML = state.classes.map(c => buildFormalPrintPageHTML(c)).join('');
      modal.classList.remove('hidden');
      modal.classList.add('flex');
      if (window.lucide) window.lucide?.createIcons();
    }

    function closePreviewModal() {
      const modal = document.getElementById('previewModal');
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }

    function executePrintSingleClass() {
      if (!state.schedule || !selectedClassId) { showToast('Buat jadwal terlebih dahulu.', 'warning'); return; }
      const cls = state.classes.find(c => c.id === selectedClassId);
      document.getElementById('printArea').innerHTML = buildFormalPrintPageHTML(cls);
      window.print();
    }

    function executePrintAll() {
      if (!state.schedule) { showToast('Buat jadwal terlebih dahulu.', 'warning'); return; }
      document.getElementById('printArea').innerHTML = state.classes.map(c => buildFormalPrintPageHTML(c)).join('');
      window.print();
    }
    function buildMasterPrintPageHTML(dayName) {
      const dCfg = getDayConfig(dayName);
      const times = getTimeSlotsForDay(dayName);
      let tbody = '';
      for (let jp = 1; jp <= dCfg.jp; jp++) {
        tbody += `<tr>
          <td style="text-align:center;font-weight:700;width:36px;">${jp}</td>
          <td style="text-align:center;font-size:9px;width:72px;white-space:nowrap;">${times[jp]?.label || ''}</td>`;
        for (const cls of state.classes) {
          const locked = isSlotLocked(dayName, jp);
          if (locked) {
            tbody += `<td class="locked-cell" style="font-size:8px;">${escapeHtml(locked.label)}</td>`;
            continue;
          }
          const e = state.schedule?.[cls.id]?.[dayName]?.[jp];
          if (!e) {
            tbody += `<td style="text-align:center;color:#94a3b8;">-</td>`;
            continue;
          }
          const sub = state.subjects.find(s => s.id === e.subjectId);
          const tch = state.teachers.find(t => t.id === e.teacherId);
          tbody += `<td style="text-align:center;padding:3px 2px;">
            <div style="font-weight:800;font-size:10px;line-height:1.1;">${escapeHtml(sub?.code || '')}</div>
            <div style="font-size:9px;color:#334155;line-height:1.1;">${escapeHtml(tch?.code || '')}</div>
          </td>`;
        }
        tbody += `</tr>`;
        getBreakAfterJP(jp, dayName).forEach(b => {
          tbody += `<tr class="break-row"><td colspan="${state.classes.length + 2}">${escapeHtml(b.label)}${b.dayNames?'':' '+escapeHtml((b.start||'')+'–'+(b.end||''))} (${b.duration} menit)</td></tr>`;
        });
      }

      return `
        <div class="print-page" style="max-width:100%;padding:14px 16px;">
          <div class="print-kop">
            <div style="font-size:15px;font-weight:800;text-transform:uppercase;">${escapeHtml(state.school.printTitle)} — HARI ${escapeHtml(dayName.toUpperCase())}</div>
            <div style="font-size:13px;font-weight:700;margin-top:2px;">${escapeHtml(state.school.name)}</div>
            <div style="font-size:10px;color:#334155;">${escapeHtml(state.school.academicYear)} &bull; Jenjang ${escapeHtml(state.school.level)} &bull; ${state.school.jpDuration} menit/JP</div>
          </div>
          <table class="print-table" style="font-size:10px;">
            <thead>
              <tr>
                <th style="width:36px;">JP</th>
                <th style="width:72px;">Waktu</th>
                ${state.classes.map(c => `<th style="font-size:10px;padding:4px 2px;">${escapeHtml(c.name)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>${tbody}</tbody>
          </table>
          ${buildPrintSignatureHTML(true)}
        </div>
      `;
    }

    function executePrintMasterAllDays() {
      if (!state.schedule) { showToast('Buat jadwal terlebih dahulu.', 'warning'); return; }
      const activeDays = getActiveDays();
      document.getElementById('printArea').innerHTML = activeDays.map(d => buildMasterPrintPageHTML(d.name)).join('');
      window.print();
    }

    function exportCSV() {
      if (!state.schedule) { showToast('Buat jadwal terlebih dahulu.', 'warning'); return; }
      const activeDays = getActiveDays();
      const maxJP = getMaxJP();
      const rows = [['Kelas', 'Hari', 'JP', 'Waktu', 'Kode Mapel', 'Mata Pelajaran', 'Kode Guru', 'Nama Guru', 'Ruang']];
      for (const cls of state.classes) {
        for (const d of activeDays) {
          const times = getTimeSlotsForDay(d.name);
          for (let jp = 1; jp <= d.jp; jp++) {
            const locked = isSlotLocked(d.name, jp);
            if (locked) {
              rows.push([cls.name, d.name, jp, times[jp]?.label || '', '-', locked.label, '-', '-', '-']);
              continue;
            }
            const e = state.schedule?.[cls.id]?.[d.name]?.[jp];
            if (!e) continue;
            const sub = state.subjects.find(s => s.id === e.subjectId);
            const tch = state.teachers.find(t => t.id === e.teacherId);
            rows.push([cls.name, d.name, jp, times[jp]?.label || '', sub?.code || '', sub?.name || '', tch?.code || '', tch?.name || '', e.room || '']);
          }
        }
      }
      const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Jadwal_${state.school.level || 'SMP'}_${new Date().toISOString().slice(0,10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('File CSV/Excel berhasil diunduh.', 'success');
    }

    // =========================================================================
    // TAB 5: KEADILAN GURU
    // =========================================================================
    function computeTeacherFairnessStats() {
      if(!IS_ADMIN)return [];
      const activeDays = getActiveDays();
      const stats = state.teachers.map(t => {
        let totalJP = 0;
        let firstCount = 0;
        let lastCount = 0;
        let totalGap = 0;
        const activeDaysSet = new Set();

        if (state.schedule) {
          for (const d of activeDays) {
            let firstLearningJP = 1;
            while (firstLearningJP <= d.jp && isSlotLocked(d.name, firstLearningJP)) firstLearningJP++;
            const jps = [];
            for (let jp = 1; jp <= d.jp; jp++) {
              for (const cls of state.classes) {
                const e = state.schedule?.[cls.id]?.[d.name]?.[jp];
                if (e && e.teacherId === t.id) {
                  totalJP++;
                  activeDaysSet.add(d.name);
                  jps.push(jp);
                  if (jp === firstLearningJP) firstCount++;
                  if (jp === d.jp) lastCount++;
                }
              }
            }
            if (jps.length > 1) {
              jps.sort((a, b) => a - b);
              for (let i = 0; i < jps.length - 1; i++) {
                const diff = jps[i + 1] - jps[i] - 1;
                if (diff > 0) totalGap += diff;
              }
            }
          }
        }
        return {
          teacher: t,
          totalJP,
          daysCount: activeDaysSet.size,
          daysList: activeDays.map(d => d.name).filter(dn => activeDaysSet.has(dn)),
          firstCount,
          lastCount,
          totalGap
        };
      });
      return stats;
    }
    function getDetailedConflicts() {
      const list = [];
      if (!state.schedule) return list;
      const activeDays = getActiveDays();

      for (const d of activeDays) {
        const dayName = d.name;
        for (let jp = 1; jp <= d.jp; jp++) {
          if (isSlotLocked(dayName, jp)) continue;
          const byTeacher = {};
          const byRoom = {};

          for (const cls of state.classes) {
            const e = state.schedule?.[cls.id]?.[dayName]?.[jp];
            if (!e) continue;

            // Cek bentrok guru
            if (e.teacherId) {
              if (!byTeacher[e.teacherId]) byTeacher[e.teacherId] = [];
              byTeacher[e.teacherId].push({ cls, e });
            }
            // Cek bentrok ruang khusus
            if (e.room) {
              const rKey = e.room.trim().toLowerCase();
              if (!byRoom[rKey]) byRoom[rKey] = { roomName: e.room, items: [] };
              byRoom[rKey].items.push({ cls, e });
            }
          }

          // Catat bentrok guru yang mengajar >= 2 kelas di jam sama
          for (const [tid, items] of Object.entries(byTeacher)) {
            if (items.length > 1) {
              const tch = state.teachers.find(t => t.id === tid);
              list.push({
                type: 'Guru Bentrok',
                day: dayName,
                jp,
                name: tch ? `${tch.name} (${tch.code})` : tid,
                detail: items.map(it => {
                  const sub = state.subjects.find(s => s.id === it.e.subjectId);
                  return `${it.cls.name} (${sub?.code || ''})`;
                }).join(' vs ')
              });
            }
          }

          // Catat bentrok ruang khusus (jika aturan ruang aktif)
          for (const obj of Object.values(byRoom)) {
            if (obj.items.length > 1) {
              list.push({
                type: 'Ruang Bentrok',
                day: dayName,
                jp,
                name: obj.roomName,
                detail: obj.items.map(it => {
                  const tch = state.teachers.find(t => t.id === it.e.teacherId);
                  return `${it.cls.name} (${tch?.code || ''})`;
                }).join(' vs ')
              });
            }
          }
        }
      }
      if(IS_ADMIN) for(const r of teacherRequestReport().filter(r=>r.hard&&!r.fulfilled)){
        list.push({type:'Request '+REQUEST_LABEL[r.type],day:r.day,jp:r.jp,name:r.name,detail:r.type==='required'?'Guru belum mengajar pada JP wajib':'Guru mengajar pada JP terlarang'});
      }
      if(IS_ADMIN)for(const e of auditSpecial(state.schedule).errors)list.push({type:'Aturan Khusus',day:'—',jp:'—',name:'Sekolah',detail:e});
      return list;
    }

    function renderTab5() {
      const el = document.getElementById('tab5');
      if(!IS_ADMIN){applyFairnessAccess();return;}
      const activeDays = getActiveDays();
      const stats = computeTeacherFairnessStats();
      const currentConflicts = getDetailedConflicts();
      const firstArr = stats.map(s => s.firstCount);
      const lastArr = stats.map(s => s.lastCount);
      const minFirst = firstArr.length ? Math.min(...firstArr) : 0;
      const maxFirst = firstArr.length ? Math.max(...firstArr) : 0;
      const minLast = lastArr.length ? Math.min(...lastArr) : 0;
      const maxLast = lastArr.length ? Math.max(...lastArr) : 0;
      const sumGap = stats.reduce((s, x) => s + x.totalGap, 0);

      el.innerHTML = `
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
            <div class="text-xs font-semibold text-slate-500">Bentrok Terdeteksi & Skor</div>
            <div class="text-2xl font-extrabold mt-1 ${currentConflicts.length === 0 ? 'text-emerald-600' : 'text-rose-600'}">
              ${state.schedule ? `${currentConflicts.length} Bentrok` : 'Belum Ada'}
            </div>
            <div class="text-xs text-slate-500 mt-1">Skor Keseimbangan: <strong>${solverProgress.score || 0}/100</strong></div>
          </div>
          <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
            <div class="text-xs font-semibold text-slate-500">Sebaran Jam ke-1 (Pagi)</div>
            <div class="text-2xl font-extrabold text-blue-700 mt-1">${minFirst} &ndash; ${maxFirst} <span class="text-sm font-semibold">kali</span></div>
            <div class="text-xs text-slate-500 mt-1">Min&ndash;Max per minggu</div>
          </div>
          <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
            <div class="text-xs font-semibold text-slate-500">Sebaran Jam Terakhir</div>
            <div class="text-2xl font-extrabold text-indigo-700 mt-1">${minLast} &ndash; ${maxLast} <span class="text-sm font-semibold">kali</span></div>
            <div class="text-xs text-slate-500 mt-1">Min&ndash;Max per minggu</div>
          </div>
          <div class="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
            <div class="text-xs font-semibold text-slate-500">Total Jam Kosong (Gap)</div>
            <div class="text-2xl font-extrabold text-amber-600 mt-1">${sumGap} <span class="text-sm font-semibold">JP</span></div>
            <div class="text-xs text-slate-500 mt-1">Akumulasi seluruh guru</div>
          </div>
        </div>
        ${(() => {
          const conflicts = currentConflicts;
          if (!conflicts.length) return '';
          return `
            <div class="bg-rose-50 border border-rose-200 rounded-2xl p-4 mb-5">
              <div class="flex items-center justify-between mb-2">
                <div class="text-sm font-bold text-rose-800">Rincian Bentrok Terdeteksi (${conflicts.length} kejadian)</div>
                <div class="text-[11px] text-rose-600">Cek hari &amp; JP ini di Tab 4 untuk menggeser manual</div>
              </div>
              <div class="max-h-64 overflow-y-auto bg-white rounded-xl border border-rose-200">
                <table class="w-full text-xs border-collapse">
                  <thead class="bg-rose-100 text-rose-900">
                    <tr>
                      <th class="text-left px-3 py-2 border-b border-rose-200">Jenis</th>
                      <th class="text-left px-3 py-2 border-b border-rose-200">Hari &amp; JP</th>
                      <th class="text-left px-3 py-2 border-b border-rose-200">Guru / Ruang</th>
                      <th class="text-left px-3 py-2 border-b border-rose-200">Kelas yang Bentrok</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${conflicts.map(c => `
                      <tr class="border-b border-rose-100">
                        <td class="px-3 py-1.5 font-semibold text-rose-700">${escapeHtml(c.type)}</td>
                        <td class="px-3 py-1.5 whitespace-nowrap">${escapeHtml(c.day)}, JP ${c.jp}</td>
                        <td class="px-3 py-1.5 font-semibold text-slate-800">${escapeHtml(c.name)}</td>
                        <td class="px-3 py-1.5 text-slate-700">${escapeHtml(c.detail)}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `;
        })()}

        <div class="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-x-auto">
          <div class="px-5 py-4 border-b border-slate-200">
            <h3 class="text-sm font-bold text-slate-900">Detail Beban & Keadilan per Guru</h3>
          </div>
          <table class="w-full text-sm text-left">
            <thead class="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
              <tr>
                <th class="px-4 py-3">Guru</th>
                <th class="px-4 py-3 text-center">Total JP</th>
                <th class="px-4 py-3 text-center">Hari Masuk</th>
                <th class="px-4 py-3 text-center">Jam ke-1 (Pagi)</th>
                <th class="px-4 py-3 text-center">Jam Terakhir</th>
                <th class="px-4 py-3 text-center">Total Jeda (Gap)</th>
                <th class="px-4 py-3">Daftar Hari Mengajar</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${stats.map(s => `
                <tr class="hover:bg-slate-50">
                  <td class="px-4 py-2.5">
                    <span class="font-semibold text-slate-800">${escapeHtml(s.teacher.name)}</span>
                    <span class="ml-1.5 px-1.5 py-0.5 rounded bg-slate-800 text-white text-[10px] font-bold">${escapeHtml(s.teacher.code)}</span>
                  </td>
                  <td class="px-4 py-2.5 text-center font-bold text-blue-700">${s.totalJP}</td>
                  <td class="px-4 py-2.5 text-center font-semibold">
                    ${state.rules.distMode === 'min4'
                      ? `<span class="px-2 py-0.5 rounded-full text-xs font-bold ${s.daysCount >= fairnessMinDays(s.teacher) ? 'bg-emerald-100 text-emerald-700' : (s.totalJP > 0 ? 'bg-amber-100 text-amber-700' : 'text-slate-400')}">${s.daysCount}/${activeDays.length} hari${s.totalJP > 0 ? (s.daysCount >= fairnessMinDays(s.teacher) ? ' ✓' : ' (min '+fairnessMinDays(s.teacher)+')') : ''}</span>`
                      : `${s.daysCount}/${activeDays.length} hari`}
                  </td>
                  <td class="px-4 py-2.5 text-center">${s.firstCount}x</td>
                  <td class="px-4 py-2.5 text-center">${s.lastCount}x</td>
                  <td class="px-4 py-2.5 text-center font-semibold ${s.totalGap > 0 ? 'text-amber-600' : 'text-emerald-600'}">${s.totalGap} JP</td>
                  <td class="px-4 py-2.5">
                    <div class="flex flex-wrap gap-1">
                      ${s.daysList.length ? s.daysList.map(dn => `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">${dn.slice(0,3)}</span>`).join('') : '<span class="text-xs text-slate-400">-</span>'}
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    // =========================================================================
    // INIT
    // =========================================================================
    applyFairnessAccess(); // defensif untuk index.html lama dan saat verifikasi login belum selesai
    initializeCloud().catch(err => {
      console.error(err);
      updateCloudStatus('Gagal memuat aplikasi. Muat ulang halaman.', 'error');
      document.getElementById('reloadCloudButton').hidden = false;
    });
