const app = document.getElementById("app");
const C = window.CONFIG;
const db = C.SUPABASE_URL && C.SUPABASE_ANON_KEY && window.supabase
  ? window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY) : null;
let me = null; // { id, role, full_name }

// Saara user text textContent se jata hai, innerHTML se nahi (XSS se bachav).
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}
const card = (...k) => h("div", { class: "card" }, ...k);
const title = (t) => h("h2", {}, t);
const note = (t) => h("p", { class: "muted" }, t);
const link = (href, t, cls) => h("a", { href, class: cls }, t);
const chip = (s) => h("span", { class: "chip" }, STATUS[s] || s);
const STATUS = {
  draft: "Draft", pending: "Pending Review", approved: "Approved", rejected: "Rejected",
  changes_requested: "Changes Requested", suspended: "Suspended", verifying: "Verification pending",
  payment_rejected: "Payment nahi mili", awaiting_senior: "Senior ke jawab ka intezaar",
  accepted: "Accepted", refund_due: "Refund baaki", refunded: "Refunded", paid: "Paid",
};
const rs = (paise) => "₹" + paise / 100;

function toast(text) {
  document.getElementById("msg")?.remove();
  const el = h("div", { id: "msg", role: "status" }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 5000);
}
async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}
const rpc = (name, args) => q(db.rpc(name, args));
function button(text, fn, cls) {
  const b = h("button", { type: "button", class: cls }, text);
  b.addEventListener("click", async () => {
    b.disabled = true;
    try { await fn(); } catch (e) { toast(e.message); }
    b.disabled = false;
  });
  return b;
}
function field(label, name, opts = {}) {
  const { type = "text", value = "", options, required = true, ...rest } = opts;
  if (type === "checkbox")
    return h("label", {}, h("input", { type, name, checked: !!value, required: opts.required === true, ...rest }), label);
  let input;
  if (options) {
    input = h("select", { name }, options.map(([v, t]) => h("option", { value: v }, t)));
    if (value) input.value = value;
  } else if (type === "textarea") input = h("textarea", { name, required, maxlength: 3000 }, value || "");
  else input = h("input", { type, name, required, value: value ?? "", ...rest });
  return h("label", {}, label, input);
}
function form(fields, submitText, fn) {
  const submit = h("button", { type: "submit" }, submitText);
  const f = h("form", { class: "card" }, fields, submit);
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    submit.disabled = true;
    const data = Object.fromEntries(new FormData(f));
    f.querySelectorAll("input[type=checkbox]").forEach((c) => (data[c.name] = c.checked));
    try { await fn(data, e.submitter); } catch (err) { toast(err.message); }
    submit.disabled = false;
  });
  return f;
}
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
const home = () => ({ senior: "#/senior", junior: "#/junior", admin: "#/admin" }[me?.role] || "#/");

async function signedUrl(bucket, path) {
  const { data } = await db.storage.from(bucket).createSignedUrl(path, 300);
  return data?.signedUrl;
}
async function photo(path, alt = "Profile photo") {
  const url = path && (await signedUrl("photos", path));
  return url ? h("img", { src: url, alt, class: "photo" }) : null;
}
function uploader(label, bucket, accept, maxMb, after) {
  const input = h("input", { type: "file", accept });
  return card(h("label", {}, label, input), button("Upload", async () => {
    const file = input.files[0];
    if (!file) throw new Error("Pehle file chunein");
    if (!accept.split(",").includes(file.type) || file.size > maxMb * 1024 * 1024)
      throw new Error(`File type galat hai ya ${maxMb} MB se badi hai`);
    const path = `${me.id}/${crypto.randomUUID()}.${file.type.split("/")[1]}`;
    await q(db.storage.from(bucket).upload(path, file, { contentType: file.type }));
    await after(path);
    toast("Upload ho gaya");
    render();
  }));
}
function accountBox() {
  const junior = me.role === "junior";
  return [title("Account settings"), form([
    field("Poora naam", "name", { value: me.full_name }),
    junior && field("College", "college", { value: me.college, required: false }),
    junior && field("Branch", "branch", { value: me.branch, required: false }),
    junior && field("Study year", "year", { value: me.study_year, required: false }),
  ], "Save", async (d) => {
    await rpc("save_account", { p_name: d.name, p_college: d.college || null, p_branch: d.branch || null, p_year: d.year || null });
    await loadMe(); toast("Save ho gaya"); render();
  }), button("Account delete karne ki request", async () => {
    if (!confirm("Account delete ki request bhejein? Senior profile turant hide ho jayegi.")) return;
    await rpc("request_deletion"); toast("Request mil gayi. Admin account delete karega."); render();
  }, "alt")];
}

