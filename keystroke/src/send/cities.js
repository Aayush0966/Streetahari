// Where messages come from and go to. Your own city is guessed from the clock's time zone alone.
const LIST = `
Amsterdam 52.4 4.9 Europe/Amsterdam|Athens 38.0 23.7 Europe/Athens|Auckland -36.8 174.8 Pacific/Auckland
Bangkok 13.8 100.5 Asia/Bangkok|Berlin 52.5 13.4 Europe/Berlin|Bogotá 4.7 -74.1 America/Bogota
Buenos Aires -34.6 -58.4 America/Argentina/Buenos_Aires|Cairo 30.0 31.2 Africa/Cairo
Cape Town -33.9 18.4 Africa/Johannesburg|Chicago 41.9 -87.6 America/Chicago|Colombo 6.9 79.9 Asia/Colombo
Copenhagen 55.7 12.6 Europe/Copenhagen|Dhaka 23.8 90.4 Asia/Dhaka|Dubai 25.2 55.3 Asia/Dubai
Dublin 53.3 -6.3 Europe/Dublin|Helsinki 60.2 24.9 Europe/Helsinki|Hong Kong 22.3 114.2 Asia/Hong_Kong
Honolulu 21.3 -157.9 Pacific/Honolulu|Istanbul 41.0 29.0 Europe/Istanbul|Jakarta -6.2 106.8 Asia/Jakarta
Karachi 24.9 67.0 Asia/Karachi|Kathmandu 27.7 85.3 Asia/Kathmandu|Lagos 6.5 3.4 Africa/Lagos
Lima -12.0 -77.0 America/Lima|Lisbon 38.7 -9.1 Europe/Lisbon|London 51.5 -0.1 Europe/London
Los Angeles 34.1 -118.2 America/Los_Angeles|Madrid 40.4 -3.7 Europe/Madrid|Manila 14.6 121.0 Asia/Manila
Mexico City 19.4 -99.1 America/Mexico_City|Mumbai 19.1 72.9 Asia/Kolkata|Nairobi -1.3 36.8 Africa/Nairobi
New York 40.7 -74.0 America/New_York|Oslo 59.9 10.8 Europe/Oslo|Paris 48.9 2.4 Europe/Paris
Reykjavík 64.1 -21.9 Atlantic/Reykjavik|Rome 41.9 12.5 Europe/Rome|Santiago -33.4 -70.7 America/Santiago
São Paulo -23.6 -46.6 America/Sao_Paulo|Seoul 37.6 127.0 Asia/Seoul|Singapore 1.4 103.8 Asia/Singapore
Stockholm 59.3 18.1 Europe/Stockholm|Sydney -33.9 151.2 Australia/Sydney|Taipei 25.0 121.6 Asia/Taipei
Tokyo 35.7 139.7 Asia/Tokyo|Toronto 43.7 -79.4 America/Toronto|Vancouver 49.3 -123.1 America/Vancouver
Vienna 48.2 16.4 Europe/Vienna|Warsaw 52.2 21.0 Europe/Warsaw|Zurich 47.4 8.5 Europe/Zurich`;
const ALL = LIST.trim()
  .split(/[|\n]/)
  .map((l) => {
    const [, name, lat, lon, zone] = l.match(/^(.+?) (-?[\d.]+) (-?[\d.]+) (\S+)$/);
    return { name, lat: +lat, lon: +lon, zone };
  });
const RENAMED = { 'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu' };

const PICK = ['Tokyo', 'Reykjavík', 'Cape Town', 'São Paulo', 'New York', 'Sydney', 'Lisbon'];
PICK.push('Singapore', 'Nairobi', 'Kathmandu', 'Honolulu', 'London');
export const CITIES = PICK.map((n) => ALL.find((c) => c.name === n));

const rad = Math.PI / 180;
export function kilometres(a, b) {
  const s =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}

/** The nearest city we know of. Without a match, the time difference says roughly which side. */
export function home() {
  let zone = '';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    /* very old browsers */
  }
  zone = RENAMED[zone] ?? zone;
  const exact = ALL.find((c) => c.zone === zone);
  if (exact) return exact;
  const lon = -new Date().getTimezoneOffset() / 4;
  const same = ALL.filter((c) => c.zone.split('/')[0] === zone.split('/')[0]);
  return (same.length ? same : ALL).reduce((a, b) =>
    Math.abs(b.lon - lon) < Math.abs(a.lon - lon) ? b : a,
  );
}
/** The first choice that is a real journey away. */
export const farFrom = (a) => CITIES.find((c) => kilometres(a, c) > 4500) ?? CITIES[0];

/** The time there, as people there would write it. */
export function timeIn(city) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: city.zone,
    }).format(new Date());
  } catch {
    return '';
  }
}
