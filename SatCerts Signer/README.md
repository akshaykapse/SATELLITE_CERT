# SatCerts Signer Chrome Extension

Companion GUI for the step after CSR generation:

```text
CSR ready: /root/satellite_cert/satellite_cert_csr.pem
Send this CSR to your CA. Ask for ~825 days validity.
Then place the signed cert at: /root/satellite_cert/satellite_cert.pem
Build CA bundle (root + intermediates) at: /root/satellite_cert/ca_cert_bundle.pem
```

## Install

1. Chrome → `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → select this folder:

```text
/Users/ak/bug/satellite-custom-certs/chrome-extension-signer
```

## Modes

| Mode | What it generates |
| --- | --- |
| **Lab CA** | Creates a local CA (if needed), signs the CSR with `v3_req` extensions, writes cert + CA bundle |
| **Corporate CA** | Script to copy the CA-signed cert into place and `cat` root + intermediates into the bundle |

## Typical use

1. Generate CSR with **SatCerts** (`chrome-extension`)
2. Open **SatCerts Signer**
3. Confirm paths (defaults match `/root/satellite_cert/...`)
4. Download `sign-certs.sh` and run it on the Satellite host
5. Use the **Validate / deploy** tab for `katello-certs-check` + `satellite-installer`