// ---------- Pages ----------
const faqs = [
  ["Kya profile padhne ke paise lagte hain?", "Nahi. Approved profile padhna free hai."],
  ["₹10 dete hi number milega?", "Nahi. Pehle admin payment verify karta hai, phir senior ko 48 ghante mein haan ya na kehna hota hai."],
  ["Senior mana kare to?", "Admin ₹10 ka refund manually karta hai. Status dashboard mein dikhta hai."],
  ["Kya job pakki hai?", "Nahi. Yeh sirf experience share karne ka platform hai."],
];
async function homePage() {
  let recent = [];
  if (db) try { recent = (await rpc("directory")).slice(0, 3); } catch { recent = []; }
  return [
    h("section", { class: "hero" }, h("h1", {}, "Learn From Seniors. Grow Ahead."),
      note("Seniors ke internship aur job ke experience padhein."),
      link("#/explore", "Seniors dekhein", "btn"), link("#/signup", "Account banayein", "btn")),
    title("Haal mein join karne wale seniors"),
    recent.length ? h("div", { class: "grid" }, recent.map((x) => card(h("b", {}, x.role_title + " @ " + x.company_name),
      note(x.college), link("#/profile/" + x.id, "Dekhein")))) : note("Abhi koi approved profile nahi hai."),
    title("Kaise kaam karta hai"),
    h("div", { class: "grid" },
      card("1. Senior profile bhejta hai. Admin approve karta hai."),
      card("2. Junior profile padhta hai. Padhna free hai."),
      card("3. Contact ke liye ₹10. Payment verify hone aur senior ke haan kehne par number dikhta hai.")),
    title("Sawaal-jawab"), faqs.map(([a, b]) => card(h("details", {}, h("summary", {}, a), h("p", {}, b)))),
    note("SeniorSetu job ya placement ki guarantee nahi deta. Naukri ke liye kabhi kisi employer ko paise na dein."),
  ];
}

const bands = [["", "Sab experience"], ["0-1", "0–1 mahina"], ["1-3", "1–3 mahine"], ["3-6", "3–6 mahine"],
  ["6-12", "6–12 mahine"], ["12-24", "1–2 saal"], ["24-36", "2–3 saal"], ["36-48", "3–4 saal"], ["48-9999", "4+ saal"]];
const months = (d) => Math.max(0, (Date.now() - new Date(d)) / (1000 * 60 * 60 * 24 * 30.44));
const jobTypes = [["internship", "Internship"], ["full_time", "Full-time"], ["part_time", "Part-time"]];
const jobLabel = (v) => jobTypes.find(([k]) => k === v)?.[1] || "";
const bandOf = (d) => bands.slice(1).find(([v]) => { const [a, b] = v.split("-").map(Number); return months(d) >= a && months(d) < b; })?.[1] || "";
const duration = (d) => { const m = Math.floor(months(d)); return m < 12 ? `${m} mahine` : `${Math.floor(m / 12)} saal ${m % 12} mahine`; };

