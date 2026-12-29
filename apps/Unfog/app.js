// Private web view of the Unfog apps' map. This page is public, but the data isn't: the Firestore
// rules, kept with the apps, only let the owner's Google account read it. Nothing here can write.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, signOut,
  GoogleAuthProvider, connectAuthEmulator, signInWithCredential,
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js';
import { getFirestore, collection, onSnapshot, connectFirestoreEmulator } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js';
import { Area, formatArea, lastPositions, link, status } from './track.js?v=4';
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
const phones = new Map();       // phone name -> its last position, dot on the map and row in the panel
let selected = null;            // name of the phone whose details are open
let hasFramed = false, stopListening = null, lastRead = [];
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

  const spots = lastPositions(lastRead);
  for (const name of [...phones.keys()]) if (!spots.some((s) => s.name === name)) forget(name);
  for (const spot of spots) {
    if (!phones.has(spot.name)) phones.set(spot.name, show(spot));
    const phone = phones.get(spot.name);
    phone.spot = spot;
    phone.marker.setLngLat([spot.longitude, spot.latitude]);
  }
  // Newest first. Rows only move when the order changes, so that the keyboard focus isn't lost.
  spots.forEach(({ name }, i) => {
    const { row } = phones.get(name);
    if ($('phones').children[i] !== row) $('phones').insertBefore(row, $('phones').children[i] ?? null);
  });
  $('map').classList.toggle('one-phone', spots.length < 2);
  if (spots.length && !hasFramed) { hasFramed = true; frame(all, false); }
  placeNames();
  showNumbers();
}

const element = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });

/** Adds a phone's dot to the map and its row to the panel. */
function show({ name, longitude, latitude }) {
  const title = name || 'Unnamed device';
  const dot = element('button', 'you'), label = element('span', 'name', title);
  dot.type = 'button';
  dot.setAttribute('aria-label', `Details for ${title}`);
  dot.append(label);
  const row = element('li', ''), button = element('button', 'phone'), line = element('span', 'status');
  button.type = 'button';
  button.append(element('span', 'phone-name', title), line);
  row.append(button);
  for (const each of [dot, button]) each.addEventListener('click', () => { select(name); goTo(phones.get(name)?.spot); });
  return { title, dot, label, row, button, line, marker: new maplibregl.Marker({ element: dot }).setLngLat([longitude, latitude]).addTo(map) };
}

function forget(name) {
  const { marker, row } = phones.get(name);
  marker.remove();
  row.remove();
  phones.delete(name);
  if (selected === name) select(null);
}

/** Phones are often in the same place, so a name moves down until it's clear of the other names and dots. */
function placeNames() {
  const ordered = [...phones.values()].sort((a, b) => b.spot.time - a.spot.time);
  const places = ordered.map(({ marker }) => map.project(marker.getLngLat()));
  const taken = places.map(({ x, y }) => ({ x, half: 10, top: y - 10, bottom: y + 10 }));
  ordered.forEach(({ label, dot }, i) => {
    const { x, y } = places[i], half = label.offsetWidth / 2 + 4;
    let top = y + 14;
    for (const t of taken.sort((a, b) => a.top - b.top)) {
      if (Math.abs(t.x - x) < t.half + half && top < t.bottom && top + 24 > t.top) top = t.bottom + 2;
    }
    taken.push({ x, half, top, bottom: top + 22 });
    label.style.top = `${top - y + 7}px`;
    dot.style.zIndex = ordered[i] === phones.get(selected) ? 1000 : 100 - i;
  });
}
map.on('move', placeNames);
map.on('resize', placeNames);

/** The phone that moved last. */
const latest = () => [...phones.values()].reduce((a, b) => (!a || b.spot.time > a.spot.time ? b : a), null)?.spot;

function showNumbers() {
  const area = new Area();
  for (const linked of lastRead) area.add(linked);
  $('total').textContent = formatArea(area.total, !usesMiles);
  $('today').textContent = formatArea(area.today, !usesMiles);
  showAge();
}

const statusText = {
  moving: ['Moving', 'Moving'],
  still: ['Not moving', 'Not moving. Unfog is running.'],
  paused: ['Paused', 'Paused on the phone'],
  stopped: ['Not recording', 'Running, but not recording. Open Unfog on the phone to see why.'],
  silent: ['No contact', 'No contact. Unfog may have been stopped, or the phone is off or offline.'],
};

/** A phone's status and when it was last in contact, or null if its Unfog doesn't check in. */
function contact(spot) {
  if (navigator.onLine) lastOnline = Date.now();
  const last = checkIns.filter((p) => p.device.name === spot.name).reduce((a, b) => (!a || b.seen > a.seen ? b : a), null);
  const now = last && status({ ...last, uploaded: spot.uploaded }, lastOnline);
  if (!now) return null;
  const isNewer = last.seen > (spot.uploaded ?? 0);
  return { status: now, time: isNewer ? last.seen : spot.uploaded, device: isNewer ? last.device : spot.device };
}

function showAge() {
  for (const { spot, line } of phones.values()) {
    const known = contact(spot), now = known?.status, updated = `ast updated ${ago(spot.time).toLowerCase()}`;
    line.textContent = !now ? `L${updated}`
      : now === 'silent' ? `${statusText[now][0]}, last heard from ${ago(known.time).toLowerCase()}` : `${statusText[now][0]}, l${updated}`;
    line.classList.toggle('alert', now === 'silent' || now === 'stopped');
  }
  $('noPhones').hidden = phones.size > 0;
  $('latest').disabled = !phones.size;
  if (selected !== null) fillDetails(phones.get(selected).spot);
}

/** Opens a phone's details in place of the list, or closes them. */
function select(name) {
  selected = name;
  if (name !== null) fillDetails(phones.get(name).spot);
  $('details').hidden = name === null;
  $('phones').hidden = name !== null;
  placeNames();
}

/** Where a phone was last, and when. */
function fillDetails(spot) {
  const { uploaded, time, accuracy, latitude, longitude } = spot;
  const known = contact(spot), device = known?.device ?? spot.device;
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

  $('deviceName').textContent = spot.name || 'Unnamed device';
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
function goTo(spot) {
  if (!spot) return;
  // The map would keep a padding given here and add it to the one in frame(), so this moves the centre instead.
  const { top, right, bottom, left } = padding();
  map.easeTo({ center: [spot.longitude, spot.latitude], zoom: Math.max(map.getZoom(), 15), offset: [(left - right) / 2, (top - bottom) / 2] });
}
$('latest').addEventListener('click', () => goTo(latest()));
$('closeDetails').addEventListener('click', () => {
  const phone = phones.get(selected);
  select(null);
  phone?.button.focus();
});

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
  for (const name of [...phones.keys()]) forget(name);
  select(null);
  $('deviceName').textContent = '';
  $('detailRows').replaceChildren();
  hasFramed = false;
  fog.trail = [];
  map.jumpTo({ center: [-98, 39], zoom: 3 });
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
