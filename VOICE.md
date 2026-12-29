# Chroniq Brand Voice & Microcopy (`VOICE.md`)

## 1. What Chroniq Is (and Is Not)
- **Is**: A calm, verifiable, local-first browser workstation where files stay on the user's device.
- **Is not**: A cluttered ad-supported tool directory, a hype-driven AI landing page, or a "trust us" privacy promise without proof.

## 2. Voice Characteristics
1. **Plain-English first** — explain outcomes in everyday language on primary surfaces (`Verify Privacy`, `Offline Downloads`, `Private Mode`, `Send to Phone`). Keep technical proofs (`connect-src 'none'`, `OPFS`, `AES-256-GCM`) inside expandable `<details>` sections or power-user drawers.
2. **Evidence over claims** — prefer verifiable statements (*"Run Privacy Test"*, *"Passed — your files cannot leave this browser"*) over vague buzzwords (*"military-grade"*, *"blazing-fast"*, *"revolutionary"*).
3. **Honest about limits** — clearly label opt-in AI packs that need self-hosted weights, hardware-probed WebCodecs limits, and excluded copyleft codecs instead of faking features with weak shims.
4. **Concise and verb-led** — buttons describe the exact action (`Open file`, `Run Privacy Test`, `Export SVG`, `Copy JSON`, `Verify & Decode`).

## 3. Terminology Glossary

| Use this (User-Facing) | Avoid in UI Copy | Notes |
| :--- | :--- | :--- |
| **Private Mode** | `Volatile RAM-Only Mode` (keep technical note in `<details>`) | Refuses storage writes & wipes tracked buffers |
| **Verify Privacy** | `Verify Isolation (Two-Zone CSP)` | Keep `connect-src 'none'` inside `"How does this work?"` |
| **Offline Downloads** | `Tier 2 Pack Manager` | Emphasize zero auto-download & explicit user opt-in |
| **Send to Phone** | `PairDrop WebRTC` | Lead with clickable `Text / Link` QR before `Multi-Frame` |
| **Workflows** | `Recipe AST` (use in Web-CLI drawer only) | Users compose visual workflows; JSON AST is progressive disclosure |
| **On demand** / **Opt-in AI** | `Phase 2` / `Phase 3` / `P3` | Never expose internal build phase names to end users |

## 4. Microcopy Rules
- **Action clarity**: Every significant action should make clear whether files stay local, whether storage is written, and whether an action is reversible.
- **Error messages**: Always state (1) what failed, (2) why (when known), and (3) what the user can do next (e.g., *"Text is 240 bytes; switch to Multi-Frame (WBQ1) for larger payloads."*).
- **Empty states**: Guide directly to the first useful action (e.g., *"Pin any tool inside its header to keep it here."*).
- **Privacy status**: Never show `"Privacy verified"` until the live browser probe actually captures a `SecurityPolicyViolationEvent` (or blocks the request).
