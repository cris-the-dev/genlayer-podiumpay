# Milestone: PodiumPay v2 — shared places for ties, sponsored prize money, withdrawals, on Bradbury Phase 3

Base version: [`v1.0.0`](https://github.com/cris-the-dev/genlayer-podiumpay/tree/v1.0.0).
Full diff: https://github.com/cris-the-dev/genlayer-podiumpay/compare/v1.0.0...v2.0.0

## Summary

v1 paid a tournament's entry fees by the split once validators read the
official results page. Three things real club tournaments do were missing:

- **Ties.** Many clubs do not break ties; players on equal points share the
  place. v1 read an unbroken tie as "not final", so the money stayed locked
  until the deadline and went back as refunds. v2 reads the order as groups of
  tied players: a tied group shares the prizes of the places it covers equally
  (two tied for 2nd in 50/30/20 get 25% each). Validators must agree on the
  groups, not only on the names.
- **Sponsors.** Prize money often comes from a sponsor, not only from fees.
  Anyone can now add any amount before the start; it joins the pool and is paid
  by the split, or goes back to each sponsor if the tournament ends VOID.
- **Withdrawals.** A player who cannot come can withdraw before the start and
  get the fee back; the name is free again. A withdrawal reads the page first:
  if the standings are already out it resolves the tournament instead, so nobody
  leaves a result they already know.

## What changed

| Area | v1 | v2 |
|---|---|---|
| Reading | ordered list of names; an unbroken tie is not final | list of groups of tied names; groups stop once the prize places are covered |
| Prizes | pool × place share | tied group shares the sum of its places equally; pool includes sponsorships |
| `winners` | list of names | list of places, each a list of tied names |
| Sponsors | none | `sponsor(tournament)` payable before the start (max 20); `reclaim(sponsorship)` when VOID; `get_sponsorships`; `sponsored` on the tournament |
| Players | register only | + `withdraw(entry)` before the start, reading the page first; status `WITHDRAWN` |
| Payout kinds | prize, refund, returned | + `withdrawn`, `sponsor` |
| App | podium of three names | tied names share a podium step; Sponsor form, Withdraw button on your own entry, Give back on a VOID tournament's sponsorships |
| Tests | 40 direct | 53 direct (+13 for ties, groups, sponsors, withdrawals) |
| E2E | v1 script | v2 script: withdrawal, sponsorship, a real 2nd= tie page published mid-run, VOID with a sponsorship given back, every payout settled |

## Why ties are groups, not a tie-break

The contract cannot break a tie the organizer did not break: any rule it picks
(alphabetical, registration order) pays someone the page does not rank higher.
So the reading carries the tie itself, validators compare the groups, and the
money follows the places the group occupies.

## Evidence

See the [Bradbury evidence](README.md#bradbury-evidence) table.
