#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, parseArgs, repoRoot } from "./lib.mjs";

function collectRuns(outputDir) {
  if (!existsSync(outputDir)) return [];
  const runs = [];
  for (const entry of readdirSync(outputDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const runPath = join(outputDir, entry.name, "run.json");
    if (!existsSync(runPath)) continue;
    try {
      const run = JSON.parse(readFileSync(runPath, "utf8"));
      run.reportArtifacts = Object.fromEntries(
        Object.entries(run.artifacts || {}).map(([key, value]) => [key, value ? `${entry.name}/${value}` : null])
      );
      runs.push(run);
    } catch (error) {
      console.warn(`Skipping unreadable run ${entry.name}: ${error.message}`);
    }
  }
  return runs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function reportHtml({ config, runs }) {
  const data = JSON.stringify({ project: config.name, goal: config.goal, generatedAt: new Date().toISOString(), runs })
    .replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${config.name} — Experiment Monitor</title>
    <style>
      :root { color-scheme: light; font-family: Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #20232b; background: #eef1f5; letter-spacing: 0; }
      * { box-sizing: border-box; }
      body { margin: 0; min-width: 980px; }
      button, select { font: inherit; }
      .app { min-height: 100vh; display: grid; grid-template-rows: 58px 1fr; }
      .topbar { display: flex; align-items: center; justify-content: space-between; padding: 0 22px; border-bottom: 1px solid #d5dae2; background: rgba(248, 250, 252, 0.94); }
      .brand { display: flex; align-items: baseline; gap: 10px; }
      .brand strong { font-size: 15px; }
      .brand span, .generated { color: #6f7682; font-size: 12px; }
      .workspace { display: grid; grid-template-columns: 320px minmax(0, 1fr); min-height: 0; }
      .sidebar { border-right: 1px solid #d5dae2; background: #f7f8fa; overflow: auto; }
      .filters { position: sticky; top: 0; z-index: 2; padding: 14px; border-bottom: 1px solid #dfe3e9; background: rgba(247, 248, 250, 0.96); }
      .filters label { display: block; margin-bottom: 6px; color: #656d78; font-size: 11px; font-weight: 650; }
      .filters select { width: 100%; height: 34px; padding: 0 9px; border: 1px solid #cfd5dd; border-radius: 6px; background: white; color: #252a32; }
      .run-list { padding: 8px; }
      .run-row { width: 100%; display: grid; grid-template-columns: 1fr auto; gap: 4px 10px; padding: 11px 10px; border: 0; border-bottom: 1px solid #e3e6eb; background: transparent; color: inherit; text-align: left; cursor: pointer; }
      .run-row:hover { background: #eef1f6; }
      .run-row.is-selected { background: #e7e8fb; box-shadow: inset 3px 0 #5b50d8; }
      .run-id { min-width: 0; overflow: hidden; color: #2d323a; font-size: 12px; font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
      .run-score { font-variant-numeric: tabular-nums; font-size: 12px; font-weight: 720; }
      .run-meta { color: #7a818c; font-size: 11px; }
      .delta { color: #247856; }
      .delta.is-negative { color: #b64a4a; }
      .main { min-width: 0; overflow: auto; }
      .empty { padding: 80px 40px; color: #707783; text-align: center; }
      .detail { padding-bottom: 48px; }
      .detail-header { display: grid; grid-template-columns: 1fr auto; gap: 24px; align-items: start; padding: 24px 28px 18px; border-bottom: 1px solid #d9dde4; background: #fafbfc; }
      .eyebrow { margin-bottom: 5px; color: #6b7280; font-size: 11px; font-weight: 680; text-transform: uppercase; }
      h1 { margin: 0; font-size: 20px; line-height: 1.25; }
      .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
      .chip { padding: 4px 7px; border: 1px solid #d8dce4; border-radius: 5px; background: white; color: #59616d; font-size: 11px; }
      .score-block { min-width: 126px; text-align: right; }
      .score-value { color: #4940bf; font-size: 28px; font-weight: 760; font-variant-numeric: tabular-nums; }
      .status { margin-top: 4px; color: #717986; font-size: 11px; }
      .section { padding: 22px 28px 0; }
      .section-title { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 10px; }
      h2 { margin: 0; font-size: 13px; }
      .section-note { color: #757c87; font-size: 11px; }
      .trend { width: 100%; height: 72px; display: block; border-bottom: 1px solid #dfe3e8; background: linear-gradient(#f8f9fb, #f4f6f8); }
      .images { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border: 1px solid #d5dae2; background: #fff; }
      .image-column + .image-column { border-left: 1px solid #d5dae2; }
      .image-label { padding: 8px 10px; border-bottom: 1px solid #e0e4e9; color: #59616b; font-size: 11px; font-weight: 680; }
      .image-viewport { min-height: 320px; display: grid; place-items: center; padding: 14px; overflow: auto; background: #f2f4f7; }
      .image-viewport img { display: block; max-width: 100%; height: auto; image-rendering: auto; }
      table { width: 100%; border-collapse: collapse; border: 1px solid #d8dde4; background: white; font-size: 12px; }
      th, td { padding: 9px 10px; border-bottom: 1px solid #e2e5ea; text-align: left; vertical-align: top; }
      th { color: #626a75; font-size: 11px; font-weight: 680; }
      td.value { width: 110px; font-variant-numeric: tabular-nums; font-weight: 680; }
      .finding-critical { color: #a62f39; }
      .finding-major { color: #a05f19; }
      .finding-minor { color: #4d5f77; }
      .notes { margin: 0; padding: 0; list-style: none; border-top: 1px solid #dde1e7; }
      .notes li { padding: 10px 0; border-bottom: 1px solid #dde1e7; font-size: 12px; line-height: 1.45; }
      .contract-error { padding: 12px; border: 1px solid #d98888; background: #fff2f2; color: #8a3030; font-size: 12px; }
      .link { color: #4f46c6; text-decoration: none; }
      .link:hover { text-decoration: underline; }
    </style>
  </head>
  <body>
    <div class="app">
      <header class="topbar">
        <div class="brand"><strong>${config.name}</strong><span>Experiment Monitor</span></div>
        <div class="generated" id="generated"></div>
      </header>
      <div class="workspace">
        <aside class="sidebar">
          <div class="filters">
            <label for="stateFilter">State</label>
            <select id="stateFilter"></select>
          </div>
          <div class="run-list" id="runList"></div>
        </aside>
        <main class="main" id="main"></main>
      </div>
    </div>
    <script>
      const DATA = ${data};
      const stateFilter = document.getElementById("stateFilter");
      const runList = document.getElementById("runList");
      const main = document.getElementById("main");
      let selectedId = new URLSearchParams(location.search).get("run") || DATA.runs.at(-1)?.id || null;

      const esc = (value) => String(value ?? "").replace(/[&<>\"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\\\"": "&quot;" }[char]));
      const percent = (value) => value == null ? "n/a" : (value * 100).toFixed(2) + "%";
      const dateLabel = (value) => new Date(value).toLocaleString();
      document.getElementById("generated").textContent = "Generated " + dateLabel(DATA.generatedAt) + " · manual refresh";

      const stateIds = [...new Set(DATA.runs.map((run) => run.state.id))].sort();
      stateFilter.innerHTML = '<option value="all">All states</option>' + stateIds.map((id) => '<option value="' + esc(id) + '">' + esc(id) + '</option>').join("");

      function runsForState(stateId) {
        return DATA.runs.filter((run) => run.state.id === stateId);
      }

      function deltaFor(run) {
        const siblings = runsForState(run.state.id);
        const index = siblings.findIndex((candidate) => candidate.id === run.id);
        if (index <= 0 || run.score == null || siblings[index - 1].score == null) return null;
        return run.score - siblings[index - 1].score;
      }

      function renderList() {
        const filter = stateFilter.value;
        const visible = DATA.runs.filter((run) => filter === "all" || run.state.id === filter).reverse();
        if (visible.length && !visible.some((run) => run.id === selectedId)) selectedId = visible[0].id;
        runList.innerHTML = visible.map((run) => {
          const delta = deltaFor(run);
          const deltaText = delta == null ? "" : (delta >= 0 ? "+" : "") + (delta * 100).toFixed(2) + " pts";
          return '<button class="run-row ' + (run.id === selectedId ? 'is-selected' : '') + '" data-run="' + esc(run.id) + '">' +
            '<span class="run-id">' + esc(run.state.id) + '</span>' +
            '<span class="run-score">' + percent(run.score) + '</span>' +
            '<span class="run-meta">' + esc(run.label || dateLabel(run.createdAt)) + '</span>' +
            '<span class="run-meta delta ' + (delta != null && delta < 0 ? 'is-negative' : '') + '">' + esc(deltaText) + '</span>' +
          '</button>';
        }).join("");
        for (const button of runList.querySelectorAll("[data-run]")) {
          button.addEventListener("click", () => {
            selectedId = button.dataset.run;
            history.replaceState(null, "", "?run=" + encodeURIComponent(selectedId));
            renderList();
            renderDetail();
          });
        }
      }

      function trendSvg(run) {
        const points = runsForState(run.state.id).filter((item) => item.score != null);
        if (points.length < 2) return '<div class="section-note">Run this state again to see a score trend.</div>';
        const width = 900;
        const height = 72;
        const path = points.map((item, index) => {
          const x = 12 + index * (width - 24) / Math.max(1, points.length - 1);
          const y = height - 10 - item.score * (height - 20);
          return (index ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
        }).join(" ");
        const goalY = height - 10 - DATA.goal * (height - 20);
        return '<svg class="trend" viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" aria-label="Score history">' +
          '<line x1="0" y1="' + goalY + '" x2="' + width + '" y2="' + goalY + '" stroke="#9b94d8" stroke-dasharray="5 5" />' +
          '<path d="' + path + '" fill="none" stroke="#5046c7" stroke-width="2" vector-effect="non-scaling-stroke" />' +
        '</svg>';
      }

      function metricRows(run) {
        const metrics = run.metrics;
        if (!metrics) return "";
        return [
          ["Aggregate", metrics.score, "Weighted ranking signal; not a certification."],
          ["Dimensions", metrics.dimensions.score, metrics.contract.valid ? "Exact capture dimensions." : metrics.contract.reason],
          ["Pixel", metrics.pixel.score, (metrics.pixel.mismatchRatio * 100).toFixed(2) + "% mismatched pixels."],
          ["SSIM", metrics.structural.ssim, "Structural similarity."],
          ["Edges", metrics.edge.score, (metrics.edge.mismatchRatio * 100).toFixed(2) + "% edge mismatch."],
          ["Material field", metrics.material.score, "Low-frequency mean color-field delta " + metrics.material.meanDelta.toFixed(2) + "."]
        ].map(([label, value, note]) => '<tr><td>' + esc(label) + '</td><td class="value">' + percent(value) + '</td><td>' + esc(note) + '</td></tr>').join("");
      }

      function renderDetail() {
        const run = DATA.runs.find((candidate) => candidate.id === selectedId);
        if (!run) {
          main.innerHTML = '<div class="empty">No experiments yet. Run <code>npm run experiment -- --state &lt;id&gt;</code>.</div>';
          return;
        }
        const findings = run.vision?.findings || [];
        const methodology = run.vision?.methodologyNotes || [];
        const images = [
          ["Native", run.reportArtifacts.native],
          ["HTML", run.reportArtifacts.html],
          ["Diff", run.reportArtifacts.diff]
        ];
        main.innerHTML = '<article class="detail">' +
          '<header class="detail-header"><div><div class="eyebrow">' + esc(run.state.family + ' · ' + run.state.level) + '</div><h1>' + esc(run.state.id) + '</h1>' +
          '<div class="chips"><span class="chip">' + esc(run.state.theme) + '</span><span class="chip">' + esc(run.state.interaction) + '</span><span class="chip">' + esc(run.state.backdrop) + '</span><span class="chip">' + esc(run.label || 'unlabeled') + '</span></div></div>' +
          '<div class="score-block"><div class="score-value">' + percent(run.score) + '</div><div class="status">' + esc(run.status) + ' · ' + esc(dateLabel(run.createdAt)) + '</div></div></header>' +
          '<section class="section"><div class="section-title"><h2>Score history</h2><span class="section-note">Goal ' + percent(run.goal) + '</span></div>' + trendSvg(run) + '</section>' +
          (!run.metrics?.contract?.valid ? '<section class="section"><div class="contract-error">' + esc(run.metrics?.contract?.reason || run.error) + '</div></section>' : '') +
          '<section class="section"><div class="section-title"><h2>Visual comparison</h2><span class="section-note">Open an image for full resolution</span></div><div class="images">' + images.map(([label, path]) => '<div class="image-column"><div class="image-label">' + label + '</div><a class="image-viewport" href="' + esc(path || '#') + '" target="_blank"><img src="' + esc(path || '') + '" alt="' + label + ' screenshot" /></a></div>').join("") + '</div></section>' +
          '<section class="section"><div class="section-title"><h2>Deterministic dimensions</h2><span class="section-note">Separate signals stay visible</span></div><table><thead><tr><th>Dimension</th><th>Score</th><th>Diagnostic</th></tr></thead><tbody>' + metricRows(run) + '</tbody></table></section>' +
          '<section class="section"><div class="section-title"><h2>Vision review</h2><span class="section-note">' + esc(run.vision?.provider || run.vision?.status || 'not run') + '</span></div>' +
          (findings.length ? '<table><thead><tr><th>Severity</th><th>Dimension</th><th>Visible delta</th><th>Suggested fix</th></tr></thead><tbody>' + findings.map((finding) => '<tr><td class="finding-' + esc(finding.severity) + '">' + esc(finding.severity) + '</td><td>' + esc(finding.dimension) + '<br /><small>' + esc(finding.location) + '</small></td><td>' + esc(finding.description) + '</td><td>' + esc(finding.suggestedFix) + '</td></tr>').join("") + '</tbody></table>' : '<div class="section-note">' + esc(run.vision?.summary || run.vision?.reason || 'No vision findings.') + '</div>') + '</section>' +
          '<section class="section"><div class="section-title"><h2>Methodology review</h2><span class="section-note">Reference, crop, state, and evaluator health</span></div>' +
          (methodology.length ? '<ul class="notes">' + methodology.map((note) => '<li>' + esc(note) + '</li>').join("") + '</ul>' : '<div class="section-note">No methodology concerns recorded.</div>') + '</section>' +
          '<section class="section"><a class="link" href="' + esc(run.reportArtifacts.review || '#') + '" target="_blank">Open agent review prompt</a></section>' +
        '</article>';
      }

      stateFilter.addEventListener("change", () => { renderList(); renderDetail(); });
      renderList();
      renderDetail();
    </script>
  </body>
</html>`;
}

export async function buildReport({ config, outputDir }) {
  const runs = collectRuns(outputDir);
  const outputPath = join(outputDir, "index.html");
  writeFileSync(outputPath, reportHtml({ config, runs }));
  return outputPath;
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) {
  const args = parseArgs();
  const { config } = loadConfig(args.config || "ui-research.config.json");
  const outputDir = resolve(repoRoot, config.outputDir || "runs");
  const outputPath = await buildReport({ config, outputDir });
  console.log(`Report: ${outputPath}`);
}

