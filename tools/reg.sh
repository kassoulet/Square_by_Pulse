#!/bin/bash
# Regression run of every scene from its entry state (tools/port_test.mjs against tools/oracle_gold.mjs goldens, made on first use into G) + the unit oracle.
cd "$(dirname "$0")/.."
G=${G:-$HOME/tmp/claude/pls_sqrf-agent}
run() { # scene asset N [pos]
  [ -f $G/g_$2/dac.json ] || node tools/oracle_gold.mjs re/rc/assets/$2.bin.gz $G/g_$2 $3 > /dev/null
  if [ -n "$4" ]; then POS=gold node tools/port_test.mjs $1 $G/g_$2/entry $G/g_$2 $3 | tail -1; else node tools/port_test.mjs $1 $G/g_$2/entry $G/g_$2 $3 | tail -1; fi
}
run greets rc28f 3000 &
run embers rc33b 3000 &
# brain:BrainFirst rc32a: not run since session 33 (rc32a entered with the stack 4 bytes lower; the port uses the full run's up vector, checked by seektest)
run brain:BrainSecond rc32b 3000 &
wait
run people rc390 1404 &
run cubes rc2f4 400 &
run dune rc338 400 gold &
run wire rc2ed 700 gold &
wait
run plasma rc29 700 &
run molecules rc1fa 400 gold &
run planet rc305 1000 gold &
wait
U=$(node tools/unit_oracle.mjs) || echo "unit_oracle: failed (exit $?)"; echo "$U" | grep -c "^ok"; echo "$U" | grep -v "^ok"   # alone, for memory
run bulbs rc366 1000 gold
run canyon rc243 3000
run zebou rc31f 3000
run tunnel rc34 3000
