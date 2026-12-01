// End-to-end on Testnet Bradbury (Phase 3), on the packed code that is deployed:
//
//   python deploy/shrink.py contracts/podium_pay.py build/podium_pay.py --pack
//   npm i genlayer-js@2.1.0
//   GL_PK0=0x... GL_PK1=0x... GL_PK2=0x... SWAP="ssh ..." node tests/integration/bradbury.mjs build/podium_pay.py [contract]
//
// GL_PK0 deploys with one approved host, the one serving evidence/ (EVIDENCE). `SWAP` is a shell
// command that publishes the final standings over the announcements at rapid-2026-12.html and
// blitz-2026-12.html (the tournaments "are played" mid-run). Tournament 0 (rapid, 50/30/20): four
// players; a reading before the results says not yet, one after names the three best registered
// finishers (skipping an unregistered one) with the winner's line quoted; prizes follow the split and
// the fourth player is refused. Tournament 1 (blitz): one player; after the results a late registration
// resolves it, its fee goes straight back, and the only registered finisher (2nd on the page) takes
// the whole pool. Tournament 2 (league, short deadline) passes its deadline unanswered: VOID, refund.
// A page that already has final standings, unapproved hosts, a wrong fee, a taken name and
// registration after closing are refused. Every payout settles.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createAccount, createClient, MessageType, encodeExternalMessageFeeParams } from "genlayer-js";
import { testnetBradbury } from "genlayer-js/chains";