async function explorePage() {
  const extras = await rpc("profile_extras");
  const all = (await rpc("directory")).map((x) => ({ ...x, ...extras.find((e) => e.id === x.id) }));
  const list = h("div", { class: "grid" });
  const pager = h("div", {});
  let page = 0;
  const text = (placeholder, key) => { const el = h("input", { placeholder, "aria-label": placeholder }); el.dataset.key = key; return el; };
  const select = (label, opts) => h("select", { "aria-label": label }, opts.map(([v, t]) => h("option", { value: v }, t)));
  const search = h("input", { placeholder: "Kuch bhi search karein", "aria-label": "Search" });
  const filters = [text("Company", "company_name"), text("Job role", "role_title"), text("College", "college"),
    text("Branch", "branch"), text("Skill", "skills"), text("Location", "location"),
    text("Graduation year", "graduation_year"), text("Salary / stipend", "salary")];
  const type = select("Job type", [["", "Sab job type"], ...jobTypes]);
  const band = select("Experience", bands);
  const sort = select("Sort", [["joined", "Haal mein joined"], ["approved", "Haal mein approved"], ["experience", "Zyada experience"]]);
  const has = (a, b) => String(a ?? "").toLowerCase().includes(b.trim().toLowerCase());
  const draw = async () => {
    const [lo, hi] = band.value.split("-").map(Number);
    const found = all.filter((x) =>
      has([x.name, x.company_name, x.role_title, x.college, x.branch, x.skills, x.location].join(" "), search.value) &&
      filters.every((f) => has(x[f.dataset.key], f.value)) &&
      (!type.value || x.job_type === type.value) &&
      (!band.value || (months(x.joined_on) >= lo && months(x.joined_on) < hi)));
    const key = { joined: (a, b) => b.joined_on.localeCompare(a.joined_on),
      approved: (a, b) => String(b.approved_at).localeCompare(String(a.approved_at)),
      experience: (a, b) => a.joined_on.localeCompare(b.joined_on) }[sort.value];
    found.sort(key);
    const pages = Math.max(1, Math.ceil(found.length / 9));
    page = Math.min(page, pages - 1);
    const shown = found.slice(page * 9, page * 9 + 9);
    const cards = await Promise.all(shown.map(async (x) => card(
      await photo(x.photo_path), await photo(x.logo_path, "Company logo"),
      h("h3", {}, x.role_title + " @ " + x.company_name), h("div", {}, x.name),
      note(`${x.college} · ${x.location}`), note(`${jobLabel(x.job_type)} · Joined ${x.joined_on} · ${bandOf(x.joined_on)}`),
      note(x.skills), h("p", {}, String(x.summary).slice(0, 120)), link("#/profile/" + x.id, "Poora experience padhein"))));
    list.replaceChildren(...(cards.length ? cards : [note("Koi profile nahi mili.")]));
    const move = (n) => () => { page += n; draw(); };
    pager.replaceChildren(...[page > 0 && button("Pichla", move(-1), "alt"), note(`Page ${page + 1} / ${pages}`),
      page < pages - 1 && button("Agla", move(1), "alt")].filter(Boolean));
  };
  [search, type, band, sort, ...filters].forEach((x) => x.addEventListener("input", () => { page = 0; draw(); }));
  await draw();
  return [title("Approved seniors"), search, type, band, sort,
    h("details", {}, h("summary", {}, "Aur filters"), filters), h("br"), list, pager];
}

async function profilePage(id) {
  const s = (await rpc("directory")).find((x) => x.id === id);
  if (!s) return [title("Profile nahi mili")];
  const extra = (await rpc("profile_extras")).find((x) => x.id === id) || {};
  const out = [title(s.role_title + " @ " + s.company_name),
    card(await photo(extra.photo_path), await photo(extra.logo_path, "Company logo"), note(`${jobLabel(s.job_type)} · Experience: ${duration(s.joined_on)}`), extra.verified_note && h("p", {}, chip("Verified: " + extra.verified_note)), h("b", {}, s.name), note(`${s.college}, ${s.branch}, ${s.graduation_year} · ${s.location} · Joined ${s.joined_on}`),
      note("Salary/stipend: " + (s.salary || "Prefer not to say")), note("Skills: " + s.skills),
      h("h3", {}, "Experience"), h("pre", {}, s.summary),
      h("h3", {}, "Selection aur interview tips"), h("pre", {}, s.interview_tips))];
  out.push(button("Share link", async () => {
    await navigator.clipboard.writeText(location.href); toast("Link copy ho gaya");
  }, "alt"));
  if (!me) return [...out, link("#/login", "Contact ke liye login karein", "btn")];
  if (me.role === "junior") {
    out.push(button("Save / Unsave", async () => {
      toast((await rpc("toggle_bookmark", { p_senior: id })) ? "Profile save ho gayi" : "Saved list se hata di");
    }, "alt"));
    out.push((await rpc("am_i_blocked", { p_senior: id })) ? card("Is senior ko request nahi bhej sakte.") : await payBox(s));
  }
  out.push(h("h3", {}, "Profile report karein"),
    form([field("Wajah", "reason", { type: "textarea" })], "Report bhejein", async (d) => {
      await rpc("report_profile", { p_senior: id, p_reason: d.reason });
      toast("Report mil gayi");
    }));
  return out;
}

async function payBox(s) {
  const set = await q(db.from("settings").select("*").single());
  if (!set.payments_enabled) return card(h("b", {}, "Payments are not enabled yet"));
  if (!s.sharing_enabled) return card("Yeh senior abhi contact requests nahi le rahe.");
  const upi = "upi://pay?" + new URLSearchParams({ pa: set.upi_id, pn: set.payee_name, am: "10.00", cu: "INR", tn: "SeniorSetu contact" })
    .toString().replace(/\+/g, "%20");
  return h("div", {}, card(h("h3", {}, "Request contact details — ₹10"),
    note(`Pay karte waqt naam check karein: ${set.payee_name} (${set.upi_id})`),
    link(upi, "UPI app se ₹10 pay karein", "btn"),
    note("Link na chale to upar wali UPI ID par ₹10 bhejein. UTR daalne se number turant nahi khulta. Pehle admin payment check karega, phir senior 48 ghante mein jawab dega. Mana karne ya jawab na milne par refund admin karega. 18 saal se kam wale payment na karein.")),
    form([field("12 ank ka UTR", "utr", { inputmode: "numeric", pattern: "[0-9]{12}", maxlength: 12 }),
      field("Meri umar 18+ hai", "adult", { type: "checkbox", required: true })], "UTR bhejein", async (d) => {
      await rpc("create_request", { p_senior: s.id, p_utr: d.utr });
      toast("Request mil gayi, verification pending");
      go("#/junior");
    }));
}

