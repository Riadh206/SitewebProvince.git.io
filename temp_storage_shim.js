// storage-shim.js - keeps same function names but syncs with backend
async function loadActualites(){
  try {
    const list = await API.getActualites();
    // store local copy
    localStorage.setItem('actualitesList', JSON.stringify(list));
    return list;
  } catch (err) {
    // fallback to localStorage
    const raw = localStorage.getItem('actualitesList');
    return raw ? JSON.parse(raw) : [];
  }
}

async function saveActualites(localList){
  try {
    // save local
    localStorage.setItem('actualitesList', JSON.stringify(localList));
    // try to sync missing items to server
    const server = await API.getActualites().catch(()=>null);
    const serverIds = server ? server.map(s=>s.id) : [];
    // send items missing on server (by id)
    for (const item of localList.slice().reverse()) {
      if (!item || !item.id) continue;
      if (!serverIds.includes(item.id)) {
        // post to server (server will keep max 6)
        try {
          await API.postActualite(item);
        } catch(e){
          console.warn('sync item failed', e);
        }
      }
    }
  } catch (err) {
    console.warn('saveActualites fallback', err);
    try { localStorage.setItem('actualitesList', JSON.stringify(localList)); } catch(e){}
  }
}
function initLoginPage() {
  const loginForm = document.getElementById("loginForm");
  const loginError = document.getElementById("loginError");

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value.trim();

    try {
      const ok = await window.API.login(email, password);
      if (ok) {
        localStorage.setItem('ofppt_logged', 'true');
        // synchroniser local -> serveur
        try {
          const serverList = await window.API.getActualites().catch(()=>[]);
          const localListRaw = localStorage.getItem('actualitesList');
          const localList = localListRaw ? JSON.parse(localListRaw) : [];
          for (const localActu of localList) {
            if (!serverList.find(a => a.id === localActu.id)) {
              const payload = {
                titre: localActu.titre,
                typeActu: localActu.typeActu || '',
                resume: localActu.resume || '',
                contenu: localActu.contenu || '',
                imagePrincipale: localActu.imagePrincipale || '',
                medias: Array.isArray(localActu.medias) ? localActu.medias : (localActu.medias || []),
                datePerso: localActu.datePerso || null
              };
              await window.API.postActualite(payload).catch(()=>{});
            }
          }
        } catch (syncErr) {
          console.warn('Sync failed', syncErr);
        }
        window.location.href = "admin.html";
      } else {
        loginError.textContent = "Email ou mot de passe incorrect.";
        loginError.style.display = "block";
      }
    } catch (err) {
      console.error('login error', err);
      loginError.textContent = "Erreur de communication avec le serveur.";
      loginError.style.display = "block";
    }
  });
}

