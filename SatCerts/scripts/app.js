(() => {
  const form = document.getElementById("certForm");
  const preview = document.getElementById("preview");
  const toast = document.getElementById("toast");
  const roleSelect = document.getElementById("role");
  const workDir = document.getElementById("workDir");

  const state = {
    tab: "cnf",
    outputs: {
      cnf: "Fill in the FQDN and click Generate materials.",
      commands: "",
      deploy: "",
      checklist: window.SatCerts.buildChecklist(),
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
      role: data.role,
      bits: data.bits,
      fqdn: data.fqdn || "",
      sans: data.sans || "",
      country: data.country || "",
      state: data.state || "",
      locality: data.locality || "",
      org: data.org || "",
      ou: data.ou || "",
      workDir: data.workDir || window.SatCerts.defaultWorkDir(data.role),
      days: data.days || "825",
    };
  }

  function renderPreview() {
    preview.textContent = state.outputs[state.tab] || "";
  }

  function setStep(step) {
    document.querySelectorAll(".step-pill").forEach((el) => {
      const n = Number(el.dataset.step);
      el.classList.toggle("active", n === step);
      el.classList.toggle("done", n < step);
    });

    const map = {
      1: "cnf",
      2: "commands",
      3: "deploy",
      4: "checklist",
    };
    setTab(map[step] || "cnf");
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
    const error = window.SatCerts.validateInput(input);
    if (error) {
      showToast(error);
      return false;
    }

    state.outputs.cnf = window.SatCerts.buildOpenSslCnf(input);
    state.outputs.commands = window.SatCerts.buildCommands(input);
    state.outputs.deploy = window.SatCerts.buildDeploy(input);
    state.outputs.checklist = window.SatCerts.buildChecklist();
    renderPreview();
    showToast("Materials generated");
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
    const input = readForm();
    try {
      await chrome.storage.local.set({ satcertsDraft: input });
      showToast("Draft saved");
    } catch (err) {
      showToast("Could not save draft");
    }
  }

  async function loadDraft() {
    try {
      const { satcertsDraft } = await chrome.storage.local.get("satcertsDraft");
      if (!satcertsDraft) return;
      Object.entries(satcertsDraft).forEach(([key, value]) => {
        const el = form.elements.namedItem(key);
        if (el) el.value = value;
      });
    } catch (_) {
      /* ignore when opened as a local file */
    }
  }

  roleSelect.addEventListener("change", () => {
    const role = roleSelect.value;
    if (
      workDir.value === "/root/satellite_cert" ||
      workDir.value === "/root/capsule_cert" ||
      !workDir.value
    ) {
      workDir.value = window.SatCerts.defaultWorkDir(role);
    }
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (generate()) setStep(2);
  });

  document.getElementById("saveDraft").addEventListener("click", saveDraft);
  document.getElementById("resetForm").addEventListener("click", () => {
    form.reset();
    workDir.value = window.SatCerts.defaultWorkDir(roleSelect.value);
    state.outputs = {
      cnf: "Fill in the FQDN and click Generate materials.",
      commands: "",
      deploy: "",
      checklist: window.SatCerts.buildChecklist(),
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

  document.getElementById("downloadCnf").addEventListener("click", () => {
    const input = readForm();
    if (window.SatCerts.validateInput(input)) {
      showToast("Generate valid materials first");
      return;
    }
    if (!state.outputs.cnf.includes("[ req ]")) generate();
    downloadText("openssl.cnf", state.outputs.cnf);
  });

  document.getElementById("downloadScript").addEventListener("click", () => {
    const input = readForm();
    if (window.SatCerts.validateInput(input)) {
      showToast("Generate valid materials first");
      return;
    }
    if (!state.outputs.commands.startsWith("#!")) generate();
    const name =
      input.role === "capsule" ? "setup-capsule-certs.sh" : "setup-satellite-certs.sh";
    downloadText(name, state.outputs.commands);
  });

  document.querySelectorAll(".tab").forEach((el) => {
    el.addEventListener("click", () => {
      const tab = el.dataset.tab;
      setTab(tab);
      const stepMap = { cnf: 1, commands: 2, deploy: 3, checklist: 4 };
      document.querySelectorAll(".step-pill").forEach((pill) => {
        const n = Number(pill.dataset.step);
        pill.classList.toggle("active", n === stepMap[tab]);
        pill.classList.toggle("done", n < stepMap[tab]);
      });
    });
  });

  document.querySelectorAll(".step-pill").forEach((el) => {
    el.addEventListener("click", () => setStep(Number(el.dataset.step)));
  });

  loadDraft().then(() => {
    state.outputs.checklist = window.SatCerts.buildChecklist();
    if (location.hash === "#checklist") {
      setStep(4);
    } else {
      renderPreview();
    }
  });
})();
