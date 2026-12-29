// Private web view of the Unfog iPhone app's map. This page is public, but the data isn't: the Firestore
// rules, kept with the iPhone app, only let the owner's Google account read it. Nothing here can write.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, signOut,
  GoogleAuthProvider, connectAuthEmulator, signInWithCredential,
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js';
import { getFirestore, collection, onSnapshot, connectFirestoreEmulator } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js';
import { Area, formatArea, link, status } from './track.js?v=2';
import { Fog } from './fog.js?v=1';

const $ = (id) => document.getElementById(id);
const local = ['localhost', '127.0.0.1'].includes(location.hostname);

const app = initializeApp({
  apiKey: 'AIzaSyBiJFSRr51PzsoZMMXDAfhBZYgjvOwrjdg',
  authDomain: local ? 'unfog-c19816.firebaseapp.com' : 'huian.us', // sign-in pages served from /__/auth/ here
  projectId: 'unfog-c19816',
  appId: '1:286959088054:web:e87e28f7bd1470ec065117',
});
const auth = getAuth(app);
const db = getFirestore(app);

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/bright',
  center: [-98, 39],
  zoom: 3,
  dragRotate: false,
  pitchWithRotate: false,
  touchPitch: false,
  renderWorldCopies: false,
  attributionControl: false,
});
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-right');
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
const fog = new Fog(map);

const usesMiles = ['US', 'LR', 'MM'].includes(new Intl.Locale(navigator.language).maximize().region);
const recordings = new Map();   // recording ID -> batch name -> points
let latest = null, marker = null, hasFramed = false, stopListening = null, lastRead = [];
let checkIns = [], stopCheckIns = null, lastOnline = Date.now();

// ---------- data ----------

function listen() {
  stopListening = onSnapshot(collection(db, 'track'), (snapshot) => {
    for (const change of snapshot.docChanges()) {
      const name = change.doc.id, recording = name.slice(0, name.lastIndexOf('-'));
      if (!recordings.has(recording)) recordings.set(recording, new Map());
      if (change.type === 'removed') recordings.get(recording).delete(name);
      else recordings.get(recording).set(name, read(change.doc.data()));
    }
    $('notice').hidden = true;
    showStats();
    update();
  }, (error) => {
    stopListening = null;
    if (error.code === 'permission-denied') {
      clear();
      showGate(`${auth.currentUser?.email ?? 'This account'} doesn't have access to this map.`, { switchAccount: true });
    } else {
      $('notice').textContent = error.code === 'resource-exhausted'
        ? "Today's free Firebase limit is used up. The map will load again after it resets."
        : "Couldn't load your positions. Reload the page to try again.";
      $('notice').hidden = false;
      showStats();
    }
  });
}

/** What each phone was doing when it last checked in. The map works without it. */
function listenForCheckIns() {
  stopCheckIns = onSnapshot(collection(db, 'phones'), (snapshot) => {
    checkIns = snapshot.docs.map((d) => d.data()).filter((p) => p.seen && p.device?.name)
      .map((p) => ({ state: p.state, seen: p.seen.toMillis(), device: p.device }));
    showAge();
  }, () => { stopCheckIns = null; });
}

// Each position keeps its batch, which says which phone sent it and when.
const read = ({ points, device, uploaded }) => (points ?? []).filter((p) => p.time && Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
  .map((p) => ({ latitude: p.latitude, longitude: p.longitude, time: p.time.toMillis(), accuracy: p.accuracy ?? null, device, uploaded: uploaded?.toMillis() }));

function update() {
  // Recordings may overlap in time, so each is joined into trails on its own.
  lastRead = [...recordings.values()].map((batches) => link([...batches.values()].flat()));
  const all = lastRead.flat();
  fog.trail = all;
  latest = all.reduce((a, b) => (!a || b.time > a.time ? b : a), null);

  if (latest) {
    if (!marker) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'you';
      dot.title = 'Show details';
      dot.addEventListener('click', () => toggleDetails());
      marker = new maplibregl.Marker({ element: dot }).setLngLat([latest.longitude, latest.latitude]).addTo(map);
      dot.setAttribute('aria-label', 'Last position details');
    }
    marker.setLngLat([latest.longitude, latest.latitude]);
    if (!hasFramed) { hasFramed = true; frame(all, false); }
  }
  showNumbers();
}

function showNumbers() {
  const area = new Area();
  for (const linked of lastRead) area.add(linked);
  $('total').textContent = formatArea(area.total, !usesMiles);
  $('today').textContent = formatArea(area.today, !usesMiles);
  showAge();
}

const statusText = {
  moving: ['moving', 'Moving'],
  still: ['not moving', 'Not moving. Unfog is running.'],
  paused: ['paused', 'Paused on the phone'],
  stopped: ['not recording', 'Running, but not recording. Open Unfog on the phone to see why.'],
  silent: ['no contact', 'No contact. Unfog may have been stopped, or the phone is off or offline.'],
};

/** The latest phone's status and when it was last in contact, or null if its Unfog doesn't check in. */
function contact() {
  if (navigator.onLine) lastOnline = Date.now();
  const name = latest?.device?.name;
  const last = checkIns.filter((p) => p.device.name === name).reduce((a, b) => (!a || b.seen > a.seen ? b : a), null);
  const now = last && status({ ...last, uploaded: latest.uploaded }, lastOnline);
  if (!now) return null;
  const isNewer = last.seen > (latest.uploaded ?? 0);
  return { status: now, time: isNewer ? last.seen : latest.uploaded, device: isNewer ? last.device : latest.device };
}

