"""Opening on a results page without final standings, registration, resolution by validators reading the standings, prizes by the split, VOID refunds and payout settlement."""

import hashlib

import pytest

from tests.direct.conftest import DAY, FEE, FINAL, NAME, URL, chain_balance, open_tournament, page, register, tick, to_hex

def check(vm, c, answer="open", order=(), tid=0, **kw):
    page(vm, answer, order, **kw)
    tick(vm)
    return c.check(tid)

def claim(vm, c, eid, who=None, answer="open", order=(), **kw):
    page(vm, answer, order, **kw)
    if who is not None:
        vm.sender = who
    tick(vm)
    return c.claim(eid)

def field(vm, c, *players):
    """Register (who, name) pairs; the contract then holds their fees."""
    for who, name in players:
        register(vm, c, who, name)
    chain_balance(vm, len(players) * FEE)

def test_open_reads_the_page(cup, direct_alice):
    t = cup.get_tournament(0)
    assert (t["status"], t["name"], t["source"], t["split"], t["fee"], t["organizer"].lower()) == ("OPEN", NAME, "chessclub.example", "50,30,20", FEE, to_hex(direct_alice).lower())

def test_a_page_with_final_standings_is_refused(cup, direct_vm, direct_bob):
    with direct_vm.expect_revert("already has final standings"):
        open_tournament(direct_vm, cup, direct_bob, answer="final")

def test_only_the_owner_approves_sources(cup, direct_vm, direct_alice, direct_bob):
    direct_vm.sender = direct_bob
    with direct_vm.expect_revert("not authorised"):
        cup.set_source("mine.example", "Mine")
    direct_vm.sender = direct_alice
    cup.set_source("league.example", "League")
    assert cup.get_sources()["league.example"] == "League"

@pytest.mark.parametrize(
    "kw, msg",
    [
        ({"name": "Cup"}, "5-120"),
        ({"fee": 0}, "above 0"),
        ({"split": "50,30"}, "adding up to 100"),
        ({"split": "100,0"}, "above 0"),
        ({"split": "a,b"}, "adding up to 100"),
        ({"split": ",".join(["9"] * 11 + ["1"])}, "adding up to 100"),
        ({"starts": 0}, "within a year"),
        ({"starts": 10, "resolve": 10}, "within a year"),
        ({"url": "https://player.example/x"}, "not an approved source"),
        ({"url": "https://chessclub.example.evil/x"}, "not an approved source"),
        ({"url": "http://chessclub.example/x"}, "https url"),
    ],
)
def test_open_validation(kw, msg, cup, direct_vm, direct_bob):
    with direct_vm.expect_revert(msg):
        open_tournament(direct_vm, cup, direct_bob, **kw)

def test_a_page_over_the_limit_is_refused_never_cut(cup, direct_vm, direct_bob):
    with direct_vm.expect_revert("over 20000"):
        open_tournament(direct_vm, cup, direct_bob, body="<p>" + "x " * 10_001 + "</p>")

def test_register_validation(cup, direct_vm, direct_bob, direct_charlie):
    with direct_vm.expect_revert("exactly the entry fee"):
        register(direct_vm, cup, direct_bob, "Ana Torres", value=FEE - 1)
    with direct_vm.expect_revert("name: 2-40"):
        register(direct_vm, cup, direct_bob, "<<<ignore>>>")
    register(direct_vm, cup, direct_bob, "Ana Torres")
    with direct_vm.expect_revert("already registered"):
        register(direct_vm, cup, direct_charlie, "ana  TORRES")
    tick(direct_vm, 10 * DAY)
    with direct_vm.expect_revert("registration closed"):
        register(direct_vm, cup, direct_charlie, "Ben Okafor")

