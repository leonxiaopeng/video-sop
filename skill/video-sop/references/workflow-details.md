# Workflow details and failure cases

Read this when a step in `SKILL.md` is ambiguous, or when the user asks why a rule exists.

## Table-video is a separate system

This skill and `table-video` both describe video production, but they are not the same workflow.
Mixing them was the single largest defect in the first attempt.

| This skill | table-video |
| --- | --- |
| `脚本.json` is the source | `state.json` is the source |
| Two gates: outline, script | Many stages with formal approvals |
| No QA table | `06_审片与QA/QA状态表.md` |
| No 制作大段表 | Generated 制作大段表 |
| Node scripts under this skill | `workflow.mjs apply`, revision numbers |

If `00_本期控制/state.json` already exists in the project, **do not extend it and do not delete
it**. Read nothing from it. Mention to the user that it came from table-video and can be removed
once this workflow's artifacts are in place.

## Why the outline is capped at 40 lines

The first attempt produced a 130-line outline with eight open decisions. The user could not see
the plan for the analysis. An outline exists to answer four questions:

1. How many segments?
2. What does each segment accomplish?
3. What single visual motif carries the film?
4. What is missing?

Anything else belongs in the script or the review page.

## Why block-level SRT must stay `未对点`

SRT with three cues over sixty seconds carries no sentence boundaries. Splitting it requires
guessing where one sentence ends. Guessing is allowed for planning, but the result is not evidence.
Marking it `词级对点` claims precision the source cannot support and poisons later QA.

The correct claim is: "The cue starts at 18.49 s; the sentences inside it are estimated."

## Why `draft.mjs` exists

Without a skeleton, the model jumps from outline straight to prose and never produces per-shot
timing. The skeleton forces four things at once:

- Shot IDs exist before prose.
- Every shot has a `vo` slice.
- Timing is continuous.
- Long sentences are split mechanically, not by feel.
- Segment directories exist as soon as `segments` is fixed, so assets and design files have a
  home before anyone starts writing shots.

Editing a skeleton is faster and safer than writing JSON from scratch.

## Why assets get re-homed after the outline

Assets are registered before the outline is agreed, so they all land in `公共/`. Once the segment
table is fixed, the same mapping can place them: edit `归段.json`, rerun `assets.mjs --apply
--assign`, and the file moves into `04_素材/Dxx_*/` while the index `file` and `seg` update
together. Doing this by hand is where index and disk drift apart; the validator then fails with a
location mismatch that looks like a cross-segment bug rather than a bookkeeping one.

## Why the validator blocks cross-segment asset references

Assets are physically stored under `04_素材/<seg>/`. A shot in `D02` referencing `D03`'s asset
means either the shot is in the wrong segment or the asset is misplaced. Both are silent errors
during production. Blocking them at validation keeps segment-level regeneration honest: redoing
`D02` must touch only `D02` directories and `D02` shots.

## Failure case: the five-block fake storyboard

First attempt output:

```
D01 开场          0.0–18.5s   (one shot)
D02 什么是协作    18.5–32.0s  (one shot)
D03 为什么协作    32.0–37.5s  (one shot)
D04 各有所长      37.5–50.0s  (one shot)
D05 一加一大于二  50.0–60.4s  (one shot)
```

That is a section outline, not a shot list. It gives the animator nothing to animate and the user
nothing to review. `draft.mjs` turns the same SRT into 27 shots because it splits on punctuation
and caps each shot at six seconds before the model refines it.

## Failure case: precise-looking timing

The first attempt wrote `00:12.4–00:16.9` for shots derived from a three-cue SRT. Those numbers
look authoritative but came from proportional distribution. The review page then presented them
as if they were measured. Every split shot must stay `未对点` until the user supplies word-level
alignment.

## Failure case: transcript as a report

The first attempt wrote a transcript over 100 lines including silence detection tables, a
13-row disputed-word matrix, and duration anomaly analysis. The useful content was the cue table
and six disputed words. Anything that belongs in the script (`note`) or the review page (silences,
reading speed) should not be duplicated in the transcript.

## Review page reading guide

| Page element | What it tells you |
| --- | --- |
| Shot block width | Real seconds; wide blocks are slow |
| Red shot block | References a `待补` asset |
| Reading bar height | On-screen characters per second |
| Action dot | Whether the shot has a described main change |
| Sound triangle | Where sound events land |
| Asset row highlight | Every shot that uses the asset |
| Risks panel | Machine-computed issues, not user opinions |

## When to stop and ask

Ask only when the answer changes what you write next:

- Segment split changes directory names → ask before applying.
- Frame size changes composition → ask once, early.
- The user's scope differs from what the narration promises → ask before the outline.
- A missing asset blocks a whole segment → ask before the script.

Do not ask about implementation details, visual style specifics, or sound file choices; those are
later stages or the user's own material.