function showAge() {
  $('last').textContent = latest ? ago(latest.time) : 'None yet';
  const now = contact()?.status;
  $('status').textContent = now ? `${latest.device.name}: ${statusText[now][0]}` : '';
  $('status').classList.toggle('alert', now === 'silent' || now === 'stopped');
  $('last').disabled = !latest;
  if (latest) fillDetails(); else toggleDetails(false);
}

function toggleDetails(open = $('details').hidden) {
  $('details').hidden = !open;
  $('last').setAttribute('aria-expanded', open);
}

/** Which phone the last position came from, and when. */
function fillDetails() {
  const { uploaded, time, accuracy, latitude, longitude } = latest;
  const known = contact(), device = known?.device ?? latest.device;
  const when = (t) => {
    const date = new Date(t), year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
    return `${date.toLocaleString(undefined, { year, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} (${ago(t).toLowerCase()})`;
  };
  const rows = known ? [['Status', statusText[known.status][1]], ['Last contact', when(known.time)]] : [];
  rows.push(['Last updated', when(time)]);
  if (uploaded) rows.push(['Uploaded', when(uploaded)]);
  if (device?.battery != null) {
    rows.push(['Battery', `${Math.round(device.battery * 100)}%${device.charging ? ', charging' : ''} at last ${known ? 'contact' : 'upload'}`]);
  }
  rows.push(['Accuracy', accuracy == null ? 'Approximate'
    : `Within ${usesMiles ? `${Math.ceil(accuracy * 3.28084)} ft` : `${Math.ceil(accuracy)} m`}`]);
  rows.push(['Coordinates', `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`]);
  const phone = [device?.model !== device?.name && device?.model, device?.system].filter(Boolean).join(', ');
  if (phone) rows.push(['Phone', phone]);
  if (device?.app) rows.push(['App', device.app]);

  $('deviceName').textContent = device?.name || 'Unnamed device';
  $('detailRows').replaceChildren(...rows.map(([label, value]) => {
    const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    row.append(dt, dd);
    return row;
  }));
}

function ago(time) {
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return 'Just now';
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (minutes < 60) return format.format(-minutes, 'minute');
  if (minutes < 60 * 24) return format.format(-Math.round(minutes / 60), 'hour');
  return format.format(-Math.round(minutes / 60 / 24), 'day');
}

// ---------- map ----------

/** Room for the panel: beside the map on wide screens, below it on phones. */
function padding() {
  const panel = $('panel').getBoundingClientRect(), wide = innerWidth > 800;
  return { top: 48, right: 48, left: wide ? panel.right + 32 : 48, bottom: wide ? 48 : innerHeight - panel.top + 32 };
}

function frame(points, animate = true) {
  if (!points.length) return;
  const bounds = new maplibregl.LngLatBounds();
  for (const p of points) bounds.extend([p.longitude, p.latitude]);
  map.fitBounds(bounds, { padding: padding(), maxZoom: 16, animate });
}

$('fit').addEventListener('click', () => frame(lastRead.flat()));
function goToLatest() {
  if (latest) map.easeTo({ center: [latest.longitude, latest.latitude], zoom: Math.max(map.getZoom(), 15), padding: padding() });
}
$('latest').addEventListener('click', goToLatest);
$('last').addEventListener('click', () => {
  toggleDetails();
  if (!$('details').hidden) goToLatest();
});
$('closeDetails').addEventListener('click', () => { toggleDetails(false); $('last').focus(); });

// ---------- sign-in ----------

function showGate(message, { signIn = false, switchAccount = false } = {}) {
  $('gateMessage').textContent = message;
  $('signIn').hidden = !signIn;
  $('switchAccount').hidden = !switchAccount;
  $('gate').hidden = false;
  $('stats').hidden = true;
}

function showStats() {
  $('account').textContent = auth.currentUser?.email ?? '';
  $('gate').hidden = true;
  $('stats').hidden = false;
}

/** Leaves nothing of the map on screen or in memory. */
function clear() {
  stopListening?.();
  stopListening = null;
  stopCheckIns?.();
  stopCheckIns = null;
  checkIns = [];
  recordings.clear();
  lastRead = [];
  latest = null;
  marker?.remove();
  marker = null;
  toggleDetails(false);
  $('deviceName').textContent = '';
  $('detailRows').replaceChildren();
  hasFramed = false;
  fog.trail = [];
  map.jumpTo({ center: [-98, 39], zoom: 3, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
}

const problem = (error) => ({
  'auth/popup-closed-by-user': 'Sign-in was cancelled.',
  'auth/cancelled-popup-request': 'Sign-in was cancelled.',
  'auth/network-request-failed': "Couldn't reach Google. Check your connection and try again.",
}[error.code] ?? `Sign-in failed: ${error.message}`);

async function signIn() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    if (error.code === 'auth/popup-blocked') return signInWithRedirect(auth, provider);
    showGate(problem(error), { signIn: true });
  }
}
$('signIn').addEventListener('click', signIn);
$('switchAccount').addEventListener('click', async () => { await signOut(auth); signIn(); });
$('signOut').addEventListener('click', () => signOut(auth));

// For testing on this computer against the Firebase emulators: ?emulator
if (local && new URLSearchParams(location.search).has('emulator')) {
  connectAuthEmulator(auth, 'http://localhost:9791', { disableWarnings: true });
  connectFirestoreEmulator(db, 'localhost', 8791);
  window.testSignIn = (email) => signInWithCredential(auth, GoogleAuthProvider.credential(
    JSON.stringify({ sub: email, email, email_verified: true })));
}

getRedirectResult(auth).catch((error) => showGate(problem(error), { signIn: true }));
onAuthStateChanged(auth, (user) => {
  clear();
  if (!user) return showGate('Your map is private. Sign in to see it.', { signIn: true });
  showGate('Loading your map…');
  listen();
  listenForCheckIns();
});
setInterval(showAge, 60000);
