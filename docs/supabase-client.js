(function () {
  'use strict';
  const config = window.JADWAL_CONFIG || {};
  function validPublicKey(key) {
    if (typeof key !== 'string') return false;
    if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
    try {
      const payload = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(atob(payload)).role === 'anon';
    } catch (_) { return false; }
  }
  const validUrl = typeof config.supabaseUrl === 'string' &&
    /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(config.supabaseUrl) &&
    !/ganti/i.test(config.supabaseUrl);
  if (!validUrl || !validPublicKey(config.supabaseKey)) {
    window.jadwalCloud = { client: null, error: 'Supabase belum dikonfigurasi. Isi config.js dengan Project URL dan publishable key.' };
    return;
  }
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    window.jadwalCloud = { client: null, error: 'Pustaka Supabase gagal dimuat. Periksa koneksi internet lalu muat ulang.' };
    return;
  }
  try {
    const client = window.supabase.createClient(config.supabaseUrl, config.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
    });
    window.jadwalCloud = {
      client, error: null,
      async getAdmin() {
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw sessionError;
        if (!sessionData.session) return null;
        const { data: userData, error: userError } = await client.auth.getUser();
        if (userError) throw userError;
        if (!userData.user) return null;
        const { data, error } = await client.from('app_admins')
          .select('user_id').eq('user_id', userData.user.id).maybeSingle();
        if (error) throw error;
        return data ? userData.user : null;
      }
    };
  } catch (e) {
    window.jadwalCloud = { client: null, error: 'Koneksi Supabase gagal diinisialisasi.' };
    console.error(e);
  }
})();
