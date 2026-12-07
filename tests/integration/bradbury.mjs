// End-to-end of v2 on Testnet Bradbury (Phase 3), on the packed code that is deployed:
//
//   python deploy/shrink.py contracts/podium_pay.py build/podium_pay.py --pack
//   npm i genlayer-js@2.1.0
//   GL_PK0=0x... GL_PK1=0x... GL_PK2=0x... SWAP="ssh ..." node tests/integration/bradbury.mjs build/podium_pay.py [contract]
//
// GL_PK0 deploys with one approved host, the one serving evidence/ (EVIDENCE). `SWAP` is a shell
// command that publishes v2/rapid-2027-01-final.html over v2/rapid-2027-01.html (the tournament "is
// played" mid-run). Rapid (50/30/20): four players register, one withdraws before the start and gets
// the fee back, a sponsor adds 6x the fee; the final standings tie 2nd and 3rd, so Ana Torres takes
// 50% of the pool and Ben Okafor and Carl Weiss share the 2nd and 3rd prizes equally. League (short
// deadline): a sponsor and one player, no standings by the deadline: VOID, the fee and the
// sponsorship go back. Withdrawal by another address or after the results, an empty sponsorship,
// a sponsorship after the start and giving a sponsorship back from a live tournament are refused.
// Every payout settles DELIVERED.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createAccount, createClient, MessageType, encodeExternalMessageFeeParams } from "genlayer-js";
import { testnetBradbury } from "genlayer-js/chains";

