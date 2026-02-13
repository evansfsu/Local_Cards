# Provability, Security, and Transparency: Rainbet vs Local Casino Lab

This document compares **Rainbet** (a commercial crypto casino) and this project’s **Local Casino Lab** (a local, research-oriented implementation) in terms of provably fair design, security, vulnerabilities, and transparency. It is intended for research and education only.

---

## 1. Provability Comparison

### 1.1 Shared Core Model

Both systems use the same **commit–reveal** pattern that is standard in provably fair gaming:

| Element | Rainbet (typical) | Local Casino Lab |
|--------|--------------------|------------------|
| **Server seed** | Secret until rotation; only its hash is shown before play | Same: `serverSeedHash = SHA256(serverSeed)` shown to player; plaintext stored server-side |
| **Client seed** | Player-set string, shown to player | Same: player can set client seed; stored per user |
| **Nonce** | Counter, increments per bet | Same: per-user nonce, increments per bet |
| **Algorithm** | Public (e.g. HMAC-SHA256) to combine seeds + nonce | **HMAC-SHA256**(serverSeed, `clientSeed:nonce:gameId:canonicalParams:algoVersion`); digest used as deterministic RNG stream |
| **Reveal** | After “rotate seeds,” previous server seed is revealed | Same: seed rotation (admin or self) returns old server seed; must hash to previously shown commitment |

So at a high level, **both** prove:

- The server committed to a value (hash) before the bet.
- After the round, the server can reveal the value that hashes to that commitment.
- The outcome is **reproducible** from server seed + client seed + nonce + game params using a **public algorithm**.

### 1.2 Differences in Provability

| Aspect | Rainbet | Local Casino Lab |
|--------|---------|------------------|
| **Verification interface** | In-app “Provably Fair” / Verify tab; optional third-party online verifiers (same inputs, same algo) | Built-in **/audit** page and **POST /api/audit/verify**: submit server seed, client seed, nonce, canonical params → get recomputed outcome. Codebase is open so anyone can run the same logic offline. |
| **Algorithm visibility** | Algorithm is public in principle; implementation may be closed or partially documented | **Fully visible**: RNG and game logic are in the repo (`rng.ts`, `canonical.ts`, game modules). Exact HMAC message format and consumption order are auditable. |
| **Canonical params** | Params used in the hash are part of the bet record; verifier uses them | **Canonical JSON** (stable key order, no extra whitespace) for all game params; stored in `paramsJson` and required by verify endpoint. Ensures bit-identical input to the RNG message. |
| **Algorithm versioning** | May or may not be explicit per bet | **algoVersion** stored on every bet and in provably-fair state; verification uses it. Changes to RNG/game logic can bump version so old bets remain verifiable. |
| **Scope of verification** | Per-game verifiers (dice, mines, etc.) | Single **/api/audit/verify** endpoint supports dice, mines, roulette, blackjack; same RNG stream helper for all games. |

**Summary (provability):** Both systems provide **cryptographic commit–reveal** and **reproducible outcomes**. Rainbet relies on public description + in-app/third-party verifiers; the Lab provides the **same model** plus **open-source implementation** and an explicit **canonical params + algoVersion** pipeline, which can make it easier to audit and reimplement offline.

---

## 2. Security Differences

### 2.1 Infrastructure and Operational Security

| Area | Rainbet | Local Casino Lab |
|------|---------|------------------|
| **Environment** | Internet-facing; DDoS, intrusion, and abuse risk; regulated/licensed in some jurisdictions | **Local LAN only** by design; no internet exposure required. Lower external attack surface. |
| **Hosting** | Professional infra; likely WAF, monitoring, incident response | Single machine / lab network; security depends on operator (firewall, access control, updates). |
| **Authentication** | Account security, 2FA, session handling, KYC where required | PIN (or password) hashed (e.g. bcrypt); session cookies. No 2FA; suitable for lab/kiosk. |
| **Data at rest** | Server seed may be encrypted or otherwise protected; DB and backups secured | Server seed stored **plaintext** in SQLite (architecture doc: “plaintext if acceptable for lab”). No encryption at rest in reference setup. |

### 2.2 Seed and RNG Security

| Area | Rainbet | Local Casino Lab |
|------|---------|------------------|
| **Server seed generation** | Typically cryptographically secure (e.g. CSPRNG) | **crypto.randomBytes(32)** (Node.js CSPRNG) for new server seed. |
| **Seed storage** | Often encrypted or in HSM; access controlled | Plaintext in DB; anyone with DB or server access can read seeds (and thus predict future outcomes until rotation). |
| **Who can rotate seeds** | Player (and possibly support) | **Admin/Cashier** or the user (self) via **POST /api/admin/seed/rotate**. |
| **RNG stream** | HMAC (or similar) as deterministic stream | Single **HMAC-SHA256** digest extended with **SHA256** when stream is exhausted; **rejection sampling** for integers to avoid modulo bias. |

### 2.3 Ledger and Audit Trail

| Area | Rainbet | Local Casino Lab |
|------|---------|------------------|
| **Balance** | Append-only ledger (credits, debits, wagers, payouts) | **Append-only**: balance = sum of ledger entries; no direct “set balance.” |
| **Tamper evidence** | May use hash chains or external audit logs | **Hash chain**: each ledger entry has `prevHash` and `hash = SHA256(prevHash || canonical(entry))`. Order and content of ledger are tamper-evident. |
| **Bet record** | Stored with seeds, params, result | Stored with **paramsJson**, **resultJson**, **serverSeedHash**, **clientSeed**, **nonce**, **algoVersion**. Sufficient for verification after server seed reveal. |

