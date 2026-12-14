/* Race Planner sign-in gate: only the owner's Google account gets the app.
   This hides the app; it doesn't secure it. The files are still public on GitHub Pages. */
(() => {
  // Firebase account IDs (uid) allowed in. A signed-in account that isn't listed sees its own ID, to add here.
  const OWNER_UIDS = ['Sew5QpvqkObtxa5oRfgyxnJeMv02'];
  const APP_SCRIPTS = ['data/schedule.js?v=2027s1', 'data/demo-data.js', 'app.js?v=1.7.0'];

  firebase.initializeApp({
    apiKey: 'AIzaSyCfXjsPDs3cSRN1GbS8iDy0zOxR8sCkNH4',
    authDomain: 'huian.us', // sign-in pages served from /__/auth/ here, so phones don't lose the sign-in state
    projectId: 'mycp-558e0',
    appId: '1:852453665959:web:b73708fd83577e48a07f82',
  });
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

  const startApp = () => {
    if (started) return;
    started = true;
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
    if (OWNER_UIDS.includes(user.uid)) return startApp();
    show(`This account doesn't have access. Account ID: ${user.uid}`, { canSignOut: true });
  });
})();
