# Experiments

Index of Atlas experiments that need explicit validation before they become part of the product or publishing workflow.

This is for implementation and QA work. Product ideas that are not committed roadmap items live in the [experiment ideas list](docs/roadmap/EXPERIMENT_IDEAS.md). Every test write-up (pipeline studies, reads that inform a decision, MCP rounds) is listed in the [write-ups index](https://github.com/Transit-Atlas/Atlas-Internal/blob/main/studies/INDEX.md) in the private Transit-Atlas/Atlas-Internal repo (CIV-4855).

## Active experiments

| Experiment | Status | Next gate |
|---|---|---|
| [Offline stop-hub clustering](https://github.com/Transit-Atlas/Atlas-Internal/blob/main/studies/stop-hub-clustering.md) | Local verification passed; map QA pending | Rebuild the stop PMTiles preview and verify the map/search result grouping |

## Validated, not enabled

| Experiment | Status | Next gate |
|---|---|---|
| [Fixed-period edge transition gap](https://github.com/Transit-Atlas/Atlas-Internal/blob/main/studies/fixed-period-edge-transition-gap/README.md) | Passed validation; not enabled. A diagnostic field only; the shipped edge-gap allowance in [FREQUENCY_RULES.md](docs/product/FREQUENCY_RULES.md) (PR #584) covers the same long-first-gap case by another mechanism | Product decision on whether the diagnostic field is still needed |

## Completed or archived

Completed experiments remain linked here with their final decision and evidence. If the active list becomes difficult to scan, create `studies/archive/` in the private Transit-Atlas/Atlas-Internal repo, where the records live (CIV-4855), and move the detailed records there.

No completed experiments are archived yet.

## Experiment record standard

Each detailed record should state:

- the question or product risk being tested;
- the implementation scope and current status;
- the evidence and named test cases;
- the remaining launch gate;
- the final decision and the commit or issue that records it.