function signupPage() {
  return [title("Account banayein"), form([
    field("Main hoon", "role", { options: [["junior", "Junior"], ["senior", "Senior"]] }),
    field("Poora naam", "full_name"), field("Email", "email", { type: "email" }),
    field("Password (kam se kam 8)", "password", { type: "password", minlength: 8 }),
    field("Phone (10 ank, senior ke liye zaroori)", "phone", { required: false, pattern: "[0-9]{10}", inputmode: "numeric" }),
    field("College", "college"), field("Branch", "branch"), field("Graduation / study year", "year"),
    note("Profile photo email confirm karke login karne ke baad dashboard mein lagayein."),
    field("Maine Terms aur Privacy padh li hai", "ok", { type: "checkbox", required: true }),
  ], "Sign up", async (d) => {
    if (d.role === "senior" && !d.phone) throw new Error("Senior ke liye phone zaroori hai");
    await q(db.auth.signUp({ email: d.email, password: d.password,
      options: { data: { role: d.role, full_name: d.full_name, phone: d.phone, college: d.college, branch: d.branch, year: d.year }, emailRedirectTo: location.origin } }));
    toast("Email check karke account confirm karein, phir login karein");
    go("#/login");
  })];
}

function loginForm(heading) {
  let email;
  const f = form([field("Email", "email", { type: "email" }), field("Password", "password", { type: "password" })],
    "Login", async (d) => {
      await q(db.auth.signInWithPassword({ email: d.email, password: d.password }));
      await loadMe();
      go(heading === "Admin login" && me?.role === "admin" ? "#/admin" : home());
    });
  email = f.querySelector("input[name=email]");
  return [title(heading), f, button("Password bhool gaye?", async () => {
    if (!email.value) throw new Error("Pehle email likhein");
    await q(db.auth.resetPasswordForEmail(email.value, { redirectTo: location.origin }));
    toast("Reset link email par bheja gaya");
  }, "alt")];
}

function resetPage() {
  return [title("Naya password"), form([field("Naya password", "password", { type: "password", minlength: 8 })], "Save",
    async (d) => { await q(db.auth.updateUser({ password: d.password })); toast("Password badal gaya"); go(home()); })];
}

async function juniorPage() {
  const rows = await rpc("my_requests");
  const saved = await q(db.from("bookmarks").select("*"));
  const all = await rpc("directory");
  const out = [title("Meri contact requests")];
  for (const r of rows) {
    const box = card(h("b", {}, r.role_title + " @ " + r.company_name), " ", chip(r.status));
    if (r.status === "accepted")
      box.append(button("Number dikhayein", async () => {
        const phone = await rpc("get_contact", { p_id: r.id });
        box.append(h("p", {}, phone || "Senior ne number sharing band kar di hai. Support se baat karein."));
      }));
    if (!["verifying", "payment_rejected"].includes(r.status))
      box.append(h("details", {}, h("summary", {}, "Payment record"),
        note(`₹10 · UTR ${r.utr} · Request ${new Date(r.created_at).toLocaleString("en-IN")} · Admin ne manually verify kiya. Yeh tax invoice nahi hai.${r.refund_ref ? " Refund UTR: " + r.refund_ref : ""}`)));
    out.push(box);
  }
  out.push(title("Profile photo"), await photo(me.photo_path),
    uploader("Photo (optional; JPG, PNG, WebP, 2 MB tak)", "photos", "image/jpeg,image/png,image/webp", 2,
      async (path) => { await rpc("set_my_photo", { p_path: path }); await loadMe(); }));
  if (!rows.length) out.push(note("Abhi koi request nahi."), link("#/explore", "Seniors dekhein", "btn"));
  const mine = all.filter((s) => saved.some((b) => b.senior_id === s.id));
  out.push(title("Saved profiles"), ...(mine.length
    ? mine.map((s) => card(link("#/profile/" + s.id, s.role_title + " @ " + s.company_name)))
    : [note("Koi saved profile nahi.")]), ...accountBox());
  return out;
}

