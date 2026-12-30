// pr.mjs — the last step of shipping: one pull request from the loop branch to the live branch, for a person to merge.
// Only commits the driver has already pushed are in it; this file pushes nothing and never merges.
import { spawnSync } from "node:child_process";
import { githubRepo } from "./review.mjs";

const MARK = "<!-- product-loop -->";
const sh = (root, cmd, ...a) => { const r = spawnSync(cmd, a, { cwd: root, encoding: "utf8", env: { ...process.env, GH_PROMPT_DISABLED: "1" }, timeout: 60000 }); return { ok: r.status === 0, out: (r.stdout || "").trim(), err: (r.stderr || r.error?.message || "").trim().split("\n").at(-1) }; };
// a remote's address as written in the config; it can carry a token, so only owner/name leaves this function
export const repoOf = (root) => githubRepo(sh(root, "git", "config", "--get", "remote.origin.url").out);
const one = (s, n = 300) => String(s || "").replace(/\s+/g, " ").replace(/@(?=\w)/g, "@\u200b").trim().slice(0, n);   // no accidental mentions

export function body(changes, others, live) {
  const o = [MARK, "Made by the product loop, one checked change at a time. Nothing here is live until you merge it.", ""];
  for (const c of changes) {
    o.push(`### ${one(c.title, 160)} (${c.commit})`, "");
    if (c.claim) o.push(`- **Should now be true:** ${one(c.claim)}`);
    o.push(c.check?.verdict === "PASS" ? `- **Checked by a separate agent:** ${one(c.check.evidence) || "passed"}` : "- **Checked:** no record of the check is on this machine");
    o.push(`- **Not checked:** ${one(c.notVerified) || "not stated"}`); if (c.metric) o.push(`- **Expected effect, not measured yet:** ${one(c.metric)}`); o.push("");
  }
  if (others.length) o.push("### Also on this branch", "", ...others.map((s) => `- ${one(s, 160)}`), "");
  o.push(`Use a merge commit. After a squash or rebase, the loop branch no longer shares its history with \`${live}\`.`);
  return o.join("\n");
}

export function openPr(root, { loop, live, changes }) {
  const repo = repoOf(root); if (!repo) return { ok: false, text: `origin is not on GitHub: open the pull request from ${loop} to ${live} yourself` };
  const f = sh(root, "git", "fetch", "-q", "origin", live, loop); if (!f.ok) return { ok: false, text: `could not read ${live} and ${loop} from origin: ${f.err}` };
  const log = sh(root, "git", "log", "--reverse", "--format=%H %s", `refs/remotes/origin/${live}..refs/remotes/origin/${loop}`).out.split("\n").filter(Boolean);
  const pushed = new Set(log.map((l) => l.slice(0, 40))), has = (c) => [...pushed].some((h) => h.startsWith(c.commit));
  const same = sh(root, "git", "diff", "--quiet", `refs/remotes/origin/${live}`, `refs/remotes/origin/${loop}`).ok;
  const mine = changes.filter(has), made = log.filter((l) => /^\S+ loop\(/.test(l));
  if (same || !made.length) return { ok: true, text: "Nothing to open a pull request for: no pushed change is missing from the live branch." };
  const others = log.filter((l) => !mine.some((c) => l.startsWith(c.commit))).map((l) => l.slice(41));
  const title = made.length === 1 ? one(made[0].slice(41).replace(/^loop\([^)]*\):\s*/, "").replace(/\s+—\s+moves .*$/, ""), 120) : `Product loop: ${made.length} checked changes`;
  const text = body(mine, others, live);
  const found = sh(root, "gh", "pr", "list", "-R", repo, "--head", loop, "--base", live, "--state", "open", "--json", "number,url,body");
  if (!found.ok) return { ok: false, text: `GitHub did not answer (${found.err || "is gh installed and signed in?"}). The changes are on ${loop}; run this again later` };
  let pr; try { pr = JSON.parse(found.out || "[]")[0]; } catch { return { ok: false, text: "GitHub's answer could not be read; run this again later" }; }
  if (pr) {
    if (!pr.body?.startsWith(MARK)) return { ok: true, url: pr.url, text: `Pull request: ${pr.url} (its description was edited by a person and is left alone)` };
    const e = sh(root, "gh", "pr", "edit", String(pr.number), "-R", repo, "--title", title, "--body", text);
    return e.ok ? { ok: true, url: pr.url, text: `Pull request updated: ${pr.url}` } : { ok: false, url: pr.url, text: `could not update ${pr.url}: ${e.err}` };
  }
  const c = sh(root, "gh", "pr", "create", "-R", repo, "--head", loop, "--base", live, "--title", title, "--body", text);
  const url = c.out.split("\n").at(-1);
  return c.ok ? { ok: true, url, text: `Pull request: ${url}` } : { ok: false, text: `could not open the pull request: ${c.err}` };
}
