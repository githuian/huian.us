/* Race Planner — general setup guidance for the Setup dialog (loaded on first use by app.js).
 * General advice by type of car, written for this app; not iRacing's setups and not exact values.
 * Garages differ between cars: an item only applies if the car's garage has it.
 */
(function () {
  // What each setup item does. `more` / `less` say what turning it up or down does.
  const ITEMS = {
    pressure: ['Tyre pressure', 'How hard the tyres are inflated (set cold in the garage; they rise as they heat up).',
      'Higher: sharper response, but a smaller contact patch and less grip.',
      'Lower: more grip and quicker warm-up, but the tyre flexes and can overheat.'],
    camber: ['Camber', 'How far the top of each wheel leans in (negative camber).',
      'More negative: more grip in corners, but less under braking and traction, and hotter inside edges.',
      'Less: better braking and traction in a straight line, less cornering grip. Aim for even tyre temperatures across the tread, the inside a little hotter.'],
    toe: ['Toe', 'Whether the wheels point slightly in (toe-in) or out (toe-out) when going straight.',
      'Front toe-out: sharper turn-in, but more nervous. Rear toe-in: more stable, especially on exit.',
      'Less toe either way: less drag and tyre heat, but a lazier, less stable car.'],
    rideHeight: ['Ride height and rake', 'How high the car sits; rake is the rear sitting higher than the front.',
      'Higher: rides bumps and kerbs, less downforce. More rake: more front grip, more oversteer.',
      'Lower: lower centre of gravity and more downforce, until the floor hits the track (bottoming). Less rake: more stable, more understeer.'],
    springs: ['Springs', 'How stiff the suspension is.',
      'Stiffer: quicker response and a steadier platform for the aero. Stiffer front than rear: more understeer.',
      'Softer: more grip over bumps and kerbs, slower and more rolly. Softer rear than front: more traction.'],
    arb: ['Anti-roll bars', 'Bars linking left and right that control how much the car leans in corners. The easiest way to change the balance.',
      'Stiffer front bar or softer rear bar: more understeer (more stable).',
      'Softer front bar or stiffer rear bar: more oversteer (turns more).'],
    dampers: ['Dampers (shocks)', 'Control how fast the springs move: bump is compression, rebound is extension. They decide how quickly weight shifts when you brake, turn and accelerate.',
      'Stiffer: the car reacts faster and stays flatter, but skips over bumps and kerbs.',
      'Softer: smoother over bumps and kerbs, slower to react.'],
    wing: ['Wing / aero', 'Downforce from the wings: presses the car into the track, more grip in fast corners, more drag on straights.',
      'More rear wing: more rear grip and stability, slower top speed. More front wing (formula cars): more front grip, more oversteer.',
      'Less wing: faster on the straights, less grip in fast corners.'],
    brakeBias: ['Brake bias', 'How the braking force is split front to rear (shown as % to the front). Usually adjustable from the cockpit.',
      'More to the front: stable under braking, but the fronts lock earlier and the car understeers into corners.',
      'More to the rear: the car turns in more on the brakes, but the rears can lock and spin you.'],
    diff: ['Differential', 'How much the driven wheels are locked together (preload, clutch plates, ramp angles).',
      'More locking: better traction and stability on exit and under braking, but more understeer.',
      'Less locking: the car rotates more easily, but the inside wheel can spin on exit.'],
    gears: ['Gearing', 'Gear and final-drive ratios (many cars only allow a fixed set).',
      'Shorter: faster acceleration, lower top speed; you hit the limiter sooner.',
      'Longer: higher top speed, slower acceleration. Aim to just reach the limiter at the end of the longest straight, in the draft if there is one.'],
    fuel: ['Fuel', 'How much fuel you start with. Fuel is weight, so less is faster.',
      'More: fewer stops but a heavier, slower car.',
      'Less: lighter car; enough for the race (or stint) plus a lap or two of margin.'],
    aids: ['Traction control and ABS', 'Driver aids on cars that have them, adjustable from the cockpit.',
      'More: safer on exits and under braking, and kinder in the wet, but it cuts power and costs time.',
      'Less: faster when you are smooth, but easier to spin or lock up.'],
    crossWeight: ['Cross weight (wedge)', 'The share of weight on the left-front and right-rear tyres together. The main balance tool on ovals.',
      'More: tighter (more understeer), especially in the middle and off the corner; better drive off.',
      'Less: looser (more oversteer), the car turns more.'],
    trackBar: ['Track bar (panhard bar)', 'Locates the rear axle sideways; its height sets how the rear rolls.',
      'Higher: looser, the rear moves more.',
      'Lower: tighter, more rear grip. A split (one side higher) also steers the rear axle.'],
    stagger: ['Stagger', 'The right-rear tyre being bigger around than the left-rear, so the car naturally turns left.',
      'More: the car turns left more easily (looser), but can be loose on exit.',
      'Less: tighter, more stable, harder to turn.'],
    camberOval: ['Camber (ovals)', 'On left-turn ovals the left front runs positive camber and the right front negative, so both lean into the turn.',
      'More: more cornering grip, until the tyre edges overheat.',
      'Less: cooler, more even tyres. Aim for even temperatures across each tyre.'],
    splitter: ['Splitter / nose height', 'How close the front sits to the track at speed; lower makes more front downforce.',
      'Lower: more front grip in the corners (tighter cars turn better), until it hits the track.',
      'Higher: safer over bumps, less front grip.'],
    wingDirt: ['Wing position (winged sprint cars)', 'The top wing slides forward or back and changes its angle.',
      'Further back or steeper: more rear grip, tighter, more drag.',
      'Further forward or flatter: looser, turns more, faster down the straights.'],
    tyreDirt: ['Tyre pressure (dirt)', 'On dirt, pressure changes how much the tyre bites into the surface.',
      'Higher: more support and stability, less bite.',
      'Lower: more bite in tacky or slick conditions, but sloppier response.'],
    rideDirt: ['Ride height (rallycross / off-road)', 'Room for the suspension to absorb jumps, ruts and landings.',
      'Higher: survives jumps and rough sections, more body roll.',
      'Lower: sharper on smooth sections, but it can bottom out on landings.'],
    handbrake: ['Handbrake / brake bias (rallycross)', 'Rear brakes help rotate the car on loose surfaces.',
      'More rear bias: the car rotates into tight corners on the brakes.',
      'More front bias: more stable on fast, loose sections.'],
  };

  const TYPES = {
    road: {
      label: 'GT, touring and sports cars',
      items: ['pressure', 'camber', 'toe', 'rideHeight', 'springs', 'arb', 'dampers', 'wing', 'brakeBias', 'diff', 'gears', 'fuel', 'aids'],
      fixes: [
        ['Understeer turning in', 'Move brake bias a little rearward, soften the front anti-roll bar, reduce diff locking off-throttle.'],
        ['Understeer mid-corner', 'Soften the front anti-roll bar or stiffen the rear; add a little rake.'],
        ['Understeer on exit', 'Reduce diff locking on power; stiffen the rear anti-roll bar slightly.'],
        ['Oversteer turning in', 'Move brake bias forward; add rear toe-in or a little more diff locking off-throttle.'],
        ['Oversteer on exit', 'Soften the rear anti-roll bar or springs, add rear wing or traction control, smoother throttle.'],
        ['Bottoming or unsettled on kerbs', 'Raise the ride height a click, or soften the bump damping.'],
      ],
    },
    formula: {
      label: 'Formula and open-wheel cars',
      items: ['pressure', 'camber', 'toe', 'rideHeight', 'springs', 'arb', 'dampers', 'wing', 'brakeBias', 'diff', 'gears', 'fuel'],
      fixes: [
        ['Understeer in slow corners', 'Soften the front anti-roll bar, move brake bias rearward, less diff locking.'],
        ['Understeer in fast corners', 'Add front wing (or take off rear wing), add a little rake.'],
        ['Oversteer in fast corners', 'Add rear wing or take off front wing.'],
        ['Oversteer on exit', 'Soften the rear anti-roll bar or springs, more diff locking for traction, smoother throttle.'],
        ['Locking the fronts', 'Move brake bias rearward and brake a little less hard at the start.'],
        ['Bottoming on the straights', 'Raise the ride height or stiffen the springs.'],
      ],
    },
    oval: {
      label: 'Paved oval cars',
      items: ['pressure', 'crossWeight', 'trackBar', 'springs', 'arb', 'dampers', 'camberOval', 'toe', 'splitter', 'stagger', 'brakeBias', 'gears', 'fuel'],
      fixes: [
        ['Tight (understeer) on entry', 'Move brake bias rearward slightly; less cross weight.'],
        ['Tight in the middle', 'Less cross weight, softer front anti-roll bar, lower the splitter a little.'],
        ['Tight on exit', 'Raise the track bar; less cross weight.'],
        ['Loose (oversteer) on entry', 'Move brake bias forward; more cross weight.'],
        ['Loose on exit', 'Lower the track bar, more cross weight, ease into the throttle.'],
        ['Tyres fading over a run', 'Raise pressures slightly, less camber, and drive smoother early in the run.'],
      ],
    },
    dirt_oval: {
      label: 'Dirt oval cars',
      items: ['tyreDirt', 'stagger', 'crossWeight', 'wingDirt', 'springs', 'dampers', 'trackBar', 'brakeBias', 'gears', 'fuel'],
      fixes: [
        ['Tight on entry', 'More stagger, move the wing forward (sprint cars), less cross weight.'],
        ['Loose on entry', 'More front brake bias, more cross weight.'],
        ['Tight on exit', 'Less cross weight, raise the track bar, more stagger.'],
        ['Loose on exit (no bite)', 'Lower rear tyre pressure, wing back (sprint cars), smoother throttle.'],
        ['Track going slick over the race', 'It loses grip and most cars get looser: lower tyre pressures for bite, and be smoother on the throttle.'],
      ],
    },
    dirt_road: {
      label: 'Rallycross and off-road',
      items: ['tyreDirt', 'rideDirt', 'springs', 'arb', 'dampers', 'diff', 'handbrake', 'gears', 'fuel'],
      fixes: [
        ['Understeer on loose surfaces', 'More rear brake bias, use the handbrake to rotate, less front diff locking.'],
        ['Snappy oversteer on tarmac sections', 'Soften the rear anti-roll bar, less rear diff locking.'],
        ['Bottoming on jumps', 'Raise ride height and stiffen the bump damping.'],
        ['Bouncing after landings', 'Stiffen rebound damping.'],
      ],
    },
  };

  /** Which guide fits a series: its category, or for unranked series a guess from the car names. */
  function typeFor(s) {
    if (s.category === 'sports_car') return 'road';
    if (s.category === 'formula_car') return 'formula';
    if (TYPES[s.category]) return s.category;
    const cars = s.cars.join(' ');
    if (/dirt/i.test(cars)) return 'dirt_oval';
    const ovalWeeks = s.weeks.filter((w) => /speedway|oval/i.test(`${w.track} ${w.config}`)).length;
    if (ovalWeeks > s.weeks.length / 2) return 'oval'; // e.g. an IndyCar series that only races on ovals
    if (/nascar|truck|late model|modified|stock/i.test(cars)) return 'oval';
    if (/dallara|formula|f3|f4|lotus|super formula/i.test(cars)) return 'formula';
    return 'road';
  }

  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function itemList(keys) {
    return `<dl class="sg-items">${keys.map((k) => {
      const [name, what, more, less] = ITEMS[k];
      return `<dt>${esc(name)}</dt><dd>${esc(what)}<ul><li>${esc(more)}</li><li>${esc(less)}</li></ul></dd>`;
    }).join('')}</dl>`;
  }

  /** The Setup dialog's HTML for a series. */
  function html(s) {
    const t = TYPES[typeFor(s)];
    const head = `<p class="hint">Car type: <b>${esc(t.label)}</b>${s.cars.length ? ` · ${esc(s.cars.slice(0, 4).join(', '))}${s.cars.length > 4 ? ` +${s.cars.length - 4} more` : ''}` : ''}</p>`;
    const items = `<details class="sg-sec"${s.fixedSetup ? '' : ' open'}><summary>What each setup item does</summary>${itemList(t.items)}</details>`;
    const note = '<p class="hint sg-note">General guidance written for Race Planner, not iRacing\'s setups. Garages differ: an item only applies if your car has it.</p>';
    if (s.fixedSetup) {
      return `${head}
        <p>Everyone in this series races the <b>same setup</b>, chosen by iRacing. You can't change it in the garage, so it comes down to driving.</p>
        <h3>What you can still change</h3>
        <ul>
          <li><b>Fuel</b>: how much you start with (it's weight, so take what the race needs plus a small margin).</li>
          <li><b>Cockpit adjustments</b>, on cars that have them: brake bias, traction control, ABS, and on some cars anti-roll bars or the weight jacker. Map them to buttons.</li>
        </ul>
        <h3>Making the most of a fixed setup</h3>
        <ul>
          <li>Find the car's limits instead of fighting them: if it understeers, brake earlier and in a straighter line; if it oversteers on exit, wait longer for full throttle.</li>
          <li>Use brake bias during the race as the fuel burns off and the tyres wear.</li>
          <li>Compare your laps with faster drivers' (the setup is the same, so the gap is all driving).</li>
        </ul>
        ${items}${note}`;
    }
    return `${head}
      <p>You can tune this car. Start from one of iRacing's setups in the garage (<b>iRacing Setups</b>), then change <b>one thing at a time</b> and run a few laps to feel the difference.</p>
      <h3>Fix the handling</h3>
      <table class="sg-fix"><tbody>${t.fixes.map(([p, f]) => `<tr><th>${esc(p)}</th><td>${esc(f)}</td></tr>`).join('')}</tbody></table>
      ${items}${note}`;
  }

  window.RP_SETUP = { typeFor, html };
})();