async function seniorPage() {
  const p = (await q(db.from("senior_profiles").select("*").eq("user_id", me.id)))[0] || {};
  const [w] = await rpc("my_wallet");
  const incoming = await rpc("incoming_requests");
  const history = await q(db.from("withdrawals").select("*").eq("user_id", me.id).order("created_at", { ascending: false }));

  const out = [title("Senior dashboard"),
    h("div", { class: "grid" }, card("Kul kamai", h("h2", {}, rs(w.earned_paise))), card("Balance", h("h2", {}, rs(w.balance_paise))),
      card("Pending", h("h2", {}, rs(w.locked_paise))), card("Paid", h("h2", {}, rs(w.paid_paise)))),
    note("Har accepted contact par ₹2. ₹100 hone par withdrawal."),
    w.balance_paise >= 10000
      ? form([field("Aapki UPI ID", "upi")], "₹100 withdraw karein", async (d) => {
          await rpc("request_withdrawal", { p_upi: d.upi.trim() }); render(); })
      : h("button", { disabled: true }, "₹100 withdraw karein"),
    history.map((x) => card(rs(x.amount_paise) + " ", chip(x.status), x.paid_ref ? " UTR: " + x.paid_ref : "", x.note ? " Wajah: " + x.note : "")),
    title("Contact requests"),
    incoming.length ? incoming.map((r) => card(h("b", {}, r.junior_name), " ", chip(r.status),
      r.status === "awaiting_senior" && h("div", {}, note("Jawab dene ki aakhri date: " + new Date(r.respond_by).toLocaleString("en-IN")),
        button("Accept (number share hoga)", async () => { await rpc("respond_request", { p_id: r.id, accept: true }); render(); }),
        button("Decline", async () => { await rpc("respond_request", { p_id: r.id, accept: false }); render(); }, "alt")),
      button("Block", async () => {
        if (!confirm("Is junior ko block karein?")) return;
        await rpc("block_junior", { p_request: r.id }); toast("Block ho gaya"); render();
      }, "alt")))
      : note("Abhi koi request nahi.")];

  out.push(title("Meri profile"), h("p", {}, chip(p.status || "draft")));
  if (p.admin_note) out.push(card("Admin: " + p.admin_note));
  if (p.id) out.push(button(p.sharing_enabled ? "Nayi requests band karein" : "Requests chalu karein",
    async () => { await rpc("set_sharing", { enabled: !p.sharing_enabled }); render(); }, "alt"),
    note("Sharing band karne par pehle se accepted juniors ko bhi website number dobara nahi dikhayegi."));
  const prefill = { college: me.college, branch: me.branch, contact_phone: me.phone, graduation_year: me.study_year };
  const v = (label, name, extra = {}) => field(label, name, { value: p[name] ?? prefill[name], ...extra });
  if (p.joined_on) out.push(note("Experience: " + duration(p.joined_on)));
  const f = form([
    v("College", "college"), v("Branch", "branch"), v("Graduation year", "graduation_year", { type: "number", min: 1990, max: 2040 }),
    v("Company", "company_name"), v("Job type", "job_type", { options: jobTypes }), v("Role", "role_title"),
    v("Location (city, state ya Remote)", "location"), v("Joining date", "joined_on", { type: "date" }),
    v("Salary / stipend (khali chhod sakte hain)", "salary", { required: false }),
    v("Skills aur tools", "skills"), v("Experience summary", "summary", { type: "textarea" }),
    v("Selection process aur interview tips", "interview_tips", { type: "textarea" }),
    v("Phone (10 ank, private)", "contact_phone", { pattern: "[0-9]{10}", inputmode: "numeric" }),
    v("Mera naam public dikhayein", "show_name", { type: "checkbox" }),
    v("Contact requests lena chahta/chahti hoon", "sharing_enabled", { type: "checkbox" }),
    field("Jaankari sahi hai, ise share karne ki permission hai, koi confidential company data nahi hai aur meri umar 18+ hai", "ok", { type: "checkbox", required: true }),
    h("button", { type: "submit", value: "draft", class: "alt" }, "Draft save karein"),
  ], "Submit for approval", async (d, by) => {
    const submit = by?.value !== "draft";
    if (submit && !f.reportValidity()) return;
    delete d.ok;
    await rpc("save_senior", { p: d, submit });
    toast(submit ? "Approval ke liye bhej diya" : "Draft save ho gaya");
    render();
  });
  f.querySelector("button[value=draft]").setAttribute("formnovalidate", "");
  if (p.status !== "suspended") out.push(note("Approved profile mein badlav karne par woh dobara approval tak hide rahegi."), f);
  if (p.id && p.status !== "suspended") {
    const docs = await q(db.from("documents").select("*").eq("user_id", me.id));
    out.push(title("Photo aur proof"), await photo(p.photo_path),
      note("Photo tabhi public hogi jab profile approved ho aur aapne naam dikhana chuna ho. Photo badalne par profile dobara review hogi."),
      uploader("Profile photo (JPG, PNG, WebP, 2 MB tak)", "photos", "image/jpeg,image/png,image/webp", 2,
        (path) => rpc("set_photo", { p_path: path })),
      await photo(p.logo_path, "Company logo"),
      uploader("Company logo, optional (JPG, PNG, WebP, 2 MB tak)", "photos", "image/jpeg,image/png,image/webp", 2,
        (path) => rpc("set_logo", { p_path: path })),
      p.logo_path && button("Logo hatayein", async () => { await rpc("set_logo", { p_path: null }); render(); }, "alt"),
      p.photo_path && button("Photo hatayein", async () => { await rpc("set_photo", { p_path: null }); render(); }, "alt"),
      note(`Proof documents sirf admin dekh sakta hai. Aadhaar jaisi ID ya company ka confidential document na daalein. Uploaded: ${docs.length}`),
      uploader("Proof, jaise offer letter (PDF, JPG, PNG, 5 MB tak)", "docs", "application/pdf,image/jpeg,image/png", 5,
        (path) => rpc("add_document", { p_path: path })));
  }
  return [...out, ...accountBox()];
}

