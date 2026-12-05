<div align="center">

# ⌗ CircuitVerse

**Build logic. Control worlds. Check it on-chain.**<br/>
**Write rules for a delivery robot · test logic gates · compare the answers with live TapeOut circuits on X Layer.**

### [▶ Try it live: circuitverse-playground.vercel.app](https://circuitverse-playground.vercel.app)

### [🎬 Watch the demo video (2 min)](https://youtu.be/MU0w-2Qvh_4)

Built by **JannieOps** · built for the X Layer TapeOut Accelerate hackathon

![Circuits](https://img.shields.io/badge/circuits-TapeOut%20·%20X%20Layer%20mainnet-5ae3d2)
![Calls](https://img.shields.io/badge/eval()-free%20·%20read--only%20·%20no%20wallet-9c8bff)
![Gates](https://img.shields.io/badge/gates-AND%20·%20OR%20·%20XOR%20·%20NAND%20·%20NOT-1b2f3e)
![Stack](https://img.shields.io/badge/stack-HTML%20·%20CSS%20·%20JS%2C%20no%20build-2b3a46)
![ethers](https://img.shields.io/badge/ethers-v6-4b4f8c)

</div>

[![Watch the CircuitVerse demo on YouTube](https://img.youtube.com/vi/MU0w-2Qvh_4/maxresdefault.jpg)](https://youtu.be/MU0w-2Qvh_4)

<p align="center"><em>Click the image to watch the demo on YouTube.</em></p>

![The CircuitVerse landing page](docs/screenshots/laptop-hero.png)

You write `WHEN … THEN …` rules for **CV-07**, a delivery robot, and run them in
**World 01: Neon District**, a small city with a blocked street, a traffic
signal and a drop point. The simulation runs in your browser. When a run ends,
CircuitVerse sends its key decisions through a **NAND circuit that is live on
TapeOut, X Layer mainnet**, and shows whether the chain agrees. The Logic Gate
Sandbox does the same for single gates: flip the inputs, then check the answer
on-chain.

> **CircuitVerse uses public circuits that other TapeOut builders made.** We did
> not tape out a circuit of our own. Every on-chain call is a free, read-only
> `eval()`: no wallet, no gas, nothing written to the chain.

## Contents

| | |
|---|---|
| [Why we built it](#why-we-built-it) | [TapeOut on X Layer](#tapeout-on-x-layer) |
| [Why learners need this](#why-learners-need-this) | [The experience](#the-experience) |
| [Use cases](#use-cases) | [Run it](#run-it) |
| [How a run works](#how-a-run-works) | [Repository](#repository) |
| [Architecture](#architecture) | [Limits](#limits) |
| | [Credits](#credits) |

---

## Why we built it

Every robot and every smart system runs on logic. But how do you know that logic
is actually right?

| | A typical logic exercise | CircuitVerse |
|---|---|---|
| **How you learn a gate** | A truth table on paper | Toggle inputs and watch the wires and output LED change |
| **What the logic controls** | Nothing you can see | A robot driving through a city |
| **Who says the answer is right** | The simulator itself | The simulator, then a public circuit on X Layer that anyone can query |
| **What you need to start** | An install or an account | A browser. No wallet, no sign-in |
| **What it costs to check on-chain** | Not applicable | Nothing: `eval()` is a read-only view call |
| **If the network is down** | Not applicable | The local result still stands; the check can be retried |

One part is still local: the robot world itself. See [Limits](#limits).

## Why learners need this

Digital logic is usually taught away from anything it controls, and a simulator
that grades itself gives you no outside reference.

| Problem today | With CircuitVerse |
|---|---|
| Truth tables feel abstract | Each gate drives wires that light up and an LED that glows on 1 |
| Control rules are hard to picture | Rules move CV-07 along a route; a wrong rule stops it and says why |
| A simulator's answer is just its word | Decisions are re-checked by a public TapeOut circuit on X Layer mainnet |
| On-chain tools need a wallet first | Checks are read-only calls; there is nothing to install or sign |
| You can't see how a big circuit looks | A card reads Chess Arena's 4,130-gate MoveCheck circuit straight from the chain |
| Runs are hard to compare | Save runs on your device, replay them, and compare the latest two |

## Use cases

| | Use case | In one line |
|---|---|---|
| ∧ | **Students** | Learn AND, OR, XOR, NAND and NOT by toggling inputs and checking each answer on-chain |
| ⊼ | **Teachers** | Run a hands-on class: three missions, a shared starting controller, results students can replay |
| ⌁ | **Robotics beginners** | Test control rules (*Obstacle detected → Reroute*) before touching hardware |
| ◉ | **Debug a controller** | See which sensor event had no matching rule, fix it, run again |
| ⊕ | **Settle a doubt** | Ask the live XOR or NAND circuit yourself and compare with the local answer |
| ⛓ | **TapeOut builders** | See how public TapeOut circuits can be reused by an app that never deploys a contract |

## How a run works

| Step | | What happens |
|---|---|---|
| 1 | **Write rules** | Each rule maps a sensor input to an action. The first matching rule wins |
| 2 | **Pick a mission** | *Blocked street*, *Signal sync* or *Long way home* |
| 3 | **Run** | CV-07 drives the route. At each sensor event the local simulator picks the first matching rule |
| 4 | **Decide** | Each decision is one bit: "the sensor fired **AND** the right rule exists". A missing or wrong rule stops the run |
| 5 | **Verify** | Each decision bit goes through the live NAND circuit (2 `eval()` calls per AND). If every bit matches, the result shows **Verified on X Layer ✓** |
| 6 | **Save and replay** | Save the run on this device, replay it later, or copy a text report |

While a run or a check is in progress, the floating island at the top of the page
shows it live (`Running… 3/9`, then `Verifying on X Layer… 2/4`, then
`Verified on X Layer ✓`) and then shrinks back to the section name.

## Architecture

```mermaid
sequenceDiagram
    autonumber
    participant P as Player
    participant A as CircuitVerse app<br/>(browser)
    participant S as Local simulator<br/>(app.js)
    participant R as X Layer RPC<br/>(xlayer.drpc.org, chain 196)
    participant C as TapeOut circuits<br/>(X Layer mainnet)

    P->>A: write rules, pick a mission, Run
    A->>S: rules + scenario
    loop each sensor event
        S->>S: first matching rule
        S-->>A: robot moves, decision bit recorded
    end
    A-->>P: result: completion, score, efficiency
    loop each decision (AND = NOT(NAND(a, b)))
        A->>R: eth_call eval(2, A + 2·B), twice
        R->>C: read NAND circuit 2
        C-->>R: output byte
        R-->>A: bit 0
    end
    alt every bit matches
        A-->>P: Verified on X Layer ✓
    else RPC busy or offline
        A-->>P: friendly error + Retry, the local result stands
    end
    Note over P,C: Sandbox: same path, 1 to 3 calls per gate.<br/>About section: circuitInfo(1) on MoveCheck, read only.
```

| Component | Built with | Role |
|---|---|---|
| `index.html` | Plain HTML | The page: island nav, city map, controller, gate sandbox, missions, arena, about |
| `styles.css` | Plain CSS | Dark and light themes, layout, animations, `prefers-reduced-motion` |
| `app.js` · simulator | Plain JavaScript | Rules engine, missions, scoring, robot animation |
| `app.js` · TapeOut client | ethers v6, loaded on demand from jsDelivr | `eval()` and `circuitInfo()` calls, 15 s timeout, one retry |
| `app.js` · island | Plain JavaScript | Navigation, current section, live activity |
| Storage | `localStorage` | Saved runs, scores and theme, on this device only |
| Hosting | Vercel | Serves the files as they are; no server code |

## TapeOut on X Layer

CircuitVerse calls three public circuits. Two are small gates; one is a
production circuit from another hackathon project, shown for scale.

| Circuit | Processor | Circuit | Size (read on-chain) | Used for |
|---|---|---|---|---|
| **NAND** | [`0x839bdd6fa7a66416a609a735e11de5411b98574e`](https://www.oklink.com/xlayer/address/0x839bdd6fa7a66416a609a735e11de5411b98574e) | #2 | 2 in · 1 out · 3 gates | NAND; AND, OR and NOT built from it; run verification |
| **XOR** | [`0x839bdd6fa7a66416a609a735e11de5411b98574e`](https://www.oklink.com/xlayer/address/0x839bdd6fa7a66416a609a735e11de5411b98574e) | #1 | 2 in · 1 out · 4 gates | XOR |
| **MoveCheck** (Chess Arena) | [`0x35C6EcB626f32663Ad3B11d4312cec17e6b854A6`](https://www.oklink.com/xlayer/address/0x35C6EcB626f32663Ad3B11d4312cec17e6b854A6) | #1 | 277 in · 5 out · 4,130 gates | The "real-world circuit" card. We read its size only and never evaluate it |

**Network:** X Layer mainnet (chain 196) · **RPC:** `https://xlayer.drpc.org`

| Gate in the sandbox | How it runs on TapeOut | `eval()` calls |
|---|---|---|
| NAND | NAND circuit #2 directly | 1 |
| XOR | XOR circuit #1 directly | 1 |
| NOT a | `NAND(a, a)` | 1 |
| AND a, b | `NOT(NAND(a, b))` | 2 |
| OR a, b | `NAND(NOT a, NOT b)` | 3 |

| It checks | It does not check |
|---|---|
| Each gate's output for the inputs you chose | Whether the robot scenario itself is designed correctly |
| Each decision bit of a finished run | The robot's movement or the score |
| That the local engine and the circuit agree | Anything about a circuit we did not call |

**How a check works.** Inputs are packed as TAP-02: bits are LSB first, so a
2-input gate gets **one byte** whose value is `A + 2·B`. The answer is bit 0 of
the first byte `eval()` returns. The call is an `eth_call` to a `view` function,
so it is free, needs no wallet and writes nothing. Because it is a read, the
explorer shows the contract we call, not a transaction for each check.

```js
const provider = new ethers.JsonRpcProvider('https://xlayer.drpc.org', 196, { batchMaxCount: 1, staticNetwork: true });
const circuits = new ethers.Contract(PROCESSOR, ABI, provider);
const out = ethers.getBytes(await circuits.eval(2, Uint8Array.of(a + 2 * b))); // NAND
const bit = out[0] & 1;
```

The free RPC refuses large JSON-RPC batches, so calls go one at a time
(`batchMaxCount: 1`).

**How it was checked** (in a browser against X Layer mainnet, 5 December 2026)

| Check | Result |
|---|---|
| Every input combination of NAND, XOR, AND, OR and NOT | 18 of 18 matched the local engine |
| A full *Blocked street* run | 2 decisions, 4 NAND calls, all matched |
| `circuitInfo` on the three circuits | NAND 3 gates · XOR 4 gates · MoveCheck 277 / 5 / 0 / 4,130 |

Anyone can repeat these calls with `eval(id, inputs)` on the processors above.

## The experience

### On a laptop

| | |
|---|---|
| ![CV-07 driving its route while the island shows Running 2/9](docs/screenshots/laptop-experiment.png) | ![Gate sandbox with Local 1 · TapeOut 1 match and a verified run](docs/screenshots/laptop-tapeout-check.png) |
| **Run.** CV-07 follows the route, with a trail; the island counts checkpoints. | **Check.** `Local: 1 · TapeOut: 1 ✓ match`, and the run shows *Verified on X Layer ✓*. |
| ![The TapeOut panel with NAND, XOR and MoveCheck read live](docs/screenshots/laptop-tapeout-panel.png) | ![The three missions](docs/screenshots/laptop-challenges.png) |
| **TapeOut.** The circuits we call, and MoveCheck's size read from the chain. | **Missions.** Three challenges, from starter to advanced. |
| ![The run archive with a verified run](docs/screenshots/laptop-archive.png) | ![The island open with the navigation](docs/screenshots/laptop-island.png) |
| **Archive.** Saved runs on this device, with an *X LAYER ✓* tag when verified. | **Island.** Hover or tap to open the navigation and theme switch. |

### On a phone

| | | |
|---|---|---|
| ![Home on a phone](docs/screenshots/phone-hero.png) | ![The island open on a phone](docs/screenshots/phone-island.png) | ![The gate sandbox on a phone](docs/screenshots/phone-sandbox.png) |
| **Home.** The Neon District hero. | **Island.** Tap to open, tap outside to close. | **Sandbox.** Toggle inputs, then *Check on TapeOut*. |
| ![A run on a phone](docs/screenshots/phone-run.png) | ![A verified result on a phone](docs/screenshots/phone-verified.png) | ![The TapeOut panel on a phone](docs/screenshots/phone-tapeout-panel.png) |
| **Run.** The robot on the city map. | **Result.** *Verified on X Layer ✓*. | **TapeOut.** MoveCheck's 4,130 gates, read live. |

| Feature | Details |
|---|---|
| **Missions** | *Blocked street*, *Signal sync*, *Long way home* |
| **Controller** | Rules in priority order: 5 sensor inputs, 5 actions, add, remove, restore defaults |
| **Gate sandbox** | AND, OR, XOR, NAND, NOT with a live truth table and an on-chain check |
| **Verification** | Each run's decisions re-checked on the NAND circuit, with a retry if the RPC is busy |
| **Archive** | Up to 30 runs saved on this device; replay, copy a report, compare the latest two |
| **Arena** | Best score and completed runs on this device |
| **Comfort** | Dark and light themes, keyboard-friendly navigation, animations off with reduced motion |
| **Shared leaderboards** | Not built yet |

## Run it

| What | Command |
|---|---|
| Get the code | `git clone https://github.com/<your-username>/CircuitVerse.git` |
| Serve it | `npx serve .` or `python -m http.server 8080`, then open the printed address |
| Without a server | Open `index.html` directly (copying a report needs `localhost` or HTTPS) |
| Deploy | Import the repo on Vercel: framework *Other*, no build command, output `.` |

There is no install step, no build and no environment variable. No keys are
needed, because every on-chain call is a read. The TapeOut checks need an
internet connection to reach the X Layer RPC.

## Repository

| Path | What |
|---|---|
| `index.html` | The page |
| `styles.css` | Themes, layout and animations |
| `app.js` | Simulator, animations, island and TapeOut client |
| `docs/screenshots/` | Laptop and phone screenshots |
| `README.md` | This file |

## Limits

| Limit | Note |
|---|---|
| Local simulation | The robot world runs in your browser. Only decision bits and sandbox gates are checked on-chain |
| Borrowed circuits | NAND, XOR and MoveCheck were taped out by other builders; CircuitVerse has no circuit of its own |
| Narrow verification | A match shows the circuit agrees with our logic for the bits we sent, not that a mission is well designed |
| Rankings per device | Scores and runs live in `localStorage`; clearing site data removes them, and there is no shared leaderboard yet |
| Public RPC | If `xlayer.drpc.org` is slow or rate-limited, checks show an error and a retry |
| One world | Only World 01: Neon District for now |

## Credits

Built by **JannieOps**. Marks of X Layer, TapeOut and OKX belong to their owners.

Circuits: **MoveCheck** was designed and taped out by **witman** for
[Chess Arena](https://github.com/witman01/ChessArena). The **NAND** and **XOR**
circuits on processor
[`0x839b…574e`](https://www.oklink.com/xlayer/address/0x839bdd6fa7a66416a609a735e11de5411b98574e)
belong to the TapeOut builder who taped them out. Thanks to **TapeOut** for
making circuits callable on X Layer.

Contract calls: [ethers.js](https://docs.ethers.org/v6/). Public RPC:
[dRPC](https://drpc.org). Explorer links: [OKLink](https://www.oklink.com/xlayer).
