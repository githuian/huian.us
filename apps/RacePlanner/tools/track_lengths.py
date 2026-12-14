"""Approximate track lengths in miles, used only to estimate how long lap-limited races take.

Keys are lower-case "Track - Config" or just "Track" (config-specific keys win). Values are
approximate and rounded; add or fix entries as needed. Unknown tracks fall back to a per-category default.
"""
DEFAULT_MILES = {'oval': 0.75, 'dirt_oval': 0.4, 'dirt_road': 0.6, 'sports_car': 2.5, 'formula_car': 2.6, 'unranked': 1.5}

LENGTHS = {
    # ---- paved ovals
    'auto club speedway': 2.0, 'autodromo nazionale monza - oval - left turning': 2.6,
    'autódromo hermanos rodríguez - oval': 1.0,
    'bristol motor speedway': 0.533, 'canadian tire motorsports park': 0.5,
    'charlotte motor speedway - oval': 1.5, 'charlotte motor speedway - legends oval': 0.25,
    'charlotte motor speedway - roval 2019': 2.32, 'charlotte motor speedway - roval no chicanes': 2.2,
    'chicago street course': 2.2, 'chicagoland speedway': 1.5, 'concord speedway': 0.5,
    'darlington raceway': 1.366, 'daytona international speedway - oval': 2.5,
    'daytona international speedway - oval - 2008': 2.5, 'daytona international speedway - road course': 3.56,
    'dover motor speedway': 1.0, 'echopark speedway (atlanta) - oval': 1.54,
    'echopark speedway (atlanta) - oval - 2008': 1.54, 'five flags speedway': 0.5,
    'hickory motor speedway': 0.363, 'homestead miami speedway': 1.5,
    'indianapolis motor speedway - open wheel oval': 2.5, 'indianapolis motor speedway - open wheel oval - 2009': 2.5,
    'iowa speedway': 0.875, 'iowa speedway - legends - 2011': 0.25, 'irwindale speedway': 0.5,
    'kansas speedway': 1.5, 'kentucky speedway': 1.5, "kevin harvick's kern raceway - asphalt track": 0.5,
    'langley speedway': 0.395, 'lanier national speedway - asphalt': 0.375, 'las vegas motor speedway': 1.5,
    'lucas oil indianapolis raceway park - oval': 0.686, 'martinsville speedway': 0.526,
    'michigan international speedway': 2.0, 'mobility resort motegi - oval': 1.5, 'myrtle beach speedway': 0.538,
    'nashville fairgrounds speedway': 0.596, 'nashville superspeedway': 1.33, 'new hampshire motor speedway': 1.058,
    'new smyrna speedway': 0.5, 'north wilkesboro speedway': 0.625, 'oswego speedway': 0.55,
    'oswego speedway - mini oval': 0.2, 'oxford plains speedway': 0.375, 'phoenix raceway': 1.0,
    'pocono raceway': 2.5, 'richmond raceway': 0.75, 'rockingham speedway': 1.017, 'slinger speedway': 0.25,
    'south boston speedway': 0.4, 'southern national motorsports park': 0.4, 'stafford motor speedway': 0.5,
    'talladega superspeedway': 2.66, 'texas motor speedway': 1.5, 'the bullring': 0.375,
    'the milwaukee mile - oval': 1.0, 'the milwaukee mile - road': 1.8, 'thompson speedway motorsports park - oval': 0.625,
    'usa international speedway - asphalt': 0.75, 'winchester speedway': 0.5,
    'world wide technology raceway (gateway)': 1.25, 'iracing superspeedway': 2.5,
    '[legacy] kentucky speedway': 1.5, '[legacy] michigan international speedway': 2.0,
    '[legacy] phoenix raceway - 2008 - oval': 1.0, '[legacy] pocono raceway': 2.5,
    '[legacy] texas motor speedway': 1.5,
    # ---- road / street circuits
    'adelaide street circuit': 2.0, 'algarve international circuit - grand prix': 2.89,
    'algarve international circuit - moto': 2.86, 'autodromo internazionale enzo e dino ferrari': 3.05,
    'autodromo internazionale del mugello': 3.26, 'autodromo nazionale monza - grand prix': 3.6,
    'autodromo nazionale monza - junior': 1.5, 'autódromo josé carlos pace': 2.68,
    'brands hatch circuit - indy': 1.2, 'circuit gilles villeneuve': 2.71, 'circuit paul ricard': 3.63,
    'circuit zandvoort': 2.65, 'circuit zolder': 2.48, 'circuit de barcelona catalunya - historic': 2.94,
    'circuit de lédenon': 1.95, 'circuit de nevers magny-cours': 2.74,
    'circuit de spa-francorchamps': 4.35, 'circuit of the americas - grand prix': 3.43,
    'circuit of the americas - nascar west': 2.4, 'circuito de navarra - speed circuit': 2.4,
    'circuito de navarra - speed circuit - medium': 1.9, 'detroit grand prix at belle isle': 2.35,
    'donington park racing circuit': 2.5, 'fuji international speedway - grand prix': 2.84,
    'fuji international speedway - no chicane': 2.75, 'hockenheimring baden-württemberg - grand prix': 2.84,
    'hockenheimring baden-württemberg - short a': 1.6, 'hungaroring': 2.72,
    'indianapolis motor speedway - bike - 2009': 2.62, 'indianapolis motor speedway - road course': 2.44,
    'indianapolis motor speedway - road course - 2009': 2.53, 'lime rock park': 1.53,
    'long beach street circuit': 1.97, 'mid-ohio sports car course': 2.26,
    'misano world circuit marco simoncelli': 2.63, 'motorland aragón - outer': 2.8,
    'motorsport arena oschersleben': 2.28, 'mount panorama circuit': 3.86,
    'nürburgring combined - gesamtstrecke 24h': 15.77, 'nürburgring combined - gesamtstrecke long': 16.1,
    'nürburgring grand-prix-strecke': 3.2, 'nürburgring nordschleife': 12.9,
    'okayama international circuit': 2.30, 'oran park raceway': 1.6, 'oulton park circuit - international': 2.69,
    'oulton park circuit - island': 2.2, 'oulton park circuit - island historic': 2.2, 'phillip island circuit': 2.76,
    'portland international raceway': 1.97, 'qualcomm circuit (naval base coronado)': 1.4,
    'red bull ring': 2.68, 'road america': 4.05, 'road america - short west': 2.1, 'road atlanta - full course': 2.54,
    'road atlanta - short': 1.9, 'rudskogen motorsenter': 2.01, 'sandown international motor raceway': 1.93,
    'sebring international raceway': 3.74, 'shell v-power motorsport park at the bend': 3.04,
    'silverstone circuit - grand prix': 3.66, 'silverstone circuit - national': 1.64, 'snetterton circuit': 2.97,
    'sonoma raceway - cup short': 1.99, 'st. petersburg grand prix': 1.8,
    'summit point raceway - short': 1.0, 'summit point raceway': 2.0, 'suzuka international racing course': 3.6,
    'thruxton circuit': 2.36, 'tsukuba circuit - 1000 outer': 0.6, 'virginia international raceway - full course': 3.27,
    'virginia international raceway - north course': 2.25, 'watkins glen international - boot': 3.4,
    'watkins glen international - classic': 2.35, 'watkins glen international - cup': 2.45,
    'weathertech raceway at laguna seca': 2.24, 'winton motor raceway - national circuit': 1.86,
    # ---- dirt ovals
    'bristol motor speedway - dirt': 0.533, 'cedar lake speedway': 0.375, 'chili bowl': 0.25,
    'eldora speedway': 0.5, 'fairbury speedway': 0.25, 'federated auto parts raceway at i-55': 0.333,
    "huset's speedway": 0.375, 'kevin harvick\'s kern raceway - dirt track': 0.333, 'knoxville raceway': 0.5,
    'kokomo speedway': 0.25, 'lanier national speedway - dirt': 0.375, 'lernerville speedway': 0.375,
    'limaland motorsports park': 0.25, 'lincoln speedway': 0.375, 'lucas oil speedway - dirt oval': 0.375,
    'millbridge speedway': 0.167, 'oswego speedway - dirt': 0.55, 'port royal speedway': 0.5,
    'the dirt track at charlotte': 0.4, 'usa international speedway - dirt': 0.75, 'volusia speedway park': 0.5,
    'weedsport speedway': 0.375, 'williams grove speedway': 0.5,
    # ---- dirt road / rallycross (lengths of the rallycross configs are short)
    'bark river international raceway': 2.5, 'crandon international raceway - full': 1.6,
    'crandon international raceway - short': 1.1, 'firebird motorsports park': 1.0, 'wild west motorsports park': 1.0,
}


def track_miles(track, config, category):
    t = track.lower().strip()
    full = f'{t} - {config.lower().strip()}' if config else t
    # longest matching key wins: exact config, then prefixes ("iowa speedway - oval - 2011" -> "iowa speedway")
    for key in sorted(LENGTHS, key=len, reverse=True):
        if full == key or full.startswith(key + ' -') or full.startswith(key + ' '):
            return LENGTHS[key]
    if category == 'dirt_road' or 'rallycross' in full or 'rallyx' in full or 'dirt road' in full:
        return 0.6
    return DEFAULT_MILES.get(category, 1.5)