async function adminPage(reviewId) {
  await rpc("admin_expire");
  const [users, seniors, requests, withdrawals, reports, set, logs] = await Promise.all([
    q(db.from("user_profiles").select("*")),
    q(db.from("senior_profiles").select("*").order("updated_at", { ascending: false })),
    q(db.from("contact_requests").select("*").order("created_at", { ascending: false })),
    q(db.from("withdrawals").select("*").order("created_at", { ascending: false })),
    q(db.from("reports").select("*").order("created_at", { ascending: false })),
    q(db.from("settings").select("*").single()),
    q(db.from("audit_logs").select("*").order("id", { ascending: false }).limit(30)),
  ]);
  const [docs, deletions] = await Promise.all([
    q(db.from("documents").select("*")), q(db.from("deletion_requests").select("*"))]);
  const openFile = (bucket, path, text) => button(text, async () => {
    const url = await signedUrl(bucket, path);
    if (!url) throw new Error("File nahi khuli");
    location.assign(url);
  }, "alt");
  const name = (id) => users.find((u) => u.id === id)?.full_name || id;
  const seniorOf = (id) => seniors.find((s) => s.id === id);
  const act = (text, fn, cls) => button(text, async () => { await fn(); render(); }, cls);
  const ask = (m) => { const a = prompt(m); if (!a?.trim()) throw new Error("Yeh likhna zaroori hai"); return a.trim(); };
  const sure = (m) => { if (!confirm(m)) throw new Error("Cancel kiya"); };
  const ok = requests.filter((r) => r.status === "accepted").length;
  const section = (t, items) => [title(t), items.length ? items : note("Kuch nahi hai.")];

  const review = (s) => {
    const send = (status, text) => rpc("admin_review", { p_id: s.id, new_status: status, p_note: text, seen_at: s.updated_at });
    return card(h("b", {}, name(s.user_id)), " ", chip(s.status),
      h("details", {}, h("summary", {}, `${s.role_title} @ ${s.company_name}`),
        Object.entries(s).filter(([k]) => !["id", "user_id"].includes(k)).map(([k, v]) => h("pre", {}, `${k}: ${v ?? "-"}`))),
      s.photo_path && openFile("photos", s.photo_path, "Photo dekhein"),
      s.logo_path && openFile("photos", s.logo_path, "Logo dekhein"),
      !reviewId && link("#/admin/" + s.id, "Review page", "btn"),
      docs.filter((d) => d.user_id === s.user_id).map((d, i) => openFile("docs", d.path, "Proof " + (i + 1))),
      s.verified_note && note("Verified badge: " + s.verified_note),
      s.status === "approved" && act("Verified badge", () => rpc("admin_set_verified",
        { p_id: s.id, p_note: ask("Aapne kya check kiya? (jaise: Offer letter dekha)") })),
      s.status === "pending" && [
        act("Approve", async () => { sure("Yeh public hoga:\n" + ["college", "branch", "graduation_year", "company_name", "job_type", "role_title", "location", "joined_on", "salary", "skills", "summary", "interview_tips"].map((k) => `${k}: ${s[k] || "-"}`).join("\n") + `\nNaam: ${s.show_name ? name(s.user_id) : "nahi dikhega"}\nPhoto: ${s.show_name && s.photo_path ? "dikhegi" : "nahi"}\nLogo: ${s.logo_path ? "dikhega" : "nahi"}\nPhone public nahi hoga. Approve karein?`); await send("approved", null); }),
        act("Changes maangein", () => send("changes_requested", ask("Kya badalna hai?")), "alt"),
        act("Reject", () => send("rejected", ask("Reject ki wajah?")), "alt")],
      s.status === "approved" && act("Suspend", () => send("suspended", ask("Wajah?")), "alt"));
  };

  if (reviewId) {
    const s = seniorOf(reviewId);
    return [title("Profile review"), link("#/admin", "← Dashboard"), s ? review(s) : note("Profile nahi mili."),
      logs.filter((l) => l.target === reviewId).map((l) => note(`${l.action} · ${name(l.admin_id)} · ${l.note || ""}`))];
  }
  const find = h("input", { placeholder: "Senior, company ya college search", "aria-label": "Search" });
  const status = h("select", { "aria-label": "Status" }, [["", "Sab status"], ...["draft", "pending", "approved", "rejected", "changes_requested", "suspended"].map((x) => [x, STATUS[x]])].map(([v, t]) => h("option", { value: v }, t)));
  const since = h("input", { type: "date", "aria-label": "Is date ke baad updated" });
  const results = h("div", {});
  const drawProfiles = () => {
    const found = seniors.filter((s) => (!status.value || s.status === status.value) &&
      (!since.value || String(s.updated_at).slice(0, 10) >= since.value) &&
      [name(s.user_id), s.company_name, s.college].join(" ").toLowerCase().includes(find.value.toLowerCase()));
    results.replaceChildren(...(found.length ? found.map(review) : [note("Koi profile nahi.")]));
  };
  [find, status, since].forEach((x) => x.addEventListener("input", drawProfiles));
  drawProfiles();
  return [title("Admin dashboard"),
    h("div", { class: "grid" }, card("Accepted contacts", h("h2", {}, String(ok))), card("Seniors ka hissa", h("h2", {}, rs(ok * 200))),
      card("Aapka hissa", h("h2", {}, rs(ok * 800)))),
    section("Payment verify karein", requests.filter((r) => r.status === "verifying").map((r) => card(
      h("b", {}, "UTR " + r.utr), note(`${name(r.junior_id)} · ₹10 · ${new Date(r.created_at).toLocaleString("en-IN")}`),
      act("Verify", async () => { sure("Kya aapne apni bank/UPI history mein yeh UTR aur ₹10 dekh liya hai? Screenshot par bharosa na karein."); await rpc("admin_verify_payment", { p_id: r.id, is_received: true }); }),
      act("Reject", async () => { sure("Payment nahi mili?"); await rpc("admin_verify_payment", { p_id: r.id, is_received: false }); }, "alt")))),
    section("Refund baaki", requests.filter((r) => r.status === "refund_due").map((r) => card(
      `${name(r.junior_id)} · ₹10 · payment UTR ${r.utr}`,
      act("Refund bhej diya", () => rpc("admin_mark_refunded", { p_id: r.id, ref: ask("Refund ka UTR") }))))),
    section("Withdrawals", withdrawals.filter((w) => ["pending", "approved"].includes(w.status)).map((w) => card(
      `${name(w.user_id)} · ${rs(w.amount_paise)} · ${w.upi_id} `, chip(w.status), h("br"),
      w.status === "pending"
        ? act("Approve", () => rpc("admin_withdrawal", { p_id: w.id, new_status: "approved", detail: null }))
        : act("Paid mark karein", () => rpc("admin_withdrawal", { p_id: w.id, new_status: "paid", detail: ask("₹100 bhejne ke baad UTR likhein") })),
      act("Reject", () => rpc("admin_withdrawal", { p_id: w.id, new_status: "rejected", detail: ask("Wajah?") }), "alt")))),
    section("Pending profiles", seniors.filter((s) => s.status === "pending").map(review)),
    title("Sab profiles"), find, status, since, results,
    section("Account delete requests", deletions.map((d) => card(`${name(d.user_id)} · ID ${d.user_id}`))),
    section("Reports", reports.filter((r) => !r.resolved).map((r) => card(`${seniorOf(r.senior_id)?.company_name || ""} · ${name(r.reporter_id)}`, h("pre", {}, r.reason),
      link("#/admin/" + r.senior_id, "Profile dekhein", "btn"), act("Resolved", () => rpc("admin_resolve_report", { p_id: r.id }))))),
    title("Payment settings"),
    form([field("UPI ID", "upi", { value: set.upi_id, required: false }), field("Account holder ka naam", "payee", { value: set.payee_name, required: false }),
      field("Payments chalu karein (account, niyam aur guardian/legal jaanch ke baad hi)", "on", { type: "checkbox", value: set.payments_enabled })],
      "Save", async (d) => { await rpc("admin_settings", { p_enabled: d.on, p_upi: d.upi.trim(), p_name: d.payee.trim() }); toast("Save ho gaya"); }),
    section("Audit log", logs.map((l) => note(`${new Date(l.created_at).toLocaleString("en-IN")} · ${name(l.admin_id)} · ${l.action} ${l.note || ""}`))),
  ];
}

