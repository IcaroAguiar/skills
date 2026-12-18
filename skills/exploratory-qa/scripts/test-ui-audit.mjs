#!/usr/bin/env node
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { createServer } from "node:http"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "ui_audit.mjs")
const playwrightFrom = process.env.PLAYWRIGHT_FROM || process.cwd()

function hasPlaywright(dir) {
  const req = createRequire(path.join(path.resolve(dir), "package.json"))
  for (const pkg of ["playwright", "@playwright/test"]) {
    try {
      req.resolve(pkg)
      return true
    } catch {
      // try next
    }
  }
  return false
}

const cleanHtml = `<!doctype html>
<html><body style="margin:0;padding:16px;font-family:sans-serif;background:#ffffff;color:#111111;">
  <header style="display:flex;gap:12px;align-items:center;">
    <button style="background:#111111;color:#ffffff;padding:10px 16px;border:0;height:44px;font-size:16px;">Save</button>
  </header>
  <main style="margin-top:16px;">
    <input type="text" value="ok" style="font-size:16px;height:44px;padding:8px;box-sizing:border-box;max-width:100%;" />
  </main>
</body></html>`

const brokenHtml = `<!doctype html>
<html><body style="margin:0;padding:16px;font-family:sans-serif;background:#ffffff;color:#111111;">
  <div style="width:2000px;height:10px;">overflow</div>
  <div style="position:relative;height:60px;">
    <button style="position:absolute;left:0;top:0;width:120px;height:40px;background:#cccccc;color:#dddddd;border:0;font-size:14px;">Low contrast</button>
    <button style="position:absolute;left:20px;top:0;width:120px;height:40px;background:#111111;color:#ffffff;border:0;">Overlap</button>
  </div>
  <input type="text" value="tiny" style="font-size:12px;height:30px;" />
</body></html>`

const badPreset = spawnSync(process.execPath, [script, "--url", "http://127.0.0.1:1", "--preset", "bogus"], { encoding: "utf8" })
assert.equal(badPreset.status, 2, "invalid preset exits 2")
const help = spawnSync(process.execPath, [script, "--help"], { encoding: "utf8" })
assert.equal(help.status, 0, "--help exits 0")
assert.match(help.stdout, /--preset 3up\|full/)

if (!hasPlaywright(playwrightFrom)) {
  console.log("SKIP ui_audit browser contract (playwright not resolvable from PLAYWRIGHT_FROM/cwd)")
  process.exit(0)
}

function runAsync(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => { stdout += chunk })
    child.stderr.on("data", (chunk) => { stderr += chunk })
    child.on("close", (status) => resolve({ status, stdout, stderr }))
  })
}

const server = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
  res.end(req.url === "/broken" ? brokenHtml : cleanHtml)
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
const { port } = server.address()
const scratch = mkdtempSync(path.join(tmpdir(), "ui-audit-test-"))

try {
  const cleanOut = path.join(scratch, "clean.json")
  const cleanCrops = path.join(scratch, "clean-crops")
  const clean = await runAsync([
    script, "--url", `http://127.0.0.1:${port}/clean`, "--preset", "3up", "--crop-dir", cleanCrops, "--out", cleanOut, "--playwright-from", playwrightFrom,
  ])
  assert.equal(clean.status, 0, clean.stdout + clean.stderr)
  const cleanReport = JSON.parse(readFileSync(cleanOut, "utf8"))
  assert.equal(cleanReport.ok, true)
  assert.equal(cleanReport.preset, "3up")
  assert.deepEqual(cleanReport.results.map((r) => r.viewport), ["390x844", "768x1024", "1440x900"])
  assert.deepEqual(cleanReport.summary, { viewports: 3, passed: 3, failed: 0, totalViolations: 0, byKind: {} })
  for (const vp of ["390x844", "768x1024", "1440x900"]) {
    assert.ok(existsSync(path.join(cleanCrops, `full-${vp}.png`)), `missing full-${vp}.png`)
  }

  const brokenOut = path.join(scratch, "broken.json")
  const broken = await runAsync([
    script, "--url", `http://127.0.0.1:${port}/broken`, "--preset", "3up", "--out", brokenOut, "--playwright-from", playwrightFrom,
  ])
  assert.equal(broken.status, 1, broken.stdout + broken.stderr)
  const brokenReport = JSON.parse(readFileSync(brokenOut, "utf8"))
  assert.equal(brokenReport.ok, false)
  assert.equal(brokenReport.summary.failed, 3)
  for (const kind of ["page-overflow", "sibling-overlap", "low-contrast", "mobile-input-font", "mobile-touch-height"]) {
    assert.ok((brokenReport.summary.byKind[kind] ?? 0) > 0, `expected ${kind} in ${JSON.stringify(brokenReport.summary)}`)
  }
  console.log("PASS ui_audit contract (3up clean + broken fixtures)")
} finally {
  server.closeAllConnections?.()
  server.close()
  rmSync(scratch, { recursive: true, force: true })
}
