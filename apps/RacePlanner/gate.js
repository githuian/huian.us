/* Race Planner sign-in gate: only the owner's Google account gets the app.
   This hides the app; it doesn't secure it. The files are still public on GitHub Pages. */
(() => {
  // Firebase account IDs (uid) allowed in. A signed-in account that isn't listed sees its own ID, to add here.
  const OWNER_UIDS = ['Sew5QpvqkObtxa5oRfgyxnJeMv02'];
  const APP_SCRIPTS = ['data/schedule.js?v=2027s1e', 'data/demo-data.js', 'data/garage61.js?v=1.16.0', 'app.js?v=1.16.0'];

  firebase.initializeApp({
    apiKey: 'AIzaSyCfXjsPDs3cSRN1GbS8iDy0zOxR8sCkNH4',
    authDomain: 'huian.us', // sign-in pages served from /__/auth/ here, so phones don't lose the sign-in state
    databaseURL: 'https://mycp-558e0-default-rtdb.firebaseio.com',
    projectId: 'mycp-558e0',
    appId: '1:852453665959:web:b73708fd83577e48a07f82',
  });

  // ---------- account sync ----------
  // Stars, garage, filters and the imported schedule URL live in local storage (what app.js reads) and are
  // mirrored to raceplanner/<uid>/data/<key> in the Realtime Database, each as a JSON string.
  // On open the account's copy is pulled into local storage before app.js runs. The first time a browser
  // syncs, its own data is merged in (stars and garage combined, the newest filters win); after that the
  // account's copy wins. app.js sends every later change through window.RP_CLOUD.
  const KEYS = ['rp.mine', 'rp.cars', 'rp.tracks', 'rp.filters', 'rp.scheduleUrl'];
  const readLocal = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  async function syncDown(uid) {
    const ref = firebase.database().ref(`raceplanner/${uid}/data`);
    const snap = await Promise.race([
      ref.once('value'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), 6000)),
    ]);
    const cloud = {};
    snap.forEach((c) => { try { cloud['rp.' + c.key] = JSON.parse(c.val()); } catch { /* skip bad value */ } });
    const firstSync = localStorage.getItem('rp.syncedUid') !== uid;
    const up = {};
    for (const k of KEYS) {
      const l = readLocal(k), c = cloud[k];
      let v;
      if (!firstSync) v = c ?? l;
      else if (k === 'rp.mine' || k === 'rp.cars' || k === 'rp.tracks') {
        v = (Array.isArray(l) || Array.isArray(c)) ? [...new Set([...(c || []), ...(l || [])])] : null;
      } else if (k === 'rp.filters') v = l && (!c || (l.savedAt || 0) > (c.savedAt || 0)) ? l : c;
      else v = c ?? l;
      if (v == null) continue;
      localStorage.setItem(k, JSON.stringify(v));
      if (!same(v, c)) up[k.slice(3)] = JSON.stringify(v);
    }
    if (Object.keys(up).length) await ref.update(up);
    localStorage.setItem('rp.syncedUid', uid);
  }

  function cloudSaver(uid) {
    const ref = firebase.database().ref(`raceplanner/${uid}/data`);
    const pending = {};
    let timer = null;
    const flush = () => {
      clearTimeout(timer);
      timer = null;
      const up = { ...pending };
      Object.keys(pending).forEach((k) => delete pending[k]);
      if (!Object.keys(up).length) return Promise.resolve();
      return ref.update(up).catch((e) => console.warn('Race Planner: saving to your account failed', e));
    };
    addEventListener('pagehide', flush);
    // Leaving the tab saves; coming back checks the account, and reloads if another device changed something
    // (app.js reads its data only at start). Nothing reloads while this tab has unsaved changes of its own.
    let checking = false;
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'hidden') return flush();
      if (checking || timer || Object.keys(pending).length) return;
      checking = true;
      try {
        const snap = await ref.once('value');
        const changed = [];
        snap.forEach((c) => { if (KEYS.includes('rp.' + c.key) && localStorage.getItem('rp.' + c.key) !== c.val()) changed.push(c.key); });
        if (changed.length && !timer && !Object.keys(pending).length) location.replace(location.pathname + location.search);
      } catch (e) {
        console.warn('Race Planner: could not check your account for changes', e);
      } finally {
        checking = false;
      }
    });
    return {
      flush,
      // called by app.js after every local save; batched so typing in search doesn't write on each key
      set(k, v) {
        if (!KEYS.includes(k)) return;
        pending[k.slice(3)] = JSON.stringify(v);
        clearTimeout(timer);
        timer = setTimeout(flush, 800);
      },
    };
  }
  const auth = firebase.auth();
  const gate = document.getElementById('gate');
  const msg = document.getElementById('gateMsg');
  const signIn = document.getElementById('gateSignIn');
  const signOut = document.getElementById('gateSignOut');
  let started = false;

  const show = (text, { canSignIn = false, canSignOut = false } = {}) => {
    msg.textContent = text;
    signIn.hidden = !canSignIn;
    signOut.hidden = !canSignOut;
    gate.hidden = false;
  };

  const startApp = async (user) => {
    if (started) return;
    started = true;
    show('Loading your stars and filters…');
    try {
      await syncDown(user.uid);
    } catch (e) {
      console.warn('Race Planner: using this browser\'s saved data; your account could not be read', e);
    }
    window.RP_CLOUD = cloudSaver(user.uid);
    gate.hidden = true;
    document.documentElement.classList.remove('rp-locked');
    for (const src of APP_SCRIPTS) {
      const s = document.createElement('script');
      s.src = src;
      s.async = false; // keep order: schedule data before app.js
      document.body.appendChild(s);
    }
  };

  const errText = (e) => ({
    'auth/popup-closed-by-user': 'Sign-in was cancelled.',
    'auth/cancelled-popup-request': 'Sign-in was cancelled.',
    'auth/unauthorized-domain': `Sign-in isn't allowed on ${location.hostname} yet: add it to the Firebase project's authorized domains.`,
    'auth/operation-not-allowed': "Google sign-in isn't turned on in the Firebase project yet.",
    'auth/network-request-failed': 'Network error. Check your connection and try again.',
  }[e && e.code] || `Sign-in failed: ${(e && e.message) || e}`);

  signIn.addEventListener('click', async () => {
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await auth.signInWithPopup(provider);
    } catch (e) {
      if (e && e.code === 'auth/popup-blocked') return auth.signInWithRedirect(provider);
      show(errText(e), { canSignIn: true });
    }
  });
  signOut.addEventListener('click', () => auth.signOut());
  auth.getRedirectResult().catch((e) => show(errText(e), { canSignIn: true }));

  auth.onAuthStateChanged((user) => {
    if (!user) {
      if (started) return location.reload(); // signed out elsewhere: lock the page again
      return show('Race Planner is private. Sign in to continue.', { canSignIn: true });
    }
    if (OWNER_UIDS.includes(user.uid)) return startApp(user);
    show(`This account doesn't have access. Account ID: ${user.uid}`, { canSignOut: true });
  });
})();
