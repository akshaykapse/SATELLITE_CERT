(() => {
  function prefix(role) {
    return role === "capsule" ? "capsule" : "satellite";
  }

  function defaultsForRole(role) {
    const p = prefix(role);
    const dir = `/root/${p}_cert`;
    return {
      workDir: dir,
      csrPath: `${dir}/${p}_cert_csr.pem`,
      cnfPath: `${dir}/openssl.cnf`,
      certOut: `${dir}/${p}_cert.pem`,
      bundleOut: `${dir}/ca_cert_bundle.pem`,
      caDir: `${dir}/lab_ca`,
    };
  }

  function validate(input) {
    if (!input.csrPath.trim()) return "CSR path is required.";
    if (!input.certOut.trim()) return "Signed certificate output path is required.";
    if (!input.bundleOut.trim()) return "CA bundle output path is required.";
    const days = Number(input.days);
    if (!Number.isFinite(days) || days < 1) return "Validity days must be >= 1.";
    if (input.mode === "corporate") {
      if (!input.signedCertSrc.trim()) {
        return "Provide the path to the signed certificate from your CA.";
      }
      if (!input.rootCa.trim()) return "Root CA PEM path is required.";
    }
    return null;
  }

  function buildLabSignScript(input) {
    const days = input.days || "825";
    const caDir = input.caDir || `${input.workDir}/lab_ca`;
    const caKey = `${caDir}/ca_key.pem`;
    const caCert = `${caDir}/ca_cert.pem`;
    const caCn = input.caCommonName || "Satellite Lab CA";

    return [
      `#!/usr/bin/env bash`,
      `# SatCerts Signer — lab CA signing`,
      `# CSR ready: ${input.csrPath}`,
      `# Ask for ~${days} days validity.`,
      `# Then place the signed cert at: ${input.certOut}`,
      `# Build CA bundle at: ${input.bundleOut}`,
      `set -euo pipefail`,
      ``,
      `CSR="${input.csrPath}"`,
      `CNF="${input.cnfPath}"`,
      `CERT_OUT="${input.certOut}"`,
      `BUNDLE_OUT="${input.bundleOut}"`,
      `CA_DIR="${caDir}"`,
      `CA_KEY="${caKey}"`,
      `CA_CERT="${caCert}"`,
      `DAYS="${days}"`,
      ``,
      `if [[ ! -f "$CSR" ]]; then`,
      `  echo "error: CSR not found: $CSR" >&2`,
      `  exit 1`,
      `fi`,
      ``,
      `if [[ ! -f "$CNF" ]]; then`,
      `  echo "error: openssl.cnf not found: $CNF (needed for v3_req extensions)" >&2`,
      `  exit 1`,
      `fi`,
      ``,
      `mkdir -p "$CA_DIR"`,
      `chmod 700 "$CA_DIR"`,
      ``,
      `# Create lab CA once`,
      `if [[ ! -f "$CA_KEY" || ! -f "$CA_CERT" ]]; then`,
      `  openssl genrsa -out "$CA_KEY" 4096`,
      `  chmod 600 "$CA_KEY"`,
      `  openssl req -x509 -new -nodes \\`,
      `    -key "$CA_KEY" \\`,
      `    -sha256 \\`,
      `    -days 3650 \\`,
      `    -subj "/CN=${caCn}" \\`,
      `    -out "$CA_CERT"`,
      `  echo "Created lab CA: $CA_CERT"`,
      `fi`,
      ``,
      `# Sign CSR with required Satellite extensions from openssl.cnf`,
      `openssl x509 -req \\`,
      `  -in "$CSR" \\`,
      `  -CA "$CA_CERT" \\`,
      `  -CAkey "$CA_KEY" \\`,
      `  -CAcreateserial \\`,
      `  -out "$CERT_OUT" \\`,
      `  -days "$DAYS" \\`,
      `  -sha256 \\`,
      `  -extfile "$CNF" \\`,
      `  -extensions v3_req`,
      ``,
      `echo "Signed certificate written: $CERT_OUT"`,
      ``,
      `# CA bundle = lab root CA (add intermediates here for corporate chains)`,
      `cp "$CA_CERT" "$BUNDLE_OUT"`,
      `echo "CA bundle written: $BUNDLE_OUT"`,
      ``,
      `echo`,
      `echo "Next:"`,
      `echo "  katello-certs-check -t ${input.role} -c \\"$CERT_OUT\\" -k \\"${input.workDir}/${prefix(input.role)}_cert_key.pem\\" -b \\"$BUNDLE_OUT\\""`,
      ``,
    ].join("\n");
  }

  function buildCorporateScript(input) {
    const days = input.days || "825";
    const intermediates = String(input.intermediateCa || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    const catParts = [`"${input.rootCa}"`];
    intermediates.forEach((p) => catParts.push(`"${p}"`));

    return [
      `#!/usr/bin/env bash`,
      `# SatCerts Signer — corporate CA handoff`,
      `#`,
      `# CSR ready: ${input.csrPath}`,
      `# Send this CSR to your CA. Ask for ~${days} days validity.`,
      `# Then place the signed cert at: ${input.certOut}`,
      `# Build CA bundle (root + intermediates) at: ${input.bundleOut}`,
      `set -euo pipefail`,
      ``,
      `CSR="${input.csrPath}"`,
      `SIGNED_SRC="${input.signedCertSrc}"`,
      `CERT_OUT="${input.certOut}"`,
      `BUNDLE_OUT="${input.bundleOut}"`,
      ``,
      `if [[ ! -f "$CSR" ]]; then`,
      `  echo "error: CSR not found: $CSR" >&2`,
      `  exit 1`,
      `fi`,
      ``,
      `if [[ ! -f "$SIGNED_SRC" ]]; then`,
      `  echo "error: signed cert from CA not found: $SIGNED_SRC" >&2`,
      `  echo "Send $CSR to your CA (~${days} days), then set SIGNED_SRC." >&2`,
      `  exit 1`,
      `fi`,
      ``,
      `mkdir -p "$(dirname "$CERT_OUT")"`,
      `cp "$SIGNED_SRC" "$CERT_OUT"`,
      `echo "Placed signed certificate: $CERT_OUT"`,
      ``,
      `# Bundle: Root CA, then intermediate(s). Server cert stays separate.`,
      `cat ${catParts.join(" ")} > "$BUNDLE_OUT"`,
      `echo "Built CA bundle: $BUNDLE_OUT"`,
      ``,
      `echo`,
      `echo "Verify PEM counts:"`,
      `echo "  grep -c 'BEGIN CERTIFICATE' \\"$BUNDLE_OUT\\""`,
      ``,
    ].join("\n");
  }

  function buildBundleOnly(input) {
    if (input.mode === "lab") {
      const caCert = `${input.caDir || input.workDir + "/lab_ca"}/ca_cert.pem`;
      return [
        `# Build / refresh CA bundle`,
        `cp "${caCert}" "${input.bundleOut}"`,
        `echo "CA bundle: ${input.bundleOut}"`,
      ].join("\n");
    }

    const intermediates = String(input.intermediateCa || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parts = [`"${input.rootCa}"`, ...intermediates.map((p) => `"${p}"`)];

    return [
      `# Build CA bundle (root + intermediates)`,
      `# Do NOT append the server certificate into the bundle.`,
      `cat ${parts.join(" ")} > "${input.bundleOut}"`,
      `echo "CA bundle: ${input.bundleOut}"`,
      `grep -c "BEGIN CERTIFICATE" "${input.bundleOut}"`,
    ].join("\n");
  }

  function buildDeploy(input) {
    const p = prefix(input.role);
    const key = `${input.workDir}/${p}_cert_key.pem`;
    const cert = input.certOut;
    const bundle = input.bundleOut;
    const fqdn = (input.fqdn || "").trim() || "satellite.example.com";

    if (input.role === "capsule") {
      return [
        `# Validate`,
        `katello-certs-check -t capsule \\`,
        `  -c "${cert}" \\`,
        `  -k "${key}" \\`,
        `  -b "${bundle}"`,
        ``,
        `# On Satellite Server — generate Capsule archive`,
        `capsule-certs-generate \\`,
        `  --foreman-proxy-fqdn ${fqdn} \\`,
        `  --certs-tar "/root/${fqdn}-certs.tar" \\`,
        `  --server-cert "${cert}" \\`,
        `  --server-key "${key}" \\`,
        `  --server-ca-cert "${bundle}"`,
      ].join("\n");
    }

    return [
      `# Validate`,
      `katello-certs-check -t satellite \\`,
      `  -c "${cert}" \\`,
      `  -k "${key}" \\`,
      `  -b "${bundle}"`,
      ``,
      `# Deploy custom SSL on Satellite`,
      `satellite-installer --scenario satellite \\`,
      `  --certs-server-cert "${cert}" \\`,
      `  --certs-server-key "${key}" \\`,
      `  --certs-server-ca-cert "${bundle}" \\`,
      `  --certs-update-server \\`,
      `  --certs-update-server-ca`,
    ].join("\n");
  }

  function buildSummary(input) {
    const days = input.days || "825";
    return [
      "SatCerts Signer — summary",
      "",
      `Mode     : ${input.mode}`,
      `Role     : ${input.role}`,
      `Validity : ~${days} days`,
      "",
      "Paths",
      `  CSR ready : ${input.csrPath}`,
      `  Send CSR to your CA. Ask for ~${days} days validity.`,
      `  Signed cert → ${input.certOut}`,
      `  CA bundle  → ${input.bundleOut}`,
      "",
      "Order of operations",
      "  1. Ensure CSR exists (from SatCerts generator / openssl req)",
      "  2. Sign with lab CA script OR corporate CA",
      "  3. Place signed cert at the path above",
      "  4. Build CA bundle (root + intermediates)",
      "  5. katello-certs-check",
      "  6. satellite-installer / capsule-certs-generate",
      "",
      "Important",
      "  - Keep files outside /tmp and /var/tmp",
      "  - Do not delete materials after deploy (needed for upgrades)",
      "  - Private key stays unencrypted on the server",
    ].join("\n");
  }

  window.SatCertsSigner = {
    defaultsForRole,
    validate,
    buildLabSignScript,
    buildCorporateScript,
    buildBundleOnly,
    buildDeploy,
    buildSummary,
    buildSignScript(input) {
      return input.mode === "corporate"
        ? buildCorporateScript(input)
        : buildLabSignScript(input);
    },
  };
})();
