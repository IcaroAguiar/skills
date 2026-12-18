# Two-layer multi-viewport visual QA

Keep fast UI checks deterministic and escalate to parallel multimodal critics only when the screen warrants visual judgement.

## Layer 1 — Fast deterministic audit (always on UI changes)

Run `ui_audit.mjs` with the 3-viewport preset (`phone 390x844`, `tablet 768x1024`, `laptop 1440x900`) and write screenshots and JSON outside the repository:

```bash
node <skill-dir>/scripts/ui_audit.mjs \
  --url <url> \
  --preset 3up \
  --crop-dir <task-scratch-dir>/ui-audit \
  --out <task-scratch-dir>/ui-audit/report.json
```

Use `--preset full` when checking ultrawide dead space (`2560x1080`, `1920x1080`). Layer 1 finishes in seconds with zero worker overhead and checks page/container overflow, sibling overlap, header wrap/overload, clipped text, WCAG AA contrast, control row alignment, and mobile input ergonomics.

## Layer 2 — Parallel multimodal visual critic (triggered)

Run Layer 2 only for a **new screen**, a **major layout redesign**, or when **Layer 1 reports violations or visual suspicion**:

1. Spawn 3 lightweight multimodal subagents in parallel, one per viewport (`390x844`, `768x1024`, `1440x900`).
2. Give each subagent only its viewport's `full-<vp>.png`, `crop-*-<vp>.png` (and optional `pr-demo-video` mid/end frames), plus the Layer 1 violations for that viewport.
3. Ask each critic to list concrete visual defects only: overlapping controls, clipped text/icons, unreadable contrast, misaligned rows/cards, broken responsive wrapping, stray overlays, or empty/unrendered regions. Every item cites the exact image path and viewport.
4. **Coordinator triage (false-positive filter):** cross-check all 3 critic reports against `report.json` and any user-approved design artifacts (such as Doop or `design-canvas`). Drop:
   - stylistic preferences not backed by a defect or approved design delta;
   - intentional layout choices the user already approved;
   - duplicates across viewports (merge into one finding listing all affected viewports).
5. Fix confirmed defects in the branch and rerun Layer 1 to verify green before pushing.
