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
Testnet Bradbury Phase 3 (chainId 4221, GenVM v0.4): [0x00fE8954b14F07F0AfDeBCCDc5D4F4d5d7C5f9f8](https://explorer-bradbury.genlayer.com/address/0x00fE8954b14F07F0AfDeBCCDc5D4F4d5d7C5f9f8)

## Bradbury evidence

Run by [`tests/integration/bradbury.mjs`](tests/integration/bradbury.mjs) on Bradbury Phase 3 (all checks passed). Contract `0x00fE8954b14F07F0AfDeBCCDc5D4F4d5d7C5f9f8` (deploy [`0x432ce1f1…`](https://explorer-bradbury.genlayer.com/tx/0x432ce1f1d9ebdc09ede18820e2665417d24bebf11d26bb729bcdbb78e24e81e4)), code `build/podium_pay.py` (sha256 `a218f4d9…`), deployed with one approved official host: `podiumpay.cristhedev.com` (the demo Millbrook Chess Club and County Chess League pages in [`evidence/`](evidence/)). Three accounts open tournaments, register and claim; the entry fee is 0.0001 GEN. The run's tournaments are **#0** (league, short deadline), **#1** (December rapid, 50/30/20) and **#2** (December blitz, 60/40). #1 and #2 are read against [`rapid-2026-12.html`](evidence/rapid-2026-12-pairings.html) and [`blitz-2026-12.html`](evidence/blitz-2026-12-pairings.html) while they show the pairings, then after the run publishes the final standings ([rapid](evidence/rapid-2026-12-final.html), [blitz](evidence/blitz-2026-12-final.html)) at the same urls. The last payout was settled by resuming from the run's own transaction after the public RPC failed a fee estimate; no contract call was repeated.

An earlier deploy of a previous build ([`0xD155d6a0…`](https://explorer-bradbury.genlayer.com/address/0xD155d6a06E4158b74DD4A8b8C144f7D7Bdfa9d74)) opened a tournament on a page that already had final standings: with nobody registered yet, the model read "none of the registered players are listed" as not final. The prompt now says finality depends on the page alone; this contract refuses that page (third row).

| Step | Transaction | Outcome |
|---|---|---|
| approve a host as a player | [`0xb667b317…`](https://explorer-bradbury.genlayer.com/tx/0xb667b317dfef4a9d28400f140bc2786630fe1484559f1431956e2885c78665dd) | rejected: only the owner approves hosts |
| open on an unapproved host | [`0x090a8589…`](https://explorer-bradbury.genlayer.com/tx/0x090a85892a19bb4081f1905b8f08233766067813dc2b8763c25410990f135f4e) | rejected: a player-controlled page is refused |
| open on the November results | [`0xacc381b9…`](https://explorer-bradbury.genlayer.com/tx/0xacc381b998a262acbd5e02effd1eac332b1252a7643040c8d0de5b04e12491c8) | rejected: a page with final standings is refused |
| open league #0 (league, short deadline) | [`0x1d86da5c…`](https://explorer-bradbury.genlayer.com/tx/0x1d86da5c5cecb4916741d58fd40d55954e6330fc5af60234c2afc0949a39d87b) | ok |
| register Ivan Petrov in league #0 | [`0x7c1cf5f4…`](https://explorer-bradbury.genlayer.com/tx/0x7c1cf5f4070e2e4691c86ddba8ce1fa796a34dca9234347f5ae3be84fc974a2f) | ok |
| open rapid #1 (rapid, 50/30/20) | [`0xfe0a63f0…`](https://explorer-bradbury.genlayer.com/tx/0xfe0a63f0eb7108974129da554d891f3296adac6857f8ec871c1deef496bad147) | ok |
| open blitz #2 (blitz, 60/40) | [`0xc410911a…`](https://explorer-bradbury.genlayer.com/tx/0xc410911a10cc5905694a939e9f95e3f363057be39bde3649a798d5b36111966d) | NOT_VOTED, nothing applied; sent again |
| open blitz #2 (blitz, 60/40) | [`0x4c113b8c…`](https://explorer-bradbury.genlayer.com/tx/0x4c113b8c89eaed46e5156ea282d87e3c3dd23e9ef18ea12f6102a00f684c9ae2) | ok: 3 tournaments OPEN |
| register Ana Torres | [`0x0d3d10b8…`](https://explorer-bradbury.genlayer.com/tx/0x0d3d10b8eb195975665dc99accba8e8857c003d08220c80f2a4765ef5f89c68d) | ok |
| register Ben Okafor | [`0x02d6f8dd…`](https://explorer-bradbury.genlayer.com/tx/0x02d6f8dd543e6cd62501bc0bf39ba5f382480362905fb5e180f7b57991786853) | ok |
| register Carl Weiss | [`0x39757d01…`](https://explorer-bradbury.genlayer.com/tx/0x39757d01475e08bae81795337336841fe985b3533140b0b683c1ca2b9ae6ff11) | ok |
| register Dana Lee | [`0x76f83cf4…`](https://explorer-bradbury.genlayer.com/tx/0x76f83cf4c0ee31dbc870b36c2209358acb65ff6c4987cdd1b90c862ab6ef0e38) | ok |
| register with half the fee | [`0x30723874…`](https://explorer-bradbury.genlayer.com/tx/0x307238742169407f4fefd66d56d8ad9c4939cf939f856ff1a440097521f39e55) | rejected: the fee must be exact |
| register Ana Torres again | [`0x29caa23d…`](https://explorer-bradbury.genlayer.com/tx/0x29caa23d1bdd99045ba1924edfa3c84cb86484203804d2d5352daa785538e988) | rejected: a name is taken once |
| register Jade Kim in blitz #2 | [`0x5284f5a8…`](https://explorer-bradbury.genlayer.com/tx/0x5284f5a8d99caa35f35474df0c60fd2fd2a644f7666f11a106d9ca9ab7dc3401) | ok |
| read rapid #1 before the results | [`0x3bbaa172…`](https://explorer-bradbury.genlayer.com/tx/0x3bbaa172bdac4785b6674cf43a47058a1368b80dcf869dbd41caa5131a712994) | ok: not yet: The page only describes the schedule and says final standings will be published later. |
| claim early | [`0x5f21406c…`](https://explorer-bradbury.genlayer.com/tx/0x5f21406ca50a17e62f710901edac9462e64f7f900b194f5f73e2063b31b456a3) | rejected: no claim before the results or deadline |
| read rapid #1 after the results | [`0xae04793c…`](https://explorer-bradbury.genlayer.com/tx/0xae04793c3b3d1670b1d4309a6adaa5029fc6b7910ec34a2f28ab9e4da882f3cd) | ok: final: Ana Torres, Ben Okafor, Carl Weiss (Grace Moyo, 3rd, never registered), page pinned 55283d6235a5…, quoted: “1 Ana Torres 6/7” |
| register after the results | [`0x5ac775fe…`](https://explorer-bradbury.genlayer.com/tx/0x5ac775feab4b3ed5d85152dd86033c9f47741d7904a1b90c8466ed3d81bc9bba) | rejected: a resolved tournament takes no entries |
| claim for Dana Lee (5th) | [`0x13f75b42…`](https://explorer-bradbury.genlayer.com/tx/0x13f75b4242040312c963083b9e511d9822bd52891946425eceb738f7c244de65) | rejected: no prize outside the places |
| pay Ana Torres (1st) | [`0x4ee3518c…`](https://explorer-bradbury.genlayer.com/tx/0x4ee3518cb90af5ae8d43f4302e2caab752f256eab8acb3c96d4b92e721163ae8) | ok |
| pay Ben Okafor (2nd) | [`0xed73f486…`](https://explorer-bradbury.genlayer.com/tx/0xed73f4869d437210e7db935e00d6739a924188bc46bd61fddd877f1d8efea6ad) | ok |
| pay Carl Weiss (3rd, last place filled) | [`0x15afcc37…`](https://explorer-bradbury.genlayer.com/tx/0x15afcc376f291a21e0ac1a67a23d1dd5a7ed28a56f2f15625c667c9d99e61b9d) | ok: the whole 4x pool paid 50/30/20 |
| pay Ana Torres again | [`0x2b84b446…`](https://explorer-bradbury.genlayer.com/tx/0x2b84b4467f355996aef8c2142af1413339572ef5289ba58b45589f757642b745) | rejected: a prize is paid once |
| a late entry in blitz #2 resolves it | [`0x20c1b83c…`](https://explorer-bradbury.genlayer.com/tx/0x20c1b83cdef3c4491bbe39da5d2578db0e9b5fb120ee13d7d7084c2451231c07) | ok: final: only Jade Kim (2nd on the page) is registered; quoted: “Place Player Points 1 Ivan Petrov 8/9 2 Jade Kim 7/9 3 Grace Moyo 6.5/9 4 Kofi Mensah 5/9” |
| pay Jade Kim the whole blitz pool | [`0x00d433d3…`](https://explorer-bradbury.genlayer.com/tx/0x00d433d3a862de97fd59a8c91330f1d4583f9ddc5ab9201cba17a6b84f598dd4) | ok |
| register in league #0 after the start | [`0x2e62bf48…`](https://explorer-bradbury.genlayer.com/tx/0x2e62bf48e7de31093ae9942672efe31faff672cb3d1507ffb159be135aa917d0) | rejected: no entries after the start |
| claim in league #0 after the deadline (last reading) | [`0xdc3e80d5…`](https://explorer-bradbury.genlayer.com/tx/0xdc3e80d54b069b974fb788070c68fbac3b014faec6b213552c49c161e27115d6) | ok: no final standings by the deadline: VOID |

Every payout was settled from its own transfer once the paying transaction finalized:

| Payout | Kind | Finalized by | `settle_payout` | Result |
|---|---|---|---|---|
| 0 | prize 0.0002 GEN | [`0xb37374f6…`](https://explorer-bradbury.genlayer.com/tx/0xb37374f605fa0d783845b4a0150be819e860d8232a96ba6b30046d5f071d5f20) | [`0x799cfbfe…`](https://explorer-bradbury.genlayer.com/tx/0x799cfbfe4184df5b73caa602b675812e30de9300991b2a3880a8bfad9dc02d2a) | DELIVERED |
| 1 | prize 0.00012 GEN | [`0xea09520f…`](https://explorer-bradbury.genlayer.com/tx/0xea09520f2e484dd59a669aaa93f54b176067a5698923df324ed8784e826fbb1d) | [`0x9d79360a…`](https://explorer-bradbury.genlayer.com/tx/0x9d79360a8b4978c623aeca4038b1943302ae9bd9ddab96e89e13f54b55b49d67) | DELIVERED |
| 2 | prize 0.00008 GEN | [`0x1b2bd53e…`](https://explorer-bradbury.genlayer.com/tx/0x1b2bd53e054b595cf2dda9008f19c7cc34169bb9a24d46aae18ca3cf1fa1985b) | [`0xf9c06dbd…`](https://explorer-bradbury.genlayer.com/tx/0xf9c06dbd6f0f6fb9208cbb8284f14ffb5d3850a86adfa228fe02bd49d2a7b34f) | DELIVERED |
| 3 | returned 0.0001 GEN | [`0xc3b15c4a…`](https://explorer-bradbury.genlayer.com/tx/0xc3b15c4a857fe643a2d688e1a9c12ff4cfa25c02c38b1520307510fc806099e3) | [`0xf30ee641…`](https://explorer-bradbury.genlayer.com/tx/0xf30ee641bad405a7651c81ebcbdc5112ccf2c137018dc1c7c82ab2742078d525) | DELIVERED |
| 4 | prize 0.0001 GEN | [`0x1d246646…`](https://explorer-bradbury.genlayer.com/tx/0x1d2466461aaed901453ed0195a191ccd2ae578a190706880bf6fc338873f527a) | [`0xf4718a04…`](https://explorer-bradbury.genlayer.com/tx/0xf4718a04e864d7fddcbc2a2e1185e375cafc727c89e0e6b7625262785f04369f) | DELIVERED |
| 5 | refund 0.0001 GEN | [`0x0ec2372c…`](https://explorer-bradbury.genlayer.com/tx/0x0ec2372c13a24357ac6d8f17d8a541d1d3e1ef0bab7c795b8e553182b12fae1e) | [`0xdae6fb66…`](https://explorer-bradbury.genlayer.com/tx/0xdae6fb668cd69acf9ddfafa4327160801800fdd85950a9fde727edabf3c73290) | DELIVERED |

Settling the same payout again is rejected ([`0x4d7d7ba9…`](https://explorer-bradbury.genlayer.com/tx/0x4d7d7ba9bd2f8fc46bfa890006a3b7e098dfa014bc5f9dbd031cf7e996cc068f)). Afterwards the contract holds exactly what it expects plus 0.00035 GEN sent with the four registrations that reverted (half fee, taken name, after the results, after the start): Bradbury still moves such a call's value into the contract, and `get_accounting` reports it as unaccounted.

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

Bradbury rejects deploys above ~20 KB; deploy the packed build (35.2 KB → 10.1 KB). CI re-runs the direct tests on it. The E2E pages are in [`evidence/`](evidence/).

## Tests (40 direct)

- **Opening**: the page is read; one that is already final is refused; only the owner approves sources; name, fee, split and time validation; a page over the limit is refused, never cut.
- **Registration**: exact fee, name format, a taken name (case and spacing ignored), closing time; a registration on a final page resolves the tournament and goes back.
- **Resolution**: not final changes nothing; final resolves with the order, page hash and quote; prizes follow the split, scaled when fewer finished than places; a bad reading (unregistered or duplicate name, too many places, a name or quote not on the page, a quote without the winner) is an LLM error; no registered finisher is VOID; nothing final by the deadline is VOID; standings read after the deadline still resolve; an unreadable page moves nothing.
- **Claims**: prizes paid once, outside the places refused, refunds when VOID; the balance is needed.
- **Settlement**: delivered and failed payouts, recovery by the player, a transaction that is not this payout is rejected.

## License

MIT