---

## 3. Vulnerabilities and Limitations

### 3.1 Shared Limitations (Provably Fair in General)

These apply to **both** “standard” provably fair designs (including Rainbet and this Lab):

- **Seed pre-selection:** The server chooses the server seed. In theory it could pre-select seeds that favor the house over many rounds. Commit–reveal only proves the seed was not changed *after* the bet; it does not prove the seed was chosen fairly (e.g. at random) before play. Stronger designs use external randomness (e.g. beacons, Merkle trees of pre-committed seeds) to limit pre-selection.
- **Payout table / RTP:** Provability usually proves “this outcome was derived correctly from these inputs.” It does **not** by itself prove that the **payout table** or **RTP** matches what is advertised. A site could use correct RNG but apply different multipliers or rules. Independent audits and published RTP/scripts address this.
- **Timing:** Standard provability does not prove *when* the server seed was chosen relative to the bet (e.g. before vs after seeing the stake). Time-stamping or commit schemes with timing guarantees would be needed for that.

So: **both** systems prove **reproducibility and commitment**, not **fairness of seed choice** or **correctness of payout tables** by cryptography alone.

### 3.2 Rainbet-Specific Considerations

- **Closed implementation:** If the exact algorithm or message format is not fully public, players depend on Rainbet’s (or a third-party) verifier. Bugs or undocumented behavior could affect trust.
- **Online attack surface:** Phishing, account takeover, session hijacking, and server compromise are realistic threats; security depends on Rainbet’s operational and security practices.
- **Regulatory and legal:** Licensing and jurisdiction affect accountability and recourse; not applicable to the Lab.

### 3.3 Local Casino Lab–Specific Considerations

- **Physical and logical access:** Server and DB are under full control of the lab. Anyone with file or DB access can read server seeds, alter data, or change code. No separation of duties or HSM.
- **No independent audit:** There is no third-party certification or RNG audit; trust is based on reading the open-source code and running verification yourself.
- **Plaintext server seed:** Stored in SQLite; if the DB is copied or the machine is compromised, all past and future outcomes for that seed are known until rotation.
- **Single process:** One Node process serves API and UIs; a crash or compromise affects the whole system.
- **Lab scope:** Designed for research/demo, not for real money or regulatory compliance; security measures are minimal by design.

---

## 4. Transparency

| Dimension | Rainbet | Local Casino Lab |
|-----------|---------|------------------|
| **Algorithm** | Described publicly; implementation may be proprietary | **Fully open source**: RNG construction, canonical JSON, and game logic are in the repo and can be audited line-by-line. |
| **Verification** | In-app + optional third-party tools; players must trust the verifier or reimplement from documentation | **Server-side verify endpoint** returns recomputed outcome; anyone can reimplement the same logic from the code and verify **offline** (e.g. own script) without trusting the server’s verifier. |
| **RTP / payout rules** | Often published and sometimes audited; varies by game and jurisdiction | **Payout logic is in the code** (multipliers, win conditions, deck order); no separate “RTP document,” but behavior is fully inspectable. |
| **Ledger and bets** | Players see their own history and verification data | **/audit** shows recent bets and verification data; full ledger and bets are in the DB and can be exported or inspected if you have access. |
| **Seed lifecycle** | Rotate → reveal previous seed; hash must match | Same; rotation and reveal are implemented and visible in **admin** and **audit** flows. |

**Summary (transparency):** Rainbet’s transparency depends on public descriptions and (possibly) third-party or in-house verifiers. The Lab offers **stronger code-level transparency**: the entire provably fair pipeline (RNG, canonical params, algoVersion, verification API) is open and can be checked and reimplemented independently.

---

## 5. Summary Table

| Criteria | Rainbet | Local Casino Lab |
|----------|---------|------------------|
| **Commit–reveal (hash before, reveal after)** | Yes | Yes |
| **Reproducible outcome from seeds + nonce + params** | Yes | Yes |
| **Public algorithm (HMAC-SHA256–style)** | Yes (in principle) | Yes (in code) |
| **Canonical params + algoVersion** | Varies | Yes, explicit |
| **Independent / offline verification possible** | Via third-party or reimplementation from docs | Yes, from open source + verify API |
| **Ledger / audit trail** | Yes | Yes + hash chain |
| **Seed pre-selection risk** | Yes (inherent to model) | Yes (same) |
| **Payout table / RTP provability** | Typically by audit, not by crypto alone | By code inspection only |
| **Operational security** | Professional, regulated | Lab-grade; local only |
| **Transparency of implementation** | Partial (docs + verifiers) | Full (open source) |

---

## 6. Conclusion

- **Provability:** Rainbet and the Local Casino Lab both use the same **commit–reveal, reproducible-outcome** model. The Lab’s implementation is **fully visible** and adds **canonical params** and **algoVersion**, which can make verification and auditing easier.
- **Security:** Rainbet faces **internet and regulatory** risks but typically has stronger **infrastructure and operational** security. The Lab is **local-only** with **weaker** operational controls (single machine, plaintext seeds, no HSM or third-party audit).
- **Vulnerabilities:** **Both** are subject to **seed pre-selection** and **non-proven payout tables**; the Lab additionally has **physical/logical access** and **plaintext seed** risks appropriate to a research setup.
- **Transparency:** The Lab provides **higher implementation transparency** (open source, single verify API, inspectable RTP and ledger); Rainbet provides **business-level** transparency (terms, RTP, audits) where offered.

This analysis is for **educational and research** use only and is not an endorsement or audit of Rainbet or any other service.
