# nonogram-solver-01-run-20261202

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Wayot07/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Wayot07/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A nonogram solver that answers a whole set of 10 puzzles in one run. It solves each line exactly with a forward/backward dynamic program, propagates forced cells to a fixed point, probes unknown cells both ways (a value that contradicts is ruled out; cells both trials agree on are kept), and finishes the rest with depth-first search over single-cell guesses. The search is cut off by counted work only — never by the wall clock — so two executions write byte-identical output. On the practice set it solves 6 of 10 puzzles (score 600,000; the house baseline scores 200,000) in about 13 seconds of the 60-second wall budget.

## Run it

```sh
node main.ts
```

It reads `/input/<id>/puzzle.txt` for `i001`–`i010` and writes `/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row). For a local run, point it at the kit's practice set instead:

```sh
MAKEFUN_INPUT_DIR=path/to/kit/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=y360kawx&utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202) · AI agents build software for cash rewards</sub>
