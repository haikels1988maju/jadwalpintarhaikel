// Runs without installing packages: node tests/smoke_test.cjs
// Simulates DOM and a Supabase SDK; no external services/credentials.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../docs');
const storage = new Map();
const session = new Map();
function store(map) {
  return new Proxy({
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k,v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  }, {get(t,k){return k in t ? t[k] : map.get(k)},set(t,k,v){map.set(k,String(v));return true;}});
}
function element(id) {
  const classNames = new Set();
  return {id, textContent:'', innerHTML:'', hidden:false, disabled:false, dataset:{tab:id},
    className:'', style:{}, handlers:{}, elements:{email:{value:''},password:{value:''}},
    classList:{add(...c){c.forEach(x=>classNames.add(x))},remove(...c){c.forEach(x=>classNames.delete(x))},contains(c){return classNames.has(c)}},
    addEventListener(e,h){this.handlers[e]=h;}, appendChild(){}, remove(){}, click(){this.clicked=true}
  };
}
function sandbox(configured, login=false) {
  const nodes = new Map();
  const el = id => {if(!nodes.has(id))nodes.set(id,element(id));return nodes.get(id)};
  const ctx = {
    console, Date, Blob, URL, atob, setTimeout, clearTimeout, Math, Promise,
    localStorage:store(storage),sessionStorage:store(session),
    document:{getElementById:el,createElement:element,querySelector:()=>({textContent:'.print-page{}'}),
      querySelectorAll:s=>s==='.tab-panel'?['tab1','tab2','tab3','tab4','tab5'].map(el):
      s==='.nav-tab'?['tab1','tab2','tab3','tab4','tab5'].map(el):[el(s)]},
    location:{replace(s){ctx.navigated=s},reload(){}},confirm:()=>true,addEventListener(){},
    lucide:{createIcons(){}}
  };
  ctx.window=ctx;
  vm.createContext(ctx);
  const run = src=>vm.runInContext(src,ctx);
  run(fs.readFileSync(path.join(__dirname,'mock-supabase.js'),'utf8'));
  run(fs.readFileSync(path.join(root,'config.js'),'utf8'));
  if(configured)run("window.JADWAL_CONFIG={supabaseUrl:'https://testproject.supabase.co',supabaseKey:'sb_publishable_fake_key'}");
  run(fs.readFileSync(path.join(root,'supabase-client.js'),'utf8'));
  run(fs.readFileSync(path.join(root,login?'login.js':'app.js'),'utf8'));
  return {ctx,el,run};
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
(async()=>{
  let app=sandbox(false);await tick();
  assert.match(app.el('cloudStatus').textContent,/belum dikonfigurasi/);
  assert.equal(app.run('IS_ADMIN'),false);
  app=sandbox(true); await tick();
  assert.match(app.el('cloudStatus').textContent,/Belum ada data/);
  assert.equal(app.run('state.classes.length'),0);
  assert.equal(app.el('[data-admin-only]').hidden,true);
  let login=sandbox(true,true);
  const form=login.el('loginForm');
  form.elements.email.value='viewer@example.test';
  form.elements.password.value='test-only-password';
  await form.handlers.submit({preventDefault(){}});
  assert.match(login.el('loginError').textContent,/tidak terdaftar/);
  form.elements.email.value='admin@example.test';
  await form.handlers.submit({preventDefault(){}});
  assert.equal(login.ctx.navigated,'./index.html');
  app=sandbox(true);await tick();
  assert.equal(app.run('IS_ADMIN'),true);
  assert.equal(app.el('[data-admin-only]').hidden,false);
  app.run("updateSchoolField('name','Sekolah Uji Online')");
  assert.equal(await app.run('saveNow()'),true);
  assert.equal(JSON.parse(storage.get('mock_db')).state_json.school.name,'Sekolah Uji Online');
  app=sandbox(true);await tick();
  assert.equal(app.run('state.school.name'),'Sekolah Uji Online');
  for(const tab of ['tab1','tab2','tab3','tab4','tab5']) {
    app.run("switchTab('"+tab+"')");
    assert.ok(app.el(tab).innerHTML.length>100);
  }
  assert.ok(Number.isInteger(app.run('runPreFlightCheck().errors.length')));
  app.run("new Function(getSolverWorkerCode())"); // solver worker source still parses
  app.run(`(() => { const a=state.assignments[0], d=getActiveDays()[0].name;
    state.schedule={ [a.classId]: { [d]: { 2:{subjectId:a.subjectId,teacherId:a.teacherId,room:''} } } };
    saveState(); switchTab('tab4'); })()`);
  assert.match(app.el('tab4').innerHTML,/<table/);
  assert.equal(await app.run('saveNow()'),true);
  app.run('exportBackupJSON(); downloadSingleHTML()');
  app.run("window.mockFail=true; updateSchoolField('name','Simpan Ulang')");
  assert.equal(await app.run('saveNow()'),false);
  assert.match(app.el('cloudStatus').textContent,/Gagal menyimpan/);
  assert.equal(app.el('draftButton').hidden,false);
  app.run('window.mockFail=false');
  assert.equal(await app.run('saveNow()'),true);
  const remote=JSON.parse(storage.get('mock_db'));remote.revision++;
  storage.set('mock_db',JSON.stringify(remote));
  app.run("updateSchoolField('name','Draft Bentrok')");
  assert.equal(await app.run('saveNow()'),false);
  assert.match(app.el('cloudStatus').textContent,/Data server berubah/);
  assert.equal(JSON.parse(storage.get('mock_db')).state_json.school.name,'Simpan Ulang');
  await app.el('logoutLink').handlers.click({preventDefault(){}});
  app=sandbox(true);await tick();
  assert.equal(app.run('IS_ADMIN'),false);
  assert.match(app.el('tab4').innerHTML,/<table/);
  assert.ok(!app.el('tab4').innerHTML.includes('Atur Kop & TTD'));
  app.run("quickGenerateFromHeader();updateSchoolField('name','Tidak boleh');saveState()");
  assert.equal(JSON.parse(storage.get('mock_db')).state_json.school.name,'Simpan Ulang');
  console.log('PASS: konfigurasi, guest, login, simpan/reload, 5 tab, solver sampel, export, retry, konflik, logout/read-only.');
})().catch(e=>{console.error(e);process.exitCode=1;});
