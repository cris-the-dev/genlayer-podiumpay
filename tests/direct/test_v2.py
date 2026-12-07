"""v2: ties share their places' prizes, sponsors add prize money, players withdraw before the start."""

import pytest

from tests.direct.conftest import DAY, FEE, chain_balance, register, tick, to_hex
from tests.direct.test_tournament import check, claim, field

TIE = "<html><body><h1>Millbrook Winter Rapid 2030: final standings</h1><p>1. Ana Torres 6/7</p><p>2-3. Ben Okafor 5/7</p><p>2-3. Carl Weiss 5/7</p><p>4. Dana Lee 4/7</p></body></html>"

def sponsor(vm, c, who, amount, tid=0):
    vm.sender, vm.value = who, amount
    try:
        tick(vm)
        return c.sponsor(tid)
    finally:
        vm.value = 0

def test_a_tie_shares_the_prizes_of_its_places(cup, direct_vm, direct_alice, direct_bob, direct_charlie):
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"), (direct_alice, "Carl Weiss"), (direct_alice, "Dana Lee"))
    check(direct_vm, cup, "final", [["Ana Torres"], ["Carl Weiss", "Ben Okafor"]], body=TIE, quote="1. Ana Torres 6/7")
    t = cup.get_tournament(0)
    assert t["winners"] == [["Ana Torres"], ["Ben Okafor", "Carl Weiss"]]
    pool = 4 * FEE
    second_third = pool - pool // 2
    assert claim(direct_vm, cup, 0) == pool // 2
    assert claim(direct_vm, cup, 1) + claim(direct_vm, cup, 2) == second_third and abs(cup.get_entry(1)["prize"] - cup.get_entry(2)["prize"]) <= 1
    assert cup.get_entry(1)["place"] == cup.get_entry(2)["place"] == 2
    with direct_vm.expect_revert("outside the prize places"):
        claim(direct_vm, cup, 3)

def test_a_tie_across_the_last_place_shares_it(cup, direct_vm, direct_alice, direct_bob, direct_charlie):
    # Two players tie for 3rd: they split the 3rd prize, nobody gets more places than the split has.
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"), (direct_alice, "Carl Weiss"), (direct_alice, "Dana Lee"))
    check(direct_vm, cup, "final", [["Ana Torres"], ["Ben Okafor"], ["Carl Weiss", "Dana Lee"]])
    pool = 4 * FEE
    third = pool - pool // 2 - pool * 3 // 10
    assert claim(direct_vm, cup, 2) + claim(direct_vm, cup, 3) == third

@pytest.mark.parametrize("order", [[["Ana Torres"], ["Ben Okafor"], ["Carl Weiss"], ["Dana Lee"]], [["Ana Torres", "Ana Torres"]], [[]], [["Ana Torres", 3]]])
def test_groups_past_the_prize_places_or_malformed_are_refused(order, cup, direct_vm, direct_alice, direct_bob, direct_charlie):
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"), (direct_alice, "Carl Weiss"), (direct_alice, "Dana Lee"))
    with direct_vm.expect_revert("not registered or not on the page"):
        check(direct_vm, cup, "final", order, quote="1. Ana Torres 6/7")

def test_validator_compares_groups(cup, direct_vm, direct_alice, direct_bob, direct_charlie):
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"), (direct_alice, "Carl Weiss"))
    check(direct_vm, cup, "final", [["Ana Torres"], ["Ben Okafor", "Carl Weiss"]], body=TIE, quote="1. Ana Torres 6/7")
    stored = direct_vm._captured_validators[-1][0]
    assert direct_vm.run_validator() is True
    assert direct_vm.run_validator(leader_result={**stored, "order": [["Ana Torres"], ["Ben Okafor"], ["Carl Weiss"]]}) is False

def test_sponsors_add_to_the_prizes(cup, direct_vm, direct_alice, direct_bob, direct_charlie):
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"))
    assert sponsor(direct_vm, cup, direct_alice, 8 * FEE) == 0
    chain_balance(direct_vm, 10 * FEE)
    t = cup.get_tournament(0)
    assert (t["pool"], t["sponsored"]) == (10 * FEE, 8 * FEE)
    assert cup.get_sponsorships(0)[0]["sponsor"].lower() == to_hex(direct_alice).lower()
    check(direct_vm, cup, "final", [["Ana Torres"], ["Ben Okafor"]])
    assert claim(direct_vm, cup, 0) == 10 * FEE * 50 // 80
    with direct_vm.expect_revert("only a VOID tournament"):
        cup.reclaim(0)

def test_a_void_tournament_gives_sponsorships_back(cup, direct_vm, direct_alice, direct_bob, ledger):
    field(direct_vm, cup, (direct_bob, "Ana Torres"))
    sponsor(direct_vm, cup, direct_alice, 5 * FEE)
    chain_balance(direct_vm, 6 * FEE)
    tick(direct_vm, 40 * DAY)
    assert claim(direct_vm, cup, 0, direct_bob) == FEE and cup.get_tournament(0)["status"] == "VOID"
    tick(direct_vm)
    assert cup.reclaim(0) == 5 * FEE and ledger.paid_to(direct_alice) == 5 * FEE
    assert cup.get_payout(1)["kind"] == "sponsor"
    with direct_vm.expect_revert("already given back"):
        cup.reclaim(0)

def test_sponsorship_rules(cup, direct_vm, direct_alice):
    with direct_vm.expect_revert("send the amount"):
        sponsor(direct_vm, cup, direct_alice, 0)
    tick(direct_vm, 10 * DAY)
    with direct_vm.expect_revert("sponsorship closes"):
        sponsor(direct_vm, cup, direct_alice, FEE)

def test_withdraw_before_the_start(cup, direct_vm, direct_bob, direct_charlie, ledger):
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"))
    direct_vm.sender = direct_charlie
    with direct_vm.expect_revert("only the player"):
        cup.withdraw(0)
    direct_vm.sender = direct_bob
    check(direct_vm, cup)
    direct_vm.sender = direct_bob
    assert cup.withdraw(0) == FEE and ledger.paid_to(direct_bob) == FEE
    t = cup.get_tournament(0)
    assert (t["players"], t["pool"], cup.get_entry(0)["status"]) == (1, FEE, "WITHDRAWN")
    with direct_vm.expect_revert("entry is WITHDRAWN"):
        cup.withdraw(0)
    # The name is free again, and the withdrawn entry can never be paid.
    register(direct_vm, cup, direct_charlie, "Ana Torres")
    with direct_vm.expect_revert("already withdrawn"):
        claim(direct_vm, cup, 0)

def test_withdraw_on_a_final_page_resolves_instead(cup, direct_vm, direct_bob, direct_charlie):
    field(direct_vm, cup, (direct_bob, "Ana Torres"), (direct_charlie, "Ben Okafor"))
    check(direct_vm, cup)
    from tests.direct.conftest import page

    page(direct_vm, "final", ["Ana Torres"])
    direct_vm.sender = direct_bob
    tick(direct_vm)
    assert cup.withdraw(0) == 0 and cup.get_tournament(0)["status"] == "RESOLVED" and cup.get_entry(0)["status"] == "HELD"

def test_withdraw_after_the_start_refused(cup, direct_vm, direct_bob):
    field(direct_vm, cup, (direct_bob, "Ana Torres"))
    tick(direct_vm, 10 * DAY)
    direct_vm.sender = direct_bob
    with direct_vm.expect_revert("registration closed"):
        cup.withdraw(0)