const PRICE = 10n ** 14n;
const EVIDENCE = process.env.EVIDENCE ?? "https://podiumpay.cristhedev.com/evidence/";
const HOST = new URL(EVIDENCE).host, ARGS = [new Map([[HOST, "Millbrook Chess Club and County Chess League (evidence pages)"]])];
const RAPID = EVIDENCE + "rapid-2026-12.html", BLITZ = EVIDENCE + "blitz-2026-12.html", NOV = EVIDENCE + "rapid-2026-11.html", LEAGUE = EVIDENCE + "winter-league-2027.html";
const N0 = "Millbrook Chess Club December Rapid 2026", N1 = "Millbrook Chess Club December Blitz 2026", N2 = "County Chess League Winter Individual Championship 2027";
const CONSENSUS_MAIN = testnetBradbury.consensusMainContract.address.toLowerCase();
const T_FINALIZED = "0x24196ec40f90671b7144e716978686b4f3c7d6b00b23da3971ef2b52af27d87f";
const PAYOUT_GAS = 100000n, PAYOUT_GAS_PRICE = 1000000000n;
// Bradbury Phase 3: writes and fee estimates go to the chain RPC (the preset default), which serves no
// gen_* methods; reads, receipts and logs go to the public full node.
const endpoint = "https://rpc.bradbury.genlayer.com";
const a0 = createAccount(process.env.GL_PK0);
const a1 = createAccount(process.env.GL_PK1);
const a2 = createAccount(process.env.GL_PK2);
const c0 = createClient({ chain: testnetBradbury, account: a0 });
const c1 = createClient({ chain: testnetBradbury, account: a1 });
const c2 = createClient({ chain: testnetBradbury, account: a2 });
const rd = createClient({ chain: testnetBradbury, endpoint, account: a0 });
const sha = (t) => createHash("sha256").update(t).digest("hex");
const page = async (url) => sha(Buffer.from(await (await fetch(url)).arrayBuffer()));
const fees = async (c, payee) => {
  const messageAllocations = payee && [{
    messageType: MessageType.External, onAcceptance: false, recipient: payee, budget: PAYOUT_GAS * PAYOUT_GAS_PRICE,
    callKey: "0x" + "00".repeat(32), feeParams: encodeExternalMessageFeeParams({ gasLimit: PAYOUT_GAS, maxGasPrice: PAYOUT_GAS_PRICE }),
  }];
  // A read, so retrying a dropped connection is safe.
  let e;
  for (let i = 0; !e; i++) {
    try { e = await c.estimateTransactionFees(payee ? { messageAllocations } : {}); }
    catch (err) { if (i >= 5 || !/fetch failed|ECONNRESET|timed out|timeout|socket|unknown RPC|base fee/i.test(String(err?.details ?? err?.message) + String(err?.cause?.cause ?? ""))) throw err; await new Promise((r) => setTimeout(r, 10000)); }
  }
  return { distribution: e.distribution, feeValue: e.feeValue, ...(payee && { messageAllocations: e.messageAllocations }) };
};
// The public RPC drops connections now and then; retry the wait, never the write.
async function wait(c, hash, waitUntil = "decided") {
  for (let i = 0; ; i++) {
    try {
      return await rd.waitForTransactionReceipt({ hash, waitUntil, interval: 10000, retries: 360 });
    } catch (e) {
      if (i >= 5 || !/fetch failed|ECONNRESET|timed out|timeout|socket|unknown RPC/i.test(String(e?.details ?? e?.message) + String(e?.cause?.cause ?? ""))) throw e;
      await new Promise((r) => setTimeout(r, 10000));
    }
  }
}
const check = (ok, what) => {
  console.log(ok ? "  ok  " : "  FAIL", what);
  if (!ok) process.exit(1);
};
// A finalized leader timeout (NOT_VOTED) or vote without a majority (NO_MAJORITY) applied nothing, so sending the call again is safe. Bradbury still
// moves the value of such a transaction, and of a reverted one, into the contract, where
// get_accounting shows it as unaccounted.
// A dropped connection while sending: send again only if the account's nonce did not move (nothing went out).
async function send(c, req) {
  for (let i = 0; ; i++) {
    const n = await rpc("eth_getTransactionCount", [c.account.address, "pending"]);
    try { return await c.writeContract(req); }
    catch (e) {
      if (i >= 5 || !/fetch failed|ECONNRESET|timed out|timeout|socket|unknown RPC/i.test(String(e?.details ?? e?.message) + String(e?.cause?.cause ?? ""))) throw e;
      await new Promise((r) => setTimeout(r, 15000));
      if ((await rpc("eth_getTransactionCount", [c.account.address, "pending"])) !== n) throw e;
    }
  }
}
let stray = 0n;
const NONE = new Set(["NO_MAJORITY", "MAJORITY_DISAGREE"]);
async function tx(c, label, functionName, args, { value = 0n, payee } = {}) {
  for (let i = 0; ; i++) {
    const hash = await send(c, { address, functionName, args, value, fees: await fees(c, payee) });
    let r = await wait(c, hash);
    // NOT_VOTED / NO_MAJORITY can be an intermediate round (one such buy later finalized and ran on
    // Bradbury): wait for finality and retry only if it still applied nothing.
    if (r.txExecutionResultName === "NOT_VOTED" || NONE.has(r.resultName)) r = await wait(c, hash, "finalized");
    // NO_MAJORITY / MAJORITY_DISAGREE (e.g. the leader's LLM quoted text not on the page, which no
    // validator accepts): nothing was applied, whatever the leader returned.
    const res = NONE.has(r.resultName) ? r.resultName : r.txExecutionResultName;
    console.log(`${label}: ${hash} ${res}`);
    if (res !== "FINISHED_WITH_RETURN") stray += value;
    if ((res !== "NOT_VOTED" && !NONE.has(res)) || i >= 5) return { ...r, txExecutionResultName: res, hash };
  }
}
const ok = async (...a) => { const r = await tx(...a); check(r.txExecutionResultName === "FINISHED_WITH_RETURN", `${a[1]} succeeds`); return r; };
// A rejection is a transaction that ran and reverted, never one that was not voted on.
const fails = async (what, ...a) => check((await tx(...a)).txExecutionResultName === "FINISHED_WITH_ERROR", what);
const read = async (functionName, args = []) => {
  let v;
  for (let i = 0; ; i++) {
    try { v = await rd.readContract({ address, functionName, args }); break; }
    catch (e) { if (i >= 5 || !/fetch failed|ECONNRESET|timed out|timeout|socket|unknown RPC/i.test(String(e?.details ?? e?.message) + String(e?.cause?.cause ?? ""))) throw e; await new Promise((r) => setTimeout(r, 10000)); }
  }
  const plain = (x) => (x instanceof Map ? Object.fromEntries([...x].map(([k, y]) => [k, plain(y)])) : Array.isArray(x) ? x.map(plain) : x);
  return plain(v);
};
// RPC nodes behind the edge can lag the one that reported the receipt: re-read until `ok` holds (or give up).
async function settled(fn, args, ok) {
  for (let i = 0; ; i++) {
    const v = await read(fn, args);
    if (ok(v) || i >= 12) return v;
    await new Promise((r) => setTimeout(r, 10000));
  }
}
// Reads only, so retrying a dropped connection is safe.
const rpc = async (method, params) => {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json", "user-agent": "podiumpay-e2e" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      return (await r.json()).result;
    } catch (e) { if (i >= 5) throw e; await new Promise((r) => setTimeout(r, 10000)); }
  }
};
// The consensus-layer transaction that finalized `hash`: it emits TransactionFinalized(txId).
async function finalizeTx(hash, fromBlock) {
  for (;;) {
    const to = BigInt(await rpc("eth_blockNumber", []));
    for (let b = fromBlock; b <= to; b += 1000n) {
      const end = b + 999n > to ? to : b + 999n;
      const logs = await rpc("eth_getLogs", [{ address: CONSENSUS_MAIN, topics: [T_FINALIZED, hash], fromBlock: "0x" + b.toString(16), toBlock: "0x" + end.toString(16) }]);
      if (logs?.length) return logs[0].transactionHash;
    }
    await new Promise((r) => setTimeout(r, 30000));
  }
}
async function settle(id, paid, fromBlock, again) {
  await wait(c0, paid.hash, "finalized");
  const fin = await finalizeTx(paid.hash, fromBlock);
  console.log(`finalized by ${fin}`);
  await ok(c2, `settle payout ${id}`, "settle_payout", [id, paid.hash, fin]);
  check((await settled("get_payout", [id], (x) => x.status === "DELIVERED")).status === "DELIVERED", `payout ${id} DELIVERED`);
  if (again) await fails("a payout settles once", c2, "settle again", "settle_payout", [id, paid.hash, fin]);
}

