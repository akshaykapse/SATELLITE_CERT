(() => {
  const form = document.getElementById("signForm");
  const preview = document.getElementById("preview");
  const toast = document.getElementById("toast");
  const modeSelect = document.getElementById("mode");
  const roleSelect = document.getElementById("role");
  const labFields = document.getElementById("labFields");
  const corpFields = document.getElementById("corpFields");

  const pathFields = ["workDir", "csrPath", "cnfPath", "certOut", "bundleOut", "caDir"];

  const state = {
    tab: "sign",
    outputs: {
      sign: "Configure paths and click Generate signing scripts.",
      bundle: "",
      deploy: "",
      summary: "",
    },
  };

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.remove("show"), 1800);
  }

  function readForm() {
    const data = Object.fromEntries(new FormData(form).entries());
    return {
      mode: data.mode,
      role: data.role,
      workDir: data.workDir || "",
      csrPath: data.csrPath || "",
      cnfPath: data.cnfPath || "",
      certOut: data.certOut || "",
      bundleOut: data.bundleOut || "",
      days: data.days || "825",
      fqdn: data.fqdn || "",
      caDir: data.caDir || "",
      caCommonName: data.caCommonName || "Satellite Lab CA",
      signedCertSrc: data.signedCertSrc || "",
      rootCa: data.rootCa || "",
      intermediateCa: data.intermediateCa || "",
    };
  }

  function renderPreview() {
    preview.textContent = state.outputs[state.tab] || "";
  }

  function setModeUI() {
    const lab = modeSelect.value === "lab";
    labFields.classList.toggle("hidden", !lab);
    corpFields.classList.toggle("hidden", lab);
  }

  function applyRoleDefaults(force) {
    const defaults = window.SatCertsSigner.defaultsForRole(roleSelect.value);
    pathFields.forEach((name) => {
      const el = form.elements.namedItem(name);
      if (!el) return;
      if (force || !el.value || el.value.includes("/root/satellite_cert") || el.value.includes("/root/capsule_cert")) {
        el.value = defaults[name];
      }
    });
  }

  function setStep(step) {
    document.querySelectorAll(".step-pill").forEach((el) => {
      const n = Number(el.dataset.step);
      el.classList.toggle("active", n === step);
      el.classList.toggle("done", n < step);
    });
    const map = { 1: "sign", 2: "sign", 3: "bundle", 4: "deploy" };
    setTab(map[step] || "sign");
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".tab").forEach((el) => {
      el.classList.toggle("active", el.dataset.tab === tab);
    });
    renderPreview();
  }

  function generate() {
    const input = readForm();
    const error = window.SatCertsSigner.validate(input);
    if (error) {
      showToast(error);
      return false;
    }

    state.outputs.sign = window.SatCertsSigner.buildSignScript(input);
    state.outputs.bundle = window.SatCertsSigner.buildBundleOnly(input);
    state.outputs.deploy = window.SatCertsSigner.buildDeploy(input);
    state.outputs.summary = window.SatCertsSigner.buildSummary(input);
    renderPreview();
    showToast("Signing scripts generated");
    return true;
  }

  function downloadText(filename, text) {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function saveDraft() {
    try {
      await chrome.storage.local.set({ satcertsSignerDraft: readForm() });
      showToast("Draft saved");
    } catch (_) {
      showToast("Could not save draft");
    }
  }

  async function loadDraft() {
    try {
      const { satcertsSignerDraft } = await chrome.storage.local.get(
        "satcertsSignerDraft"
      );
      if (!satcertsSignerDraft) return;
      Object.entries(satcertsSignerDraft).forEach(([key, value]) => {
        const el = form.elements.namedItem(key);
        if (el) el.value = value;
      });
      setModeUI();
    } catch (_) {
      /* ignore outside extension */
    }
  }

  modeSelect.addEventListener("change", setModeUI);
  roleSelect.addEventListener("change", () => applyRoleDefaults(true));

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (generate()) setStep(2);
  });

  document.getElementById("saveDraft").addEventListener("click", saveDraft);
  document.getElementById("resetForm").addEventListener("click", () => {
    form.reset();
    applyRoleDefaults(true);
    setModeUI();
    state.outputs = {
      sign: "Configure paths and click Generate signing scripts.",
      bundle: "",
      deploy: "",
      summary: "",
    };
    setStep(1);
    showToast("Form reset");
  });

  document.getElementById("copyOut").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(preview.textContent);
      showToast("Copied to clipboard");
    } catch (_) {
      showToast("Copy failed");
    }
  });

  document.getElementById("downloadScript").addEventListener("click", () => {
    const input = readForm();
    if (window.SatCertsSigner.validate(input)) {
      showToast("Fix form errors first");
      return;
    }
    if (!state.outputs.sign.startsWith("#!")) generate();
    downloadText("sign-certs.sh", state.outputs.sign);
  });

  document.querySelectorAll(".tab").forEach((el) => {
    el.addEventListener("click", () => {
      const tab = el.dataset.tab;
      setTab(tab);
      const stepMap = { sign: 2, bundle: 3, deploy: 4, summary: 1 };
      document.querySelectorAll(".step-pill").forEach((pill) => {
        const n = Number(pill.dataset.step);
        const active = stepMap[tab] || 1;
        pill.classList.toggle("active", n === active);
        pill.classList.toggle("done", n < active);
      });
    });
  });

  document.querySelectorAll(".step-pill").forEach((el) => {
    el.addEventListener("click", () => setStep(Number(el.dataset.step)));
  });

  setModeUI();
  loadDraft().then(renderPreview);
})();
