
window.supabase = { createClient() {
  let handlers = [];
  const user = () => JSON.parse(sessionStorage.getItem('mock_user') || 'null');
  const read = () => JSON.parse(localStorage.getItem('mock_db') || 'null');
  const auth = {
    getSession: async () => ({data: {session: user() ? {user:user()} : null},error:null}),
    getUser: async () => ({data:{user:user()},error:null}),
    signInWithPassword: async ({email,password}) => {
      if(password !== 'test-only-password') return {error:{message:'wrong password'}};
      sessionStorage.setItem('mock_user', JSON.stringify({id: email === 'admin@example.test' ? 'admin-id':'other-id',email}));
      return {data:{user:user()},error:null};
    },
    signOut: async () => {sessionStorage.removeItem('mock_user'); handlers.forEach(h=>h('SIGNED_OUT')); return {error:null};},
    onAuthStateChange: h => { handlers.push(h); return {data:{subscription:{unsubscribe(){}}}}; }
  };
  return {auth, from(table) {
    let op='select', payload, filters={};
    const q = {
      select(){return q},
      eq(k,v){filters[k]=v;return q},
      insert(v){op='insert'; payload=v;return q},
      update(v){op='update'; payload=v;return q},
      async maybeSingle(){
        if(table==='app_admins') return {data:user()?.id==='admin-id'?{user_id:'admin-id'}:null,error:null};
        const row=read();
        if(op==='select')return {data:row,error:null};
        if(user()?.id!=='admin-id')return {data:null,error:{message:'denied',code:'42501'}};
        if(window.mockFail)return {data:null,error:{message:'network offline'}};
        if(op==='insert' && row)return {data:null,error:{message:'duplicate',code:'23505'}};
        if(op==='update' && (!row || row.revision!==filters.revision))return {data:null,error:null};
        const next={id:1,state_json:payload.state_json,revision:(row?.revision||0)+1,updated_at:new Date().toISOString()};
        localStorage.setItem('mock_db',JSON.stringify(next));
        return {data:next,error:null};
      }
    };
    return q;
  }};
}};
