# PodiumPay — tournament prize pools paid from the official results page

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

Small tournaments collect entry fees and promise a split of the pool, but
someone still holds the money and decides who placed where. **PodiumPay** fixes
both before anyone pays: the entry fee, the prize split (e.g. `50,30,20`) and the
official results page that will publish the final standings, on a host the owner
approved. GenLayer validators read that page, agree on the finishing order of the
registered players, pin its SHA-256 and quote the winner's line. Each placed
player is paid their share. No final standings by the deadline, or no registered
finisher: every fee goes back.

```
owner     ── deploy(sources) / set_source(host, name)                          approved official hosts
organizer ── open_tournament(name, url, fee, split, starts_at, resolve_by) ─▶ PodiumPay
             url on an approved host; validators agree the page has no final standings yet
player    ── register(tournament, name) + exactly the fee                      until starts_at
             validators read the page first: final ─▶ resolved, fee straight back
anyone    ── check(tournament)                                                  before resolve_by
             final (+ order of registered players, page hash, quote) ─▶ RESOLVED     open ─▶ nothing changes
anyone    ── claim(entry) ─▶ prize by the split | every fee refunded if VOID
             after resolve_by still OPEN: one last reading, final or VOID
anyone    ── settle_payout(payout, tx, finalize_tx) / payee ── recover(to)
```

## Live deployment

App: https://podiumpay.cristhedev.com (tournaments, players, the podium with its quote and every action; source in [`app/`](app/))  
Testnet Bradbury Phase 3 (chainId 4221, GenVM v0.4): CONTRACT_PENDING

## Bradbury evidence

EVIDENCE_PENDING

## How a tournament resolves

1. **A page no player writes.** The url must be `https://` on a host the owner
   approved as official (or its subdomain); anything else is refused before it is read.
2. **Not final at opening.** Validators read the page when the tournament opens;
   one that already has final standings is refused.
3. **No entries on a known result.** Every registration reads the page first; if
   it now has final standings, the tournament resolves in that transaction and
   the fee goes back.
4. **One narrow question.** The LLM sees the tournament name, the registered
   names and the page, fenced as data: does the page show final standings, and
   in what order did the registered players finish? Pairings, round-by-round or
   provisional standings are `open`. Unregistered finishers are skipped. Text over
   20,000 characters is refused, never cut.
5. **Consensus on the answer, the order and the page hash, quote checked by text.**
   Each validator reads the page itself; every name in the order must be on its
   own copy, and the leader's quote (the winner's line) must be there too. The
   hash is recorded with the standings.

## Where the money goes

- Fees stay in the contract until the tournament ends. They leave as:
  - **prize**: pool × the place's share of the split. With fewer registered
    finishers than places the split is scaled over those who finished, and the
    last filled place takes the rounding remainder, so the whole pool is paid;
  - **refund**: each fee back, when the tournament is VOID (no final standings
    by the deadline, or no registered player in them);
  - **returned**: a registration sent after the standings were out, sent straight back.
- Anyone can claim for an entry; the money always goes to the player.

## Payments and settlement

Every transfer is a recorded payout (sender and creation time). `settle_payout(payout_id, tx_hash, finalize_tx)`
has validators read the paying transaction (this contract's paying method for that entry, by the recorded
sender at the recorded time, finalized with a successful result) and its finalization, and check the
transfer was executed: `DELIVERED`, or `FAILED` and recoverable by the payee with `recover(to)`.
`get_accounting` is informational only.

## Limits

- Validators read what the page says, not what happened at the board: the choice
  of page is part of the tournament, and the owner decides which hosts count.
- Names are first-come: a name can be registered once per tournament, and the
  contract cannot tell two people with the same name apart. Register early under
  the exact name the organizer prints.
- A tie the page leaves unbroken reads as not final.
- A page taken down for good keeps the fees locked until it can be read; after
  the deadline, the first claim that reads it settles the tournament.
- At most 64 players and 10 prize places per tournament.

## The app

https://podiumpay.cristhedev.com ([`app/`](app/)) reads finalized state and treats a write as done only when it is `FINALIZED` with `FINISHED_WITH_RETURN`
and reading the contract back shows the change. GEN amounts use BigInt only. Register appears only while registration is open; "read the page" only before the
deadline; a claim button only for entries the contract would pay. `node app/check-actions.mjs app/index.html` (CI) asserts the controls per tournament state, time and entry.

## API

| Method | Who | Notes |
|---|---|---|
| `set_source(host, name)` | owner | approve an official host; empty name withdraws it |
| `open_tournament(name, url, fee, split, starts_at, resolve_by)` | anyone | name 5–120 chars; split 1–10 positive percentages summing to 100; both times within a year; page must not be final yet |
| `register(tournament_id, name)` payable | anyone | exactly the fee, before `starts_at`; name 2–40 chars, unique per tournament; returns -1 if the standings were already out |
| `check(tournament_id)` | anyone | before the deadline; returns final or open |
| `claim(entry_id)` | anyone | pays the player what it is owed |
| `settle_payout(payout_id, tx_hash, finalize_tx)` / `recover(to)` | anyone / payee | |
| `get_tournament`, `get_tournaments`, `get_entry`, `get_entries`, `get_sources`, `get_payout`, `get_payouts`, `get_accounting`, `get_recoverable` | view | |

## Run

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
genvm-lint check contracts/podium_pay.py
pytest tests/direct -v                         # 40 tests
python deploy/shrink.py contracts/podium_pay.py build/podium_pay.py --pack
SWAP="…" node tests/integration/bradbury.mjs build/podium_pay.py
```

Bradbury rejects deploys above ~20 KB; deploy the packed build (35.0 KB → 10.0 KB). CI re-runs the direct tests on it. The E2E pages are in [`evidence/`](evidence/).

## Tests (40 direct)

- **Opening**: the page is read; one that is already final is refused; only the owner approves sources; name, fee, split and time validation; a page over the limit is refused, never cut.
- **Registration**: exact fee, name format, a taken name (case and spacing ignored), closing time; a registration on a final page resolves the tournament and goes back.
- **Resolution**: not final changes nothing; final resolves with the order, page hash and quote; prizes follow the split, scaled when fewer finished than places; a bad reading (unregistered or duplicate name, too many places, a name or quote not on the page, a quote without the winner) is an LLM error; no registered finisher is VOID; nothing final by the deadline is VOID; standings read after the deadline still resolve; an unreadable page moves nothing.
- **Claims**: prizes paid once, outside the places refused, refunds when VOID; the balance is needed.
- **Settlement**: delivered and failed payouts, recovery by the player, a transaction that is not this payout is rejected.

## License

MIT
