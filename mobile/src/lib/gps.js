import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { keepPhoto, uid } from './store';

let lastAddress = null;

export async function getLocation() {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') throw new Error('Location permission is required for GPS check-in and photos');
  let pos;
  try {
    pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  } catch (e) {
    pos = await Location.getLastKnownPositionAsync();
    if (!pos) throw new Error('Could not get GPS fix — move to open sky and retry');
  }
  const { latitude: lat, longitude: lng, accuracy } = pos.coords;
  let address = lastAddress;
  try {
    const g = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    if (g && g[0]) {
      const a = g[0];
      address = [a.city || a.subregion || a.district, a.region, a.postalCode].filter(Boolean).join(', ').replace(/, (\d{6})$/, ' $1');
      lastAddress = address;
    }
  } catch (e) { /* offline: keep last known address */ }
  return { lat, lng, accuracy: accuracy ? Math.round(accuracy) : null, address: address || '', at: new Date().toISOString() };
}

/** Open the camera, then attach GPS + time. The server burns the GPS overlay into the image. */
export async function captureGpsPhoto(meta = {}, { gallery = false, multiple = false, fallback = null } = {}) {
  if (!gallery) {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (p.status !== 'granted') throw new Error('Camera permission is required');
  }
  // gallery: read the photo's own EXIF GPS/time so the stamp shows where the photo was really taken, not where the phone is now
  const opts = { mediaTypes: ['images'], quality: 0.6, exif: gallery, ...(gallery && multiple ? { allowsMultipleSelection: true, selectionLimit: 10 } : {}) };
  const res = gallery ? await ImagePicker.launchImageLibraryAsync(opts) : await ImagePicker.launchCameraAsync(opts);
  if (res.canceled || !res.assets || !res.assets[0]) return null;
  const loc = await getLocation().catch(() => ({}));
  const out = [];
  for (const a of res.assets) {
    const uri = await keepPhoto(a.uri);
    const ex = gallery ? exifGps(a.exif) : null;
    if (ex) {
      let address = '';
      try { const g = await Location.reverseGeocodeAsync({ latitude: ex.lat, longitude: ex.lng }); if (g && g[0]) address = [g[0].city || g[0].subregion || g[0].district, g[0].region, g[0].postalCode].filter(Boolean).join(', ').replace(/, (\d{6})$/, ' $1'); } catch (_e) { /* offline */ }
      out.push({ clientId: uid(), uri, lat: ex.lat, lng: ex.lng, accuracy: null, address, takenAt: ex.at || new Date().toISOString(), source: 'GALLERY', ...meta });
    } else if (gallery && fallback && fallback.lat !== null && fallback.lat !== undefined) {
      // old gallery photo without saved GPS: use the branch's location, never wherever the phone is right now
      out.push({ clientId: uid(), uri, lat: Number(fallback.lat), lng: Number(fallback.lng), accuracy: null, address: fallback.address || '', takenAt: new Date().toISOString(), source: 'GALLERY_BRANCH_GPS', ...meta });
    } else {
      out.push({ clientId: uid(), uri, lat: loc.lat, lng: loc.lng, accuracy: loc.accuracy, address: loc.address, takenAt: new Date().toISOString(), source: gallery ? 'GALLERY_NO_GPS' : 'CAMERA', ...meta });
    }
  }
  return multiple ? out : out[0];
}

/** GPS + time stored inside a gallery photo (EXIF), if the camera saved it. */
function exifGps(x) {
  if (!x) return null;
  const num = (v) => (Array.isArray(v) ? v[0] + (v[1] || 0) / 60 + (v[2] || 0) / 3600 : Number(v));
  let lat = num(x.GPSLatitude); let lng = num(x.GPSLongitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  if (String(x.GPSLatitudeRef || '').toUpperCase() === 'S' || x.GPSLatitude < 0) lat = -Math.abs(lat);
  if (String(x.GPSLongitudeRef || '').toUpperCase() === 'W' || x.GPSLongitude < 0) lng = -Math.abs(lng);
  let at = null;
  const d = x.DateTimeOriginal || x.DateTime;
  if (d) { const m = String(d).match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/); if (m) at = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+05:30`).toISOString(); }
  return { lat, lng, at };
}

export function distanceM(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => v === null || v === undefined)) return null;
  const R = 6371000; const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

export function stamp(d) {
  const x = new Date(d || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${p(x.getDate())}/${p(x.getMonth() + 1)}/${x.getFullYear()} ${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
}
