// Gera os cartões SVG do README (estatísticas, linguagens, troféus, atividade e projetos)
// direto da API do GitHub, sem depender de serviços externos na Vercel.
// Uso: GH_TOKEN=... GH_USER=Fernandespilot node scripts/gerar-cards.mjs [pasta-de-saida]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const USER = process.env.GH_USER || "Fernandespilot";
const OUT = process.argv[2] || "dist";
const PINS = (process.env.PINS || "RLC_COM_IA,compiladores-py,CriptografiaRSA,ConcursAI")
  .split(",").map((s) => s.trim()).filter(Boolean);

if (!TOKEN) throw new Error("Defina GH_TOKEN");

// Tema "radical"
const T = { bg: "#141321", title: "#fe428e", text: "#a9fef7", icon: "#f8d847", border: "#e4e2e2", muted: "#7f7a99" };
const FONT = "'Segoe UI', Ubuntu, 'Helvetica Neue', Sans-Serif";

async function gql(query, variables = {}) {
  const r = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${TOKEN}`, "Content-Type": "application/json", "User-Agent": "readme-cards" },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json();
  if (j.errors) throw new Error(JSON.stringify(j.errors));
  return j.data;
}

const esc = (s = "") => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(".0", "") + "k" : String(n));

// ---------- dados ----------
const base = await gql(
  `query($login:String!){ user(login:$login){
    name login createdAt
    followers{ totalCount }
    pullRequests{ totalCount }
    issues{ totalCount }
    contributionsCollection{ contributionYears }
    repositories(ownerAffiliations:OWNER, privacy:PUBLIC, isFork:false, first:100, orderBy:{field:STARGAZERS, direction:DESC}){
      totalCount
      nodes{ name stargazerCount forkCount
        languages(first:10, orderBy:{field:SIZE, direction:DESC}){ edges{ size node{ name color } } } }
    }
  } }`,
  { login: USER }
);
const u = base.user;

let commits = 0;
let contribs = 0;
for (const y of u.contributionsCollection.contributionYears) {
  const d = await gql(
    `query($login:String!,$from:DateTime!,$to:DateTime!){ user(login:$login){ contributionsCollection(from:$from,to:$to){
      totalCommitContributions restrictedContributionsCount contributionCalendar{ totalContributions } } } }`,
    { login: USER, from: `${y}-01-01T00:00:00Z`, to: `${y}-12-31T23:59:59Z` }
  );
  const c = d.user.contributionsCollection;
  commits += c.totalCommitContributions + c.restrictedContributionsCount;
  contribs += c.contributionCalendar.totalContributions;
}

const repos = u.repositories.nodes;
const stars = repos.reduce((a, r) => a + r.stargazerCount, 0);
const forks = repos.reduce((a, r) => a + r.forkCount, 0);
const years = Math.max(1, Math.floor((Date.now() - new Date(u.createdAt)) / (365.25 * 864e5)));

const langMap = new Map();
for (const r of repos)
  for (const e of r.languages.edges) {
    const cur = langMap.get(e.node.name) || { size: 0, color: e.node.color || "#858585" };
    cur.size += e.size;
    langMap.set(e.node.name, cur);
  }
const langs = [...langMap.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 10);

// Atividade: últimos 31 dias
const to = new Date();
const from = new Date(to.getTime() - 30 * 864e5);
const cal = await gql(
  `query($login:String!,$from:DateTime!,$to:DateTime!){ user(login:$login){ contributionsCollection(from:$from,to:$to){
    contributionCalendar{ weeks{ contributionDays{ date contributionCount } } } } } }`,
  { login: USER, from: from.toISOString(), to: to.toISOString() }
);
const days = cal.user.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays).slice(-31);

// ---------- cartões ----------
function frame(w, h, title, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
<style>text{font-family:${FONT}} .t{font:600 18px ${FONT};fill:${T.title}} .l{font:600 14px ${FONT};fill:${T.text}} .s{font:400 12px ${FONT};fill:${T.text}}</style>
<rect x="0.5" y="0.5" rx="4.5" width="${w - 1}" height="${h - 1}" fill="${T.bg}" stroke="${T.border}" stroke-opacity="0"/>
<text x="25" y="35" class="t">${esc(title)}</text>
${body}
</svg>`;
}

function statsCard() {
  const rows = [
    ["Estrelas recebidas", stars],
    ["Commits (total)", commits],
    ["Pull requests", u.pullRequests.totalCount],
    ["Issues", u.issues.totalCount],
    ["Contribuições (total)", contribs],
  ];
  const body = rows
    .map(([k, v], i) => `<g transform="translate(25, ${65 + i * 25})">
  <circle cx="6" cy="-5" r="5" fill="${T.icon}"/>
  <text x="22" y="0" class="l">${k}:</text><text x="230" y="0" class="l" text-anchor="end">${fmt(v)}</text></g>`)
    .join("\n");
  return frame(300, 195, "Estatísticas no GitHub", body);
}

