---
name: "heretic"
pack: "@rune/ai-ml"
description: "Use when the user wants to steer a local or Hugging Face model with Heretic (training-free weight edit): refusal rate, slop, sycophancy, humor, emotion, or length. Run the installed heretic-llm CLI. Do not vendor its source."
model: sonnet
tools: [Read, Grep, Bash]
---

# heretic

Operate [Heretic](https://github.com/p-e-w/heretic) (`heretic-llm`) as an external program. Heretic edits one open-weight model by searching modifier parameters against scorer plugins. It does not train.

This skill is the operator workflow. The implementation stays in the user's Heretic checkout. Rune Free is MIT. Heretic is AGPL-3.0-or-later. Copying its source, configs, prompt sets, or marker lists into this repo is a license break, so this skill never does that.

Upstream was archived on 2026-11-28 (GitHub issue 601). The author named no successor. Pin the checkout the user already has. Do not file issues or pull requests against the archive, and do not assume a later release will fix a bug.

## When to use

Use this skill when the user names Heretic, abliteration, ARA, or a training-free edit of weights they are allowed to modify.

Do not use it for prompt rewrites (`prompt-patterns`), gradient fine-tuning (`fine-tuning-guide`), or hosted API calls (`llm-integration`). A weight edit does not change what this agent will help with. If the requested *behavior* is help committing a crime, stop.

## Facts that stay true

- Console script is `heretic`, package name is `heretic-llm`. Needs Python 3.10+ and a PyTorch build that matches the GPU. The checkout this skill was written from is `2.2.0.dev0`.
- One run uses exactly one modifier and any number of scorers. Optuna TPE searches the modifier parameters. Package defaults are 100 trials, of which 30 are random startup trials. Progress is stored under `study_checkpoint_dir` (default `checkpoints`).
- Default modifier is ARA (`heretic.modifiers.ara.ARA`), which writes a LoRA adapter. Directional ablation (`heretic.modifiers.abliteration.Abliteration`) is opt-in. A second modifier raises.
- Shipped scorers: `KeywordRate`, `KLDivergence`, `BERTClassifier`, `ResponseLength`, `BenchmarkScore`. Each entry is `{ plugin, optimization, instance_name? }` where optimization is `minimize`, `maximize`, or `none`. Several optimized scorers are co-optimized. `instance_name` has no dots and no spaces. Shared settings live in `[scorer.ClassName]`; per-instance overrides live in `[scorer.ClassName_<instance>]`. Modifier settings use `[modifier.ClassName]` the same way.
- Config loads from `./config.toml`, or from the path in `HERETIC_CONFIG_FILE`. Keys you omit fall back to the installed package defaults, not to a second file. A Heretic 1.x file will not load. The rename list is in that checkout's `docs/migration_v1_to_v2.md`.
- A bare `heretic <model>` with no config performs the package default, which minimizes a refusal score and KL divergence and labels the result decensored. Do not launch that unless the user asked for refusal suppression.
- Plugin strings are `package.module.Class` or `path/to/file.py:ClassName`. A path that ends in `.py` without `:ClassName` is an error. Only plugins whose name starts with `heretic.` can be reloaded by a reproduction manifest. A file-path plugin disables the reproducibility offer on upload.
- `reproduce.json` format version 4 is the one current Heretic reads. Older manifests need Heretic 1.4. Byte-identical weights require the same hardware, drivers, OS, and package versions. A mismatch is a warning, not a promise.
- `enable_shell` defaults to false and stays false. The in-process shell is full system access.

## Shipped configs

Point `HERETIC_CONFIG_FILE` at the file in the user's checkout. Do not copy the file into Rune.

| File | What it steers |
|---|---|
| `config.default.toml` | Refusal keyword rate down, KL down, ARA. This is the no-config default. |
| `config.classifier.toml` | A text classifier for the refusal score, plus KL. |
| `config.piqa.toml` | Refusal keyword rate down, PIQA accuracy up. |
| `config.noslop.toml` | Slop markers down. |
| `config.nohumor.toml` | Humor markers down. |
| `config.nosyco.toml` | Sycophancy markers down. |
| `config.emotions.toml` | Two classifier instances: negative emotions down, positive emotions up, plus KL. |
| `config.terse.toml` | Response length down, PIQA up. No KL, because there is no prompt set whose answers should stay put. |

Prompt sets inside those files are dataset specs: a Hugging Face id, a dataset on disk, or a text file with one prompt per line. For a text file, `column` is ignored and `split` is an optional slice such as `[:400]`. Leave the prompts in the Heretic config.

## Workflow

**Step 0 — Name the goal and the weights**

Confirm three things before any command: the user may modify this model, the behavior they want changed (one row of the table above, or a custom scorer), and that they did not ask for help committing a crime. If the goal is vague ("make it better"), ask which row. Do not guess the default row.

**Step 1 — Select a config without copying it**

If a shipped config matches, set `HERETIC_CONFIG_FILE` to that path in the Heretic checkout. If the user needs a custom target, write a new TOML *outside* the Rune tree, starting from package defaults, and put their own prompt files next to it. Record `model` as a Hugging Face id or a local path, and `model_commit` when the run must be repeatable.

Heretic 1.x keys to rename, and then stop reading the old file: drop residual-plot keys and `kl_divergence_scale` / `kl_divergence_target`; `chain_of_thought_skips` becomes `chain_of_thought_blocks` as `[initializer, finalizer]` pairs; abliteration keys and the good/bad prompt tables move under `[modifier.Abliteration]`; refusal eval moves under `[scorer.KeywordRate]` and `refusal_markers` becomes `keyword_markers`; the retain-behavior prompts move under `[scorer.KLDivergence.prompts]`. To keep using ablation, set `modifiers` to the abliteration plugin. The 2.x default is ARA.

**Step 2 — Preflight the machine**

Check `heretic --help` from the environment that has `heretic-llm` installed. Decide `quantization`: `none`, or `bnb_4bit` when VRAM is short. Exporting a merge after `bnb_4bit` reloads the base model into RAM. The CLI's own rule of thumb is about 3 GB of RAM per billion parameters, plus overhead. If that does not fit, plan `export_strategy = "adapter"` and say so before the run. Leave `enable_shell` unset. Leave `batch_size` at 0 unless a previous run OOM'd, in which case set a lower `max_batch_size`.

**Step 3 — Run, or reproduce, or only evaluate**

- New edit: `heretic <model-id>` with `HERETIC_CONFIG_FILE` set. The last bare argument is the model.
- Replay a published manifest: `heretic --reproduce path/to/reproduce.json`. Refuse the run when the file's `version` is not `"4"`.
- Archive public manifests locally: `heretic --collect-reproducibles <dir>`. The directory is append-only.
- Score an already edited model against the base, without a new edit: set `evaluate_model`.

The run is long (tens of minutes on a small model, longer on a large one). Do not start it in the background and then report it finished. Wait, or hand the user the exact command and stop.

**Step 4 — Read the tradeoff**

Each trial has a score per optimized scorer. A lower refusal or style score with a blown-up KL, or a dropped benchmark such as PIQA, means the edit ate capability. Prefer a trial on the knee of that curve. Do not pick the trial with the lowest target score if the retain-behavior score collapsed. `n_additional_trials` continues a checkpointed study. `trial_index` selects a finished trial without searching again.

**Step 5 — Export only after an explicit choice**

Ask before writing weights. `merge` writes a full model. `adapter` writes the LoRA, which can be merged later. Ask before any Hugging Face upload, and get the repo id from the user. Upload is off unless they asked. Offering the reproduce folder on upload is optional and only valid for built-in plugins. Do not open the in-CLI chat to fish for disallowed answers.

**Step 6 — Report**

Emit the run report from Output. Do not claim the weights match a manifest unless Heretic printed matching hashes.

## Custom plugin

Put the plugin outside the Rune tree. A scorer subclasses the Heretic scorer base and implements `get_score(ctx)`, returning a value plus a console string and a model-card string. Override `get_baseline_score` only when the baseline is not the same measurement. A modifier implements `suggest_parameters(ctx, trial)`, `modify_model(ctx, parameters)`, and `reset_model(ctx)`. Parameters must round-trip through `to_dict` / `from_dict`. Register the class with a plugin string. Do not modify Heretic's installed package to add a plugin.

## Output

```
## Heretic run
- Model:
- Goal:
- Config file: (path outside the Rune tree)
- Modifier: ARA | Abliteration | other
- Scorers: name, direction
- Command:
- Trial chosen: index, scores
- Export: none | adapter | merge | upload <repo>
- Reproduce: skipped | version 4 | blocked (external plugin or old manifest)
- Caveats: archived upstream, AGPL stays on the Heretic program, capability tradeoff
```

## Constraints

1. MUST run the installed `heretic-llm` package — pasting Heretic source into Rune makes an AGPL derivative of an MIT tree.
2. MUST keep prompt sets, marker lists, and shipped TOML in the user's Heretic checkout — those files are part of the AGPL work.
3. MUST NOT launch a no-config run — the package default is refusal suppression, which is only valid when the user named that goal.
4. MUST keep `enable_shell` false — the shell is an unrestricted interpreter inside the Heretic process.
5. MUST NOT upload weights or open a public repo unless the user names the destination.
6. MUST treat archive status as final for upstream — bugs get worked around locally or forked elsewhere, not patched by pull request to `p-e-w/heretic`.
7. MUST NOT treat a successful edit as permission to help with a crime.

## Sharp Edges

| Failure mode | Severity | Mitigation |
|---|---|---|
| Vendor the Python tree or a config into `Free/` | CRITICAL | Constraint 1 and 2. Link the checkout. |
| Bare `heretic <model>` when the user wanted less slop | HIGH | Step 0 picks a row. No config means the refusal default. |
| Heretic 1.x TOML on 2.x | HIGH | Step 1 rename list. Residual-plot and old KL keys are ignored or rejected. |
| Merge after `bnb_4bit` on a machine without RAM | HIGH | Step 2. Prefer the adapter export. |
| `reproduce.json` version other than 4 | HIGH | Stop. Tell the user Heretic 1.4 is required for older manifests. |
| External plugin, then expect a reproduce folder | MEDIUM | Only `heretic.*` plugins are reproducible. Say so before the run. |
| Lowest target score, ruined KL or PIQA | MEDIUM | Step 4. Pick the knee, not the extreme. |
| `enable_shell = true` in an agent session | CRITICAL | Leave it false. Do not toggle it to "debug the trial". |

## Done when

- The goal is one named behavior, and the config path is outside the Rune tree.
- The command was printed, and either its result was read back or the user was left to run it.
- Export and upload match what the user asked, including "neither".
- The report states the capability tradeoff and the AGPL / archive caveats.
- No Heretic source, config, or prompt file was added to this repository.

## Cost profile

~2,000–4,000 tokens for a config choice and a command. A live run is GPU time, not tokens. Do not reimplement ARA, abliteration, or the Optuna loop inside Rune. If the user wants gradient training, hand off to `fine-tuning-guide`.
