(function () {
  'use strict';
  const form = document.getElementById('loginForm');
  const errorEl = document.getElementById('loginError');
  const button = document.getElementById('loginSubmit');
  const cloud = window.jadwalCloud;
  function showError(message) {
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
  }
  function busy(value) {
    button.disabled = value;
    button.textContent = value ? 'Memproses…' : 'Masuk ke Aplikasi';
  }
  if (!cloud?.client) {
    showError(cloud?.error || 'Supabase tidak tersedia.');
    button.disabled = true;
    return;
  }
  button.disabled = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    errorEl.classList.add('hidden');
    busy(true);
    try {
      const email = form.elements.email.value.trim();
      const password = form.elements.password.value;
      const { error } = await cloud.client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (!await cloud.getAdmin()) {
        await cloud.client.auth.signOut({ scope: 'local' });
        showError('Akun ini tidak terdaftar sebagai admin JadwalPintarHaikel.');
        return;
      }
      window.location.replace('./index.html');
    } catch (err) {
      console.warn('Login gagal:', err.message);
      showError('Tidak dapat masuk. Periksa email, password, koneksi, dan pengaturan admin Supabase.');
    } finally {
      busy(false);
    }
  });
})();
