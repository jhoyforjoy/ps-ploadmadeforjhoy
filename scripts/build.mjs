// Builds dist/payloads.json + dist/icons.json for PS5 Payload Manager.
//
// For every project in projects.json this looks at ALL of its GitHub releases
// (stable, beta, alpha, nightly, experimental...) and indexes ONLY the most
// recently published one. Links point straight to the original GitHub release;
// nothing is re-hosted.
//
// Usage: node scripts/build.mjs   (set GITHUB_TOKEN to avoid the 60 req/h limit)
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import sharp from "sharp";

const headers = { Accept: "application/vnd.github+json", "User-Agent": "ps-ploadmadeforjhoy" };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function gh(path) {
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

// Payload Manager's custom-source parser only accepts .elf and .bin files.
const PAYLOAD = /\.(elf|bin)$/i;
const MAX_DOWNLOAD = 512 * 1024 * 1024; // Payload Manager rejects larger downloads
const glob = g => new RegExp("^" + g.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$", "i");

// Pick the payload file from a release. projects.json "asset" (glob or list of globs)
// selects the file when a release ships more than one; otherwise the only .elf/.bin is used.
function pickAsset(repo, project, release) {
  const assets = release.assets ?? [];
  if (project.asset) {
    const matches = assets.filter(a => [project.asset].flat().some(g => glob(g).test(a.name)));
    if (matches.length !== 1) {
      throw new Error(
        `${repo} ${release.tag_name}: asset ${JSON.stringify(project.asset)} matched ${matches.length} files` +
        ` (${matches.map(a => a.name).join(", ") || "none"}). Fix "asset" in projects.json.`
      );
    }
    return matches[0];
  }
  const files = assets.filter(a => PAYLOAD.test(a.name));
  if (files.length !== 1) {
    throw new Error(`${repo} ${release.tag_name}: ${files.length} .elf/.bin assets found; set "asset" in projects.json.`);
  }
  return files[0];
}

// beta / alpha / nightly / experimental / rc / pre-release label, else "stable".
const channelLabel = r => {
  const text = `${r.tag_name} ${r.name ?? ""}`;
  return text.match(/alpha|beta|nightly|experimental|pre-release|rc/i)?.[0].toLowerCase() ?? "stable";
};

// Icons, same format the manager uses: icons.json maps sha256(data URI) -> data URI and
// each payload carries "icon_key". Icons are PNG/JPEG of at most 128px and under 12 KB.
const MAX_ICON = 12000;
const PLK = "https://itsplk.github.io/ps5-payloads-mirror/";
const ICON_FILE = /(^|\/)(icon0|icon|logo)\.(png|jpe?g|svg)$/i;
const icons = {};

async function toDataUri(url) {
  const r = await fetch(url, { headers: { "User-Agent": headers["User-Agent"] } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const img = sharp(Buffer.from(await r.arrayBuffer()), { density: 300 }); // density: sharp SVG raster
  const opaque = (await img.stats()).isOpaque;
  for (const size of [128, 96, 64, 48]) {
    const base = img.clone().resize(size, size, { fit: "inside", withoutEnlargement: true });
    const tries = [base.clone().png({ compressionLevel: 9 }), base.clone().png({ palette: true, colors: 128 })];
    if (opaque) tries.push(...[85, 75, 65].map(q => base.clone().flatten().jpeg({ quality: q })));
    for (const t of tries) {
      const { data, info } = await t.toBuffer({ resolveWithObject: true });
      const uri = `data:image/${info.format};base64,${data.toString("base64")}`;
      if (uri.length <= MAX_ICON) return uri;
    }
  }
  throw new Error(`${url}: can't fit in ${MAX_ICON} chars`);
}

// Shallowest icon0/icon/logo image in the repo's default branch.
async function repoIconUrl(repo) {
  const tree = await gh(`/repos/${repo}/git/trees/HEAD?recursive=1`);
  const hit = tree?.tree?.filter(f => f.type === "blob" && ICON_FILE.test(f.path))
    .sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.path.length - b.path.length)[0];
  return hit && `https://raw.githubusercontent.com/${repo}/HEAD/${hit.path.split("/").map(encodeURIComponent).join("/")}`;
}

// itsPLK's hand-picked icon for the same repo first, then projects.json "icon", an image
// in the repo, owner avatar.
const [plkList, plkIcons] = await Promise.all(["payloads_v2.json", "icons.json"]
  .map(f => fetch(PLK + f).then(r => r.ok ? r.json() : null).catch(() => null)));
const plkIcon = {};
for (const p of plkList?.payloads ?? []) {
  const data = plkIcons?.icons?.[p.icon_key];
  if (data) plkIcon[p.source.toLowerCase().replace(/\/releases\/?$/, "")] ??= data;
}
async function iconKey(repo, project) {
  let data = !project.icon && plkIcon[`https://github.com/${repo}`.toLowerCase()];
  for (const src of data ? [] : [project.icon, !project.icon && await repoIconUrl(repo), `https://github.com/${repo.split("/")[0]}.png?size=128`]) {
    if (!src) continue;
    try { data = await toDataUri(src); break; } catch (e) { console.warn(`${repo} icon: ${e.message}`); }
  }
  if (!data) return undefined;
  const key = createHash("sha256").update(data).digest("hex");
  icons[key] = data;
  return key;
}

const projects = JSON.parse(await readFile("projects.json", "utf8"));
const payloads = [];
const skipped = [];
const seenIds = new Set();

for (const p of projects) {
  const { id, repo } = p;
  if (!/^[a-z0-9._-]+$/.test(id ?? "")) throw new Error(`invalid id: ${JSON.stringify(id)}`);
  if (seenIds.has(id)) throw new Error(`duplicate id: ${id}`);
  seenIds.add(id);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? "")) throw new Error(`invalid repo: ${JSON.stringify(repo)}`);

  const rawReleases = await gh(`/repos/${repo}/releases?per_page=100`);
  const releases = (rawReleases ?? []).filter(r => !r.draft && r.published_at);
  if (!releases.length) {
    // An upstream repo can be deleted, renamed or left without releases. Keep
    // the source alive with the other projects and report it in the log.
    const reason = rawReleases === null ? "repository not found" : "no published releases";
    console.warn(`${repo}: ${reason} - skipped`);
    skipped.push({ id, repo, reason });
    continue;
  }
  // Latest = most recently published release, regardless of channel (stable/beta/alpha/...).
  releases.sort((a, b) => new Date(b.published_at) - new Date(a.published_at));
  const rel = releases[0];

  const asset = pickAsset(repo, p, rel);
  if (!PAYLOAD.test(asset.name)) {
    throw new Error(`${repo} ${rel.tag_name}: ${asset.name} is not .elf/.bin (Payload Manager rejects it)`);
  }
  if (asset.size > MAX_DOWNLOAD) {
    throw new Error(`${repo} ${rel.tag_name}: ${asset.name} is larger than the 512 MiB manager limit`);
  }

  const ext = asset.name.match(PAYLOAD)[0].toLowerCase();
  const tag = rel.tag_name.replace(/[^\w.-]/g, "");
  const label = channelLabel(rel);
  const version = rel.tag_name;
  const checksum = asset.digest?.replace(/^sha256:/, "");
  const payload = {
    id,
    name: `${p.name ?? repo.split("/")[1]} (${label})`,
    filename: `${id}_${tag}${ext}`,
    url: asset.browser_download_url,
    source: `https://github.com/${repo}/releases`,
    description: p.description ?? "",
    last_update: rel.published_at.slice(0, 10),
    version,
    category: p.category ?? "Uncategorized",
    author: repo.split("/")[0],
    checksum: /^[0-9a-f]{64}$/i.test(checksum ?? "") ? checksum : undefined,
    icon_key: await iconKey(repo, p),
  };
  payloads.push(payload);
  console.log(`${repo} ${version} [${label}] -> ${payload.filename} (${asset.name}, ${(asset.size / 1048576).toFixed(1)} MB)`);
}

// Never publish an empty source, and account for every project as built or skipped.
if (!payloads.length) throw new Error("no payloads found");
if (payloads.length + skipped.length !== projects.length) {
  throw new Error(`only ${payloads.length} built and ${skipped.length} skipped of ${projects.length} projects`);
}
if (skipped.length) {
  console.warn(`Skipped (${skipped.length}): ` + skipped.map(s => `${s.repo} (${s.reason})`).join(", "));
}

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
// Icons first, so the catalog never references a key that isn't published.
// "name" must come before "payloads" (Payload Manager parser requirement).
await writeFile("dist/icons.json", JSON.stringify({ icons }, null, 2) + "\n");
await writeFile("dist/payloads.json", JSON.stringify({
  name: "PS5 Payloads (jhoy)",
  icons_url: "icons.json",
  payloads: payloads.sort((a, b) => a.name.localeCompare(b.name)),
}, null, 2) + "\n");
await writeFile("dist/index.html", `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PS5 Payloads (jhoy)</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;line-height:1.5}code{background:#eee;padding:2px 6px;border-radius:4px;word-break:break-all}</style>
</head>
<body>
<h1>PS5 Payloads (jhoy)</h1>
<p>PS5 Payload Manager source. It updates itself every hour with the latest release of each payload.</p>
<p>In Payload Manager: <strong>Settings &rarr; Manage Sources &rarr; Add Source</strong>:</p>
<p><code>https://jhoyforjoy.github.io/ps-ploadmadeforjhoy/payloads.json</code></p>
<p>${payloads.length} payloads &middot; <a href="payloads.json">payloads.json</a> &middot; <a href="icons.json">icons.json</a></p>
</body></html>
`);
console.log(`${payloads.length} payloads, ${skipped.length} skipped, ${Object.keys(icons).length} icons`);