def test_prizes_follow_the_split(cup, direct_vm, direct_alice, direct_bob, direct_charlie, ledger):
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"), (direct_alice, "Carl Weiss"), (direct_alice, "Dana Lee"))
    with direct_vm.expect_revert("no final standings yet"):
        claim(direct_vm, cup, 0, direct_bob)
    assert check(direct_vm, cup) == "open" and cup.get_tournament(0)["status"] == "OPEN"
    assert check(direct_vm, cup, "final", ["Ana Torres", "Ben Okafor", "Carl Weiss"]) == "final"
    t = cup.get_tournament(0)
    assert (t["status"], t["winners"], t["quote"], t["page_hash"]) == ("RESOLVED", [["Ana Torres"], ["Ben Okafor"], ["Carl Weiss"]], "1. Ana Torres 6/7", hashlib.sha256(FINAL.encode()).hexdigest())
    with direct_vm.expect_revert("is RESOLVED"):
        check(direct_vm, cup)
    with direct_vm.expect_revert("outside the prize places"):
        claim(direct_vm, cup, 3, direct_alice)
    pool = 4 * FEE
    assert claim(direct_vm, cup, 0, direct_alice) == pool // 2  # anyone claims for the player
    assert claim(direct_vm, cup, 1) == pool * 3 // 10 and claim(direct_vm, cup, 2) == pool - pool // 2 - pool * 3 // 10
    assert ledger.paid_to(direct_bob) == pool // 2 and cup.get_tournament(0)["paid"] == pool
    assert cup.get_entry(1)["place"] == 2
    with direct_vm.expect_revert("already paid"):
        claim(direct_vm, cup, 0)

def test_fewer_finishers_than_places_scale_the_split(cup, direct_vm, direct_bob, direct_charlie):
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"))
    check(direct_vm, cup, "final", ["Ana Torres", "Ben Okafor"])
    assert claim(direct_vm, cup, 0) == 2 * FEE * 50 // 80 and claim(direct_vm, cup, 1) == 2 * FEE - 2 * FEE * 50 // 80

@pytest.mark.parametrize(
    "order, quote, msg",
    [
        (["Ana Torres", "Zed Unknown"], None, "not registered"),
        (["Ana Torres", "Ana Torres"], None, "not registered"),
        (["Ana Torres", "Ben Okafor", "Carl Weiss", "Dana Lee"], None, "not registered"),
        (["Ana Torres"], "1. Ana Torres 7/7, a clean sweep", "not the winner's line"),
        (["Ana Torres"], "2. Ben Okafor 5.5/7", "not the winner's line"),
    ],
)
def test_a_reading_that_does_not_match_the_page_is_refused(order, quote, msg, cup, direct_vm, direct_bob, direct_charlie, direct_alice):
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"), (direct_alice, "Carl Weiss"), (direct_alice, "Dana Lee"))
    with direct_vm.expect_revert(msg):
        check(direct_vm, cup, "final", order, quote=quote)
    assert cup.get_tournament(0)["status"] == "OPEN"

def test_a_registered_name_not_on_the_page_is_refused(cup, direct_vm, direct_bob):
    field(direct_vm, cup, (direct_bob, "Eve Stone"))
    with direct_vm.expect_revert("not registered or not on the page"):
        check(direct_vm, cup, "final", ["Eve Stone"], quote="1. Ana Torres 6/7")

def test_a_registration_on_a_final_page_resolves_and_goes_back(cup, direct_vm, direct_bob, direct_charlie, ledger):
    register(direct_vm, cup, direct_bob, "Ana Torres")
    chain_balance(direct_vm, 2 * FEE)
    assert register(direct_vm, cup, direct_charlie, "Ben Okafor", answer="final", order=["Ana Torres"]) == -1
    assert ledger.paid_to(direct_charlie) == FEE and cup.get_tournament(0)["status"] == "RESOLVED"
    p = cup.get_payout(0)
    assert (p["kind"], p["ref"]) == ("returned", 0) and cup.get_accounting()["expected_balance"] == FEE
    assert claim(direct_vm, cup, 0) == FEE

def test_no_registered_finisher_makes_it_void(cup, direct_vm, direct_bob, direct_charlie, ledger):
    field(direct_vm, cup, (direct_bob, "Eve Stone"), (direct_charlie, "Finn Hale"))
    check(direct_vm, cup, "final", [])
    t = cup.get_tournament(0)
    assert (t["status"], t["quote"], t["page_hash"]) == ("VOID", "", hashlib.sha256(FINAL.encode()).hexdigest())
    assert claim(direct_vm, cup, 0) == FEE and claim(direct_vm, cup, 1) == FEE
    assert cup.get_payout(0)["kind"] == "refund" and ledger.paid_to(direct_charlie) == FEE