const legal = {
  terms: ["Terms (draft)", "1. SeniorSetu experience share karne ka platform hai. Yeh employer nahi hai aur job ya salary ki guarantee nahi deta.\n2. Payment aur number sharing sirf 18+ ke liye hai.\n3. Senior sirf sahi jaankari de, jise share karne ki use permission ho. Company ka confidential material mana hai.\n4. Contact fee ₹10 hai. Number tabhi dikhta hai jab payment verify ho aur senior accept kare. Senior baad mein sharing band ya junior ko block kar sakta hai.\n5. Mile hue number ko aage share karna ya kisi ko pareshan karna mana hai.\n6. Admin profile reject, suspend ya account band kar sakta hai."],
  privacy: ["Privacy (draft)", "Hum naam, email, phone, college, profile, photo, proof document aur payment UTR rakhte hain.\nSenior ka phone admin ko dikhta hai, aur junior ko sirf payment verify aur senior ke accept karne ke baad. Proof document senior khud aur admin dekh sakte hain. Senior ko request bhejne wale junior ka naam dikhta hai.\nData Supabase par rakha jata hai. Website hosting provider aur library CDN ko bhi technical jaankari (jaise IP address) mil sakti hai.\nAccount delete ki request dashboard se bhej sakte hain; admin data manually hatata hai."],
  refund: ["Refund (draft)", "1. Senior decline kare, block kare ya 48 ghante mein jawab na de to ₹10 refund ke liye mark hota hai.\n2. Refund admin manually bhejta hai aur uska UTR dashboard mein dikhta hai.\n3. Admin ko payment na mile to request reject hoti hai. Paise kate hon to UTR ke saath support se baat karein."],
  safety: ["Safety", "UPI PIN ya OTP kisi ko na batayein.\nJob ke liye kisi employer ya recruiter ko paise na dein.\nJob offer khud verify karein.\nPareshan karne par profile report karein ya junior ko block karein."],
};

