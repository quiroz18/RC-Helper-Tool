
function toTitleCase(str) {
  return (str || "").replace(/\w\S*/g, function (txt) {
    return txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase();
  });
}

function normalizeText(text) {
  return (text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Root Cause catalog (v1)
 * - Keep this small & high-signal.
 * - Add new rules as you see recurring patterns.
 */
const RC_RULES = [
  {
    id: "withdrawals_rfi_additional_screening",
    domain: "Withdrawals and Payouts",
    topic: "Documentation",
    issue: "RFI (Request for Information)",
    risk: "Low",
    mustMatchAny: [
      "additional verification",
      "additional screening",
      "verificación adicional",
      "verificacion adicional",
      "screening",
      "compliance screening",
      "verificación extra",
      "verification hold",
      "transfer on hold due to additional verification",
    ],
    why:
      "The withdrawal/transfer is on hold because the receiving bank or payment provider is performing additional compliance screening.",
    whyNot:
      "This is not a failed or missing payout; it is pending verification by the bank/provider.",
  },
  {
    id: "onboarding_contract_initiating_amend",
    domain: "Onboarding",
    topic: "Contract Creation Flow",
    issue: "Initiating Amend",
    risk: "Low",
    mustMatchAny: [
      "change my contractor pay",
      "update contractor pay",
      "change contractor pay",
      "set amount",
      "increase pay",
      "update pay",
      "amend contract",
      "modify contract",
      "cambiar pago",
      "cambiar el pago",
      "ajustar pago",
      "actualizar pago",
    ],
    why:
      "The user is requesting a change to an existing contract’s compensation/terms, which requires initiating an amendment flow.",
    whyNot:
      "This is not about executing a payment or reviewing an invoice; it’s about changing contract terms.",
  },
  {
    id: "offboarding_termination_initiating_request",
    domain: "Offboarding",
    topic: "Initiating Request",
    issue: "Termination",
    risk: "Low",
    mustMatchAny: [
      "terminate the contract",
      "termination",
      "schedule termination",
      "end the contract",
      "remove him from deel",
      "remove her from deel",
      "offboard",
      "final payment before i terminate",
      "before i terminate",
      "terminar contrato",
      "finalizar contrato",
      "dar de baja",
    ],
    why:
      "The user is asking for steps to end a contract (or confirming final steps before ending it), which falls under initiating termination.",
    whyNot:
      "This is not primarily a withdrawals or invoicing question; the central request is ending the contract.",
  },
  {
    id: "platform_access_2fa_verification",
    domain: "Platform / Product",
    topic: "Access & Login",
    issue: "Two-Factor Authentication / Verification Issues",
    risk: "Medium",
    mustMatchAny: [
      "can't connect",
      "cannot connect",
      "can't log in",
      "cannot log in",
      "unable to log in",
      "unable to login",
      "sms code",
      "verification code",
      "never receives",
      "code that is sent",
      "come back later to change your email",
      "verification method will become active",
      "2fa",
      "two-factor",
      "no recibe el código",
      "no recibe el codigo",
      "no me llega el código",
      "no me llega el codigo",
    ],
    why:
      "Account access is blocked by verification (SMS/2FA/email verification) or security cooldowns, preventing the user from logging in.",
    whyNot:
      "This is not a platform outage; it’s user-specific verification/access behavior.",
  },
];

function scoreRule(text, rule) {
  const t = normalizeText(text);
  let score = 0;

  // High-signal phrases
  (rule.mustMatchAny || []).forEach((phrase) => {
    if (t.includes(normalizeText(phrase))) score += 3;
  });

  // Light signal fallback: individual tokens in issue name / topic / domain
  const meta = normalizeText(`${rule.domain} ${rule.topic} ${rule.issue}`);
  meta.split(" ").forEach((tok) => {
    if (tok.length >= 6 && t.includes(tok)) score += 1;
  });

  return score;
}

function classifyThread(text) {
  const t = normalizeText(text);

  // Hard guards to reduce false positives:
  // If "additional screening/verification" exists, prioritize that RC.
  if (
    t.includes("additional screening") ||
    t.includes("additional verification") ||
    t.includes("verificación adicional") ||
    t.includes("verificacion adicional")
  ) {
    return RC_RULES.find((r) => r.id === "withdrawals_rfi_additional_screening");
  }

  // If login/verification is clearly the blocker, prioritize access RC.
  if (
    (t.includes("can't") || t.includes("cannot") || t.includes("unable")) &&
    (t.includes("log in") || t.includes("login") || t.includes("connect"))
  ) {
    return RC_RULES.find((r) => r.id === "platform_access_2fa_verification");
  }

  // Otherwise, score across rules.
  let best = null;
  let bestScore = -1;

  RC_RULES.forEach((rule) => {
    const s = scoreRule(text, rule);
    if (s > bestScore) {
      best = rule;
      bestScore = s;
    }
  });

  // If nothing meaningful matched, return a safe default.
  if (!best || bestScore <= 0) {
    return {
      domain: "No RC Applicable",
      topic: "General Inquiry",
      issue: "Unclear Intent",
      risk: "Medium",
      why: "The request does not match a defined Root Cause based on the current rule set.",
      whyNot: "Add more details or expand the rules to cover this scenario.",
    };
  }

  return best;
}

function formatOutput(result, format, meta) {
  const header = `${result.domain} → ${result.topic} → ${result.issue}`;

  if (format === "zendesk") {
    return [
      `Root Cause:`,
      header,
      ``,
      `Why this applies:`,
      result.why,
      ``,
      `Why close alternatives don’t apply:`,
      result.whyNot,
      ``,
      `QA Risk: ${result.risk}`,
    ].join("\n");
  }

  if (format === "jira") {
    return [
      `Root Cause: ${result.domain} / ${result.topic} / ${result.issue}`,
      `Justification: ${result.why}`,
      `Why not: ${result.whyNot}`,
      `QA Risk: ${result.risk}`,
    ].join("\n");
  }

  // plain structured
  return JSON.stringify(
    {
      caseName: meta.caseName,
      channel: meta.channel,
      rootCause: {
        domain: result.domain,
        topic: result.topic,
        issue: result.issue,
      },
      why: result.why,
      whyNot: result.whyNot,
      qaRisk: result.risk,
    },
    null,
    2
  );
}

let lastAnalysis = null;

function analyzeThread() {
  const caseName = document.getElementById("caseName").value.trim();
  const channel = document.getElementById("channel").value;
  const thread = document.getElementById("thread").value.trim();
  const format = document.getElementById("outputFormat").value;

  if (!thread) {
    alert("Paste the chat/email thread first.");
    return;
  }

  const rc = classifyThread(thread);
  const meta = { caseName: caseName || "", channel };

  lastAnalysis = {
    meta,
    rc,
    output: formatOutput(rc, format, meta),
  };

  renderResult();
}

function renderOutputIfAvailable() {
  if (!lastAnalysis) return;

  const format = document.getElementById("outputFormat").value;
  lastAnalysis.output = formatOutput(lastAnalysis.rc, format, lastAnalysis.meta);
  renderResult();
}

function riskBadge(risk) {
  const r = (risk || "").toLowerCase();
  const cls = r === "low" ? "low" : r === "high" ? "high" : "medium";
  return `<span class="badge ${cls}">${toTitleCase(cls)}</span>`;
}

function renderResult() {
  const resultBox = document.getElementById("result");
  if (!lastAnalysis) {
    resultBox.style.display = "none";
    resultBox.innerHTML = "";
    return;
  }

  const { rc, output } = lastAnalysis;
  resultBox.style.display = "block";
  resultBox.innerHTML = `
<strong>Primary Root Cause:</strong> ${rc.domain} → ${rc.topic} → ${rc.issue}
${riskBadge(rc.risk)}\n\n${escapeHtml(output)}
  `.replace(/\n/g, "<br>");
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.innerText = text;
  return div.innerHTML;
}

async function copyOutput() {
  if (!lastAnalysis || !lastAnalysis.output) {
    alert("Run Analyze first.");
    return;
  }
  try {
    await navigator.clipboard.writeText(lastAnalysis.output);
    alert("Copied!");
  } catch (e) {
    // Fallback
    const temp = document.createElement("textarea");
    temp.value = lastAnalysis.output;
    document.body.appendChild(temp);
    temp.select();
    document.execCommand("copy");
    document.body.removeChild(temp);
    alert("Copied!");
  }
}

/** Local storage: Save / Load / Update / Delete */
function caseKey(name) {
  return `rc_case__${normalizeText(name)}`;
}

function saveCase() {
  const name = document.getElementById("caseName").value.trim();
  const channel = document.getElementById("channel").value;
  const thread = document.getElementById("thread").value.trim();

  if (!name || !thread) {
    alert("Please provide a Case Name and paste the thread.");
    return;
  }

  const payload = {
    name,
    channel,
    thread,
    savedAt: new Date().toISOString(),
  };

  localStorage.setItem(caseKey(name), JSON.stringify(payload));
  updateDropdown();
  alert("Case saved!");
}

function loadCase() {
  const dropdown = document.getElementById("savedCases");
  const key = dropdown.value;
  if (!key) return;

  const data = localStorage.getItem(key);
  if (!data) {
    alert("Saved case not found.");
    return;
  }

  const payload = JSON.parse(data);
  document.getElementById("caseName").value = payload.name || "";
  document.getElementById("channel").value = payload.channel || "Chat";
  document.getElementById("thread").value = payload.thread || "";

  lastAnalysis = null;
  renderResult();
}

function updateCase() {
  const name = document.getElementById("caseName").value.trim();
  if (!name) {
    alert("Enter the Case Name you want to update.");
    return;
  }

  const key = caseKey(name);
  if (!localStorage.getItem(key)) {
    alert("No saved case found. Use Save Case first.");
    return;
  }

  const channel = document.getElementById("channel").value;
  const thread = document.getElementById("thread").value.trim();

  const payload = {
    name,
    channel,
    thread,
    savedAt: new Date().toISOString(),
  };

  localStorage.setItem(key, JSON.stringify(payload));
  updateDropdown();
  alert("Case updated!");
}

function deleteCase() {
  const name = document.getElementById("caseName").value.trim();
  if (!name) {
    alert("Enter the Case Name you want to delete.");
    return;
  }

  const key = caseKey(name);
  if (!localStorage.getItem(key)) {
    alert("No saved case found to delete.");
    return;
  }

  if (confirm("Are you sure you want to delete this saved case?")) {
    localStorage.removeItem(key);
    updateDropdown();
    clearFields();
    alert("Case deleted.");
  }
}

function clearFields() {
  document.getElementById("caseName").value = "";
  document.getElementById("channel").value = "Chat";
  document.getElementById("thread").value = "";
  document.getElementById("savedCases").value = "";
  lastAnalysis = null;
  renderResult();
}

function updateDropdown() {
  const dropdown = document.getElementById("savedCases");
  dropdown.innerHTML = "<option value=''>-- Select a case --</option>";

  Object.keys(localStorage)
    .filter((k) => k.startsWith("rc_case__"))
    .sort()
    .forEach((k) => {
      try {
        const payload = JSON.parse(localStorage.getItem(k));
        const label = payload && payload.name ? payload.name : k.replace("rc_case__", "");
        dropdown.innerHTML += `<option value="${k}">${label}</option>`;
      } catch (_) {
        // ignore
      }
    });
}

window.onload = updateDropdown;