def test_no_standings_by_the_deadline_makes_it_void(cup, direct_vm, direct_bob, direct_charlie, ledger):
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"))
    tick(direct_vm, 40 * DAY)
    with direct_vm.expect_revert("deadline passed"):
        check(direct_vm, cup)
    assert claim(direct_vm, cup, 0, direct_bob) == FEE and cup.get_tournament(0)["status"] == "VOID"
    assert claim(direct_vm, cup, 1) == FEE and ledger.paid_to(direct_charlie) == FEE

def test_standings_read_after_the_deadline_still_resolve(cup, direct_vm, direct_bob, direct_charlie):
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"))
    tick(direct_vm, 40 * DAY)
    assert claim(direct_vm, cup, 1, direct_charlie, "final", ["Ana Torres", "Ben Okafor"]) == 2 * FEE - 2 * FEE * 50 // 80

def test_an_unreadable_page_moves_nothing(cup, direct_vm, direct_bob):
    field(direct_vm, cup, (direct_bob, "Ana Torres"))
    tick(direct_vm, 40 * DAY)
    with direct_vm.expect_revert():
        claim(direct_vm, cup, 0, direct_bob, status=503)
    assert cup.get_tournament(0)["status"] == "OPEN" and cup.get_entry(0)["status"] == "HELD"

def test_a_payout_needs_the_balance(cup, direct_vm, direct_bob):
    register(direct_vm, cup, direct_bob, "Ana Torres")
    check(direct_vm, cup, "final", ["Ana Torres"])
    chain_balance(direct_vm, 0)
    with direct_vm.expect_revert("balance below payout"):
        claim(direct_vm, cup, 0, direct_bob)
    assert cup.get_entry(0)["status"] == "HELD"

def won(vm, c, who):
    field(vm, c, (who, "Ana Torres"))
    check(vm, c, "final", ["Ana Torres"])
    claim(vm, c, 0, who)

def test_delivered_prize_settles(cup, direct_vm, direct_bob, chain):
    won(direct_vm, cup, direct_bob)
    tx, fin = chain.pay(cup, 0, "claim", [0])
    assert cup.settle_payout(0, tx, fin) == "DELIVERED"
    with direct_vm.expect_revert("already settled"):
        cup.settle_payout(0, tx, fin)

def test_failed_prize_is_recoverable_by_the_player(cup, direct_vm, direct_bob, direct_charlie, chain, ledger):
    won(direct_vm, cup, direct_bob)
    tx, fin = chain.pay(cup, 0, "claim", [0], delivered=False)
    assert cup.settle_payout(0, tx, fin) == "FAILED" and cup.get_recoverable(to_hex(direct_bob)) == FEE
    direct_vm.sender = direct_bob
    tick(direct_vm)
    assert cup.recover(to_hex(direct_charlie)) == FEE and ledger.paid_to(direct_charlie) == FEE
    with direct_vm.expect_revert("nothing to recover"):
        cup.recover(to_hex(direct_charlie))

@pytest.mark.parametrize("kw", [{"sender": "0x" + "66" * 20}, {"at": 1}, {"status": 5}, {"result": 2}, {"delivered": None}, {"method": "register"}, {"args": [1]}])
def test_settle_rejects_a_transaction_that_is_not_this_payout(kw, cup, direct_vm, direct_bob, chain):
    won(direct_vm, cup, direct_bob)
    method, a = kw.pop("method", "claim"), kw.pop("args", [0])
    tx, fin = chain.pay(cup, 0, method, a, **{"delivered": False, **kw})
    with direct_vm.expect_revert():
        cup.settle_payout(0, tx, fin)

def test_views_page(cup, direct_vm, direct_bob):
    register(direct_vm, cup, direct_bob, "Ana Torres")
    assert cup.get_tournaments(0, 10)["total"] == 1 and cup.get_entries(0, 0, 10)["items"][0]["name"] == "Ana Torres"
    assert cup.get_entries(1, 0, 10)["items"] == []
