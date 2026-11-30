(function () {
  const BUCKET = 'memory-photos';
  const db = () => window.supabaseClient;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // "Mon, Nov 30 · 1:52 PM" in the viewer's own time zone
  function formatWhen(iso) {
    const d = new Date(iso);
    const day = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return day + ' · ' + time;
  }

  async function requireUser() {
    const { data, error } = await db().auth.getUser();
    if (error || !data || !data.user) {
      window.location.href = 'login.html';
      return null;
    }
    return data.user;
  }

  // Log Out button for pages that don't load script.js
  function wireLogout() {
    const btn = document.getElementById('logout-btn');
    if (!btn) return;
    btn.addEventListener('click', async () => {
      await db().auth.signOut();
      window.location.href = 'login.html';
    });
  }

  // Shrinks big camera-roll photos before upload (faster, and fits the free storage plan)
  function resizeImage(file, maxDim, quality) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => { URL.revokeObjectURL(url); resolve(blob || file); }, 'image/jpeg', quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  async function signUrls(rows) {
    if (!rows.length) return rows;
    const { data, error } = await db().storage.from(BUCKET).createSignedUrls(rows.map((r) => r.media_path), 3600);
    if (error) throw error;
    const map = {};
    (data || []).forEach((d) => { map[d.path] = d.signedUrl; });
    rows.forEach((r) => { r.url = map[r.media_path] || ''; });
    return rows;
  }

  async function listMemories() {
    const { data, error } = await db().from('memories').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    return signUrls(data || []);
  }

  async function addMemory({ file, question, answer, wrong, note }) {
    const user = await requireUser();
    if (!user) throw new Error('Please log in first.');

    const isVideo = file.type.startsWith('video/');
    let body = file;
    let contentType = file.type || 'application/octet-stream';
    let ext = (file.name.split('.').pop() || 'bin').toLowerCase();

    if (!isVideo) {
      body = await resizeImage(file, 1600, 0.85);
      if (body.type === 'image/jpeg') { ext = 'jpg'; contentType = 'image/jpeg'; }
    }

    const path = user.id + '/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.' + ext;
    const up = await db().storage.from(BUCKET).upload(path, body, { contentType, upsert: false });
    if (up.error) throw up.error;

    const seen = new Set([answer.trim().toLowerCase()]);
    const wrongClean = [];
    (wrong || []).forEach((w) => {
      const t = String(w).trim();
      if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); wrongClean.push(t); }
    });

    const { data, error } = await db().from('memories').insert({
      user_id: user.id,
      question: question.trim(),
      answer: answer.trim(),
      wrong_options: wrongClean,
      note: (note || '').trim() || null,
      media_path: path,
      media_type: isVideo ? 'video' : 'image'
    }).select().single();

    if (error) {
      await db().storage.from(BUCKET).remove([path]); // don't leave an orphan file behind
      throw error;
    }
    await signUrls([data]);
    return data;
  }

  async function deleteMemory(memory) {
    const { error } = await db().from('memories').delete().eq('id', memory.id);
    if (error) throw error;
    await db().storage.from(BUCKET).remove([memory.media_path]);
  }

  async function saveResult(score, total) {
    const user = await requireUser();
    if (!user) throw new Error('Please log in first.');
    const { error } = await db().from('quiz_results').insert({ user_id: user.id, score, total });
    if (error) throw error;
  }

  async function listResults(limit) {
    const { data, error } = await db().from('quiz_results').select('*')
      .order('played_at', { ascending: false }).limit(limit || 30);
    if (error) throw error;
    return data || [];
  }

  window.Memora = { esc, shuffle, formatWhen, requireUser, wireLogout, listMemories, addMemory, deleteMemory, saveResult, listResults };
})();