const PRICE = 10n ** 14n;
const EVIDENCE = process.env.EVIDENCE ?? "https://podiumpay.cristhedev.com/evidence/";
const HOST = new URL(EVIDENCE).host, ARGS = [new Map([[HOST, "Millbrook Chess Club and County Chess League (evidence pages)"]])];
const RAPID = EVIDENCE + "v2/rapid-2027-01.html", LEAGUE = EVIDENCE + "v2/spring-league-2027.html";
const NR = "Millbrook Chess Club January Rapid 2027", NL = "County Chess League Spring Individual Championship 2027";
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
    catch (err) { if (i >= 5 || !/fetch failed|ECONNRESET|timed out|timeout|socket|unknown RPC|base fee|insufficient funds|fee inputs/i.test(String(err?.details ?? err?.message) + String(err?.cause?.cause ?? ""))) throw err; await new Promise((r) => setTimeout(r, 10000)); }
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
const L = Number((await read("get_tournaments", [0, 1])).total), R = L + 1, eid = Number((await read("get_entries", [-1, 0, 1])).total);
const flat = async (url) => (await (await fetch(url, { cache: "no-store" })).text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").toLowerCase();
const t = (id, ok) => settled("get_tournament", [id], ok);
const reg = (c, label, id, name, who) => ok(c, label, "register", [id, name], { value: p, payee: a(who) });

// The league opens first: its start and deadline run out during the rest.
const start = now() + 20 * 60, due = start + 5 * 60;
await ok(c0, `open league #${L} (short deadline)`, "open_tournament", [NL, LEAGUE, p, "100", start, due]);
await ok(c2, "sponsor the league with 3x the fee", "sponsor", [L], { value: 3n * p });
await reg(c1, "register Ivan Petrov in the league", L, "Ivan Petrov", a1);
await ok(c0, `open rapid #${R} (50/30/20)`, "open_tournament", [NR, RAPID, p, "50,30,20", now() + 86400, now() + 2 * 86400]);
await reg(c1, "register Ana Torres", R, "Ana Torres", a1);
await reg(c2, "register Ben Okafor", R, "Ben Okafor", a2);
await reg(c0, "register Carl Weiss", R, "Carl Weiss", a0);
await reg(c1, "register Dana Lee", R, "Dana Lee", a1);
await fails("only the player withdraws", c2, "withdraw Dana Lee from another address", "withdraw", [eid + 4], { payee: a(a1) });
const wd = await ok(c1, "Dana Lee withdraws before the start", "withdraw", [eid + 4], { payee: a(a1) });
check((await settled("get_entry", [eid + 4], (e) => e.status !== "HELD")).status === "WITHDRAWN", "Dana Lee WITHDRAWN, fee back");
await ok(c0, "sponsor the rapid with 6x the fee", "sponsor", [R], { value: 6n * p });
await fails("a sponsorship needs value", c2, "sponsor with nothing", "sponsor", [R]);
await fails("a live tournament keeps its sponsorships", c2, "give the league sponsorship back early", "reclaim", [0], { payee: a(a2) });
let x = await t(R, (y) => BigInt(y.sponsored) > 0n);
check(x.players === 3 && BigInt(x.pool) === 9n * p, `rapid pool ${x.pool}: 3 fees + 6x sponsored`);

console.log("publishing the final standings…");
execSync(process.env.SWAP, { stdio: "inherit" });
check((await flat(RAPID)).includes("final standings"), "the standings are up");
await ok(c2, "read the rapid after the results", "check", [R]);
x = await t(R, (y) => y.status !== "OPEN");
const W = JSON.stringify(x.winners);
check(x.status === "RESOLVED" && W === JSON.stringify([["Ana Torres"], ["Ben Okafor", "Carl Weiss"]]) && x.page_hash === await page(RAPID) && (await flat(RAPID)).includes(x.quote.toLowerCase()),
  `final: ${W} (2nd= tie), page pinned ${x.page_hash.slice(0, 12)}…, quoted: “${x.quote}”`);
await fails("no withdrawal once resolved", c1, "Ana Torres withdraws after the results", "withdraw", [eid + 1], { payee: a(a1) });
const w1 = await ok(c2, "pay Ana Torres (1st, 50%)", "claim", [eid + 1], { payee: a(a1) });
const w2 = await ok(c0, "pay Ben Okafor (2nd=, half of 2nd+3rd)", "claim", [eid + 2], { payee: a(a2) });
const w3 = await ok(c2, "pay Carl Weiss (2nd=, half of 2nd+3rd)", "claim", [eid + 3], { payee: a(a0) });
x = await t(R, (y) => y.claimed_n === 3);
check(BigInt(x.paid) === 9n * p, "the whole pool paid: 4.5x / 2.25x / 2.25x");

const left = due - now() + 60;
if (left > 0) { console.log(`waiting ${Math.ceil(left / 60)} min for the league deadline…`); await sleep(left); }
await fails("no sponsorship after the start", c0, "sponsor the league after the start", "sponsor", [L], { value: p });
const r1 = await ok(c0, "claim in the league after the deadline (last reading)", "claim", [eid], { payee: a(a1) });
check((await t(L, (y) => y.status !== "OPEN")).status === "VOID", "no final standings by the deadline: VOID");
const s1 = await ok(c0, "give the league sponsorship back", "reclaim", [0], { payee: a(a2) });

const half = (9n * p - 9n * p * 50n / 100n) / 2n;
const pays = [["withdrawn", p, a(a1)], ["prize", 9n * p * 50n / 100n, a(a1)], ["prize", half, a(a2)], ["prize", 9n * p - 9n * p * 50n / 100n - half, a(a0)], ["refund", p, a(a1)], ["sponsor", 3n * p, a(a2)]];
const txs = [wd, w1, w2, w3, r1, s1];
for (const [i, [kind, amount, to]] of pays.entries()) {
  const q = await settled("get_payout", [pid + i], (y) => !!y?.kind);
  check(q.kind === kind && BigInt(q.amount) === amount && low(q.to) === low(to), `payout ${pid + i}: ${kind} ${amount} to ${to.slice(0, 8)}`);
}
for (const [i, tx] of txs.entries()) await settle(pid + i, tx, fromBlock, i === 0);
check(BigInt((await read("get_accounting")).unaccounted) === stray, `balance matches what the contract expects to hold (+${stray} from unexecuted or reverted txs)`);
console.log("contract", address, "tournaments (league, rapid)", L, R);