let address = process.argv[3];
if (!address) {
  const hash = await c0.deployContract({ code: readFileSync(process.argv[2], "utf8"), args: ARGS, fees: await fees(c0) });
  const r = await wait(c0, hash);
  address = r.txDataDecoded?.contractAddress;
  console.log(`deploy: ${hash} ${r.txExecutionResultName} -> ${address}`);
  check(r.txExecutionResultName === "FINISHED_WITH_RETURN", "deployed");
}
const fromBlock = BigInt(await rpc("eth_blockNumber", []));
stray = BigInt((await read("get_accounting")).unaccounted);
const pid = Number((await read("get_accounting")).payout_count), low = (x) => x?.toLowerCase();
const now = () => Math.floor(Date.now() / 1000), sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const a = (x) => x.address, p = PRICE;
const tid = Number((await read("get_tournaments", [0, 1])).total), eid = Number((await read("get_entries", [-1, 0, 1])).total);
const flat = async (url) => (await (await fetch(url, { cache: "no-store" })).text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").toLowerCase();
// The league opens first (its deadline runs during the rest): ids are league tid, rapid tid+1, blitz tid+2.
const ID = [tid + 1, tid + 2, tid]; // by label: 0 rapid, 1 blitz, 2 league
const t = (i, ok) => settled("get_tournament", [ID[i]], ok);
const reg = (c, label, i, name, who, value = p) => ok(c, label, "register", [ID[i], name], { value, payee: a(who) });

check(JSON.stringify(await read("get_sources")).includes(HOST), `${HOST} is the approved host`);
await fails("only the owner approves hosts", c1, "approve a host as a player", "set_source", ["player.cristhedev.com", "Player"]);
await fails("a player-controlled page is refused", c1, "open on an unapproved host", "open_tournament", [N0, RAPID.replace(HOST, "player.cristhedev.com"), p, "50,30,20", now() + 3600, now() + 7200]);
await fails("a page with final standings is refused", c1, "open on the November results", "open_tournament", ["Millbrook Chess Club November Rapid 2026", NOV, p, "100", now() + 3600, now() + 7200]);
const due = now() + 75 * 60;
await ok(c0, "open tournament 2 (league, short deadline)", "open_tournament", [N2, LEAGUE, p, "100", now() + 60 * 60, due]);
await reg(c1, "register Ivan Petrov in tournament 2", 2, "Ivan Petrov", a1);
await ok(c0, "open tournament 0 (rapid, 50/30/20)", "open_tournament", [N0, RAPID, p, "50,30,20", now() + 86400, now() + 2 * 86400]);
await ok(c0, "open tournament 1 (blitz, 60/40)", "open_tournament", [N1, BLITZ, p, "60,40", now() + 86400, now() + 2 * 86400]);
check((await t(1, (x) => !!x?.name)).status === "OPEN", "3 tournaments OPEN");

await reg(c1, "register Ana Torres", 0, "Ana Torres", a1);
await reg(c2, "register Ben Okafor", 0, "Ben Okafor", a2);
await reg(c0, "register Carl Weiss", 0, "Carl Weiss", a0);
await reg(c1, "register Dana Lee", 0, "Dana Lee", a1);
await fails("the fee must be exact", c2, "register with half the fee", "register", [ID[0], "Hugo Brandt"], { value: p / 2n, payee: a(a2) });
await fails("a name is taken once", c2, "register Ana Torres again", "register", [ID[0], "ana torres"], { value: p, payee: a(a2) });
await reg(c2, "register Jade Kim in tournament 1", 1, "Jade Kim", a2);
await ok(c2, "read tournament 0 before the results", "check", [ID[0]]);
let x = await t(0, (y) => y.players === 4);
check(x.status === "OPEN" && x.winners.length === 0, `not yet: ${x.reason}`);
await fails("no claim before the results or deadline", c2, "claim early", "claim", [eid + 1], { payee: a(a1) });

console.log("publishing the final standings…");
execSync(process.env.SWAP, { stdio: "inherit" });
check((await flat(RAPID)).includes("final standings"), "the standings are up");
await ok(c2, "read tournament 0 after the results", "check", [ID[0]]);
x = await t(0, (y) => y.status !== "OPEN");
check(x.status === "RESOLVED" && x.winners.join() === "Ana Torres,Ben Okafor,Carl Weiss" && x.page_hash === await page(RAPID) && (await flat(RAPID)).includes(x.quote.toLowerCase()),
  `final: ${x.winners.join(", ")} (Grace Moyo, 3rd, never registered), page pinned ${x.page_hash.slice(0, 12)}…, quoted: “${x.quote}”`);
await fails("a resolved tournament takes no entries", c2, "register after the results", "register", [ID[0], "Hugo Brandt"], { value: p, payee: a(a2) });
await fails("no prize outside the places", c2, "claim for Dana Lee (5th)", "claim", [eid + 4], { payee: a(a1) });
const w1 = await ok(c2, "pay Ana Torres (1st)", "claim", [eid + 1], { payee: a(a1) });
const w2 = await ok(c0, "pay Ben Okafor (2nd)", "claim", [eid + 2], { payee: a(a2) });
const w3 = await ok(c2, "pay Carl Weiss (3rd, last place filled)", "claim", [eid + 3], { payee: a(a0) });
x = await t(0, (y) => y.claimed_n === 3);
check(BigInt(x.paid) === 4n * p, "the whole 4x pool paid 50/30/20");
await fails("a prize is paid once", c2, "pay Ana Torres again", "claim", [eid + 1], { payee: a(a1) });

const late = await reg(c1, "a late entry in tournament 1 resolves it", 1, "Kofi Mensah", a1);
x = await t(1, (y) => y.status !== "OPEN");
check(x.status === "RESOLVED" && x.winners.join() === "Jade Kim", `final: only Jade Kim (2nd on the page) is registered; quoted: “${x.quote}”`);
const w4 = await ok(c0, "pay Jade Kim the whole blitz pool", "claim", [eid + 5], { payee: a(a2) });

const left = due - now() + 60;
if (left > 0) { console.log(`waiting ${Math.ceil(left / 60)} min for tournament 2's deadline…`); await sleep(left); }
await fails("no entries after the start", c2, "register in tournament 2 after the start", "register", [ID[2], "Jade Kim"], { value: p, payee: a(a2) });
const r1 = await ok(c0, "claim in tournament 2 after the deadline (last reading)", "claim", [eid], { payee: a(a1) });
check((await t(2, (y) => y.status !== "OPEN")).status === "VOID", "no final standings by the deadline: VOID");

const pays = [["prize", 2n * p, a(a1)], ["prize", 4n * p * 3n / 10n, a(a2)], ["prize", 4n * p - 2n * p - 4n * p * 3n / 10n, a(a0)], ["returned", p, a(a1)], ["prize", p, a(a2)], ["refund", p, a(a1)]];
const txs = [w1, w2, w3, late, w4, r1];
for (const [i, [kind, amount, to]] of pays.entries()) {
  const q = await settled("get_payout", [pid + i], (y) => !!y?.kind);
  check(q.kind === kind && BigInt(q.amount) === amount && low(q.to) === low(to), `payout ${pid + i}: ${kind} ${amount} to ${to.slice(0, 8)}`);
}
for (const [i, tx] of txs.entries()) await settle(pid + i, tx, fromBlock, i === 0);
check(BigInt((await read("get_accounting")).unaccounted) === stray, `balance matches what the contract expects to hold (+${stray} from unexecuted or reverted txs)`);
console.log("contract", address, "tournaments (rapid, blitz, league)", ...ID);
