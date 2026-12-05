(() => {
  const REQUIREMENTS = [
    "Use PEM encoding for certificates and keys",
    "Do not reuse the same certificate for Satellite and Capsule",
    "Same CA must sign Satellite and Capsule certificates",
    "Server certificate must not be a CA (basicConstraints = CA:FALSE)",
    "SAN entry must match the Common Name",
    "Key Usage must include Key Encipherment",
    "Extended Key Usage must include serverAuth and clientAuth",
    "CN must be an FQDN (not a shortname)",
    "Private key must be unencrypted (no passphrase)",
    "Provide the full CA chain in the CA bundle when using intermediates",
    "Do not store materials under /tmp or /var/tmp",
    "Keep certificate files after deploy — required for upgrades",
  ];

  function looksLikeIp(value) {
    const parts = value.split(".");
    if (parts.length !== 4) return false;
    return parts.every((p) => {
      const n = Number(p);
      return Number.isInteger(n) && n >= 0 && n <= 255;
    });
  }

  function sanitizeSans(fqdn, rawSans) {
    const list = [];
    const push = (v) => {
      const t = String(v || "").trim();
      if (t && !list.includes(t)) list.push(t);
    };
    push(fqdn);
    String(rawSans || "")
      .split(/\r?\n|,/)
      .forEach(push);
    return list;
  }

  function buildOpenSslCnf(input) {
    const fqdn = input.fqdn.trim();
    const sans = sanitizeSans(fqdn, input.sans);
    const dn = [`commonName = ${fqdn}`];
    if (input.country) dn.push(`countryName = ${input.country.trim()}`);
    if (input.state) dn.push(`stateOrProvinceName = ${input.state.trim()}`);
    if (input.locality) dn.push(`localityName = ${input.locality.trim()}`);
    if (input.org) dn.push(`organizationName = ${input.org.trim()}`);
    if (input.ou) dn.push(`organizationalUnitName = ${input.ou.trim()}`);

    const alt = sans.map((name, i) => {
      const idx = i + 1;
      return looksLikeIp(name) ? `IP.${idx} = ${name}` : `DNS.${idx} = ${name}`;
    });

    return [
      "[ req ]",
      "default_bits = " + (input.bits || "4096"),
      "default_md = sha256",
      "distinguished_name = req_distinguished_name",
      "req_extensions = v3_req",
      "prompt = no",
      "",
      "[ req_distinguished_name ]",
      ...dn,
      "",
      "[ v3_req ]",
      "basicConstraints = CA:FALSE",
      "keyUsage = digitalSignature, keyEncipherment",
      "extendedKeyUsage = serverAuth, clientAuth",
      "subjectAltName = @alt_names",
      "",
      "[ alt_names ]",
      ...alt,
      "",
    ].join("\n");
  }

  function prefix(role) {
    return role === "capsule" ? "capsule" : "satellite";
  }

  function buildCommands(input) {
    const role = input.role;
    const p = prefix(role);
    const dir = (input.workDir || `/root/${p}_cert`).replace(/\/$/, "");
    const key = `${dir}/${p}_cert_key.pem`;
    const cnf = `${dir}/openssl.cnf`;
    const csr = `${dir}/${p}_cert_csr.pem`;
    const cert = `${dir}/${p}_cert.pem`;
    const bundle = `${dir}/ca_cert_bundle.pem`;
    const bits = input.bits || "4096";

    return [
      `#!/usr/bin/env bash`,
      `# SatCerts setup for ${input.fqdn} (${role})`,
      `# Based on Red Hat KB 1273623 / Satellite custom SSL docs`,
      `set -euo pipefail`,
      ``,
      `DIR="${dir}"`,
      `mkdir -p "$DIR"`,
      `chmod 700 "$DIR"`,
      ``,
      `# 1) Unencrypted private key`,
      `openssl genrsa -out "${key}" ${bits}`,
      `chmod 600 "${key}"`,
      ``,
      `# 2) Write openssl.cnf (also downloadable from the extension)`,
      `cat > "${cnf}" <<'EOF'`,
      buildOpenSslCnf(input).trimEnd(),
      `EOF`,
      ``,
      `# 3) Certificate signing request`,
      `openssl req -new \\`,
      `  -key "${key}" \\`,
      `  -config "${cnf}" \\`,
      `  -out "${csr}"`,
      ``,
      `echo "CSR ready: ${csr}"`,
      `echo "Send this CSR to your CA. Ask for ~${input.days || 825} days validity."`,
      `echo "Then place the signed cert at: ${cert}"`,
      `echo "Build CA bundle (root + intermediates) at: ${bundle}"`,
      ``,
      `# 4) After importing signed materials, validate on Satellite:`,
      `# katello-certs-check -t ${role} -c "${cert}" -k "${key}" -b "${bundle}"`,
      ``,
    ].join("\n");
  }

  function buildDeploy(input) {
    const role = input.role;
    const p = prefix(role);
    const dir = (input.workDir || `/root/${p}_cert`).replace(/\/$/, "");
    const key = `${dir}/${p}_cert_key.pem`;
    const cert = `${dir}/${p}_cert.pem`;
    const bundle = `${dir}/ca_cert_bundle.pem`;
    const fqdn = input.fqdn.trim();

    if (role === "capsule") {
      return [
        `# On Satellite Server — generate Capsule certs archive`,
        `capsule-certs-generate \\`,
        `  --foreman-proxy-fqdn ${fqdn} \\`,
        `  --certs-tar "/root/${fqdn}-certs.tar" \\`,
        `  --server-cert "${cert}" \\`,
        `  --server-key "${key}" \\`,
        `  --server-ca-cert "${bundle}"`,
        ``,
        `# Copy the .tar to the Capsule, then run the satellite-installer`,
        `# command printed by capsule-certs-generate (unique per Capsule).`,
        ``,
        `# Validate first:`,
        `katello-certs-check -t capsule \\`,
        `  -c "${cert}" -k "${key}" -b "${bundle}"`,
      ].join("\n");
    }

    return [
      `# Validate on Satellite`,
      `katello-certs-check -t satellite \\`,
      `  -c "${cert}" \\`,
      `  -k "${key}" \\`,
      `  -b "${bundle}"`,
      ``,
      `# Deploy / renew custom SSL on Satellite Server`,
      `satellite-installer --scenario satellite \\`,
      `  --certs-server-cert "${cert}" \\`,
      `  --certs-server-key "${key}" \\`,
      `  --certs-server-ca-cert "${bundle}" \\`,
      `  --certs-update-server \\`,
      `  --certs-update-server-ca`,
      ``,
      `# Then refresh the CA on registered hosts`,
      `# (prefer Global Registration / rhsm refresh; legacy RPM still exists)`,
      `# dnf install http://${fqdn}/pub/katello-ca-consumer-latest.noarch.rpm`,
    ].join("\n");
  }

  function buildChecklist() {
    return [
      "Satellite custom SSL checklist (KB 1273623)",
      "",
      ...REQUIREMENTS.map((item, i) => `${String(i + 1).padStart(2, "0")}. [ ] ${item}`),
      "",
      "Workflow",
      "  1. Generate key + openssl.cnf + CSR",
      "  2. Send CSR to corporate CA",
      "  3. Import signed cert + CA bundle",
      "  4. katello-certs-check",
      "  5. satellite-installer / capsule-certs-generate",
    ].join("\n");
  }

  function validateInput(input) {
    const fqdn = (input.fqdn || "").trim();
    if (!fqdn) return "FQDN is required.";
    if (!fqdn.includes(".")) {
      return "Use a full FQDN (Satellite rejects shortname CNs).";
    }
    if (input.country && input.country.trim().length !== 2) {
      return "Country must be a 2-letter code.";
    }
    return null;
  }

  function defaultWorkDir(role) {
    return role === "capsule" ? "/root/capsule_cert" : "/root/satellite_cert";
  }

  window.SatCerts = {
    REQUIREMENTS,
    buildOpenSslCnf,
    buildCommands,
    buildDeploy,
    buildChecklist,
    validateInput,
    defaultWorkDir,
  };
})();
