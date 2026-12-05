# SatCerts Chrome Extension

GUI wizard for Red Hat Satellite / Capsule custom SSL certificates (KB 1273623).

## Install

1. Chrome → `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → select this `chrome-extension` directory

## Use

1. Click the toolbar icon
2. Open the certificate wizard
3. Enter FQDN / DN details
4. Generate → copy or download `openssl.cnf` and `setup-*.sh`
5. Run the script on your Satellite host, send the CSR to your CA, then use the Deploy tab commands

## Files

| Path | Purpose |
| --- | --- |
| `manifest.json` | MV3 manifest |
| `pages/popup.html` | Toolbar popup |
| `pages/app.html` | Full wizard GUI |
| `scripts/generator.js` | openssl.cnf / command builder |
| `scripts/app.js` | Wizard UI logic |
| `styles/app.css` | Theme |

## Note

Browsers cannot create real private keys with the Satellite-required OpenSSL flow without native messaging. This extension generates the configs and shell commands you run on the server (pairing with the Python `satcerts` CLI in the parent folder).