function langsCard() {
  const total = langs.reduce((a, [, v]) => a + v.size, 0) || 1;
  const W = 250;
  let x = 0;
  const bar = langs
    .map(([, v]) => {
      const w = (v.size / total) * W;
      const r = `<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="8" fill="${v.color}"/>`;
      x += w;
      return r;
    })
    .join("");
  const legend = langs
    .map(([name, v], i) => {
      const col = i % 2, row = Math.floor(i / 2);
      return `<g transform="translate(${col * 135}, ${row * 22})"><circle cx="5" cy="6" r="5" fill="${v.color}"/>
  <text x="15" y="10" class="s">${esc(name)} ${((v.size / total) * 100).toFixed(1)}%</text></g>`;
    })
    .join("\n");
  const h = 90 + Math.ceil(langs.length / 2) * 22;
  return frame(300, h, "Linguagens mais usadas", `<g transform="translate(25,55)"><mask id="m"><rect width="${W}" height="8" rx="4" fill="#fff"/></mask><g mask="url(#m)">${bar}</g></g>
<g transform="translate(25,80)">${legend}</g>`);
}

// Troféus (mesma ideia do github-profile-trophy)
const RANKS = ["SSS", "SS", "S", "AAA", "AA", "A", "B", "C"];
const RANK_COLOR = { SSS: "#fe428e", SS: "#fe428e", S: "#f8d847", AAA: "#f8d847", AA: "#a9fef7", A: "#a9fef7", B: "#c0c0c0", C: "#cd7f32" };
function rankOf(v, th) {
  // th: limites crescentes para C, B, A, AA, AAA, S, SS, SSS
  let r = null;
  th.forEach((t, i) => { if (v >= t) r = RANKS[RANKS.length - 1 - i]; });
  return r;
}
function trophiesCard() {
  const list = [
    ["Commits", commits, [1, 10, 100, 200, 500, 1000, 2000, 4000]],
    ["Repositórios", u.repositories.totalCount, [1, 10, 20, 30, 35, 40, 45, 50]],
    ["Estrelas", stars, [1, 10, 30, 50, 100, 200, 700, 2000]],
    ["Seguidores", u.followers.totalCount, [1, 10, 20, 50, 100, 200, 400, 1000]],
    ["Pull requests", u.pullRequests.totalCount, [1, 10, 20, 50, 100, 200, 500, 1000]],
    ["Issues", u.issues.totalCount, [1, 10, 20, 50, 100, 200, 500, 1000]],
    ["Contribuições", contribs, [1, 50, 200, 500, 1000, 2000, 5000, 10000]],
    ["Experiência", years, [1, 2, 3, 4, 5, 7, 10, 15]],
  ];
  const S = 110, G = 4, COLS = 4;
  const cells = list
    .map(([name, v, th], i) => {
      const rank = rankOf(v, th) || "?";
      const color = RANK_COLOR[rank] || T.muted;
      const x = (i % COLS) * (S + G), y = Math.floor(i / COLS) * (S + G);
      return `<g transform="translate(${x},${y})">
  <rect x="0.5" y="0.5" width="${S - 1}" height="${S - 1}" rx="6" fill="${T.bg}" stroke="${T.border}" stroke-opacity="0.15"/>
  <g transform="translate(35,12)" fill="${color}">
    <path d="M6 2h28v8c0 9-6 16-14 16S6 19 6 10z"/>
    <path d="M6 5H1v4c0 5 3 8 7 8M34 5h5v4c0 5-3 8-7 8" fill="none" stroke="${color}" stroke-width="2.5"/>
    <rect x="17" y="25" width="6" height="7"/><rect x="11" y="32" width="18" height="4" rx="1"/>
  </g>
  <text x="${S / 2}" y="68" text-anchor="middle" style="font:700 15px ${FONT};fill:${color}">${rank}</text>
  <text x="${S / 2}" y="86" text-anchor="middle" style="font:600 12px ${FONT};fill:${T.title}">${esc(name)}</text>
  <text x="${S / 2}" y="101" text-anchor="middle" style="font:400 11px ${FONT};fill:${T.text}">${fmt(v)}</text>
</g>`;
    })
    .join("\n");
  const w = COLS * S + (COLS - 1) * G, h = 2 * S + G;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Troféus do GitHub">\n${cells}\n</svg>`;
}