async function render() {
  const [, page = "", arg] = location.hash.split("/");
  document.getElementById("nav").replaceChildren(link("#/explore", "Explore"),
    ...(me ? [link(home(), "Dashboard"), h("a", { href: "#/", onclick: async () => { await db.auth.signOut(); me = null; go("#/"); } }, "Logout")]
      : [link("#/login", "Login"), link("#/signup", "Sign up")]));
  let out;
  try {
    if (legal[page]) out = [title(legal[page][0]), card(h("pre", {}, legal[page][1]))];
    else if (page === "contact") out = [title("Contact"), card(C.SUPPORT_EMAIL || "Support email abhi set nahi hai.")];
    else if (!page) out = await homePage();
    else if (!db) out = [title("Setup baaki hai"), card("config.js mein Supabase URL aur anon key daalein. README dekhein.")];
    else if (page === "explore") out = await explorePage();
    else if (page === "profile") out = await profilePage(arg);
    else if (page === "signup") out = signupPage();
    else if (page === "login") out = loginForm("Login");
    else if (page === "reset") out = resetPage();
    else if (page === "admin") out = !me ? loginForm("Admin login") : me.role === "admin" ? await adminPage(arg) : [title("Permission nahi hai")];
    else if (page === "junior" || page === "senior")
      out = !me ? loginForm("Login") : me.role !== page ? [title("Permission nahi hai")] : await (page === "junior" ? juniorPage() : seniorPage());
    else out = [title("404 — Page nahi mila"), link("#/", "Home")];
  } catch (e) { out = [title("Kuch galat hua"), card(e.message)]; }
  if ((location.hash.split("/")[1] || "") !== page) return;
  app.replaceChildren(...out.flat(3).filter(Boolean));
}

async function loadMe() {
  const { data } = await db.auth.getSession();
  me = data.session ? await q(db.from("user_profiles").select("*").eq("id", data.session.user.id).single()) : null;
}
window.addEventListener("hashchange", () => { render(); scrollTo(0, 0); });
(async () => {
  if (db) {
    db.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") setTimeout(() => go("#/reset"), 0); });
    try { await loadMe(); } catch (e) { toast(e.message); }
  }
  render();
})();
