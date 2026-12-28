// Android-App (#194): Digital Asset Links für App Links (Mail-Links öffnen die App) und Passkeys (Credential Manager).
//
// ANDROID_APPS in infra/.env: Paketname=SHA-256-Fingerabdruck des Signaturzertifikats, mehrere durch Komma getrennt
// (z. B. zusätzlich der Debug-Build oder später das Play-App-Signing-Zertifikat; dasselbe Paket darf mehrfach stehen).
// Fingerabdrücke mit oder ohne Doppelpunkte, Groß- oder Kleinschreibung. Ohne Einstellung gilt die offizielle
// Biazu-App; die Werte sind öffentlich (sie stehen in jeder assetlinks.json). ANDROID_APPS=aus schaltet beides ab.
//
// Daraus entstehen
// - /.well-known/assetlinks.json (handle_all_urls und get_login_creds je Paket)
// - die Passkey-Herkünfte der App: android:apk-key-hash:<base64url des Fingerabdrucks> (services/passkeys.js)
const OFFICIAL = 'de.biazu.app=6ca0b62a17b08de46b6c0110d6657b5030d85f4ac3f7b911e3194e57a5cbe124';
const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

/** Fingerabdruck als 64 Hex-Zeichen in Kleinschreibung, sonst null */
function normalizeFingerprint(value) {
  const hex = String(value || '').replace(/:/g, '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(hex) ? hex : null;
}

/** [{ package, fingerprints: [hex, …] }] aus der Einstellung; ungültige Einträge werden übersprungen (mit Warnung) */
function androidApps(env = process.env) {
  const raw = env.ANDROID_APPS === undefined ? OFFICIAL : String(env.ANDROID_APPS).trim();
  if (raw === '' || raw.toLowerCase() === 'aus' || raw.toLowerCase() === 'off') return [];
  const byPackage = new Map();
  for (const part of raw.split(',').map((p) => p.trim()).filter(Boolean)) {
    const i = part.indexOf('=');
    const pkg = i > 0 ? part.slice(0, i).trim() : '';
    const fp = normalizeFingerprint(i > 0 ? part.slice(i + 1) : '');
    if (!PACKAGE.test(pkg) || !fp) {
      console.warn(`[android] ANDROID_APPS: ungültiger Eintrag übersprungen: ${part.slice(0, 120)}`);
      continue;
    }
    if (!byPackage.has(pkg)) byPackage.set(pkg, []);
    if (!byPackage.get(pkg).includes(fp)) byPackage.get(pkg).push(fp);
  }
  return [...byPackage].map(([pkg, fingerprints]) => ({ package: pkg, fingerprints }));
}

/** Inhalt von /.well-known/assetlinks.json */
function assetLinks(apps) {
  const colon = (hex) => hex.toUpperCase().match(/../g).join(':');
  return apps.map((a) => ({
    relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
    target: { namespace: 'android_app', package_name: a.package, sha256_cert_fingerprints: a.fingerprints.map(colon) }
  }));
}

/** Herkünfte, die Android in den WebAuthn-Client-Daten meldet */
function passkeyOrigins(apps) {
  const all = apps.flatMap((a) => a.fingerprints);
  return [...new Set(all)].map((hex) => `android:apk-key-hash:${Buffer.from(hex, 'hex').toString('base64url')}`);
}

/** Express-Handler für GET /.well-known/assetlinks.json (ohne Einstellung „aus“: 404) */
function assetLinksHandler(env = process.env) {
  return (req, res) => {
    const apps = androidApps(env);
    if (!apps.length) return res.status(404).json({ error: 'not_found' });
    res.set('Cache-Control', 'public, max-age=3600');
    return res.json(assetLinks(apps));
  };
}

module.exports = { OFFICIAL, androidApps, assetLinks, assetLinksHandler, normalizeFingerprint, passkeyOrigins };