function activityCard() {
  const W = 1000, H = 330, L = 60, R = 30, TOP = 60, B = 60;
  const pw = W - L - R, ph = H - TOP - B;
  const max = Math.max(4, ...days.map((d) => d.contributionCount));
  const step = Math.ceil(max / 4);
  const ymax = step * 4;
  const px = (i) => L + (i / Math.max(1, days.length - 1)) * pw;
  const py = (v) => TOP + ph - (v / ymax) * ph;
  const pts = days.map((d, i) => `${px(i).toFixed(1)},${py(d.contributionCount).toFixed(1)}`);
  const grid = [0, 1, 2, 3, 4]
    .map((k) => `<line x1="${L}" x2="${W - R}" y1="${py(k * step)}" y2="${py(k * step)}" stroke="${T.text}" stroke-opacity="0.12"/>
<text x="${L - 10}" y="${py(k * step) + 4}" text-anchor="end" class="s">${k * step}</text>`)
    .join("\n");
  const xl = days
    .map((d, i) => (i % 3 === 0 || i === days.length - 1)
      ? `<text x="${px(i)}" y="${H - B + 20}" text-anchor="middle" class="s">${d.date.slice(8, 10)}/${d.date.slice(5, 7)}</text>` : "")
    .join("");
  const dots = days.map((d, i) => `<circle cx="${px(i).toFixed(1)}" cy="${py(d.contributionCount).toFixed(1)}" r="3.5" fill="${T.title}"><title>${d.date}: ${d.contributionCount}</title></circle>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de contribuições">
<style>.s{font:400 12px ${FONT};fill:${T.text}}</style>
<rect width="${W}" height="${H}" rx="6" fill="${T.bg}"/>
<text x="${W / 2}" y="35" text-anchor="middle" style="font:600 20px ${FONT};fill:${T.title}">Contribuições de ${esc(u.name || u.login)} nos últimos 31 dias</text>
${grid}
<defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${T.title}" stop-opacity="0.45"/><stop offset="1" stop-color="${T.title}" stop-opacity="0.02"/></linearGradient></defs>
<polygon points="${L},${py(0)} ${pts.join(" ")} ${px(days.length - 1)},${py(0)}" fill="url(#a)"/>
<polyline points="${pts.join(" ")}" fill="none" stroke="${T.icon}" stroke-width="2.5" stroke-linejoin="round"/>
${dots}
${xl}
<text x="${W / 2}" y="${H - 12}" text-anchor="middle" class="s">Dias</text>
<text x="18" y="${TOP + ph / 2}" text-anchor="middle" class="s" transform="rotate(-90 18 ${TOP + ph / 2})">Contribuições</text>
</svg>`;
}

function wrap(text, max = 52, lines = 2) {
  const words = String(text || "Sem descrição").split(/\s+/);
  const out = [""];
  for (const w of words) {
    if ((out[out.length - 1] + " " + w).trim().length > max) {
      if (out.length === lines) { out[lines - 1] = out[lines - 1].replace(/.{0,3}$/, "..."); break; }
      out.push(w);
    } else out[out.length - 1] = (out[out.length - 1] + " " + w).trim();
  }
  return out;
}

async function pinCard(name) {
  const d = await gql(
    `query($o:String!,$n:String!){ repository(owner:$o,name:$n){ name description stargazerCount forkCount primaryLanguage{ name color } } }`,
    { o: USER, n: name }
  );
  const r = d.repository;
  if (!r) return null;
  const desc = wrap(r.description)
    .map((l, i) => `<tspan x="25" dy="${i ? 16 : 0}">${esc(l)}</tspan>`).join("");
  const lang = r.primaryLanguage
    ? `<circle cx="31" cy="-4" r="6" fill="${r.primaryLanguage.color || "#858585"}"/><text x="43" y="0" class="s">${esc(r.primaryLanguage.name)}</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120" viewBox="0 0 400 120" role="img" aria-label="${esc(r.name)}">
<style>.t{font:600 16px ${FONT};fill:${T.title}} .s{font:400 13px ${FONT};fill:${T.text}}</style>
<rect x="0.5" y="0.5" rx="4.5" width="399" height="119" fill="${T.bg}"/>
<g fill="${T.icon}" transform="translate(25,22)"><path d="M2 2.5A2.5 2.5 0 014.5 0h8.75a.75.75 0 01.75.75v12.5a.75.75 0 01-.75.75h-2.5a.75.75 0 110-1.5h1.75v-2h-8a1 1 0 00-.714 1.7.75.75 0 01-1.072 1.05A2.495 2.495 0 012 11.5v-9zm10.5-1V9h-8c-.356 0-.694.074-1 .208V2.5a1 1 0 011-1h8z"/></g>
<text x="48" y="35" class="t">${esc(r.name)}</text>
<text x="25" y="62" class="s">${desc}</text>
<g transform="translate(0,100)">${lang}
  <text x="190" y="0" class="s">★ ${fmt(r.stargazerCount)}</text><text x="250" y="0" class="s">⑂ ${fmt(r.forkCount)}</text></g>
</svg>`;
}

// ---------- saída ----------
mkdirSync(OUT, { recursive: true });
const files = {
  "stats.svg": statsCard(),
  "linguagens.svg": langsCard(),
  "trofeus.svg": trophiesCard(),
  "atividade.svg": activityCard(),
};
for (const p of PINS) {
  const svg = await pinCard(p);
  if (svg) files[`repo-${p}.svg`] = svg;
}
for (const [f, svg] of Object.entries(files)) writeFileSync(join(OUT, f), svg);
console.log(`Gerados ${Object.keys(files).length} cartões em ${OUT}:`, Object.keys(files).join(", "));
console.log({ stars, commits, contribs, repos: u.repositories.totalCount, followers: u.followers.totalCount, years });
