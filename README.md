# SATELLITE_CERT

Chrome extensions that help you create and deploy **custom SSL certificates** for **Red Hat Satellite** and **Capsule**, based on [KB 1273623](https://access.redhat.com/solutions/1273623).

| Folder | Extension | What it does |
| --- | --- | --- |
| [`SatCerts/`](SatCerts/) | SatCerts | Build `openssl.cnf`, CSR setup script, and deploy command hints |
| [`SatCerts Signer/`](SatCerts%20Signer/) | SatCerts Signer | Sign the CSR (lab CA script) or place corporate CA materials and build the CA bundle |

These extensions generate configs and shell scripts. You run OpenSSL / `satellite-installer` on the Satellite host.

---

## Step 1 — Get the repository

```bash
git clone https://github.com/akshaykapse/SATELLITE_CERT.git
cd SATELLITE_CERT
```

Or download the ZIP from GitHub and extract it.

---

## Step 2 — Install both Chrome extensions

1. Open Chrome and go to `chrome://extensions`
2. Turn on **Developer mode** (top-right)
3. Click **Load unpacked**
4. Select the `SatCerts` folder from this repo
5. Click **Load unpacked** again
6. Select the `SatCerts Signer` folder from this repo
7. Pin both extensions from the puzzle-piece menu if you want quick access

You should now see **SatCerts** and **SatCerts Signer** in your extensions list.

---

## Step 3 — Generate the CSR (SatCerts)

1. Click the **SatCerts** toolbar icon → **Open certificate wizard**
2. Set **Role** to `Satellite Server` (or `Capsule Server` if needed)
3. Enter the Satellite **FQDN** (example: `satellite.example.com`)  
   - Must be a full hostname — shortnames are rejected by Satellite
4. Optional: add extra SANs, country, org, and other DN fields
5. Confirm **Target directory on server** (default: `/root/satellite_cert`)
6. Click **Generate materials**
7. Open the tabs and save what you need:
   - **openssl.cnf** → Download
   - **Commands** → Download `setup.sh` / copy the script
   - **Deploy** → keep for later after the cert is signed
   - **Checklist** → Satellite custom-SSL requirements

### On the Satellite host

```bash
# Copy setup script + openssl.cnf to the server, then:
sudo bash setup-satellite-certs.sh
```

Expected result:

```text
CSR ready: /root/satellite_cert/satellite_cert_csr.pem
```

Keep these files (do **not** store them under `/tmp` or `/var/tmp`):

| File | Purpose |
| --- | --- |
| `/root/satellite_cert/satellite_cert_key.pem` | Unencrypted private key |
| `/root/satellite_cert/openssl.cnf` | Extensions required by Satellite |
| `/root/satellite_cert/satellite_cert_csr.pem` | CSR to send to your CA |

---

## Step 4 — Sign the CSR (SatCerts Signer)

1. Click the **SatCerts Signer** toolbar icon → **Open signing wizard**
2. Confirm paths match Step 3 (defaults use `/root/satellite_cert/...`)
3. Set **Validity** (default **825** days)
4. Choose a mode:

### Option A — Corporate CA (production)

1. Select **Corporate CA**
2. Send `/root/satellite_cert/satellite_cert_csr.pem` to your CA  
   Ask for ~825 days validity
3. When you receive the signed cert + root/intermediate PEMs, fill:
   - Path to signed cert from CA
   - Root CA PEM path
   - Intermediate CA PEM path(s)
4. Click **Generate signing scripts** → download `sign-certs.sh`
5. Copy the CA-signed files to the Satellite host and run:

```bash
sudo bash sign-certs.sh
```

### Option B — Lab CA (testing only)

1. Select **Lab CA**
2. Click **Generate signing scripts** → download `sign-certs.sh`
3. Run on the Satellite host:

```bash
sudo bash sign-certs.sh
```

This creates a lab CA (if needed), signs the CSR with Satellite-required extensions, and writes the outputs below.

### Expected outputs after signing

```text
Signed cert : /root/satellite_cert/satellite_cert.pem
CA bundle   : /root/satellite_cert/ca_cert_bundle.pem
```

---

## Step 5 — Validate on Satellite

```bash
katello-certs-check -t satellite \
  -c /root/satellite_cert/satellite_cert.pem \
  -k /root/satellite_cert/satellite_cert_key.pem \
  -b /root/satellite_cert/ca_cert_bundle.pem
```

All checks should show `[OK]`.  
You can also copy the same command from the **Validate / deploy** tab in SatCerts Signer.

---

## Step 6 — Deploy the custom certificate

```bash
satellite-installer --scenario satellite \
  --certs-server-cert "/root/satellite_cert/satellite_cert.pem" \
  --certs-server-key "/root/satellite_cert/satellite_cert_key.pem" \
  --certs-server-ca-cert "/root/satellite_cert/ca_cert_bundle.pem" \
  --certs-update-server \
  --certs-update-server-ca
```

**Important:** Keep the certificate files after deploy — they are required for upgrades. Do not delete them.

---

## Step 7 — Capsule (only if you use Capsules)

1. In **SatCerts**, set Role = `Capsule Server` and generate a **separate** CSR for the Capsule FQDN
2. Sign it with the **same CA** that signed Satellite (never reuse the same leaf cert)
3. On Satellite, generate the Capsule archive (also shown in SatCerts Signer deploy output):

```bash
capsule-certs-generate \
  --foreman-proxy-fqdn capsule.example.com \
  --certs-tar "/root/capsule.example.com-certs.tar" \
  --server-cert "/root/capsule_cert/capsule_cert.pem" \
  --server-key "/root/capsule_cert/capsule_cert_key.pem" \
  --server-ca-cert "/root/capsule_cert/ca_cert_bundle.pem"
```

4. Copy the `.tar` to the Capsule and run the `satellite-installer --scenario capsule ...` command printed by `capsule-certs-generate`

---

## Step 8 — Trust the CA in Chrome (lab CA only)

If Chrome shows **NET::ERR_CERT_AUTHORITY_INVALID** / unauthorized certificate:

1. Trust the **CA** certificate (from `ca_cert_bundle.pem` / lab CA), **not** the leaf `satellite_cert.pem`
2. On macOS:

```bash
# Convert PEM → CER if needed
openssl x509 -in ca_cert_bundle.pem -outform DER -out satcerts-ca.cer

sudo security add-trusted-cert -d -r trustRoot \
  -k /Library/Keychains/System.keychain satcerts-ca.cer
```

3. Fully quit and reopen Chrome, then reload `https://<satellite-fqdn>`

For a corporate CA already deployed by IT, skip this step.

---

## Quick checklist

- [ ] Extensions installed (`SatCerts` + `SatCerts Signer`)
- [ ] CSR generated with FQDN + required extensions
- [ ] CSR signed (~825 days)
- [ ] `satellite_cert.pem` and `ca_cert_bundle.pem` in place
- [ ] `katello-certs-check` passes
- [ ] `satellite-installer` deploy completed
- [ ] Capsules updated with distinct certs from the same CA (if applicable)
- [ ] Browser trusts the CA (lab only)

---

## References

- [KB 1273623 — Custom SSL certificates on Satellite 6](https://access.redhat.com/solutions/1273623)
- [Configuring Satellite Server with a custom SSL certificate](https://docs.redhat.com/en/documentation/red_hat_satellite/6.19/html/installing_satellite_server_in_a_connected_network_environment/performing-additional-configuration-on-server_satellite)
